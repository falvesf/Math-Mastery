import { useState, useEffect, useRef, useLayoutEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';

import { supabase } from '../lib/supabase';
import { recordBestiaryDropDiscovery } from '../lib/achievementHistory';
import { resolveMissionGameMode } from '../lib/gameModes';
import { RANKS, getRankForXp } from '../lib/ranks';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { usePermissions } from '../lib/permissions';
import ArenaDebugPanel, { type ArenaDebugConfig, type ArenaModeKey, DEFAULT_ARENA_DEBUG } from '../components/ArenaDebugPanel';
import { fetchEconomySettings } from '../lib/economy';
import { ArrowLeft, Clock, Heart, ShieldAlert, Star, Swords, Shield, Zap, XCircle, Package, Coins, ChevronLeft, ChevronRight } from 'lucide-react';
import { useDialog } from '../contexts/DialogContext';
import AvatarCharacter, { type EquippedItem, safeParseAvatarConfig } from '../components/AvatarCharacter';
import MonsterThumb from '../components/MonsterThumb';
import CustomModelViewer from '../components/CustomModelViewer';
import ChestReveal from '../components/ChestReveal';
import { applyPetBattleResult, savePet } from '../lib/pets';
import BattleTransition from '../components/BattleTransition';
import MapExplorerPoC from '../components/MapExplorerPoC';
import MonsterProjectileView from '../components/MonsterProjectileView';
import type { GameEffectType } from '../components/AdminStoreManager';
import type { QuestDef } from './AdminDashboard';
import { calculateTotalStats, rollItemAdds, fetchGlobalGachaConfig } from '../lib/gacha';
import { filterAvailableRows, fetchUserInventorySpace } from '../lib/inventorySlots';
import { getMaxAddsLimit } from '../lib/ranks';
import { getSafeUrl, normalizeCombatCoinDrop } from '../lib/utils';
import { playSound, fadeOutAllSounds, playCoinCollect, resolveAudioUrl } from '../lib/audioBank';
import type { PlayerBattleQuotes } from '../lib/playerQuotes';
import { fetchPlayerBattleQuotes, pickPlayerBattleQuote, DEFAULT_PLAYER_BATTLE_QUOTES } from '../lib/playerQuotes';
import { sessionCache, CACHE_KEYS } from '../lib/sessionCache';
import { fetchModel3DById, fetchActiveCoin, fetchActiveChest } from '../lib/model3d';
import DamageEffectOverlay from '../components/DamageEffectOverlay';
import IceRockView from '../components/IceRockView';
import LootBeamDrop, { type DroppedBattleItem } from '../components/LootBeamDrop';
import FloatingDamageNumber from '../components/FloatingDamageNumber';
import QuestDamageRankingModal from '../components/QuestDamageRankingModal';
import MonsterHealAura from '../components/MonsterHealAura';
import VoxelArena3D from '../components/VoxelArena3D';
import {
  calculatePlayerHitDamage,
  calculateMonsterHitDamage,
  calculateMonsterHealFromDamage,
  evolveMonsterOnPlayerDefeat,
  saveQuestDamageRecord,
  DEFAULT_MONSTER_STATS,
  rollStatusDurationMs,
  rollMonsterStatusDurationMs,
  type MonsterStatsConfig,
} from '../lib/combatDamage';
import { getEquippedDamageEffect, getEquippedDamageEffectInfo, getEquippedWeaponFatality, FREEZE_HITS_TO_FREEZE, orderEffectFirst } from '../lib/damageEffects';
import { scaleArenaDebug, computeArenaScale } from '../lib/arenaScale';
import {
  type TransformState,
  rollTransformAnimal,
  getTransformModelUrl,
  effectiveTimeLimit,
  computeMonsterDamageToPlayer,
  isMonsterDamageFatal,
  heartIsHalf,
  TRANSFORM_LABELS,
  TRANSFORM_TURNS,
  TRANSFORM_ENRAGE_HITS,
  HEAL_AURA_TURNS,
  HEAL_AURA_PER_TURN,
  HEAL_MAX_ACTIVATIONS,
  rollBleedWound,
  playTransformSound,
  playTransformPuffSound,
} from '../lib/transformEffects';
import {
  normalizeMonsterAttacks,
  // @ts-ignore
  applyMonsterAttackEffect,
  decideMonsterAttackAction,
  getMonsterEffectLabel,
  type MonsterProjectileType,
  type MonsterEffectType,
} from '../lib/monsterAttacks';
import ConsumableAnimationOverlay, { type ConsumableActiveAnim } from '../components/ConsumableAnimationOverlay';
import { resolveConsumableEffect } from '../lib/consumableEffects';
import { playConsumableSound } from '../lib/audioBank';

interface UserItem {
  id: string;
  itemId: string;
  itemTitle: string;
  itemImageUrl: string;
  gameEffect?: GameEffectType;
  usableInQuest?: boolean;
  itemType: 'consumable' | 'equippable';
  equipped: boolean;
  giftedBy?: string;
  quantity?: number;
  count?: number;
  docIds?: string[];
  hpCooldownReductionMinutes?: number;
  buffDurationHours?: number;
  forgeLevel?: number;
  consumableAnimPreset?: string;
  consumableEffectColor?: string;
  useSoundUrl?: string;
}

/**
 * Chance (%) do monstro FUGIR no golpe final, conforme os corações que sobraram e o
 * total de questões da missão.
 * - Missões com menos de 5 questões: nunca foge (fatality garantido).
 * - 5 a 10 questões: 2♥→20%, 3♥→40%, 4♥→60%, 5♥→80%, 6+♥→100% (≤1♥→0%).
 * - Mais de 10 questões: limiares proporcionais (Q/6, Q/5, Q/4, Q/3, Q/2) → 20/40/60/80/100%.
 */
// @ts-ignore
export function getMonsterFleeChance(remainingHearts: number, totalQuestions: number, fleeTable?: Array<{ minHearts: number; chance: number }>): number {
  const h = Math.max(0, remainingHearts || 0);
  // A fuga SEGUE a tabela cadastrada na edição do monstro. SEM tabela → NUNCA foge.
  if (!fleeTable || fleeTable.length === 0) return 0;
  // Acha o maior degrau cujo mínimo <= corações restantes.
  const steps = [...fleeTable].sort((a, b) => a.minHearts - b.minHearts);
  let chance = 0;
  for (const s of steps) {
    if (h >= s.minHearts) chance = Math.min(100, Math.max(0, Number(s.chance) || 0));
  }
  return chance;
}

export default function QuestGameplay() {
  const { questId } = useParams();
  const { userData, updateUserDataLocally } = useAuth();
  const { tenantId, isSuperAdmin } = useTenant();
  const { can: canArenaDebug } = usePermissions();
  const navigate = useNavigate();
  const { showConfirm, showToast } = useDialog();

  const [quest, setQuest] = useState<QuestDef | null>(null);
  const [gameState, setGameState] = useState<'loading' | 'intro' | 'map' | 'playing' | 'result'>('loading');
  // Transição de batalha estilo FF7 (entrada na arena / saída para o acampamento)
  const [transition, setTransition] = useState<'none' | 'enter' | 'exit'>('none');
  // Fase do CENÁRIO (mapa explorável) antes da batalha, quando a missão tem cenário.
  const [mapSetup, setMapSetup] = useState<{ config: any; theme: string } | null>(null);
  const pendingBattleFromMapRef = useRef(false);
  const mapEndHpRef = useRef<number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  
  const searchParams = new URLSearchParams(window.location.search);
  const isStudyMode = searchParams.get('study') === 'true';

  // Animação audiovisual de item consumível ativo
  const [activeConsumableAnim, setActiveConsumableAnim] = useState<ConsumableActiveAnim | null>(null);
  
  // Game State
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [currentXp, setCurrentXp] = useState(0);
  const [won, setWon] = useState(false);
  const [saving, setSaving] = useState(false);
  
  // Power-up States
  const [powerups, setPowerups] = useState<UserItem[]>([]);
  // Barra de itens utilizáveis (slots): índice de rolagem para mostrar 6 por vez
  const [itemScrollIndex, setItemScrollIndex] = useState(0);
  const [playerEquippedItems, setPlayerEquippedItems] = useState<EquippedItem[]>([]);
  // PET aliado (Fase 4): pet equipado que participa da batalha.
  const [battlePet, setBattlePet] = useState<any>(null);
  const battlePetRef = useRef<any>(null);
  const [petAttackTick, setPetAttackTick] = useState(0);
  const [petCollectTick, setPetCollectTick] = useState(0);
  const petHitCountRef = useRef(0);
  const [petModelUrl, setPetModelUrl] = useState<string | null>(null);
  const [petSkinUrl, setPetSkinUrl] = useState<string | null>(null);
  const [eliminatedOptions, setEliminatedOptions] = useState<number[]>([]);
  const [currentHearts, setCurrentHearts] = useState<number>(3);
  const [hasShield, setHasShield] = useState(false);
  
  const [battleMessage, setBattleMessage] = useState<string>('Prepare-se para a batalha!');
  const [chestRewards, setChestRewards] = useState<{coins: number, items: any[]}>({ coins: 0, items: [] });

  const totalEquippedStats = calculateTotalStats(playerEquippedItems, userData?.distributedStats);
  const xpMultiplier = 1 + (totalEquippedStats.xp / 100);
  const coinsMultiplier = 1 + (totalEquippedStats.coins / 100);
  const damageEffect = getEquippedDamageEffect(playerEquippedItems);
  const effectChance = getEquippedDamageEffectInfo(playerEquippedItems).chance;

  const currentRankObj = getRankForXp(userData?.xp || 0, userData?.classId);
  const calculatedRankIndex = Math.max(0, RANKS.findIndex(r => r.name === currentRankObj.name));
  const calculatedMaxHearts = Math.max(3, 3 + Math.floor(calculatedRankIndex / 2)) + Math.floor(totalEquippedStats.vitality / 30);

  const [showChest, setShowChest] = useState(false);
  const [chestOpened, setChestOpened] = useState(false);
  const [selectedChestModel, setSelectedChestModel] = useState<any>(null);
  const [activeCoinModel, setActiveCoinModel] = useState<any>(null);
  const [criticalHits, setCriticalHits] = useState(0);
  const [playerBubble, setPlayerBubble] = useState<string>('');
  const [monsterBubble, setMonsterBubble] = useState<string>('');
  const [playerAnim, setPlayerAnim] = useState<string>('idle');
  const [monsterAnim, setMonsterAnim] = useState<string>('idle');
  const [monsterDodge, setMonsterDodge] = useState(false);
  // O monstro fugiu no golpe final (vitória sem baú; permite repetir a missão).
  // @ts-ignore
  const [monsterFled, setMonsterFled] = useState(false);
  const monsterFledRef = useRef(false);
  // Durante a fuga, mantém o jogador INDO ao centro da arena (classe CSS) até a recompensa —
  // evita que a classe seja removida/repsta e o boneco volte ao ponto de partida.
  const [fleeMoveActive, setFleeMoveActive] = useState(false);
  const [effectLevel, setEffectLevel] = useState(0);
  // Turnos restantes do status aplicado no MONSTRO (poison/burn/bleed/electric/etc.).
  // O turno em que o status foi inflingido NÃO conta. Máx. 2 turnos (evita farm infinito).
  // @ts-ignore
  const [monsterStatusTurns, setMonsterStatusTurns] = useState(0);
  // Duração em tempo (timestamp) e total do efeito ativo no MONSTRO — alimenta as
  // barras 3D acima do nome do monstro (esvaziam por segundo).
  const [monsterStatusUntil, setMonsterStatusUntil] = useState(0);
  const [monsterStatusTotal, setMonsterStatusTotal] = useState(0);
  const [monsterStatusType, setMonsterStatusType] = useState<string>('');
  const [effectFlash, setEffectFlash] = useState(false);
  const [monsterHitFlash, setMonsterHitFlash] = useState(false);
  const [frozen, setFrozen] = useState(false);
  // HP próprio do gelo: o congelamento termina quando o gelo é quebrado (dano) ou
  // derretido (drenagem por segundo). Barra azul de HP acima do bloco.
  const [iceMaxHp, setIceMaxHp] = useState(0);
  const [iceHp, setIceHp] = useState(0);
  const iceHpRef = useRef(0);
  // Sinal para o VoxelArena3D estilhaçar o gelo (quebra por dano ou fatality).
  const [iceBreakTick, setIceBreakTick] = useState(0);
    // Recuo do jogador ao bater no gelo (como se batesse em algo duro).
  const [playerRecoil, setPlayerRecoil] = useState(false);
  // Flash vermelho quando o jogador leva dano (equivalente ao monsterHitFlash).
  const [playerHitFlash, setPlayerHitFlash] = useState(false);
  const [drainBlink, setDrainBlink] = useState(false);
  void drainBlink; void setDrainBlink;

  const fallenPartsRef = useRef<string[]>([]);
  // Efeitos de itens mágicos: transformação do monstro + aura de cura
  const [transformState, setTransformState] = useState<TransformState | null>(null);
  const transformRef = useRef<TransformState | null>(null);
  const [transformPuff, setTransformPuff] = useState<{ id: number; kind: 'appear' | 'revert' } | null>(null);
  const [healAuraTurns, setHealAuraTurns] = useState(0);
  const healActivationsRef = useRef(0);
  const [playerBleeds, setPlayerBleeds] = useState<{ id: number; turns: number; x: number; y: number }[]>([]);
  // Envenenamento do SAPO: cada golpe do sapo aplica/renova veneno (3 turnos)
  const [playerPoisonTurns, setPlayerPoisonTurns] = useState(0);
  // Status do jogador aplicados por golpes de MONSTRO (melee/ranged/special configurados)
  const [playerBurnTurns, setPlayerBurnTurns] = useState(0);
  const [playerElectricTurns, setPlayerElectricTurns] = useState(0);
  const [playerFrozenAt, setPlayerFrozenAt] = useState(0);
  // Duração em TIMESTAMP (até quando) e duração total de cada condição negativa —
  // alimenta as barras 3D acima da cabeça (esvaziam com o tempo).
  const [playerStatusUntil, setPlayerStatusUntil] = useState<Record<string, number>>({});
  const [playerStatusTotal, setPlayerStatusTotal] = useState<Record<string, number>>({});
  const [monsterProjectile, setMonsterProjectile] = useState<{
    id: number;
    type?: MonsterProjectileType;
    effect: MonsterEffectType | string;
    customUrl?: string;
    start?: number;
    /** Distância (px) até o alvo, calculada no momento do disparo. */
    distPx?: number;
  } | null>(null);
  // @ts-ignore (usado internamente p/ indicar golpe especial ativo)
  const [monsterSpecialActive, setMonsterSpecialActive] = useState(false);
  const [monsterSpecialAnim, setMonsterSpecialAnim] = useState('');
  const [monsterProceduralAnim, setMonsterProceduralAnim] = useState('');
  const [monsterBodyThrow, setMonsterBodyThrow] = useState(false);
  const [monsterRageActive, setMonsterRageActive] = useState(false);
  const [monsterHealPulse, setMonsterHealPulse] = useState(false);
  const [shatterDebris, setShatterDebris] = useState<{ id: number; tx: number; ty: number; rot: number }[]>([]);
  const [arenaQuake, setArenaQuake] = useState(false);
  const [shockwaveActive, setShockwaveActive] = useState(false);

  const triggerShatterDebris = () => {
    const pieces = Array.from({ length: 8 }).map((_, i) => ({
      id: Date.now() + i,
      tx: (Math.random() - 0.5) * 80,
      ty: -10 - Math.random() * 70,
      rot: Math.floor(Math.random() * 360),
    }));
    setShatterDebris(pieces);
    setTimeout(() => setShatterDebris([]), 650);
  };
  // Golpes, escala e visual configurados do monstro (Entidades 3D > Monstros) — prioriza a galeria
  const [galleryMonsterAttacks, setGalleryMonsterAttacks] = useState<any>(null);
  const [galleryMonsterZoom, setGalleryMonsterZoom] = useState<number | null>(null);
  const [galleryMonsterRotY, setGalleryMonsterRotY] = useState<number | null>(null);
  const [galleryMonsterSkinUrl, setGalleryMonsterSkinUrl] = useState<string | null>(null);
  const [galleryMonsterModelUrl, setGalleryMonsterModelUrl] = useState<string | null>(null);

  // RPG Combat Stats & Dano Flutuante
  const [monsterCombatStats, setMonsterCombatStats] = useState<MonsterStatsConfig>(DEFAULT_MONSTER_STATS);
  const monsterPresetIdRef = useRef<string | null>(null);
  const maxHitDamageDealtRef = useRef<number>(0);
  const totalDamageDealtRef = useRef<number>(0);
  const [showDamageRankingModal, setShowDamageRankingModal] = useState(false);
  const [activeFloatingDamages, setActiveFloatingDamages] = useState<Array<{
    id: number;
    damage: number;
    isCritical?: boolean;
    isEvasion?: boolean;
    isHeal?: boolean;
    isBlocked?: boolean;
    target: 'monster' | 'player';
    x?: number;
    y?: number;
  }>>([]);

  const spawnFloatingDamage = (
    damage: number,
    isCritical = false,
    target: 'monster' | 'player' = 'monster',
    isEvasion = false,
    isHeal = false,
    isBlocked = false
  ) => {
    const id = Date.now() + Math.random();
    const jitterX = (Math.random() - 0.5) * 8;
    const jitterY = (Math.random() - 0.5) * 6;
    const x = target === 'monster' ? 70 + jitterX : 28 + jitterX;
    const y = target === 'monster' ? 45 + jitterY : 48 + jitterY;

    setActiveFloatingDamages(prev => [
      ...prev,
      { id, damage, isCritical, isEvasion, target, x, y, isHeal, isBlocked }
    ]);
  };

  const handleFloatingDamageComplete = (id: number | string) => {
    setActiveFloatingDamages(prev => prev.filter(d => d.id !== id));
  };

  useEffect(() => {
    if (!quest) return;
    const cfg = (quest as any)?.monsterAvatarConfig;
    const modelUrl = (quest as any)?.monsterModelUrl || cfg?.customModelUrl;
    const qName = (quest as any)?.monsterName;
    const pId = cfg?.presetSkinId;
    if (!modelUrl && !qName && !pId) {
      setGalleryMonsterAttacks(null);
      setGalleryMonsterZoom(null);
      setGalleryMonsterRotY(null);
      setGalleryMonsterSkinUrl(null);
      setGalleryMonsterModelUrl(null);
      return;
    }
    let active = true;
    supabase.from('preset_skins').select('id, name, config, url').eq('type', 'monster').then(({ data }) => {
      if (!active) return;
      const list = (data || []).map(r => ({
        id: r.id,
        name: r.name,
        url: r.url,
        config: safeParseAvatarConfig(r.config)
      })).filter(r => !!r.config);

      let found = pId ? list.find(r => r.id === pId) : undefined;
      if (!found && qName && modelUrl) {
        found = list.find(r => r.name === qName && r.config?.customModelUrl === modelUrl);
      }
      if (!found && qName) {
        found = list.find(r => r.name === qName);
      }
      if (!found && modelUrl) {
        found = list.find(r => r.config?.customModelUrl === modelUrl);
      }

      if (found?.id) {
        monsterPresetIdRef.current = found.id;
      }

      if (found?.config) {
        if (found.config.stats) {
          setMonsterCombatStats({
            level: found.config.stats.level ?? DEFAULT_MONSTER_STATS.level,
            attack: found.config.stats.attack ?? DEFAULT_MONSTER_STATS.attack,
            defense: found.config.stats.defense ?? DEFAULT_MONSTER_STATS.defense,
            evasion: found.config.stats.evasion ?? DEFAULT_MONSTER_STATS.evasion,
            critChance: found.config.stats.critChance ?? DEFAULT_MONSTER_STATS.critChance,
            xp: found.config.stats.xp ?? DEFAULT_MONSTER_STATS.xp,
            fleeChanceTable: found.config.stats.fleeChanceTable,
          });
        }
        if (found.config.attacks) {
          setGalleryMonsterAttacks(found.config.attacks);
        }
        if (found.config.customZoom) {
          setGalleryMonsterZoom(found.config.customZoom);
        }
        if (found.config.customRotY !== undefined) {
          setGalleryMonsterRotY(found.config.customRotY);
        }
        if (found.config.customSkinUrl || found.url) {
          setGalleryMonsterSkinUrl(found.config.customSkinUrl || found.url);
        }
        if (found.config.customModelUrl) {
          setGalleryMonsterModelUrl(found.config.customModelUrl);
        }
      }
    }, () => {});
    return () => { active = false; };
  }, [quest?.id, (quest as any)?.monsterModelUrl, (quest as any)?.monsterName, (quest as any)?.monsterAvatarConfig?.presetSkinId]);

  // Golpes configurados do monstro (Entidades 3D > Monstros tem prioridade sobre o snapshot antigo da quest)
  const monsterAttacks = normalizeMonsterAttacks(galleryMonsterAttacks || (quest as any)?.monsterAvatarConfig?.attacks || (quest as any)?.monsterAttacks);
  const effectiveMonsterZoom = Number(galleryMonsterZoom ?? (quest as any)?.monsterAvatarConfig?.customZoom ?? 1) || 1;
  const effectiveMonsterRotY = galleryMonsterRotY ?? (quest as any)?.monsterAvatarConfig?.customRotY;
  const effectiveMonsterSkinUrl = galleryMonsterSkinUrl || (quest as any)?.monsterAvatarConfig?.customSkinUrl;
  const effectiveMonsterModelUrl = galleryMonsterModelUrl || (quest as any)?.monsterModelUrl || (quest as any)?.monsterAvatarConfig?.customModelUrl;

  // Busca resiliente do ajuste do modelo (Arena Debug > modelConfigs) por URL,
  // tolerando variações (barra inicial, encoding, querystring) pelo nome do arquivo.
  const normalizeModelKey = (u: string) => String(u).replace(/\\/g, '/').split('?')[0].split('#')[0].toLowerCase();
  const getMonsterModelCfg = (url: string | undefined | null) => {
    const cfgs = arena.modelConfigs || {};
    if (!url) return null;
    if (cfgs[url]) return cfgs[url];
    const target = normalizeModelKey(url);
    const targetFile = decodeURIComponent(target.split('/').pop() || '');
    for (const k of Object.keys(cfgs)) {
      const kn = normalizeModelKey(k);
      if (kn === target) return cfgs[k];
      if (decodeURIComponent(kn.split('/').pop() || '') === targetFile) return cfgs[k];
    }
    return null;
  };
  // Coelho: aceleração do tempo persistente (+5%/golpe) e drop generoso (dobra por golpe)
  const [coelhoHits, setCoelhoHits] = useState(0);
  // @ts-ignore (contagem de golpes na transformação atual — usada junto do coelhoDropRef)
  const [coelhoTransformHits, setCoelhoTransformHits] = useState(0);
  const coelhoHitsRef = useRef(0);
  const coelhoDropRef = useRef(0);
  // Guarda de sequência de animação: impede hurt/efeitos obsoletos de cortar o ataque
  const animSeqRef = useRef(0);
  const playerAnimRef = useRef('idle');
  useEffect(() => { playerAnimRef.current = playerAnim; }, [playerAnim]);

  // PET equipado (Fase 4) — carrega ao entrar na missão (participa da batalha).
  useEffect(() => {
    let active = true;
    (async () => {
      if (!userData?.uid) { setBattlePet(null); battlePetRef.current = null; setPetModelUrl(null); setPetSkinUrl(null); return; }
      try {
        const { data } = await supabase.from('pets').select('*').eq('student_id', userData.uid).eq('equipped', true).maybeSingle();
        if (!active) return;
        setBattlePet(data || null); battlePetRef.current = data || null;
        if ((data as any)?.animal_model_id) {
          const { data: mm } = await supabase.from('3d_models').select('url, config').eq('id', (data as any).animal_model_id).maybeSingle();
          if (!active) return;
          const isModel = (u?: string) => !!u && /\.(glb|gltf)(\?|$)/i.test(u);
          setPetModelUrl((mm?.url && isModel(mm.url)) ? (mm.url as string) : null);
          const cfg = (mm as any)?.config || {};
          setPetSkinUrl([cfg.customSkinUrl, (mm as any)?.url].find((u: string) => u && !isModel(u)) || null);
        }
      } catch { /* noop */ }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData?.uid]);
  const heartsRef = useRef(currentHearts);
  // Fatality de corte: captura o modelo atual como "foto" (canvas) e corta a imagem.
  const monsterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleMonsterCanvasReady = useCallback((c: HTMLCanvasElement | null) => {
    monsterCanvasRef.current = c;
  }, []);
  const [sliceSnapshot, setSliceSnapshot] = useState<string | null>(null);
  const fatalityActiveRef = useRef(false);

  useEffect(() => {
    heartsRef.current = currentHearts;
  }, [currentHearts]);

  useEffect(() => {
    transformRef.current = transformState;
  }, [transformState]);

  const triggerTransformPuff = (kind: 'appear' | 'revert') => {
    playTransformPuffSound(kind);
    setTransformPuff({ id: Date.now() + Math.random(), kind });
    setTimeout(() => setTransformPuff(null), 900);
  };
  // Camada estática das partes caídas (efeito estrondo): fica FORA do contêiner animado
  // do monstro, então as partes não seguem ataques/dano.
  const monsterCharWrapRef = useRef<HTMLDivElement | null>(null);
  const fallenLayerElRef = useRef<HTMLDivElement | null>(null);
  const [fallenLayerEl, setFallenLayerEl] = useState<HTMLDivElement | null>(null);
  const [fallenLayerBox, setFallenLayerBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [torsoAdvantage, setTorsoAdvantage] = useState(false);
  // Fração do coração ATUAL do monstro (1 = cheio, 0.5 = metade, 0.333 = 1/3, 0.25 = 1/4).
  // Golpe crítico danifica o coração atual e o renderiza conforme o RNG sorteado.
  const [monsterHeartFrac, setMonsterHeartFrac] = useState<number>(1);
  // Corações (vida) restantes do monstro — independentes da quantidade de perguntas.
  // Cada acerto (sem esquiva) remove 1 coração; esquiva preserva o coração; o golpe final zera tudo.
  const [monsterHearts, setMonsterHearts] = useState<number>(0);
  
  // Feedback Visual (certo/errado)
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const [lastSelectedOption, setLastSelectedOption] = useState<number | null>(null);
  
  // Dano Crítico Fracionado (Vantagens para a próxima pergunta)
  const [nextQAdvantage, setNextQAdvantage] = useState<'eliminate-2' | 'eliminate-1' | 'bonus-crit' | null>(null);
  const [bonusCritActive, setBonusCritActive] = useState<boolean>(false);

  // Histórico de Respostas
  const studentAnswers = useRef<{ qIndex: number; text: string; isCorrect: boolean }[]>([]);

  // Fatores de estresse para o suor
  const [stressFactors, setStressFactors] = useState({
    lowTimeAnswers: 0,    // Respostas com pouco tempo
    wrongAnswers: 0,      // Respostas erradas
    hpLost: 0,            // Vida perdida (0-1)
  });

  // Cálculo do nível de estresse (0-1)
  const calculateStress = (): number => {
    if (!quest || !quest.questions || quest.questions.length === 0) return 0;
    
    const totalQuestions = quest.questions.length;
    const progress = (currentQIndex + 1) / totalQuestions;
    const currentQ = quest.questions[currentQIndex];
    const currentTimeRatio = currentQ && currentQ.timeLimit ? timeLeft / currentQ.timeLimit : 1;
    
    // Pressão do tempo em tempo real (0 a 35% quando o relógio da questão atual estiver nos últimos 30%)
    const liveTimePressure = currentTimeRatio < 0.3 ? (1 - currentTimeRatio / 0.3) * 0.35 : 0;
    
    // Fator 1: Histórico de respostas com pouco tempo (0-20%)
    const historyTimePressure = Math.min(1, stressFactors.lowTimeAnswers / Math.max(1, totalQuestions * 0.3)) * 0.20;
    
    // Fator 2: Vida perdida (0-40%) - reflete perigo real e iminente de derrota
    const currentHpLost = calculatedMaxHearts > 0 ? (calculatedMaxHearts - currentHearts) / calculatedMaxHearts : 0;
    const effectiveHpLost = Math.max(stressFactors.hpLost, currentHpLost);
    const hpFactor = effectiveHpLost * 0.40;
    
    // Fator 3: Respostas erradas acumuladas (0-25%)
    const wrongFactor = Math.min(1, stressFactors.wrongAnswers / Math.max(1, totalQuestions * 0.4)) * 0.25;
    
    // Fator 4: Progresso avançado com vida baixa (0-20%)
    const progressStress = (progress > 0.5 && effectiveHpLost > 0.5) 
      ? Math.min(1, (progress - 0.5) * 2) * 0.20 
      : 0;
    
    const totalStress = Math.max(liveTimePressure, historyTimePressure) + hpFactor + wrongFactor + progressStress;
    return Math.min(1, totalStress);
  };

  const stressLevel = calculateStress();

  // Economia Dinâmica
  const [economySettings, setEconomySettings] = useState<any>(null);
  const [, setCoinsToRescue] = useState<number | null>(null);
  const [droppedCoins, setDroppedCoins] = useState<{ id: number; x: number; y: number; value: number }[]>([]);
  const [coinPops, setCoinPops] = useState<{ id: number; x: number; y: number; value: number }[]>([]);
  const [fallingCoins, setFallingCoins] = useState<{ id: number; x: number; y: number; value: number }[]>([]);
  const [, setLostCoinsDisplay] = useState<number | null>(null);
  const alreadyCompletedRef = useRef(false);
  const combatCoinConfigRef = useRef<{ minCoins?: number; maxCoins?: number; minValue?: number; maxValue?: number }>({});

  // Monster Drops em Batalha
  const [droppedBattleItems, setDroppedBattleItems] = useState<DroppedBattleItem[]>([]);
  const [itemPops, setItemPops] = useState<{ id: number; x: number; y: number; title: string; rarity?: string }[]>([]);
  const droppedBattleItemIdsRef = useRef<Set<string>>(new Set());
  const monsterStoreItemsMapRef = useRef<Map<string, any>>(new Map());
  const collectedBattleDropsRef = useRef<any[]>([]);
  // Valor recuperável de cada moeda perdida do jogador (id -> valor)
  const playerLostCoinsRef = useRef<Record<number, number>>({});

  // --- Áudio da batalha ---
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  // Áudio da música de vitória (para abrir a recompensa quando ela terminar).
  const victoryAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicUrlRef = useRef('');
  const musicStoppedRef = useRef(false);
  const playerDamageSoundsRef = useRef<{ male: string; female: string }>({ male: '', female: '' });
  const battleSoundsRef = useRef<{ victory: string; deathMale: string; deathFemale: string; fail: string; punch: string; fatalFall: string; fatalEvaporate: string; fatalSlice: string; fatalExplode: string }>({ victory: '', deathMale: '', deathFemale: '', fail: '', punch: '', fatalFall: '', fatalEvaporate: '', fatalSlice: '', fatalExplode: '' });

  // Sons globais de dano do personagem (por gênero) e sons de batalha
  useEffect(() => {
    let active = true;
    supabase.from('system_collections').select('data').eq('collection_name', 'audio').eq('doc_id', 'player_damage_sounds').then(({ data }) => {
      if (!active) return;
      let d: any = {};
      (data || []).forEach(r => d = { ...d, ...(r.data || {}) });
      playerDamageSoundsRef.current = { male: d.male || '', female: d.female || '' };
    });
    supabase.from('system_collections').select('data').eq('collection_name', 'audio').eq('doc_id', 'battle_sounds').then(async ({ data }) => {
      if (!active) return;
      let b: any = {};
      (data || []).forEach(r => b = { ...b, ...(r.data || {}) });
      let sounds: Record<string, string> = {
        victory: b.victory || b.victory_sound || '',
        deathMale: b.deathMale || b.death_male || '',
        deathFemale: b.deathFemale || b.death_female || '',
        fail: b.fail || b.fail_sound || '',
        punch: b.punch || b.punch_sound || '',
        fatalFall: b.fatalFall || b.fatal_fall || '',
        fatalEvaporate: b.fatalEvaporate || b.fatal_evaporate || '',
        fatalSlice: b.fatalSlice || b.fatal_slice || '',
        fatalExplode: b.fatalExplode || b.fatal_explode || '',
      };
      // Fallback: se alguma fatalidade estiver vazia, tenta achar no banco de áudio pelo nome
      if (!sounds.fatalFall || !sounds.fatalEvaporate || !sounds.fatalSlice || !sounds.fatalExplode) {
        try {
          const { data: audioBank } = await supabase.from('audio_bank').select('name, url');
          const kw: Record<string, string[]> = {
            fatalFall: ['queda', 'fall', 'cai', 'tombo'],
            fatalEvaporate: ['evapor', 'pulver', 'desapare'],
            fatalSlice: ['corte', 'slice', 'lamina', 'espada'],
            fatalExplode: ['explos', 'explod', 'bomba'],
          };
          (audioBank || []).forEach((a: any) => {
            const name = ((a.name || '') + ' ' + (a.url || '')).toLowerCase();
            for (const [key, kws] of Object.entries(kw)) {
              if (!sounds[key] && kws.some(k => name.includes(k))) sounds[key] = a.url;
            }
          });
          // Garante que TODA fatalidade tenha som: preenche as que sobraram com qualquer fatalidade disponível
          const firstFatal = ['fatalFall', 'fatalEvaporate', 'fatalSlice', 'fatalExplode'].map(k => sounds[k]).find(Boolean) || '';
          for (const key of ['fatalFall', 'fatalEvaporate', 'fatalSlice', 'fatalExplode']) {
            if (!sounds[key]) sounds[key] = firstFatal;
          }
        } catch (e) { /* ignore */ }
      }
      battleSoundsRef.current = {
        victory: sounds.victory, deathMale: sounds.deathMale, deathFemale: sounds.deathFemale,
        fail: sounds.fail, punch: sounds.punch,
        fatalFall: sounds.fatalFall, fatalEvaporate: sounds.fatalEvaporate,
        fatalSlice: sounds.fatalSlice, fatalExplode: sounds.fatalExplode,
      };
      // Pré-carrega os sons de batalha/fatalidade para tocarem SEM atraso no golpe
      ['victory', 'deathMale', 'deathFemale', 'fail', 'punch', 'fatalFall', 'fatalEvaporate', 'fatalSlice', 'fatalExplode'].forEach(key => {
        const u = (battleSoundsRef.current as any)[key];
        if (u) { const a = new Audio(resolveAudioUrl(u)); a.preload = 'auto'; a.load(); }
      });
    });
    return () => { active = false; };
  }, []);

  // Música ambiente da batalha — continua tocando na tela de recompensa
  // (o fade-out é feito ao abrir o baú ou clicar em "Retornar ao Acampamento")
  useEffect(() => {
    const url = quest?.battleMusicUrl ? resolveAudioUrl(quest.battleMusicUrl) : '';
    const isActive = gameState === 'playing' || gameState === 'result';
    const a = musicAudioRef.current;
    // Música já foi encerrada de propósito (vitória/baú) → não reinicia
    if (musicStoppedRef.current) {
      if (a) a.pause();
      return;
    }
    if (isActive && url) {
      if (a && musicUrlRef.current === url) {
        if (a.paused) a.play().catch(() => {});
        a.volume = Math.max(0, Math.min(1, quest?.battleMusicVolume ?? 0.5));
      } else {
        if (a) { a.pause(); a.src = ''; }
        try {
          const audio = new Audio(url);
          audio.loop = true;
          audio.volume = Math.max(0, Math.min(1, quest?.battleMusicVolume ?? 0.5));
          audio.play().catch(() => {});
          musicAudioRef.current = audio;
          musicUrlRef.current = url;
        } catch (e) {}
      }
    } else if (!isActive && a) {
      a.pause();
    }
  }, [gameState, quest?.battleMusicUrl, quest?.battleMusicVolume]);

  // Para a música ao desmontar (saiu da missão). A música de VITÓRIA desvanece suave
  // (via timer, que continua rodando mesmo após o unmount) em vez de cortar de repente.
  useEffect(() => {
    return () => {
      if (musicAudioRef.current) { musicAudioRef.current.pause(); musicAudioRef.current = null; }
      const va = victoryAudioRef.current;
      if (va) {
        victoryAudioRef.current = null;
        const startVol = va.volume; const t0 = performance.now();
        const iv = window.setInterval(() => {
          const t = Math.min(1, (performance.now() - t0) / 900);
          va.volume = Math.max(0, startVol * (1 - t));
          if (t >= 1) { try { va.pause(); } catch { /* noop */ } window.clearInterval(iv); }
        }, 50);
      }
    };
  }, []);

  const playPlayerDamageSound = () => {
    const gender = (userData?.avatarConfig as any)?.gender;
    const url = gender === 'female' ? playerDamageSoundsRef.current.female : playerDamageSoundsRef.current.male;
    playSound(url, 0.8);
    // Flash vermelho no boneco do jogador ao levar dano (tint temporário).
    setPlayerHitFlash(true);
    setTimeout(() => setPlayerHitFlash(false), 350);
  };
  // Sons do monstro: se estiver TRANSFORMADO, usam o som próprio do animal
  const playMonsterAttackSound = () => {
    const tr = transformRef.current;
    if (tr) { playTransformSound(tr.animal, 'attack', quest?.monsterAttackSound, 0.8); return; }
    playSound(quest?.monsterAttackSound, 0.8);
  };
  const playMonsterDamageSound = () => {
    const tr = transformRef.current;
    if (tr) { playTransformSound(tr.animal, 'hurt', quest?.monsterDamageSound, 0.8); return; }
    playSound(quest?.monsterDamageSound, 0.8);
  };
  const playMonsterGruntSound = () => {
    const tr = transformRef.current;
    if (tr) { playTransformSound(tr.animal, 'grunt', quest?.monsterGruntSound, 0.8); return; }
    playSound(quest?.monsterGruntSound, 0.8);
  };
  const playVictorySound = () => playSound(battleSoundsRef.current.victory, 0.9);
  // Som de fatalidade conforme o tipo de animação de morte
  const playFatalitySound = (fatality: string) => {
    const map: Record<string, string> = {
      'death-explode': battleSoundsRef.current.fatalExplode,
      'death-slice': battleSoundsRef.current.fatalSlice,
      'death-evaporate': battleSoundsRef.current.fatalEvaporate,
      'death-fall': battleSoundsRef.current.fatalFall,
      'spider-flip': battleSoundsRef.current.fatalFall,
    };
    const url = map[fatality] || battleSoundsRef.current.punch;
    console.log('[fatality]', fatality, '->', map[fatality] || '(vazio, fallback soco)');
    playSound(url, 0.9);
  };
  const playDeathSound = () => {
    const gender = (userData?.avatarConfig as any)?.gender;
    playSound(gender === 'female' ? battleSoundsRef.current.deathFemale : battleSoundsRef.current.deathMale, 0.9);
  };
  const playFailSound = () => playSound(battleSoundsRef.current.fail, 0.9);

  // Sai da missão com a música parando gradualmente + transição de batalha antes de navegar
  const exitToCamp = () => {
    fadeOutMusic(900);
    fadeOutAllSounds(900);
    fadeOutVictory(900);
    setTransition('exit');
  };

  // Fade-out gradual da música antes do golpe final (vitória)
  const fadeOutMusic = (durationMs = 2200) => {
    musicStoppedRef.current = true;
    const audio = musicAudioRef.current;
    if (!audio) return;
    const startVol = audio.volume;
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / durationMs);
      audio.volume = Math.max(0, startVol * (1 - t));
      if (t < 1) requestAnimationFrame(step);
      else { audio.pause(); musicAudioRef.current = null; }
    };
    requestAnimationFrame(step);
  };

  // Desvanece a música de VITÓRIA (que toca livre na tela de recompensa) até ficar muda.
  const fadeOutVictory = (durationMs = 1500) => {
    const audio = victoryAudioRef.current;
    if (!audio) return;
    const startVol = audio.volume;
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / durationMs);
      audio.volume = Math.max(0, startVol * (1 - t));
      if (t < 1) requestAnimationFrame(step);
      else { try { audio.pause(); } catch { /* noop */ } victoryAudioRef.current = null; }
    };
    requestAnimationFrame(step);
  };

  const playPlayerAttackSound = (isCrit = false) => {
    const weapon = playerEquippedItems.find(i =>
      (i.itemCategory === 'attack' || (i.baseAttributeType === 'attack' && (i.baseAttributeValue || 0) > 0)) &&
      ((i as any).criticalSoundUrl || (i as any).battleSoundUrl)
    );
    if (isCrit && (weapon as any)?.criticalSoundUrl) {
      playSound((weapon as any).criticalSoundUrl, 0.85);
    } else {
      playSound((weapon as any)?.battleSoundUrl || battleSoundsRef.current.punch, 0.8);
    }
  };

  // Escudos e Defesa
  const totalDefense = totalEquippedStats.defense;

  // Verificar se o jogador tem arma de ataque equipada
  const hasAttackWeapon = playerEquippedItems.some(item => 
    item.itemCategory === 'attack' || 
    (item.baseAttributeType === 'attack' && (item.baseAttributeValue || 0) > 0) ||
    item.avatarPart === 'rightHand' || 
    item.avatarPart === 'leftHand' || 
    item.avatarPart === 'hand' || 
    item.avatarPart === 'two_handed'
  );

  const calculatePenalty = (basePenalty: number) => {
    if (basePenalty <= 0) return 0;
    const absorption = Math.min(100, totalDefense * 2.5);
    return Math.floor(basePenalty * (1 - absorption / 100));
  };

  // Animate hearts dying - simple delay then update
  const drainHeartsAnimated = (newHearts: number, onComplete?: () => void) => {
    const current = heartsRef.current;
    const heartsToLose = Math.max(0, current - newHearts);
    if (heartsToLose <= 0) {
      setCurrentHearts(newHearts);
      if (onComplete) onComplete();
      return;
    }

    // Small delay for dramatic effect, then update
    setTimeout(() => {
      // Re-lê o HP ATUAL no momento do tick: se o jogador curou nesse meio tempo
      // (poção/elixir), drena do valor ATUAL em vez de sobrescrever a cura com um
      // valor absoluto obsoleto (bug: HP voltava ao valor antigo).
      const now = heartsRef.current;
      const final = Math.max(0, now - heartsToLose);
      setCurrentHearts(final);
      if (onComplete) onComplete();
    }, heartsToLose * 150); // 150ms per heart for stagger effect
  };

  // Dano causado ao JOGADOR por efeitos de transformação (porco no momento da
// transformação e sangramento do rato). Não aplica escudo/penalidade de XP.
const dealTransformDamageToPlayer = (damage: number) => {
  if (fatalityActiveRef.current) return;
  const newHearts = Math.max(0, currentHearts - damage);
  if (newHearts <= 0.001) {
    triggerFatality(false, 0);
    return;
  }
  setMonsterAnim('attack');
  playMonsterAttackSound();
  setTimeout(() => { setPlayerAnim('hurt'); playPlayerDamageSound(); }, 500);
  setTimeout(() => { setPlayerAnim('idle'); setMonsterAnim('idle'); }, 1500);
  drainHeartsAnimated(newHearts, () => {
    if ((userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode) {
      updateUserHearts(newHearts);
    }
  });
  setStressFactors(prev => ({ ...prev, hpLost: Math.max(prev.hpLost, 1 - (newHearts / maxHearts)) }));
};

  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const [arenaWidth, setArenaWidth] = useState(() => typeof window !== 'undefined' ? window.innerWidth : 360);
  const [manualModeOverride, setManualModeOverride] = useState<ArenaModeKey | null>(null);
  // Tamanho real do stage 3D (letterbox) reportado pelo VoxelArena3D — usado para
  // calcular a escala de resolução dos offsets do Arena Debug no modo 3D.
  const [stage3DSize, setStage3DSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const arenaRef = useRef<HTMLDivElement>(null);
  // Alternativas que caem na altura dos bonecos → move para baixo da arena.
  const questionTitleRef = useRef<HTMLDivElement>(null);
  const questionOptionsRef = useRef<HTMLDivElement>(null);
  const playerSideRef = useRef<HTMLDivElement>(null);
  const monsterSideRef = useRef<HTMLDivElement>(null);
  const [answersBelow, setAnswersBelow] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gameStateRef = useRef(gameState);
  const timerPausedRef = useRef(false);
  const [timerPaused, setTimerPaused] = useState(false);

  // Modo de renderização da arena: '2d' (clássico com imagem) ou '3d' (Voxel Minecraft em tempo real)
  const [arenaRenderMode, setArenaRenderMode] = useState<'2d' | '3d'>(() => {
    const saved = localStorage.getItem('mm_arena_render_mode');
    if (saved === '3d' || saved === '2d') return saved;
    return '3d';
  });

  const toggleArenaRenderMode = () => {
    setArenaRenderMode(prev => {
      const next = prev === '2d' ? '3d' : '2d';
      localStorage.setItem('mm_arena_render_mode', next);
      // Mantém o painel de Debug no PERFIL correspondente ao que está sendo exibido
      // (3D/2D), preservando o device (desktop/mobile). Assim 2D e 3D ficam independentes.
      const dev = (manualModeOverride?.endsWith('mobile') ?? (windowWidth < 768)) ? 'mobile' : 'desktop';
      setManualModeOverride(`${next}_${dev}` as ArenaModeKey);
      return next;
    });
  };

  // Resolução detectada: < 768px = mobile, >= 768px = desktop
  const isNarrowScreen = windowWidth < 768;
  const autoDevice: 'desktop' | 'mobile' = isNarrowScreen ? 'mobile' : 'desktop';
  const autoModeKey: ArenaModeKey = `${arenaRenderMode}_${autoDevice}` as ArenaModeKey;
  const activeModeKey: ArenaModeKey = manualModeOverride || autoModeKey;
  const effectiveDevice: 'desktop' | 'mobile' = activeModeKey.endsWith('mobile') ? 'mobile' : 'desktop';

  // 4 Perfis completamente isolados na memória: nunca um sobrescreve o outro
  const [configsByMode, setConfigsByMode] = useState<Record<ArenaModeKey, ArenaDebugConfig>>(() => {
    const sharedStr = localStorage.getItem('arenaDebugSharedToggles');
    const shared = sharedStr ? JSON.parse(sharedStr) : {};

    const initConfig = (modeKey: ArenaModeKey): ArenaDebugConfig => {
      // 1. Tenta carregar chave específica
      const saved = localStorage.getItem(`arenaDebugConfig_${modeKey}`);
      if (saved) {
        try { return { ...DEFAULT_ARENA_DEBUG, ...JSON.parse(saved), ...shared }; } catch {}
      }
      // 2. Fallback legado
      const legacyDevice = modeKey.endsWith('mobile') ? 'mobile' : 'desktop';
      const legacySaved = localStorage.getItem(`arenaDebugConfig_${legacyDevice}`);
      if (legacySaved) {
        try { return { ...DEFAULT_ARENA_DEBUG, ...JSON.parse(legacySaved), ...shared }; } catch {}
      }
      return { ...DEFAULT_ARENA_DEBUG, ...shared };
    };

    return {
      '3d_desktop': initConfig('3d_desktop'),
      '3d_mobile': initConfig('3d_mobile'),
      '2d_desktop': initConfig('2d_desktop'),
      '2d_mobile': initConfig('2d_mobile'),
    };
  });

  const arenaDebug = configsByMode[activeModeKey];

  // Escala de resolução: torna os offsets em px do Arena Debug proporcionais ao tamanho
  // da arena, para que UMA configuração valha em qualquer resolução do mesmo modo.
  // No 3D usamos a largura real do stage (letterbox); no 2D usamos a largura da arena.
  const arenaScale = useMemo(() => {
    const baseW = arenaRenderMode === '3d' ? (stage3DSize.w || arenaWidth) : arenaWidth;
    return computeArenaScale(baseW, effectiveDevice);
  }, [arenaRenderMode, stage3DSize.w, arenaWidth, effectiveDevice]);

  // Config ESCALADA usada APENAS no render. O `arenaDebug` (bruto) continua sendo o que
  // o painel de Debug edita e o que é salvo no localStorage.
  const arena = useMemo(() => scaleArenaDebug(arenaDebug, arenaScale), [arenaDebug, arenaScale]);

  // DEBUG TEMPORÁRIO (Fase B) — remover antes do push final
  const hasUserModifiedDebugRef = useRef(false);

  const handleArenaDebugChange = (newConfig: ArenaDebugConfig) => {
    hasUserModifiedDebugRef.current = true;
    setConfigsByMode(prev => {
      const updated = { ...prev, [activeModeKey]: newConfig };
      try {
        localStorage.setItem(`arenaDebugConfig_${activeModeKey}`, JSON.stringify(newConfig));
        localStorage.setItem(`arenaDebugDirty_${activeModeKey}`, '1');
      } catch (e) {
        console.warn('Erro ao salvar no localStorage:', e);
      }
      return updated;
    });

    const SHARED_DEBUG_TOGGLES: (keyof ArenaDebugConfig)[] = [
      'showBoxes', 'showCoinArea', 'showPlayerCoinArea', 'showBubbleOrigins', 
      'playerBubbleAlwaysOn', 'monsterBubbleAlwaysOn', 
      'noInstantKill', 'adminImmortal', 'monsterImmortal', 'forceCoinLoss',
      'showProjRange', 'showDeathArea'
    ];
    const sharedToggles: Partial<ArenaDebugConfig> = {};
    SHARED_DEBUG_TOGGLES.forEach(k => {
      (sharedToggles as any)[k] = newConfig[k];
    });
    try {
      localStorage.setItem('arenaDebugSharedToggles', JSON.stringify(sharedToggles));
    } catch (e) {}
  };

  const handleSelectMode = (mode: ArenaModeKey | 'auto') => {
    if (mode === 'auto') {
      setManualModeOverride(null);
    } else {
      setManualModeOverride(mode);
      const targetRender = mode.startsWith('3d') ? '3d' : '2d';
      if (targetRender !== arenaRenderMode) {
        setArenaRenderMode(targetRender);
        localStorage.setItem('mm_arena_render_mode', targetRender);
      }
    }
  };

  // Ao REDIMENSIONAR a tela, se o device detectado mudar (desktop <-> mobile),
  // cancela o override manual para o painel voltar a seguir a tela — evitando
  // salvar as configurações de um modo no outro por engano.
  const prevAutoDeviceRef = useRef<'desktop' | 'mobile' | null>(null);
  useEffect(() => {
    if (prevAutoDeviceRef.current === null) {
      prevAutoDeviceRef.current = autoDevice;
      return;
    }
    if (prevAutoDeviceRef.current !== autoDevice) {
      prevAutoDeviceRef.current = autoDevice;
      setManualModeOverride(null);
    }
  }, [autoDevice]);

  const [showDebugPanel, setShowDebugPanel] = useState(false);

  const [battleQuotes, setBattleQuotes] = useState<PlayerBattleQuotes>(DEFAULT_PLAYER_BATTLE_QUOTES);

  useEffect(() => {
    fetchPlayerBattleQuotes(tenantId).then(data => {
      if (data) setBattleQuotes(data);
    });
  }, [tenantId]);

  // Listener para acompanhar o redimensionamento da janela do navegador
  useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Carrega os 4 modos do Supabase ao montar, sem que nenhum sobrescreva os demais ou o trabalho ativo do usuário
  useEffect(() => {
    let isMounted = true;
    const loadAllConfigs = async () => {
      try {
        const sharedStr = localStorage.getItem('arenaDebugSharedToggles');
        const shared = sharedStr ? JSON.parse(sharedStr) : {};

        const [res3dDesk, res3dMob, res2dDesk, res2dMob, resLegacyDesk, resLegacyMob] = await Promise.all([
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_3d_desktop').single(),
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_3d_mobile').single(),
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_2d_desktop').single(),
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_2d_mobile').single(),
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_desktop').single(),
          supabase.from('system_collections').select('data').eq('collection_name', 'arena_debug').eq('doc_id', 'arena_mobile').single(),
        ]);

        if (!isMounted) return;

        const parseDoc = (res: any, fallbackRes: any) => {
          const raw = res.data?.data || fallbackRes.data?.data;
          if (!raw) return null;
          return Object.fromEntries(
            Object.entries(raw as Record<string, any>).filter(([_, v]) => v !== undefined && v !== null)
          );
        };

        const data3dDesk = parseDoc(res3dDesk, resLegacyDesk);
        const data3dMob = parseDoc(res3dMob, resLegacyMob);
        const data2dDesk = parseDoc(res2dDesk, null);
        const data2dMob = parseDoc(res2dMob, null);

        setConfigsByMode(prev => {
          const next = { ...prev };
          const shouldUpdate = (k: ArenaModeKey) => {
            if (hasUserModifiedDebugRef.current && k === activeModeKey) return false;
            // Nunca sobrescreve um modo com ajustes locais ainda não salvos.
            try { if (localStorage.getItem(`arenaDebugDirty_${k}`)) return false; } catch {}
            return true;
          };
          if (data3dDesk && shouldUpdate('3d_desktop')) {
            next['3d_desktop'] = { ...DEFAULT_ARENA_DEBUG, ...data3dDesk, ...shared };
            try { localStorage.setItem('arenaDebugConfig_3d_desktop', JSON.stringify(next['3d_desktop'])); } catch {}
          }
          if (data3dMob && shouldUpdate('3d_mobile')) {
            next['3d_mobile'] = { ...DEFAULT_ARENA_DEBUG, ...data3dMob, ...shared };
            try { localStorage.setItem('arenaDebugConfig_3d_mobile', JSON.stringify(next['3d_mobile'])); } catch {}
          }
          if (data2dDesk && shouldUpdate('2d_desktop')) {
            next['2d_desktop'] = { ...DEFAULT_ARENA_DEBUG, ...data2dDesk, ...shared };
            try { localStorage.setItem('arenaDebugConfig_2d_desktop', JSON.stringify(next['2d_desktop'])); } catch {}
          }
          if (data2dMob && shouldUpdate('2d_mobile')) {
            next['2d_mobile'] = { ...DEFAULT_ARENA_DEBUG, ...data2dMob, ...shared };
            try { localStorage.setItem('arenaDebugConfig_2d_mobile', JSON.stringify(next['2d_mobile'])); } catch {}
          }
          return next;
        });
      } catch (err) {
        console.error('Erro ao carregar configurações de arena debug:', err);
      }
    };

    loadAllConfigs();
    return () => { isMounted = false; };
  }, []);

  const handleSaveArenaDebug = async () => {
    const currentConfig = configsByMode[activeModeKey];
    const dataToSave = { ...currentConfig };
    const SHARED_DEBUG_TOGGLES: (keyof ArenaDebugConfig)[] = [
      'showBoxes', 'showCoinArea', 'showPlayerCoinArea', 'showBubbleOrigins', 
      'playerBubbleAlwaysOn', 'monsterBubbleAlwaysOn', 
      'noInstantKill', 'adminImmortal', 'monsterImmortal', 'forceCoinLoss',
      'showProjRange', 'showDeathArea'
    ];
    SHARED_DEBUG_TOGGLES.forEach(k => {
      delete dataToSave[k];
    });
    // biome3D é apenas pré-visualização local (o bioma real vem das Configurações da Missão)
    delete (dataToSave as any).biome3D;

    const docId = `arena_${activeModeKey}`;
    const payload: any = {
      collection_name: 'arena_debug',
      doc_id: docId,
      data: dataToSave,
    };
    
    // Salva na chave específica dos 4 modos
    const { data: existing } = await supabase.from('system_collections').select('id').eq('collection_name', 'arena_debug').eq('doc_id', docId).limit(1);
    let error;
    if (existing && existing.length > 0) {
      const res = await supabase.from('system_collections').update({ data: dataToSave }).eq('collection_name', 'arena_debug').eq('doc_id', docId);
      error = res.error;
    } else {
      const res = await supabase.from('system_collections').insert(payload);
      error = res.error;
    }

    // Grava também na chave legada (arena_mobile / arena_desktop) se for 3D para manter compatibilidade
    if (activeModeKey.startsWith('3d')) {
      const legacyDoc = activeModeKey.endsWith('mobile') ? 'arena_mobile' : 'arena_desktop';
      supabase.from('system_collections').select('id').eq('collection_name', 'arena_debug').eq('doc_id', legacyDoc).limit(1).then(({ data: legExist }) => {
        if (legExist && legExist.length > 0) {
          supabase.from('system_collections').update({ data: dataToSave }).eq('collection_name', 'arena_debug').eq('doc_id', legacyDoc);
        } else {
          supabase.from('system_collections').insert({ collection_name: 'arena_debug', doc_id: legacyDoc, data: dataToSave });
        }
      });
    }

    if (error) {
      console.error('Erro ao salvar arena debug:', error);
      alert('Erro ao salvar: ' + error.message);
    } else {
      try {
        localStorage.setItem(`arenaDebugConfig_${activeModeKey}`, JSON.stringify(currentConfig));
        localStorage.removeItem(`arenaDebugDirty_${activeModeKey}`);
      } catch (e) {}
      const modeLabels: Record<ArenaModeKey, string> = {
        '3d_desktop': '🧱 3D Desktop',
        '3d_mobile': '🧱 3D Mobile',
        '2d_desktop': '🖼️ 2D Desktop',
        '2d_mobile': '🖼️ 2D Mobile',
      };
      alert(`Configurações da arena (${modeLabels[activeModeKey]}) salvas globalmente para todos os tenants!`);
    }
  };

  const testPlayerQuotes = ['Vamos lá!', 'Ataque!', 'Cuidado!', 'Não vai me pegar!', 'Hora de lutar!'];
  const testMonsterQuotes = ['Grrr!', 'Você não vai escapar!', 'Sinta meu poder!', 'Rugido!', 'Prepare-se!'];

  const handleTestPlayerBubble = () => {
    setPlayerBubble(testPlayerQuotes[Math.floor(Math.random() * testPlayerQuotes.length)]);
    setTimeout(() => setPlayerBubble(''), 15000);
  };

  const handleTestMonsterBubble = () => {
    setMonsterBubble(testMonsterQuotes[Math.floor(Math.random() * testMonsterQuotes.length)]);
    setTimeout(() => setMonsterBubble(''), 15000);
  };

  // Lê a distância REAL (px) para o projétil voar até o alvo. Em 3D, o valor vem da
  // projeção da câmera (--shadow-attack-dist). Evitamos depender de var() aninhado em
  // calc() dentro de keyframes (o Chromium não resolve de forma confiável) e passamos
  // um número concreto em px.
  const getProjectileDistPx = (): number => {
    if (arena.projTargetDist && arena.projTargetDist > 0) return arena.projTargetDist;
    if (arenaRenderMode === '3d') {
      const el = arenaRef.current;
      if (el) {
        const raw = getComputedStyle(el).getPropertyValue('--shadow-attack-dist').trim();
        const n = parseFloat(raw);
        if (isFinite(n) && n > 0) return Math.round(n);
      }
      return 200;
    }
    const combatDist2D = Math.max(70, Math.min(130, (arenaWidth || 360) * 0.25)) + (arena.arenaGap || 0);
    return Math.max(50, Math.round(combatDist2D * 2) + (arena.projStartX ?? 0));
  };

  const triggerTestProjectile = () => {
    setMonsterBodyThrow(true);
    setMonsterProjectile({
      id: Date.now(),
      type: 'rock',
      effect: 'none',
      distPx: getProjectileDistPx(),
    });
    playMonsterAttackSound();
    setTimeout(() => {
      setPlayerAnim('hurt');
      triggerShatterDebris();
      setTimeout(() => {
        setPlayerAnim('idle');
        setMonsterBodyThrow(false);
      }, 1000);
    }, 1850);
  };

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    if (arenaRef.current) {
      setArenaWidth(arenaRef.current.offsetWidth);
    }
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
      if (arenaRef.current) setArenaWidth(arenaRef.current.offsetWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [gameState]);



  useEffect(() => {
    if (battleMessage || playerBubble || monsterBubble) {
      const t = setTimeout(() => {
        if (!battleMessage.includes('FATALITY')) setBattleMessage('');
        setPlayerBubble('');
        setMonsterBubble('');
      }, 2500);
      return () => clearTimeout(t);
    }
  }, [battleMessage, playerBubble, monsterBubble]);

  // Proteção contra F5/atualização durante a missão
  useEffect(() => {
    if (gameState !== 'playing') return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // Ao desmontar durante o jogo, registra a falha
      if (gameStateRef.current === 'playing' && questId && userData) {
        const isStudent = userData.role === 'student' || !!userData.studentViewActive;
        if (isStudent) {
          supabase.from('quest_attempts').insert({
            quest_id: questId,
            student_id: userData.uid,
            status: 'failed',
            data: { answers: studentAnswers.current, isStudyMode: isStudyMode, earned_xp: 0, questTitle: quest?.title || questId }
          });
          supabase.from('users').update({ stunned_until: Date.now() + 10 * 60 * 1000 }).eq('id', userData.uid);
        }
      }
    };
  }, [gameState, questId, userData]);

  useEffect(() => {
    // Não re-executar se já estamos jogando ou em resultado ou se a quest já foi carregada
    if (gameState !== 'loading') return;
    if (quest && quest.id === questId) return;

    const fetchQuest = async () => {
      try {
        if (!questId || !userData) return;
        
        const { data: snap } = await supabase.from('quests').select('*').eq('id', questId).single();
        if (!snap) {
          setErrorMessage('Missão não encontrada.');
          setGameState('result');
          return;
        }
        
        const qData = {
          ...snap,
          id: snap.id,
          coverImageUrl: snap.cover_image_url || snap.coverImageUrl,
          baseXp: snap.base_xp || snap.baseXp,
          allowRetries: snap.allow_retries !== undefined ? snap.allow_retries : snap.allowRetries,
          targetClasses: snap.target_classes || snap.targetClasses || [],
          chestConfig: snap.chestconfig || snap.chestConfig || null,
          combatCoinDrop: snap.combatcoindrop || snap.combatCoinDrop || null,
          monsterAvatarConfig: (() => { try { const v = snap.monster_avatar_config || snap.monsterAvatarConfig || null; return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } })(),
          monsterModelUrl: snap.monster_model_url || snap.monsterModelUrl || null,
          monsterQuotes: snap.monster_quotes || snap.monsterQuotes || null,
          monsterDefeatQuotes: snap.monster_defeat_quotes || snap.monsterDefeatQuotes || null,
          liveChest1stPlace: snap.live_chest_1st_place || snap.liveChest1stPlace || null,
          liveChest2ndPlace: snap.live_chest_2nd_place || snap.liveChest2ndPlace || null,
          liveChest3rdPlace: snap.live_chest_3rd_place || snap.liveChest3rdPlace || null,
          monsterDrops: snap.monster_drops || snap.monsterDrops || null,
          battleBgUrl: snap.battleBgUrl || snap.battle_bg_url || null,
          arena3D: (snap.arena3D ?? snap.arena_3d ?? (typeof (snap.battleBgUrl || snap.battle_bg_url) === 'string' && (snap.battleBgUrl || snap.battle_bg_url || '').startsWith('voxel:'))) || false,
          battleBiome: snap.battleBiome || snap.battle_biome || (((snap.battleBgUrl || snap.battle_bg_url || '').startsWith('voxel:')) ? (snap.battleBgUrl || snap.battle_bg_url).replace('voxel:', '') : 'plains'),
          podiumBgUrl: snap.podium_bg_url || snap.podiumBgUrl || null,
          battleMusicUrl: snap.battle_music_url || snap.battleMusicUrl || '',
          battleMusicVolume: snap.battle_music_volume ?? 0.5,
          mapConfig: snap.map_config || snap.mapConfig || null,
          monsterGender: snap.monster_gender || snap.monsterGender || '',
          monsterAttackSound: snap.monster_attack_sound || snap.monsterAttackSound || '',
          monsterGruntSound: snap.monster_grunt_sound || snap.monsterGruntSound || '',
          monsterDamageSound: snap.monster_damage_sound || snap.monsterDamageSound || ''
        } as QuestDef;

        const gm = resolveMissionGameMode(qData);
        if (gm === 'arcade') {
          navigate(`/arcade?questId=${questId}`, { replace: true });
          return;
        }
        if (gm === 'chess' || gm === 'rubik' || gm === 'board') {
          navigate(`/game/${gm}?questId=${questId}`, { replace: true });
          return;
        }

        // Se o monstro possui presetSkinId ou config direto em preset_skins, carrega sons/falas/drops dele
        try {
          const mCfg: any = qData.monsterAvatarConfig;
          const presetId = mCfg?.presetSkinId;
          if (presetId) {
            const { data: pSkin } = await supabase.from('preset_skins').select('config').eq('id', presetId).maybeSingle();
            if (pSkin?.config) {
              const parsed = typeof pSkin.config === 'string' ? JSON.parse(pSkin.config) : pSkin.config;
              if (parsed.gender) qData.monsterGender = parsed.gender;
              if (parsed.attackSound) qData.monsterAttackSound = parsed.attackSound;
              if (parsed.gruntSound) qData.monsterGruntSound = parsed.gruntSound;
              if (parsed.damageSound) qData.monsterDamageSound = parsed.damageSound;
              if (parsed.quotes) {
                qData.monsterQuotes = {
                  hp100_80: parsed.quotes.hp100_80 || '',
                  hp79_50: parsed.quotes.hp79_50 || '',
                  hp49_25: parsed.quotes.hp49_25 || '',
                  hp24_0: parsed.quotes.hp24_0 || '',
                };
                if (parsed.quotes.defeat) qData.monsterDefeatQuotes = parsed.quotes.defeat;
              }
              if (Array.isArray(parsed.drops) && parsed.drops.length > 0) {
                qData.monsterDrops = parsed.drops;
              }
            }
          } else if (mCfg) {
            if (mCfg.gender) qData.monsterGender = mCfg.gender;
            if (mCfg.attackSound) qData.monsterAttackSound = mCfg.attackSound;
            if (mCfg.gruntSound) qData.monsterGruntSound = mCfg.gruntSound;
            if (mCfg.damageSound) qData.monsterDamageSound = mCfg.damageSound;
            if (mCfg.quotes) {
              qData.monsterQuotes = {
                hp100_80: mCfg.quotes.hp100_80 || '',
                hp79_50: mCfg.quotes.hp79_50 || '',
                hp49_25: mCfg.quotes.hp49_25 || '',
                hp24_0: mCfg.quotes.hp24_0 || '',
              };
              if (mCfg.quotes.defeat) qData.monsterDefeatQuotes = mCfg.quotes.defeat;
            }
            if (Array.isArray(mCfg.drops) && mCfg.drops.length > 0) {
              qData.monsterDrops = mCfg.drops;
            }
          }
        } catch (e) {
          console.warn('Erro ao resolver atributos estendidos do monstro:', e);
        }

        // Pré-carrega itens de store_items para os drops do monstro (drop imediato na arena)
        if (Array.isArray(qData.monsterDrops) && qData.monsterDrops.length > 0) {
          const dropIds = qData.monsterDrops.map((d: any) => d.itemId).filter(Boolean);
          if (dropIds.length > 0) {
            supabase.from('store_items').select('*').in('id', dropIds).then(({ data: sSnap }) => {
              if (sSnap) {
                sSnap.forEach(d => {
                  monsterStoreItemsMapRef.current.set(d.id, { id: d.id, ...d.data, ...d });
                });
              }
            });
          }
        }
        
        // Isolamento por escola: impedir que aluno de outra escola acesse a missão
        if (userData.role !== 'admin' && tenantId) {
          const questTenant = (qData as any).tenant_id;
          if (questTenant && questTenant !== tenantId) {
            setErrorMessage('Esta missão pertence a outra escola.');
            setGameState('result');
            return;
          }
        }

        if (!qData.active && userData.role !== 'admin') {
          setErrorMessage('Esta missão não está ativa no momento.');
          setGameState('result');
          return;
        }

        // Check if already completed
        const { data: attemptSnap } = await supabase.from('quest_attempts').select('status').eq('quest_id', questId).eq('student_id', userData.uid);
        
        let alreadyCompleted = false;
        let alreadyFailedHardcore = false;

        if (attemptSnap) {
          attemptSnap.forEach((doc: any) => {
            if (doc.status === 'completed') alreadyCompleted = true;
            if (doc.status === 'failed' && !qData.allowRetries) alreadyFailedHardcore = true;
          });
        }
        alreadyCompletedRef.current = alreadyCompleted;
        combatCoinConfigRef.current = normalizeCombatCoinDrop(qData.combatCoinDrop);

        if (alreadyCompleted && userData.role !== 'admin' && !isSuperAdmin && !isStudyMode) {
          setErrorMessage('Você já completou esta missão com sucesso!');
          setGameState('result');
          return;
        }

        if (alreadyFailedHardcore && userData.role !== 'admin' && !isSuperAdmin) {
          setErrorMessage('Você falhou nesta missão e ela não permite novas tentativas (Hardcore).');
          setGameState('result');
          return;
        }

        // Economy Config (por escola)
        const econ = await fetchEconomySettings(tenantId);
        setEconomySettings(econ);

        // Apply shuffling if configured
        let processedQuestions = [...(qData.questions || [])];
        
        if (qData.shuffleQuestions) {
          processedQuestions.sort(() => Math.random() - 0.5);
        }

        // Apply random selection if configured (select N random questions)
        if (qData.randomQuestionSelection && qData.randomQuestionCount && qData.randomQuestionCount < processedQuestions.length) {
          // Shuffle first, then take the first N questions
          const shuffled = [...processedQuestions].sort(() => Math.random() - 0.5);
          processedQuestions = shuffled.slice(0, qData.randomQuestionCount);
        }

        if (qData.shuffleAnswers) {
          processedQuestions = processedQuestions.map(q => {
            const optionsWithCorrectness = (q.options || []).map((opt, idx) => ({
              ...opt,
              isOriginalCorrect: idx === q.correctIndex
            }));
            
            optionsWithCorrectness.sort(() => Math.random() - 0.5);
            
            const newCorrectIndex = optionsWithCorrectness.findIndex(o => o.isOriginalCorrect);
            
            return {
              ...q,
              options: optionsWithCorrectness.map(({ isOriginalCorrect, ...rest }) => rest),
              correctIndex: newCorrectIndex
            };
          });
        }
        
        qData.questions = processedQuestions;

        setQuest(qData);
        if ((qData as any).arena3D) {
          setArenaRenderMode('3d');
        }
        setCurrentXp(qData.baseXp);
        setGameState('intro');

        // Load selected chest model & active coin for this quest
        if (qData.chestConfig?.chestModelId) {
          const chestModel = await fetchModel3DById(qData.chestConfig.chestModelId, tenantId);
          setSelectedChestModel(chestModel);
        } else {
          // Sem baú específico → usa o baú padrão cadastrado em Moldes 3D > Baús
          const activeChest = await fetchActiveChest(tenantId);
          setSelectedChestModel(activeChest);
        }
        const coinModel = await fetchActiveCoin(tenantId);
        setActiveCoinModel(coinModel);

        // Fetch Powerups & Equipped Items
        if (userData?.uid) {
          const { data: _pSnap } = await supabase.from('user_items').select('*').eq('student_id', userData.uid);
          // Itens BLOQUEADOS (mochila cheia) não entram na missão — como se não existissem.
          const pSnap = filterAvailableRows(_pSnap || [], userData, userData.inventoryPreferences?.slotMap || {});
          const pLoaded: UserItem[] = [];
          const eLoaded: EquippedItem[] = [];
          
          if (pSnap) {
            // Collect all unique item_ids from user_items to fetch fallback data from store_items
            const allItemIds = new Set<string>();
            pSnap.forEach((d: any) => {
              if (d.item_id) allItemIds.add(d.item_id);
              if (d.data?.itemId) allItemIds.add(d.data.itemId);
            });

            const storeMap = new Map<string, any>();
            if (allItemIds.size > 0) {
              const { data: storeSnap } = await supabase.from('store_items').select('id, data').in('id', Array.from(allItemIds));
              if (storeSnap) {
                storeSnap.forEach((s: any) => {
                  if (s.data) storeMap.set(s.id, s.data);
                });
              }
            }

            const BATTLE_EFFECTS = new Set([
              'heal_1_hp',
              'restore_hp',
              'remove_wrong',
              'add_time',
              'extra_life',
              'cure_bleed',
              'cure_poison',
              'cure_freeze',
              'cure_burn',
              'cure_electric'
            ]);

            pSnap.forEach((d: any) => {
              const data = d.data || {};
              const sData = storeMap.get(d.item_id) || storeMap.get(data.itemId) || {};
              const resolvedEffect = (data.gameEffect && data.gameEffect !== 'none') ? data.gameEffect : (sData.gameEffect || 'none');
              const isBattleEffect = BATTLE_EFFECTS.has(resolvedEffect);
              const isUsable = data.usableInQuest === true || sData.usableInQuest === true || isBattleEffect;
              const itemType = data.itemType || data.type || sData.itemType || sData.type || '';
              const isConsumable = itemType === 'consumable' || isBattleEffect || !itemType;

              // Battle consumable detection (includes potions, elixirs, bandages, charms, etc.)
              if (isConsumable && isUsable && isBattleEffect) {
                pLoaded.push({
                  ...data,
                  id: d.id,
                  itemId: data.itemId || d.item_id || d.id,
                  itemTitle: data.itemTitle || data.title || sData.title || 'Item',
                  itemImageUrl: data.itemImageUrl || data.imageUrl || sData.imageUrl || '',
                  gameEffect: resolvedEffect,
                  usableInQuest: true,
                  quantity: Number(data.quantity) || 1,
                  equipped: d.equipped,
                  consumableAnimPreset: data.consumableAnimPreset || sData.consumableAnimPreset,
                  consumableEffectColor: data.consumableEffectColor || sData.consumableEffectColor,
                  useSoundUrl: data.useSoundUrl || sData.useSoundUrl
                });
              }

              if (d.equipped) {
                let parsedAdds: any[] = [];
                if (data.adds) {
                  try { parsedAdds = typeof data.adds === 'string' ? JSON.parse(data.adds) : data.adds; } catch(e){}
                }
                parsedAdds = orderEffectFirst(parsedAdds);
                const eqItem: EquippedItem = { 
                  docId: d.id,
                  itemId: d.item_id,
                  imageUrl: data.itemImageUrl || data.imageUrl || sData.imageUrl || '', 
                  avatarPart: data.avatarPart as any,
                  itemTitle: data.itemTitle || sData.title,
                  itemCategory: data.itemCategory || sData.itemCategory,
                  baseAttributeType: data.baseAttributeType || sData.baseAttributeType,
                  baseAttributeValue: data.baseAttributeValue || sData.baseAttributeValue,
                  forgeLevel: data.forgeLevel || 0,
                  forgeConfig: data.forgeConfig || sData.forgeConfig || null,
                  adds: parsedAdds,
                  gameModelUrl: data.gameModelUrl || sData.gameModelUrl,
                  modelTextureUrl: data.modelTextureUrl || sData.modelTextureUrl,
                  minecraftHeadValue: data.minecraftHeadValue || sData.minecraftHeadValue,
                  modelTransforms: data.modelTransforms || sData.modelTransforms || null,
                  backColor: data.backColor || sData.backColor || '',
                  rarity: data.rarity || sData.rarity,
                  customAnimation: data.customAnimation || sData.customAnimation, itemAnimations: data.itemAnimations || sData.itemAnimations,
                  battleSoundUrl: data.battleSoundUrl || sData.battleSoundUrl,
                  criticalSoundUrl: data.criticalSoundUrl || sData.criticalSoundUrl || '',
                  damageEffect: data.damageEffect || sData.damageEffect || 'none',
                };
                eLoaded.push(eqItem);
              }
            });

            const groupedMap = new Map<string, UserItem>();
            pLoaded.forEach(item => {
              const key = `${item.itemId || item.id}`;
              const qty = Number(item.quantity) || 1;
              if (groupedMap.has(key)) {
                const existing = groupedMap.get(key)!;
                existing.count = (existing.count || 0) + qty;
                existing.docIds = [...(existing.docIds || [existing.id]), item.id];
              } else {
                groupedMap.set(key, { ...item, count: qty, docIds: [item.id] });
              }
            });
            
            setPowerups(Array.from(groupedMap.values()));
            setPlayerEquippedItems(eLoaded);
          }
        }
      } catch (err: any) {
        console.error("Error fetching quest:", err);
        setErrorMessage("Erro ao carregar a missão: " + err.message);
        setGameState('result');
      }
    };

    fetchQuest();
  }, [questId, userData?.uid]);

  // Timer Logic
  useEffect(() => {
    if (gameState === 'playing' && quest && !feedback) {
      const q = quest.questions[currentQIndex];
      setTimeLeft(effectiveTimeLimit(q.timeLimit, transformState));

      // Coelho: cronômetro 30% mais rápido + 5% a cada golpe recebido (persiste após a transformação)
      const rabbitBase = transformState?.animal === 'coelho' ? 1.3 : 1;
      const speedMul = rabbitBase + 0.05 * coelhoHitsRef.current;
      const tickMs = 1000 / speedMul;

      timerRef.current = setInterval(() => {
        setTimeLeft(prev => {
          if (timerPausedRef.current) return prev;
          if (prev <= 1) {
            clearInterval(timerRef.current!);
            handleTimeOut();
            return 0;
          }
          return prev - 1;
        });
      }, tickMs);
    }
    
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameState, currentQIndex, feedback, quest, transformState, coelhoHits]);

  const handleTimeOut = () => {
    handleAnswer(-1); // -1 means timeout/wrong
  };

  const getMonsterSpecialChance = () => {
    if (!quest) return 0;
    const itemsConfigured = quest.chestConfig?.itemIds?.filter(id => id.trim() !== '').length || 0;
    
    if (itemsConfigured === 0) {
      return 2.5;
    }
    
    const dropChance = quest.chestConfig?.dropChance ?? 100;
    return dropChance / itemsConfigured;
  };

  const updateUserHearts = async (newHearts: number) => {
    if (!userData?.uid) return;
    const maxHearts = calculatedMaxHearts;
    const updates: any = { hp: newHearts };
    const currentHp = userData.hp !== undefined ? userData.hp : maxHearts;
    if (currentHp >= maxHearts && newHearts < maxHearts) {
      updates.hp_recovery_start_timestamp = Date.now();
    } else if (newHearts >= maxHearts) {
      updates.hp_recovery_start_timestamp = null;
    }
    
    userData.hp = newHearts;
    if (updates.hp_recovery_start_timestamp !== undefined) {
      userData.hpRecoveryStartTimestamp = updates.hp_recovery_start_timestamp;
    }
    
    updateUserDataLocally({ 
      hp: newHearts, 
      hpRecoveryStartTimestamp: updates.hp_recovery_start_timestamp !== undefined 
        ? updates.hp_recovery_start_timestamp 
        : userData.hpRecoveryStartTimestamp 
    });

    await supabase.from('users').update(updates).eq('id', userData.uid);
  };

  // Helper para verificar se a missão tem cenário 3D ativado
  const isMapScenarioActive = (mc: any): boolean => {
    if (!mc) return false;
    let parsed = mc;
    if (typeof mc === 'string') {
      try {
        parsed = JSON.parse(mc);
      } catch {
        return false;
      }
    }
    if (!parsed || typeof parsed !== 'object') return false;
    if (parsed.mode === 'procedural') return true;
    if (parsed.mode === 'scenario') {
      return Boolean(parsed.scenarioId && typeof parsed.scenarioId === 'string' && parsed.scenarioId.trim() !== '');
    }
    return false;
  };

  // Inicia a missão: se tiver CENÁRIO configurado, vai para o MAPA primeiro; senão, batalha normal.
  const beginQuest = async () => {
    const rawMc = (quest as any)?.mapConfig;
    if (isMapScenarioActive(rawMc)) {
      const mc = typeof rawMc === 'string' ? JSON.parse(rawMc) : rawMc;
      let config: any = {};
      let theme = 'plains';
      if (mc.mode === 'scenario' && mc.scenarioId) {
        try {
          const { data } = await supabase.from('scenarios').select('config, theme').eq('id', mc.scenarioId).maybeSingle();
          if (data) { config = data.config || {}; theme = data.theme || 'plains'; }
        } catch { /* usa padrão */ }
      } else if (mc.mode === 'procedural') {
        config = {
          monsterConfig: {
            monsters: Array.isArray(mc.monsters) ? mc.monsters : [],
            bossMonsterId: mc.bossId || undefined
          },
          cols: 44,
          rows: 16,
          randomizeSize: false,
          wallDensity: 0.28,
          genDoors: 2,
          genRocks: 14,
          genChests: 4,
          genAnimals: 4,
        };
      }
      setMapSetup({ config, theme });
      setGameState('map');
      return;
    }
    // Sem mapa 3D ativo: executa diretamente a batalha normal!
    setMapSetup(null);
    await startGame();
  };
  // O boss do MAPA foi encontrado (tocou + rugiu): transição FF e depois a batalha da missão.
  // Leva o HP restante do cenário para a batalha não começar cheia se perdeu vida.
  const handleMapBossFound = (remainingHp: number) => {
    mapEndHpRef.current = Math.max(0, remainingHp);
    pendingBattleFromMapRef.current = true;
    setMapSetup(null);
    setTransition('enter');
  };

  const startGame = async () => {
    // STAFF (admin/teacher/coordinator): sempre inicia com o HP máximo da patente
    const isStaffUser = userData?.role === 'admin' || userData?.role === 'teacher' || userData?.role === 'coordinator';
    // Se veio do CENÁRIO, a batalha começa com o HP que sobrou no mapa (não cheio).
    const mapHp = mapEndHpRef.current;
    const initialHearts = mapHp != null
      ? Math.max(1, Math.min(calculatedMaxHearts, mapHp))
      : (isStaffUser
        ? calculatedMaxHearts
        : Math.min(userData?.hp ?? calculatedMaxHearts, calculatedMaxHearts));
    mapEndHpRef.current = null;
    // Reset dos efeitos de itens mágicos
    fatalityActiveRef.current = false;
    setTransformState(null);
    setHealAuraTurns(0);
    healActivationsRef.current = 0;
    setPlayerBleeds([]);
    setPlayerPoisonTurns(0);
    setPlayerBurnTurns(0);
    setPlayerElectricTurns(0);
    setPlayerFrozenAt(0);
    setPlayerStatusUntil({});
    setPlayerStatusTotal({});
    setMonsterProjectile(null);
    setMonsterSpecialActive(false);
    setMonsterSpecialAnim('');
    setStressFactors({ lowTimeAnswers: 0, wrongAnswers: 0, hpLost: 0 });

    setCurrentHearts(initialHearts);
    if ((userData?.role === 'student' || userData?.studentViewActive) && initialHearts < 1 && !isStudyMode) {
      showToast("Você precisa de pelo menos 1 coração (vida) para iniciar!", "warning");
      setGameState('result');
      return;
    }
    
    const chance = getMonsterSpecialChance();
    const isSurpriseAttack = (userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode && (Math.random() * 100 < chance);

    if (isSurpriseAttack) {
      let newHearts = Math.max(0, initialHearts - 1);
      // Debug: evitar 1-hit kill
      if (((userData?.role === 'admin' || isSuperAdmin) && arena.noInstantKill) && newHearts === 0) newHearts = 1;
      // Debug: admin imortal
      if (arena.adminImmortal && (userData?.role === 'admin' || isSuperAdmin)) newHearts = initialHearts;
      drainHeartsAnimated(newHearts);
      setGameState('playing');
      setTransition('enter');
      setCurrentQIndex(0);
      setMonsterHearts(quest?.questions.length || 0);
      setMonsterHeartFrac(1);
      setEliminatedOptions([]);
      setHasShield(false);
      setEffectLevel(0);
      setMonsterStatusTurns(0);
      setMonsterStatusUntil(0);
      setMonsterStatusTotal(0);
      setMonsterStatusType('');
      setFrozen(false);
      setMonsterFled(false);
      monsterFledRef.current = false;
      setFleeMoveActive(false);
      setIceMaxHp(0);
      setIceHp(0);
      iceHpRef.current = 0;
      setIceBreakTick(0);
      setPlayerRecoil(false);
      setEffectFlash(false);
      fallenPartsRef.current = [];
      setTorsoAdvantage(false);
      
      if (newHearts === 0) {
        setBattleMessage('ATAQUE SURPRESA LETAL! O monstro te emboscou e você não resistiu!');
        // Drenar corações após a animação de queda
        triggerFatality(false, newHearts);
      } else {
        if (userData?.uid) {
            updateUserHearts(newHearts);
        }
        setBattleMessage('ATAQUE SURPRESA! O monstro foi mais rápido e atacou primeiro!');
        setMonsterAnim('attack');
        playMonsterAttackSound();
        setTimeout(() => { setPlayerAnim('hurt'); playPlayerDamageSound(); }, 500);
        setTimeout(() => { setPlayerAnim('idle'); setMonsterAnim('idle'); }, 1500);
      }
    } else {
      setGameState('playing');
      setTransition('enter');
      setCurrentQIndex(0);
      setMonsterHearts(quest?.questions.length || 0);
      setMonsterHeartFrac(1);
      setEliminatedOptions([]);
      setHasShield(false);
      
      const startMsgs = [
        "PREPARE-SE!",
        "LUTE PELA SUA VIDA!",
        `DERROTE ${quest?.monsterName ? quest.monsterName.toUpperCase() : 'O MONSTRO'} PARA AVANÇAR!`
      ];
      setBattleMessage(startMsgs[Math.floor(Math.random() * startMsgs.length)]);
    }
  };

  const getRoundMessage = (nextQIndex: number, currentLife: number) => {
    if (!quest) return '';
    const totalQ = quest.questions.length;
    const remainingQ = totalQ - nextQIndex;
    
    if (currentLife === 1 && remainingQ === 1) {
      return "AGORA É UMA QUESTÃO DE VIDA OU MORTE. É TUDO OU NADA!";
    }
    
    const playerHpPct = (currentLife / maxHearts) * 100;
    const monsterHpPct = (remainingQ / totalQ) * 100;
    if (Math.abs(playerHpPct - monsterHpPct) < 0.1) {
      return "O DESAFIO ESTÁ EMPATADO";
    }
    
    const roundNumber = nextQIndex + 1;
    if (roundNumber === totalQ) {
      return "ROUND FINAL";
    }
    return `ROUND ${roundNumber}`;
  };

/*
  const usePowerup = async (item: UserItem) => {
    if (feedback) return; // don't use during transition
    if (item.gameEffect === 'extra_life' && hasShield) {
      await showAlert('Você já tem um Escudo ativo!');
      return;
    }
    if (item.gameEffect === 'none') {
      await showAlert(`Você ativou o item "${item.itemTitle}"! Mostre esta mensagem para o seu professor para receber a vantagem prometida.`);
    } else if (item.gameEffect === 'remove_wrong') {
      const q = quest!.questions[currentQIndex];
      const wrongIndices = q.options
        .map((_, i) => i)
        .filter(i => i !== q.correctIndex && !eliminatedOptions.includes(i));
      
      if (wrongIndices.length === 0) {
        await showAlert('Não há mais opções erradas para eliminar!');
        return;
      }
      const toEliminate = wrongIndices[Math.floor(Math.random() * wrongIndices.length)];
      setEliminatedOptions([...eliminatedOptions, toEliminate]);
    } else if (item.gameEffect === 'add_time') {
      setTimeLeft(prev => prev + 30);
    } else if (item.gameEffect === 'extra_life') {
      setHasShield(true);
    }

    // Consume the item locally
    setPowerups(powerups.filter(p => p.id !== item.id));
    
    // Consume in DB only if not in study mode
    if (!isStudyMode) {
      await supabase.from('user_items').delete().eq('id', item.id);
    }
  };
*/

  const triggerFlee = () => {
    monsterFledRef.current = true;
    setMonsterFled(true);
    if (fatalityActiveRef.current) return;
    fatalityActiveRef.current = true;
    if (timerRef.current) clearInterval(timerRef.current);
    setMonsterProjectile(null);
    setMonsterSpecialActive(false);
    setMonsterSpecialAnim('');
    setMonsterProceduralAnim('');
    setMonsterBodyThrow(false);
    // Monstro vira para o lado oposto do jogador e dá um pulo para fora da arena.
    setMonsterAnim('flee');
    setTimeout(() => { setMonsterAnim('flee-jump'); }, 900);
    // Ritmo: o jogador fica PERPLEXO (parado) vendo o monstro fugir, depois anda calmamente
    // até o centro da arena e só então se lamenta (vitória sem baú).
    setTimeout(() => { setPlayerAnim('idle'); }, 300);
    setTimeout(() => { setFleeMoveActive(true); setPlayerAnim('walk'); }, 2000);
    setTimeout(() => { setPlayerAnim('lament'); }, 4600);
    setBattleMessage('');
    setTimeout(() => {
      setMonsterAnim('idle');
      finishGame(true, currentXp);
    }, 6000);
  };

  const triggerFatality = (isPlayerWinning: boolean, defeatHearts?: number) => {
    if (fatalityActiveRef.current) return;
    fatalityActiveRef.current = true;

    if (timerRef.current) clearInterval(timerRef.current);

    setMonsterProjectile(null);
    setMonsterSpecialActive(false);
    setMonsterSpecialAnim('');
    setMonsterProceduralAnim('');
    setMonsterBodyThrow(false);

    if (isPlayerWinning) {
      // O monstro foi derrotado: cessa imediatamente fúria, cura e qualquer buff benéfico!
      setMonsterRageActive(false);
      setMonsterHealPulse(false);
      setMonsterBubble('');
      if (transformRef.current) {
        transformRef.current.enraged = false;
        setTransformState(prev => prev ? { ...prev, enraged: false } : null);
      }
      setPlayerBleeds([]);
      setPlayerPoisonTurns(0);
      setPlayerBurnTurns(0);
      setPlayerElectricTurns(0);
      setPlayerFrozenAt(0);
      setPlayerStatusUntil({});
      setPlayerStatusTotal({});
      bleedsRef.current = [];
      poisonRef.current = 0;
      burnRef.current = 0;
      electricRef.current = 0;
    }

    // Se não tem arma, só animações simples (sem explosão, corte)
    const deaths = hasAttackWeapon 
      ? ['death-fall', 'death-evaporate', 'death-slice', 'death-explode']
      : ['death-fall'];
    // Fatalidade temática do efeito da arma
    const effectFatal: Record<string, string> = { burn: 'death-explode', poison: 'death-evaporate', impact: 'death-explode', bleed: 'death-slice', electric: 'death-explode' };
    const effectFatality = hasAttackWeapon && damageEffect !== 'none' ? effectFatal[damageEffect] : null;
    // Fatality fixo definido na arma (override por item)
    const weaponFatality = hasAttackWeapon ? getEquippedWeaponFatality(playerEquippedItems) : undefined;
    const monsterRawAnim = (quest as any)?.monsterAvatarConfig?.defeatAnimation || (quest as any)?.monsterConfig?.defeatAnimation || (quest as any)?.defeatAnimation;
    const monsterDefeatMap: Record<string, string> = {
      splat: 'death-fall',
      'fall-side': 'death-fall',
      'fall-forward': 'death-fall',
      evaporate: 'death-evaporate',
      'death-slice': 'death-slice',
      'death-explode': 'death-explode',
      clip: 'death-fall',
      'spider-flip': 'spider-flip',
    };
    const mName = String((quest as any)?.monsterName || (quest as any)?.title || '').toLowerCase();
    const isSpider = mName.includes('aranha') || mName.includes('spider');
    const monsterDefeatFatality = (monsterRawAnim && monsterRawAnim !== 'auto' && monsterDefeatMap[monsterRawAnim])
      ? monsterDefeatMap[monsterRawAnim]
      : (isSpider ? 'spider-flip' : null);
    // Força uma fatalidade específica via Arena Debug (SÓ para quem tem acesso ao Debug — alunos usam aleatória)
    const canForce = canArenaDebug('arena_debug', 'view') || isSuperAdmin || userData?.role === 'admin';
    const validFatalities = [...deaths, 'spider-flip'];
    const fatality = canForce && arena.forcedFatality && validFatalities.includes(arena.forcedFatality)
      ? arena.forcedFatality
      : (weaponFatality && deaths.includes(weaponFatality)
          ? weaponFatality
          : (monsterDefeatFatality || effectFatality || deaths[Math.floor(Math.random() * deaths.length)]));
    
    // Fala do golpe final: vem da Central de Falas (events.fatality do personagem).
    const fatalityQuote = getDynamicQuote((currentHearts / maxHearts) * 100, 'player', 'fatality') || 'Caia perante mim!';
    
    const getVictoryMessage = () => {
      const playerHpPercentage = (currentHearts / maxHearts) * 100;
      const playerName = userData?.name || 'O Herói';
      if (playerHpPercentage === 100) return 'O Desafio foi concluído de forma épica!';
      if (playerHpPercentage >= 80) return 'Esse Desafio foi fácil!';
      if (playerHpPercentage >= 50) return `${playerName} foi melhor e venceu!`;
      if (playerHpPercentage >= 25) return 'Esse desafio teve uma certa disputa.';
      return 'Esse desafio não foi nada fácil.';
    };

    const getDefeatMessage = () => {
      const monsterName = quest?.monsterName || 'O monstro';
      const msgs = [
        `O/A ${monsterName} levou a melhor!`,
        `Você não foi páreo para ${monsterName}.`,
        'Você falhou neste desafio.'
      ];
      return msgs[Math.floor(Math.random() * msgs.length)];
    };
    
    if (isPlayerWinning) {
      setPlayerAnim('idle');
      const victoryQuote = getDynamicQuote((currentHearts / maxHearts) * 100, 'player', 'victory') || 'Eu venci!';
      setPlayerBubble(victoryQuote);
      // A música de combate vai parando gradualmente antes do golpe final (a de vitória toca depois)
      fadeOutMusic(2400);
      
      let monsterDefeatQuote = 'Argh!!!';
      if (quest?.monsterDefeatQuotes) {
        const quotes = quest.monsterDefeatQuotes.split(';').map(s => s.trim()).filter(s => s);
        if (quotes.length > 0) monsterDefeatQuote = quotes[Math.floor(Math.random() * quotes.length)];
      }

      setTimeout(() => {
        // Golpe final: usa animação fatal que mantém o player perto do monstro,
        // independente de ter arma ou não (evita reset para a posição inicial)
        setPlayerAnim(hasAttackWeapon ? 'attack-fatal-slow' : 'attack-fatal');
        setPlayerBubble(fatalityQuote);
        
        // Espera para o monstro sentir o golpe
        const impactDelay = hasAttackWeapon ? 1125 : 600;
        setTimeout(() => {
          setMonsterAnim('hurt');
          setMonsterRageActive(false);
          setMonsterHealPulse(false);

          const fatalHit = calculatePlayerHitDamage(
            totalEquippedStats.attack,
            monsterCombatStats.defense,
            0,
            true
          );
          spawnFloatingDamage(fatalHit.damage, true, 'monster');
          maxHitDamageDealtRef.current = Math.max(maxHitDamageDealtRef.current, fatalHit.damage);
          totalDamageDealtRef.current += fatalHit.damage;

          dropCoins(hasAttackWeapon);
          checkAndDropMonsterItem();
        }, impactDelay);
        
        // Efeito do fatality entra ANTES do golpe visual (compensa o start do áudio)
        setTimeout(() => playFatalitySound(fatality), 1700);

        setTimeout(() => {
          setMonsterAnim(fatality);
          setMonsterRageActive(false);
          setMonsterHealPulse(false);
          // Golpe final: acaba com TODOS os corações restantes do monstro.
          setMonsterHearts(0);
          // Fatality de corte: captura o modelo GLB atual como "foto" (evita renderizar
          // 2 viewers 3D — que travavam/faziam o monstro sumir) e corta a imagem.
          if (fatality === 'death-slice' && monsterCanvasRef.current) {
            try {
              setSliceSnapshot(monsterCanvasRef.current.toDataURL('image/png'));
            } catch (e) { setSliceSnapshot(null); }
          } else {
            setSliceSnapshot(null);
          }
          setMonsterBubble(monsterDefeatQuote);
          setBattleMessage(getVictoryMessage());
          playMonsterGruntSound();
          // Música de vitória + sincroniza a recompensa com o FIM da música (fallback em 8,5s).
          let victoryDone = false;
          const finishVictory = () => { if (victoryDone) return; victoryDone = true; finishGame(true, currentXp); };
          setTimeout(() => {
            fadeOutMusic(1200);
            const url = battleSoundsRef.current.victory;
            try {
              if (url) {
                const a = new Audio(resolveAudioUrl(url)); a.volume = 0.9; victoryAudioRef.current = a;
                a.addEventListener('ended', finishVictory);
                a.play().catch(() => {});
              } else { playVictorySound(); }
            } catch { playVictorySound(); }
          }, 1200);
          
          // Entra em idle-victory (apreensão) e depois roda a animação de vitória
          setPlayerAnim('idle-victory' as any);
          setPlayerBubble('');
          
          setTimeout(() => {
             const hpPct = currentHearts / maxHearts;
             let vicAnim: any = 'victory-hard';
             if (hpPct === 1) vicAnim = 'victory-mid';
             else if (hpPct >= 0.5) vicAnim = 'victory-easy';
             
             setPlayerAnim(`${vicAnim}_${fatality}` as any);
             // Fallback: se a música não terminar, abre a recompensa em 6,5s (antes: 8,5s).
             setTimeout(finishVictory, 6500);
           }, 2200); // suspense: o jogador mantém a apreensão olhando o monstro antes de virar
        }, 2500);
      }, 3000);
    } else {
      setMonsterAnim('idle');
      setMonsterBubble(getDynamicQuote(100, 'monster', 'win')!);
      
      const playerDefeatQuote = getDynamicQuote((currentHearts / maxHearts) * 100, 'player', 'defeat') || 'NÃO!!!';

      setTimeout(() => {
        setMonsterAnim('attack-fatal-slow');
        setMonsterBubble(getDynamicQuote(100, 'monster', 'win')!);
        setBattleMessage('O monstro está preparando um ataque letal!');
        fadeOutMusic(2400);
        
        // Espera 1.125s para o jogador sentir o golpe
        setTimeout(() => setPlayerAnim('hurt'), 1125);
        
        setTimeout(() => {
          setPlayerAnim('death-fall');
          setPlayerBubble(playerDefeatQuote);
          playDeathSound();
          const gameOverMsg = isStudyMode 
            ? 'Fim de Jogo (Modo Estudo). Suas vidas reais estão a salvo, mas a simulação terminou!' 
            : getDefeatMessage();
          setBattleMessage(gameOverMsg);
          
          // Drenar corações APÓS o personagem cair, com delay para efeito dramático
          if (defeatHearts !== undefined && defeatHearts !== null) {
            setTimeout(() => {
              drainHeartsAnimated(defeatHearts, () => {
                if ((userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode) {
                  updateUserHearts(defeatHearts);
                }
              });
            }, 800); // Delay para sincronizar com a queda
          }
          
          setTimeout(() => finishGame(false, 0, gameOverMsg), 3500);
        }, 2500);
      }, 3000);
    }
  };

  const getDynamicQuote = (hpPercentage: number, source: 'player' | 'monster', event?: 'critical' | 'hurt' | 'victory' | 'fatality' | 'defeat' | 'shield' | 'win') => {
    if (source === 'player') {
      return pickPlayerBattleQuote(battleQuotes, hpPercentage, stressLevel, event as any);
    } else {
      // 25% chance to speak
      if (event !== 'win' && Math.random() > 0.25) return null;

      let quotesArray: string[] = [];
      const custom = quest?.monsterQuotes;
      // Fala de vitória do monstro (ao derrotar o jogador) — vinda da edição de monstros.
      if (event === 'win') {
        const winRaw = (custom?.win || '').trim();
        if (winRaw) quotesArray = winRaw.split(';').map(s => s.trim()).filter(s => s);
        // Sem fala configurada → o monstro NÃO fala (sem fallback).
        if (quotesArray.length === 0) return null;
        return quotesArray[Math.floor(Math.random() * quotesArray.length)];
      }

      let rawQuotes = '';
      if (hpPercentage >= 80) rawQuotes = custom?.hp100_80 || '';
      else if (hpPercentage >= 50) rawQuotes = custom?.hp79_50 || '';
      else if (hpPercentage >= 25) rawQuotes = custom?.hp49_25 || '';
      else rawQuotes = custom?.hp24_0 || '';

      // Sem fala configurada → o monstro NÃO fala (sem fallback). Várias falas → separadas por ';'.
      if (!rawQuotes.trim()) return null;
      quotesArray = rawQuotes.split(';').map(s => s.trim()).filter(s => s);
      if (quotesArray.length === 0) return null;
      return quotesArray[Math.floor(Math.random() * quotesArray.length)];
    }
  };

  const handleAnswer = async (optIndex: number) => {
    if (!quest) return;
    // Nova ação: invalida timeouts de animação obsoletos (hurt antigo não corta o ataque)
    animSeqRef.current += 1;
    if (timerRef.current) clearInterval(timerRef.current);

    const q = quest.questions[currentQIndex];
    const isTimeout = optIndex === -1;
    const isCorrect = !isTimeout && optIndex === q.correctIndex;
    
    // Save answer
    studentAnswers.current.push({
      qIndex: currentQIndex,
      text: isTimeout ? '(Tempo Esgotado)' : q.options[optIndex].text,
      isCorrect
    });

    // Rastrear fatores de estresse
    const timeRatio = timeLeft / q.timeLimit;
    if (timeRatio < 0.3) {
      setStressFactors(prev => ({ ...prev, lowTimeAnswers: prev.lowTimeAnswers + 1 }));
    }
    if (!isCorrect) {
      setStressFactors(prev => ({ ...prev, wrongAnswers: prev.wrongAnswers + 1 }));
    }

    setLastSelectedOption(isTimeout ? -1 : optIndex);

    if (isCorrect) {
      setFeedback('correct');
      
      const timeRatio = timeLeft / quest.questions[currentQIndex].timeLimit;
      // Se a vantagem de bônus crítico estiver ativa, dobramos a chance
      const baseCritChance = timeRatio > 0.5 ? 0.02 : 0.0025;
      const critChance = bonusCritActive ? baseCritChance * 2.5 : baseCritChance;
      
      // Debug: crítico garantido para testar
      const debugGuaranteedCrit = !!arena.guaranteedCrit && (userData?.role === 'admin' || isSuperAdmin);
      const isCritical = debugGuaranteedCrit || Math.random() < critChance;
      
      if (isCritical) {
        setCriticalHits(prev => prev + 1);
        
        // Sorteia a vantagem fracionada
        const fractions = ['1/4', '1/3', '1/2'];
        const fraction = fractions[Math.floor(Math.random() * fractions.length)];
        
        // Renderiza o coração ATUAL do monstro com dano extra conforme o RNG (1/4, 1/3, 1/2)
        setMonsterHeartFrac(fraction === '1/4' ? 0.25 : fraction === '1/3' ? 1 / 3 : 0.5);
        
        if (fraction === '1/4') {
          setNextQAdvantage('eliminate-2');
        } else if (fraction === '1/3') {
          setNextQAdvantage('eliminate-1');
        } else {
          setNextQAdvantage('bonus-crit');
        }
      }

      const playerHpPercentage = (currentHearts / maxHearts) * 100;
      const quote = isCritical
        ? getDynamicQuote(playerHpPercentage, 'player', 'critical')
        : getDynamicQuote(playerHpPercentage, 'player');
      if (quote) setPlayerBubble(quote);

      const nextQExists = currentQIndex < quest.questions.length - 1;

      if (!nextQExists) {
        // Debug: monstro imortal - não finaliza, volta ao início
        if ((userData?.role === 'admin' || isSuperAdmin) && arena.monsterImmortal) {
          setCurrentQIndex(0);
          setMonsterHearts(quest?.questions.length || 0);
          setMonsterHeartFrac(1);
          setFeedback(null);
          setLastSelectedOption(null);
          setBattleMessage('O monstro regenerou! Continue lutando!');
          setMonsterAnim('idle');
          setPlayerAnim('idle');
        } else {
          // Fuga no golpe final: se sobraram corações, o monstro pode fugir conforme a chance.
          // EXCEÇÃO: se estiver CONGELADO, ele não consegue fugir — o gelo se despedaça no
          // fatality (sem levar a água/geleira embora).
          const fleeChance = getMonsterFleeChance(monsterHearts, quest.questions.length, monsterCombatStats.fleeChanceTable);
          const willFlee = !frozen && Math.random() * 100 < fleeChance;
          if (willFlee) {
            triggerFlee();
          } else {
            triggerFatality(true);
          }
        }
      } else {
        // Porco enfurecido: danos do jogador são SEMPRE críticos
        const effectiveCrit = isCritical || (transformRef.current?.animal === 'porco' && transformRef.current.enraged);
        setPlayerAnim('attack');
        playPlayerAttackSound(effectiveCrit);
        setTimeout(() => {
          // Dano numérico flutuante (RPG stats)
          const hitRoll = calculatePlayerHitDamage(
            totalEquippedStats.attack,
            monsterCombatStats.defense,
            monsterCombatStats.evasion,
            effectiveCrit
          );
          const evaded = hitRoll.isEvasion;
          if (evaded) {
            setMonsterAnim('idle');
            setMonsterDodge(true);
            setTimeout(() => setMonsterDodge(false), 550);
            spawnFloatingDamage(0, false, 'monster', true);
            // Esquiva: o monstro não perde coração, moedas nem itens.
            setMonsterHeartFrac(1);
          } else {
            setMonsterAnim('hurt');
            if (frozen) {
              // Gelo protege: mostra -100 em azul (a camada de gelo absorve).
              spawnFloatingDamage(0, false, 'monster', false, false, true);
            } else {
              spawnFloatingDamage(hitRoll.damage, hitRoll.isCritical, 'monster');
              maxHitDamageDealtRef.current = Math.max(maxHitDamageDealtRef.current, hitRoll.damage);
              totalDamageDealtRef.current += hitRoll.damage;
              // Flash vermelho de IMPACTO no monstro — só quando NÃO está congelado
              // (o gelo absorve o dano, o monstro não fica vermelho).
              setMonsterHitFlash(true);
              setTimeout(() => setMonsterHitFlash(false), 350);
            }
          }
          if (!evaded) {
            // Efeito especial aplicado ANTES do som de dano para que o golpe que
            // TRANSFORMA use o som do animal.
            if (damageEffect !== 'none' && Math.random() * 100 < effectChance) {
              setEffectLevel(l => l + 1);
              // Status no monstro dura no MÁXIMO 2 turnos (o turno de aplicação não conta).
              if (damageEffect !== 'impact' && damageEffect !== 'freeze' && damageEffect !== 'transform') {
                setMonsterStatusTurns(2);
                // Duração em TEMPO calculada pelos atributos do jogador (barra acima do nome).
                const durMs = rollMonsterStatusDurationMs(totalEquippedStats);
                setMonsterStatusUntil(Date.now() + durMs);
                setMonsterStatusTotal(durMs);
                setMonsterStatusType(damageEffect);
              }
              setEffectFlash(true);
              setTimeout(() => setEffectFlash(false), 600);
              if (damageEffect === 'freeze' && effectLevel + 1 >= FREEZE_HITS_TO_FREEZE) {
                setFrozen(true);
                // HP próprio do gelo (25–300): o congelamento termina quando ele é quebrado/derretido.
                const maxHp = 25 + Math.floor(Math.random() * 276);
                iceHpRef.current = maxHp;
                setIceMaxHp(maxHp);
                setIceHp(maxHp);
                setIceBreakTick(0);
                setEffectLevel(0);
              }
              // TRANSFORMAR: só se o monstro estiver na forma NORMAL
              if (damageEffect === 'transform' && !transformRef.current) {
                const animal = rollTransformAnimal();
                const newTransform = { animal, turnsLeft: TRANSFORM_TURNS + 1, consecutiveCorrect: 0, enraged: false, ratBleeding: false };
                transformRef.current = newTransform; // sincrono p/ o som do golpe já usar o do animal
                setTransformState(newTransform);
                triggerTransformPuff('appear');
                setBattleMessage(`TRANSFORMADO! O monstro virou ${TRANSFORM_LABELS[animal]}!`);
                // Porco ataca o jogador NO MOMENTO da transformação — com delay maior para o
                // puff terminar e o porco virar para o boneco antes do golpe
                if (animal === 'porco') {
                  setTimeout(() => dealTransformDamageToPlayer(1), 1300);
                }
                if (animal === 'rato') {
                  // nova transformação em rato: limpa sangramentos anteriores
                  setPlayerBleeds([]);
                }
                if (animal === 'sapo') {
                  setPlayerPoisonTurns(0);
                }
              }
            }
            if (!frozen) {
              playMonsterDamageSound();
              dropCoins(effectiveCrit);
              checkAndDropMonsterItem();
            }
            // Acerto efetivo: se congelado, o GELO absorve o dano (racha) e, após 2 golpes,
            // se despedaça libertando o monstro; senão, perde 1 coração.
            if (frozen) {
              // Recuo: bateu no gelo (duro), a mão volta para trás.
              setPlayerRecoil(true);
              setTimeout(() => setPlayerRecoil(false), 500);
              // O gelo absorve o dano do ataque (poder de ataque do jogador).
              const dmg = Math.max(1, hitRoll.damage);
              const cur = iceHpRef.current;
              const next = cur - dmg;
              if (next <= 0) {
                // Gelo quebrado pelo dano: estilhaça (Three) e liberta o monstro.
                iceHpRef.current = 0;
                setIceHp(0);
                setIceMaxHp(0);
                setIceBreakTick(t => t + 1);
                setFrozen(false);
                setEffectLevel(0);
                setMonsterStatusUntil(0);
                setMonsterStatusTotal(0);
                setMonsterStatusType('');
              } else {
                iceHpRef.current = next;
                setIceHp(next);
              }
              // Dano azul (real) infligido ao gelo.
              spawnFloatingDamage(dmg, false, 'monster', false, false, true);
            } else {
              setMonsterHearts(h => Math.max(0, h - 1));
            }
            setMonsterHeartFrac(1);
            // PET aliado (Fase 4): a cada 3 acertos, o pet desfere um golpe extra (-1 coração).
            if (battlePetRef.current) {
              petHitCountRef.current += 1;
              setPetAttackTick(t => t + 1);
              if (petHitCountRef.current % 3 === 0) {
                setMonsterHearts(h => Math.max(0, h - 1));
                setBattleMessage(`🐾 ${battlePetRef.current.name || 'Seu pet'} atacou o monstro! -1 ❤️`);
              }
            }
            // Coelho: cada golpe que ele recebe acelera o tempo (+5%) e dobra o drop
            if (transformRef.current?.animal === 'coelho') {
              coelhoHitsRef.current += 1;
              coelhoDropRef.current += 1;
              setCoelhoHits(coelhoHitsRef.current);
              setCoelhoTransformHits(coelhoDropRef.current);
            }
            // Porco: golpes certos seguidos sem errar → enfurece com 2 acertos
            const tr = transformRef.current;
            if (tr?.animal === 'porco' && !tr.enraged) {
              const newStreak = tr.consecutiveCorrect + 1;
              if (newStreak >= TRANSFORM_ENRAGE_HITS) {
                setTransformState({ ...tr, enraged: true, consecutiveCorrect: newStreak });
                setBattleMessage('O PORCO FICOU ENFURECIDO! Ele está vermelho e furioso!');
              } else {
                setTransformState({ ...tr, consecutiveCorrect: newStreak });
              }
            }
            // Rato: ao levar dano, volta a ser monstro IMEDIATAMENTE — mas o SANGRAMENTO
            // continua (é consequência da mordida e dura 2 turnos).
            if (tr?.animal === 'rato') {
              triggerTransformPuff('revert');
              setTransformState(null);
              setBattleMessage('O RATO voltou a ser monstro, mas você continua sangrando!');
            }
            // CURA: chance de ativar a aura ao acertar o monstro (máx 3x, sem cumulativo)
            if (damageEffect === 'heal' && Math.random() * 100 < effectChance) {
              if (healAuraTurns <= 0 && healActivationsRef.current < HEAL_MAX_ACTIVATIONS) {
                healActivationsRef.current += 1;
                setHealAuraTurns(HEAL_AURA_TURNS);
                setBattleMessage('AURA DE CURA ATIVADA! +0,5 coração por turno por 3 turnos!');
              }
            }
          }
          advanceStatusTurns(); // o golpe do jogador é uma ação de ataque
        }, 500);
        setTimeout(() => { setPlayerAnim('idle'); setMonsterAnim('idle'); }, 1500);
        setTimeout(() => {
          setFeedback(null);
          setLastSelectedOption(null);
          if (!effectiveCrit) setBattleMessage(getRoundMessage(currentQIndex + 1, currentHearts));
          nextQuestion();
        }, 2000);
      }
    } else {
      setFeedback('wrong');
      
      // CONGELADO: o monstro não consegue atacar enquanto o gelo não for quebrado/derretido.
      if (frozen) {
        setTimeout(() => {
          setFeedback(null);
          setLastSelectedOption(null);
          nextQuestion();
        }, 1600);
        return;
      }
      
      const chance = getMonsterSpecialChance();
      const isMonsterCrit = (userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode && (Math.random() * 100 < chance);
      
      // Hardcore Mode: errou, perdeu todos os corações (Sapo nunca é fatal)
      const isHardcore = !quest.allowRetries;
      const tr = transformRef.current;
      let damage = computeMonsterDamageToPlayer(currentHearts, isHardcore, tr, isMonsterCrit);
      // Debug: admin imortal
      if (arena.adminImmortal && (userData?.role === 'admin' || isSuperAdmin)) damage = 0;
      // Debug: evitar 1-hit kill - nunca deixa morrer de uma vez
      if (((userData?.role === 'admin' || isSuperAdmin) && arena.noInstantKill) && damage >= currentHearts) damage = Math.max(0, currentHearts - 1);

      // Porco: errar quebra a sequência de golpes certos (enfurecer)
      if (tr?.animal === 'porco' && tr.consecutiveCorrect > 0 && !tr.enraged) {
        setTransformState({ ...tr, consecutiveCorrect: 0 });
      }

      const remainingQuestions = quest.questions.length - currentQIndex;
      const monsterHpRatio = quest.questions.length ? remainingQuestions / quest.questions.length : 1;
      const monsterHpPercentage = monsterHpRatio * 100;

      // Fala do monstro
      if (!hasShield) {
        const quote = getDynamicQuote(monsterHpPercentage, 'monster');
        if (quote) setMonsterBubble(quote);
      }

      // Moedas perdidas quando o jogador é atingido
      const dropCoinsIfDamaged = () => {
        const shouldLoseCoins = economySettings?.coinsLostInCombat || arena.forceCoinLoss;
        if (shouldLoseCoins && !isStudyMode && !hasShield) {
          const currentCoins = userData?.coins || 0;
          if (currentCoins > 0) {
            const rankObj = getRankForXp(userData?.xp || 0);
            const rankIndex = Math.max(1, RANKS.findIndex(r => r.name === rankObj.name));
            const hpMultiplier = Math.max(1, Math.ceil(monsterHpPercentage / 10));
            const maxLost = rankIndex * hpMultiplier;
            const lost = Math.min(currentCoins, Math.floor(Math.random() * maxLost) + 1);
            
            setLostCoinsDisplay(lost);
            playCoinCollect((activeCoinModel as any)?.coinSoundUrl);

            // Distribui o valor perdido entre as moedas (aleatório)
            const n = Math.min(lost, 6);
            const values: number[] = [];
            let remaining = lost;
            for (let i = 0; i < n; i++) {
              const left = n - i;
              const v = left === 1 ? remaining : Math.max(1, Math.floor(Math.random() * Math.max(1, Math.floor(remaining / left) * 2)) + 1);
              const clamped = Math.min(v, Math.max(0, remaining - (left - 1)));
              values.push(clamped);
              remaining -= clamped;
            }
            // Espalha em grade + jitter dentro da área de queda do jogador
            const pcX = arenaDebug?.playerCoinAreaX ?? 10;
            const pcY = arenaDebug?.playerCoinAreaY ?? 45;
            const pcW = arenaDebug?.playerCoinAreaW ?? 24;
            const pcH = arenaDebug?.playerCoinAreaH ?? 10;
            const padX = Math.min(4, pcW * 0.15);
            const padY = Math.min(3, pcH * 0.25);
            const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
            const rows = Math.max(1, Math.ceil(n / cols));
            const newFalling = Array.from({ length: n }).map((_, i) => {
              const gx = i % cols, gy = Math.floor(i / cols);
              const jit = () => (Math.random() - 0.5) * 0.7;
              const x = Math.min(pcX + pcW - padX, Math.max(pcX + padX,
                pcX + padX + (((gx + 0.5) / cols) + jit() / cols) * Math.max(0, pcW - padX * 2)));
              const y = arenaRenderMode === '3d'
                ? pcY + ((gy + 0.5) / rows) * pcH + jit() * 2
                : Math.min(pcY + pcH - padY, Math.max(pcY + padY,
                    pcY + padY + (((gy + 0.5) / rows) + jit() / rows) * Math.max(0, pcH - padY * 2)));
              return { id: Date.now() + i, x, y, value: values[i] };
            });
            playerLostCoinsRef.current = { ...playerLostCoinsRef.current, ...Object.fromEntries(newFalling.map(c => [c.id, c.value])) };
            setFallingCoins(prev => [...prev, ...newFalling]);
            // Cada moeda some individualmente, com tempo aleatório entre 3s e 7s
            newFalling.forEach(c => {
              const delay = 3000 + Math.random() * 4000;
              setTimeout(() => {
                setFallingCoins(prev => prev.filter(fc => fc.id !== c.id));
                delete playerLostCoinsRef.current[c.id];
              }, delay);
            });

            if (userData?.uid) {
              const newCoins = Math.max(0, currentCoins - lost);
              supabase.from('users').update({ coins: newCoins }).eq('id', userData.uid).then(({error}) => { if(error) console.error(error); });
              updateUserDataLocally({ coins: newCoins });
            }
          } else if ((userData?.role === 'admin' || isSuperAdmin) && arena.forceCoinLoss) {
            setLostCoinsDisplay(0);
          }
        }
      };

      // Executa o acerto físico no jogador
      // @ts-ignore
      const executePlayerHit = (appliedDamage: number, effect: string, customMsg?: string) => {
        if (fatalityActiveRef.current) return;
        advanceStatusTurns();
        applyMonsterEffectToPlayer(effect, appliedDamage);
        setPlayerAnim('hurt');
        playPlayerDamageSound();

        if (hasShield) {
          spawnFloatingDamage(0, false, 'player', true);
          setHasShield(false);
          setEliminatedOptions(prev => [...prev, optIndex]);
          setPlayerBubble(getDynamicQuote((currentHearts / maxHearts) * 100, 'player', 'shield') || 'O escudo aguentou!');
          setTimeout(() => {
            setFeedback(null);
            setLastSelectedOption(null);
            setBattleMessage(isMonsterCrit ? 'DANO CRÍTICO DO INIMIGO! Sorte que seu escudo segurou o impacto!' : 'Seu escudo absorveu o dano do monstro! Tente novamente!');
          }, 1800);
          return;
        }

        const monsterHit = calculateMonsterHitDamage(
          monsterCombatStats.attack,
          totalEquippedStats.defense,
          isMonsterCrit
        );
        spawnFloatingDamage(monsterHit.damage, monsterHit.isCritical, 'player');

        const finalHearts = Math.max(0, currentHearts - appliedDamage);
        const isFatalForPlayer = (arena.adminImmortal && (userData?.role === 'admin' || isSuperAdmin) ? false : (((userData?.role === 'admin' || isSuperAdmin) && arena.noInstantKill) ? finalHearts === 0 : (isMonsterDamageFatal(appliedDamage, currentHearts) || (isHardcore && tr?.animal !== 'sapo'))));

        if (isFatalForPlayer) {
          triggerFatality(false, finalHearts);
          return;
        }

        drainHeartsAnimated(finalHearts, () => {
          if ((userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode) {
            updateUserHearts(finalHearts);
          }
        });

        const hurtQuote = getDynamicQuote((finalHearts / maxHearts) * 100, 'player', 'hurt');
        if (hurtQuote) setPlayerBubble(hurtQuote);

        const hpLostRatio = 1 - (finalHearts / maxHearts);
        setStressFactors(prev => ({ ...prev, hpLost: hpLostRatio }));

        const actualPenalty = calculatePenalty(quest.xpPenaltyPerRetry);
        const newXp = Math.max(0, currentXp - actualPenalty);
        setCurrentXp(newXp);

        setTimeout(() => {
          setFeedback(null);
          setLastSelectedOption(null);
        }, 1000);
      };

      // 1. Monstro TRANSFORMADO EM ANIMAL: executa comportamentos específicos dos animais
      if (tr) {
        setMonsterAnim('attack');
        playMonsterAttackSound();
        const monsterAttackDelay = tr.animal === 'coelho' ? 250 : 500;
        setTimeout(() => {
          const curTr = transformRef.current;
          if (curTr?.animal === 'rato') {
            const w = rollBleedWound('rato');
            const durationMs = rollStatusDurationMs(monsterCombatStats);
            setPlayerStatusUntil(prev => ({ ...prev, bleed: Date.now() + durationMs }));
            setPlayerStatusTotal(prev => ({ ...prev, bleed: durationMs }));
            setPlayerBleeds(prev => [...prev, { id: Date.now() + Math.random(), turns: 2, x: w.x, y: w.y }]);
          }
          if (curTr?.animal === 'sapo') {
            const durationMs = rollStatusDurationMs(monsterCombatStats);
            setPlayerStatusUntil(prev => ({ ...prev, poison: Date.now() + durationMs }));
            setPlayerStatusTotal(prev => ({ ...prev, poison: durationMs }));
            setPlayerPoisonTurns(3);
          }
          dropCoinsIfDamaged();
          executePlayerHit(damage, 'none');
        }, monsterAttackDelay);
        setTimeout(() => { setPlayerAnim('idle'); setMonsterAnim('idle'); }, monsterAttackDelay + 1000);
        return;
      }

      // 2. Monstro NORMAL: IA tática decide entre Suporte, Ranged, Especial e Melee com base no Nível
      const currentMonsterLevel = Math.max(
        1,
        monsterCombatStats?.level ||
        (quest as any)?.monsterCombatStats?.level ||
        (quest as any)?.monsterAvatarConfig?.stats?.level ||
        1
      );
      const decision = decideMonsterAttackAction(monsterAttacks, monsterHpRatio, monsterRageActive, currentMonsterLevel);

      const getAppliedEffect = (dec: typeof decision) => dec.appliedEffect ?? (dec.effectProc ? dec.effect : 'none');
      const resolveHitMsg = (defaultMsg?: string): string | undefined => {
        if (decision.effect && decision.effect !== 'none') {
          // Se o efeito está bloqueado pelo nível do monstro ou desativado, o monstro nem sequer tentou aplicar efeito
          if (decision.isEffectUnlocked === false) {
            return defaultMsg;
          }
          const effLabel = getMonsterEffectLabel(decision.effect);
          if (!decision.effectProc) {
            return defaultMsg
              ? `${defaultMsg} (Você resistiu ao efeito ${effLabel}!)`
              : `O golpe acertou, mas você resistiu a ${effLabel}!`;
          } else {
            return defaultMsg
              ? `${defaultMsg} Efeito ${effLabel} aplicado!`
              : `O golpe acertou e infligiu ${effLabel}!`;
          }
        }
        return defaultMsg;
      };

      // CASO A: SUPORTE (Fúria, Poção de Cura, Magia, Vampírico)
      if (decision.type === 'support') {
        if (decision.supportType === 'buff_rage') {
          setMonsterRageActive(true);
          setMonsterProceduralAnim('roar_shockwave');
          setShockwaveActive(true);
          playMonsterAttackSound();
          setMonsterBubble(`💢 ${(quest?.monsterName || 'O Monstro')} ENFURECEU! O próximo golpe causará o dobro de dano!`);
          setBattleMessage(`FÚRIA MONSTRUOSA! ${(quest?.monsterName || 'O monstro')} está bufando e emanando fogo!`);
          setTimeout(() => {
            setMonsterProceduralAnim('');
            setShockwaveActive(false);
          }, 1200);
          setTimeout(() => {
            setFeedback(null);
            setLastSelectedOption(null);
          }, 1800);
          return;
        }

        if (decision.supportType === 'heal_potion' || decision.supportType === 'heal_magic') {
          setMonsterHealPulse(true);
          setMonsterHeartFrac(1);
          const healAmount = Math.max(1, Math.round(1 + currentMonsterLevel * 0.4));
          spawnFloatingDamage(healAmount, false, 'monster', false, true);
          setBattleMessage(`${(quest?.monsterName || 'O Monstro')} recuperou suas forças!`);
          setTimeout(() => {
            setMonsterHealPulse(false);
          }, 2000);
          setTimeout(() => {
            setFeedback(null);
            setLastSelectedOption(null);
          }, 2000);
          return;
        }

        if (decision.supportType === 'vampire') {
          setMonsterHealPulse(true);
          setMonsterHeartFrac(1);
          dropCoinsIfDamaged();
          executePlayerHit(1, 'heal', 'DRENO VAMPÍRICO! O monstro sugou sua vitalidade e se curou!');
          setTimeout(() => setMonsterHealPulse(false), 2000);
          return;
        }
      }

      // CASO B: À DISTÂNCIA / ARREMESSO (Rocha, TNT, Flecha, Bola de Fogo, etc.)
      if (decision.type === 'ranged') {
        setMonsterBodyThrow(true);
        // Animação nativa do GLB configurada para o arremesso (se houver).
        setMonsterSpecialAnim(decision.animation || '');
        setMonsterProjectile({
          id: Date.now(),
          type: decision.projectileType || 'rock',
          effect: decision.effect || 'none',
          customUrl: decision.projectileUrl ? (getSafeUrl(decision.projectileUrl) || decision.projectileUrl) : undefined,
          distPx: getProjectileDistPx(),
        });
        playMonsterAttackSound();

        const wasRaged = monsterRageActive;
        const finalDamage = wasRaged ? Math.min(currentHearts, Math.max(2, Math.round(damage * 1.5 + 1))) : damage;
        if (wasRaged) setMonsterRageActive(false);

        // O projétil brota do chão, sobe acima da cabeça e voa em arco (~1850ms de voo até o peito do jogador)
        setTimeout(() => {
          triggerShatterDebris();
          dropCoinsIfDamaged();
          executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg(wasRaged ? 'DISPARO ENFURECIDO! Você sofreu um impacto violento!' : undefined));
          setTimeout(() => { if (!fatalityActiveRef.current) setPlayerAnim('idle'); }, 1000);
        }, 1850);
        setTimeout(() => {
          setMonsterBodyThrow(false);
          setMonsterSpecialAnim('');
        }, 2200);
        return;
      }

      // CASO C: ESPECIAL (Procedural ou GLB nativo)
      if (decision.type === 'special') {
        const wasRaged = monsterRageActive;
        const finalDamage = wasRaged ? Math.min(currentHearts, Math.max(2, Math.round(damage * 1.5 + 1))) : damage;
        if (wasRaged) setMonsterRageActive(false);

        if (decision.proceduralType) {
          setMonsterProceduralAnim(decision.proceduralType);
          playMonsterAttackSound();

          if (decision.proceduralType === 'jump_slam') {
            setTimeout(() => {
              setArenaQuake(true);
              setShockwaveActive(true);
              dropCoinsIfDamaged();
              const eff = getAppliedEffect(decision);
              executePlayerHit(finalDamage, eff !== 'none' ? eff : 'impact', resolveHitMsg(wasRaged ? 'PULO ESMAGADOR ENFURECIDO! Dano brutal!' : '💥 PULO ESMAGADOR! Um tremor sísmico te atingiu!'));
            }, 750);
            setTimeout(() => {
              setMonsterProceduralAnim('');
              setArenaQuake(false);
              setShockwaveActive(false);
              if (!fatalityActiveRef.current) setPlayerAnim('idle');
            }, 1500);
            return;
          }

          if (decision.proceduralType === 'spin_tornado') {
            setTimeout(() => {
              dropCoinsIfDamaged();
              executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg(wasRaged ? 'GIRO FURACÃO ENFURECIDO! Dano duplo!' : '🌪️ GIRO FURACÃO! Um turbilhão de vento te acertou!'));
            }, 650);
            setTimeout(() => {
              setMonsterProceduralAnim('');
              if (!fatalityActiveRef.current) setPlayerAnim('idle');
            }, 1400);
            return;
          }

          if (decision.proceduralType === 'rush_charge') {
            setTimeout(() => {
              setArenaQuake(true);
              dropCoinsIfDamaged();
              executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg(wasRaged ? 'INVESTIDA FURIOSA ENFURECIDA! Dano colossal!' : '⚡ INVESTIDA FURIOSA! O monstro te atropelou!'));
            }, 500);
            setTimeout(() => {
              setMonsterProceduralAnim('');
              setArenaQuake(false);
              if (!fatalityActiveRef.current) setPlayerAnim('idle');
            }, 1200);
            return;
          }

          if (decision.proceduralType === 'dance_transform') {
            setTimeout(() => {
              dropCoinsIfDamaged();
              const eff = getAppliedEffect(decision);
              executePlayerHit(finalDamage, eff !== 'none' ? eff : 'transform', resolveHitMsg('🕺 DANÇA MÁGICA! Um feitiço hipnótico te atingiu!'));
            }, 800);
            setTimeout(() => {
              setMonsterProceduralAnim('');
              if (!fatalityActiveRef.current) setPlayerAnim('idle');
            }, 1500);
            return;
          }

          if (decision.proceduralType === 'roar_shockwave') {
            setShockwaveActive(true);
            setTimeout(() => {
              dropCoinsIfDamaged();
              executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg('📢 RUGIDO ENSURDECEDOR! A onda de choque sônica te abalou!'));
            }, 400);
            setTimeout(() => {
              setMonsterProceduralAnim('');
              setShockwaveActive(false);
              if (!fatalityActiveRef.current) setPlayerAnim('idle');
            }, 1200);
            return;
          }
        }

        setMonsterSpecialAnim(decision.animation || '');
        playMonsterAttackSound();
        setTimeout(() => {
          dropCoinsIfDamaged();
          executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg(wasRaged ? 'GOLPE ESPECIAL ENFURECIDO!' : undefined));
        }, 700);
        setTimeout(() => {
          setMonsterSpecialAnim('');
          if (!fatalityActiveRef.current) setPlayerAnim('idle');
        }, 1500);
        return;
      }

      // CASO D: CORPO A CORPO (Melee clássico com avanço / teleport-monster)
      const wasRaged = monsterRageActive;
      const finalDamage = wasRaged ? Math.min(currentHearts, Math.max(2, Math.round(damage * 1.5 + 1))) : damage;
      if (wasRaged) setMonsterRageActive(false);

      setMonsterAnim('attack');
      playMonsterAttackSound();
      setTimeout(() => {
        dropCoinsIfDamaged();
        executePlayerHit(finalDamage, getAppliedEffect(decision), resolveHitMsg(wasRaged ? 'GOLPE ENFURECIDO! O impacto foi devastador!' : undefined));
      }, 500);
      setTimeout(() => {
        if (!fatalityActiveRef.current) {
          setPlayerAnim('idle');
          setMonsterAnim('idle');
        }
      }, 1200);
    }
  };

  const nextQuestion = () => {
    if (!quest) return;
    
    // Processa a Vantagem antes de avançar
    const nextIndex = currentQIndex + 1;
    let newEliminated: number[] = [];
    let isBonusCrit = false;
    
    if (nextIndex < quest.questions.length) {
      const nextQ = quest.questions[nextIndex];
      const correctIdx = nextQ.correctIndex;
      const wrongOptionsCount = nextQ.options.length - 1;
      
      // Limita eliminações para não resolver a questão automaticamente se houver poucas opções
      let toEliminateCount = 0;
      if (nextQAdvantage === 'eliminate-2') {
        toEliminateCount = Math.min(2, wrongOptionsCount - 1);
      } else if (nextQAdvantage === 'eliminate-1') {
        toEliminateCount = Math.min(1, wrongOptionsCount - 1);
      } else if (nextQAdvantage === 'bonus-crit') {
        isBonusCrit = true;
      }
      // Vantagem do tronco destruído primeiro (estrondo): elimina 1 alternativa por questão
      if (torsoAdvantage) {
        toEliminateCount = Math.max(toEliminateCount, Math.min(1, wrongOptionsCount - 1));
      }
      
      if (toEliminateCount > 0) {
        const availableWrongIdxs = nextQ.options
          .map((_, i) => (i !== correctIdx ? i : -1))
          .filter(i => i !== -1);
        
        // Embaralha e pega a quantidade exata
        const shuffled = availableWrongIdxs.sort(() => 0.5 - Math.random());
        newEliminated = shuffled.slice(0, toEliminateCount);
      }
    }
    
    setNextQAdvantage(null);
    setBonusCritActive(isBonusCrit);
    setEliminatedOptions(newEliminated);
    setMonsterHeartFrac(1); // próximo coração do monstro nasce cheio

    // Tick de turno: transformação dura 3 turnos e a aura de cura cura 0,5 por turno
    const tr = transformRef.current;
    if (tr) {
      if (tr.turnsLeft <= 1) {
        setTransformState(null);
        coelhoDropRef.current = 0;
        setCoelhoTransformHits(0);
        triggerTransformPuff('revert');

        if (tr.animal !== 'rato') setBattleMessage(`${TRANSFORM_LABELS[tr.animal]} voltou ao normal!`);
      } else {
        setTransformState({ ...tr, turnsLeft: tr.turnsLeft - 1 });
      }
    }
    if (healAuraTurns > 0) {
      const heal = Math.min(maxHearts, currentHearts + HEAL_AURA_PER_TURN);
      setCurrentHearts(heal);
      setHealAuraTurns(healAuraTurns - 1);
    }

    // Tick do status do MONSTRO (poison/burn/bleed/electric): dura no máx. 2 turnos.
    setMonsterStatusTurns(prev => {
      if (prev <= 0) return 0;
      const next = prev - 1;
      if (next <= 0) {
        setEffectLevel(0);
        setMonsterStatusUntil(0);
        setMonsterStatusTotal(0);
        setMonsterStatusType('');
      }
      return next;
    });

    if (currentQIndex < quest.questions.length - 1) {
      setCurrentQIndex(nextIndex);
    } else {
      finishGame(true, currentXp);
    }
  };

  const finishGame = async (isWin: boolean, finalXp: number, customMessage?: string) => {
    fatalityActiveRef.current = false;
    setWon(isWin);
    setGameState('result');
    if (customMessage) setErrorMessage(customMessage);
    const isAbandon = customMessage?.includes('abandonou');

    // Som de falha quando o jogador é derrotado (não no abandono voluntário)
    if (!isWin && !isAbandon) playFailSound();

    const isStudent = userData?.role === 'student' || !!userData?.studentViewActive;
    // Debug: admins testam recompensas recebendo XP/moedas/baú como se fossem alunos.
    // Também ignora tentativas antigas (admin que já foi aluno) para SEMPRE receber o baú no teste.
    const forceRewards = !!arena.forceRewards && (userData?.role === 'admin' || isSuperAdmin);
    const isEligibleForXP = (isStudent || forceRewards) && !isStudyMode;
    const isEligibleForChest = (forceRewards || (isStudent && !alreadyCompletedRef.current)) && !monsterFledRef.current; // Sem baú se o monstro fugiu
    
    setSaving(true);
    
    let actualXpGained = isEligibleForXP ? Math.floor(finalXp * xpMultiplier) : 0;
    let earnedCoins = Math.floor(actualXpGained * coinsMultiplier);
    const finalRewards = { coins: 0, items: [] as any[] };
    const globalGachaConfig = await fetchGlobalGachaConfig();

    if (isEligibleForChest) {
      if (isWin && quest?.chestConfig?.maxCoins && quest.chestConfig.maxCoins > 0) {
        const totalAttack = totalEquippedStats.attack;
        const chestBonus = Math.min(5, criticalHits) * totalAttack;
        const baseDropChance = quest.chestConfig.dropChance ?? 100;
        const finalDropChance = baseDropChance + chestBonus;
        
        const shouldDropChest = (Math.random() * 100) <= finalDropChance;

        if (shouldDropChest) {
          const max = quest.chestConfig.maxCoins;
          const min = Math.max(1, Math.floor(max * 0.1));
          finalRewards.coins = Math.floor(Math.random() * (max - min + 1)) + min;
          earnedCoins += finalRewards.coins;
          
          const wonSlots: { id: string, quantity: number, forgeLevel?: number }[] = [];
          const slotCount = selectedChestModel?.slot_count || (quest?.chestConfig as any)?.slotCount || 4;
          for (let i = 0; i < slotCount; i++) {
            const itemId = quest.chestConfig.itemIds?.[i];
            if (!itemId || itemId.trim() === '') continue;
            const configured = quest.chestConfig.slotChances?.[i];
            const defaultChance = i === 0 ? 50 : i === 1 ? 25 : i === 2 ? 10 : 5;
            const chance = Math.max(0.01, (configured ?? defaultChance) / 100);
            if (Math.random() <= chance) {
              wonSlots.push({ id: itemId, quantity: quest.chestConfig.itemQuantities?.[i] || 1, forgeLevel: quest.chestConfig.itemForgeLevels?.[i] || 0 });
            } else {
              break;
            }
          }
            
            if (wonSlots.length > 0) {
              const wonItemIds = wonSlots.map(s => s.id);
              const { data: snap } = await supabase.from('store_items').select('*').in('id', wonItemIds);
              const storeItemsMap = new Map();
              if (snap) snap.forEach(d => storeItemsMap.set(d.id, { id: d.id, ...d.data }));
              
              for (const slot of wonSlots) {
                const item = storeItemsMap.get(slot.id);
                if (!item) continue;
                
                const itemData = {
                  studentId: userData!.uid,
                  itemId: item.id,
                  itemTitle: item.title,
                  itemType: item.type,
                  itemImageUrl: item.imageUrl || '',
                  gameEffect: item.gameEffect || 'none',
                  usableInQuest: item.usableInQuest || false,
                  battleSoundUrl: (item as any).battleSoundUrl || '',
                  gameModelUrl: item.gameModelUrl || '',
                  modelTextureUrl: item.modelTextureUrl || '',
                  minecraftHeadValue: item.minecraftHeadValue || '',
                  quantity: slot.quantity,
                  equipped: false,
                  purchasedAt: Date.now(),
                  giftedBy: 'Baú do Desafio',
                  avatarPart: item.avatarPart || null,
                  itemCategory: item.itemCategory || 'none',
                  baseAttributeType: item.baseAttributeType || 'none',
                  baseAttributeValue: item.baseAttributeValue || 0,
                  modelTransforms: item.modelTransforms || null,
                  adds: item.type === 'equippable' ? rollItemAdds(item.gachaConfig, item.fixedAttributes, (item.useGlobalGacha ?? true) ? globalGachaConfig : undefined, getMaxAddsLimit(item.minRankRequired), { rollDamage: true }) : [],
                  minSalePrice: item.minSalePrice || 0,
                  forgeLevel: slot.forgeLevel || 0,
                  scrollChanceBonus: item.scrollChanceBonus ?? (item.gameEffect === 'blacksmith_scroll' ? 30 : null)
                };
                // "Inventário cheio": o item NÃO entra na mochila até liberar espaço.
                const chestSpace = await fetchUserInventorySpace(userData!.uid, userData);
                if (chestSpace.free <= 0) {
                  setBattleMessage('🎒 Inventário cheio! Algumas recompensas do baú não puderam ser guardadas.');
                } else {
                  await supabase.from('user_items').insert({
                    student_id: userData!.uid,
                    item_id: item.id,
                    equipped: false,
                    data: itemData
                  });
                  finalRewards.items.push({ ...item, quantity: slot.quantity });
                }
              }
            }
          }
        }

    // Drops coletados manualmente pelo jogador durante o combate na arena
    if (isWin && collectedBattleDropsRef.current.length > 0) {
      for (const collectedDrop of collectedBattleDropsRef.current) {
        finalRewards.items.push(collectedDrop);
      }
    }

    if (finalRewards.coins > 0 || finalRewards.items.length > 0) {
      setChestRewards(finalRewards);
      setShowChest(true);
    }
      
      // Log XP and Coins only if won
      if (isWin && (actualXpGained > 0 || earnedCoins > 0)) {
        // Recompensa VALIDADA NO SERVIDOR (anti-fraude via console): apply_quest_reward
        // confere tetos e anti-spam antes de aplicar.
        const { data: reward, error: rewardErr } = await supabase.rpc('apply_quest_reward', {
          p_student_id: userData!.uid,
          p_quest_id: quest?.id || '',
          p_earned_xp: actualXpGained,
          p_earned_coins: earnedCoins,
          p_reason: `Missão: ${quest?.title || ''}`
        });

        if (rewardErr) {
          // Fallback seguro: se a migration da função não rodou, usa o comportamento antigo.
          console.error("apply_quest_reward indisponível, usando fallback direto:", rewardErr);
          const updates: any = {};
          if (actualXpGained > 0) {
            updates.xp = (userData?.xp || 0) + actualXpGained;
            sessionCache.invalidate(CACHE_KEYS.xpHistory(userData!.uid));
          }
          if (earnedCoins > 0) updates.coins = (userData?.coins || 0) + earnedCoins;
          const { error: userErr } = await supabase.from('users').update(updates).eq('id', userData!.uid);
          if (userErr) console.error("Falha ao atualizar users:", userErr);
          updateUserDataLocally({ xp: updates.xp ?? userData?.xp, coins: updates.coins ?? userData?.coins });
        } else if (reward && reward.ok) {
          updateUserDataLocally({ xp: reward.xp, coins: reward.coins });
          if (actualXpGained > 0) sessionCache.invalidate(CACHE_KEYS.xpHistory(userData!.uid));
        } else if (reward && !reward.ok) {
          console.error("Recompensa rejeitada pelo servidor:", reward.error, reward);
        }
      }

      // PET equipado ganha/perde XP na batalha (Fase 4)
      if (isEligibleForXP && isWin && userData?.uid) {
        try {
          const { data: eqPet } = await supabase.from('pets').select('*').eq('student_id', userData.uid).eq('equipped', true).maybeSingle();
          if (eqPet) {
            let monsterXp = 50;
            try {
              if (monsterPresetIdRef.current) {
                const { data: ps } = await supabase.from('preset_skins').select('config').eq('id', monsterPresetIdRef.current).maybeSingle();
                const cfg = typeof (ps as any)?.config === 'string' ? JSON.parse((ps as any).config) : (ps as any)?.config;
                monsterXp = Math.max(0, Number(cfg?.stats?.xp) || 50);
              }
            } catch { /* noop */ }
            const sameSpecies = String((eqPet as any).species_name || '').toLowerCase() === String((quest as any)?.monsterName || '').toLowerCase();
            const res = applyPetBattleResult(eqPet as any, { monsterXp, sameSpecies });
            await savePet(res.pet);
            if (res.message) { try { setBattleMessage(res.message); } catch { /* noop */ } }
          }
        } catch { /* noop */ }
      }

      // Buffs and Debuffs only applied if eligible for XP
      if (isEligibleForXP) {
        const updates: any = {};
        const now = Date.now();
        
        const rankIdx = Math.max(0, RANKS.findIndex(r => r.name === userData?.lastSeenRank));
        const baseHearts = Math.max(3, 3 + Math.floor(rankIdx / 2));
        const bonusHearts = Math.floor(totalEquippedStats.vitality / 30);
        const mHearts = baseHearts + bonusHearts;
        const hpPerc = (currentHearts / mHearts) * 100;
        
        if (!isWin || currentHearts === 0) {
          updates.stunned_until = now + 10 * 60 * 1000;
          updates.happy_buff_until = null;
          updates.happy_buff_duration = null;
        } else if (hpPerc === 100) {
          let newDuration = 5;
          if (userData?.happyBuffUntil && userData.happyBuffUntil > now) {
            newDuration = (userData?.happyBuffDuration || 5) * 2;
          }
          updates.happy_buff_until = now + newDuration * 60 * 1000;
          updates.happy_buff_duration = newDuration;
          updates.stunned_until = null;
        } else {
          updates.happy_buff_until = null;
          updates.happy_buff_duration = null;
          updates.stunned_until = null;
        }
        
        await supabase.from('users').update(updates).eq('id', userData?.uid);
      }

      // Garantir que o HP final do jogo seja gravado em users e updateUserDataLocally
      if (!isStudyMode && (userData?.role === 'student' || !!userData?.studentViewActive)) {
        const finalHp = isWin ? currentHearts : 0;
        await updateUserHearts(finalHp);
      }
    }

    // Evolução do monstro quando o jogador é derrotado em uma missão normal
    if (!isWin && !isStudyMode && !isAbandon && monsterPresetIdRef.current) {
      const questBaseXp = (quest as any)?.rewardXp || (quest as any)?.xpReward || 50;
      evolveMonsterOnPlayerDefeat(monsterPresetIdRef.current, questBaseXp, monsterCombatStats).then(newStats => {
        if (newStats) setMonsterCombatStats(newStats);
      });
    }

    // Registro no Ranking de Dano do Ciclo Mensal
    if (maxHitDamageDealtRef.current > 0 && quest?.id && userData?.uid) {
      const bestWeapon = playerEquippedItems.find((i: any) =>
        i.itemCategory === 'attack' ||
        (i.baseAttributeType === 'attack' && (i.baseAttributeValue || 0) > 0) ||
        i.avatarPart === 'rightHand' ||
        i.avatarPart === 'hand'
      );
      saveQuestDamageRecord({
        questId: quest.id,
        tenantId: tenantId || userData.tenantId,
        studentId: userData.uid,
        studentName: userData.name || 'Guerreiro',
        characterName: userData.characterName || userData.name || 'Guerreiro',
        studentAvatar: userData.photoURL || '',
        avatarConfig: userData.avatarConfig,
        equippedItems: playerEquippedItems,
        studentXp: userData.xp || 0,
        studentClassId: userData.classId,
        maxDamageHit: maxHitDamageDealtRef.current,
        totalDamageDealt: totalDamageDealtRef.current,
        weaponTitle: bestWeapon?.itemTitle,
        criticalHitsCount: criticalHits,
      });
    }

    // Save Attempt only for students (admins shouldn't pollute the logs)
    if (userData?.role === 'student' || !!userData?.studentViewActive) {
      const { error: attemptErr } = await supabase.from('quest_attempts').insert({
        quest_id: quest?.id,
        student_id: userData.uid,
        status: isWin ? 'completed' : 'failed',
        data: {
          answers: studentAnswers.current,
          isStudyMode: isStudyMode,
          earned_xp: (isWin && isEligibleForXP) ? finalXp : 0,
          questTitle: quest?.title || ''
        }
      });
      
      if (attemptErr) console.error("Falha ao registrar quest_attempts:", attemptErr);
      
      // Invalida o cache de tentativas para que o Dashboard atualize os botões de missão
      if (isWin || isAbandon) sessionCache.invalidate(CACHE_KEYS.questAttempts(userData.uid));
    }

    setSaving(false);
  };

  const handleAbandon = async () => {
    // Para toda a música/sons (ex.: música de vitória que começou no golpe final)
    try { fadeOutAllSounds(200); } catch {}
    if (gameState === 'playing' && !isStudyMode && (userData?.role === 'student' || !!userData?.studentViewActive)) {
      const confirmed = await showConfirm("Tem certeza que deseja abandonar? Você perderá 1 vida e receberá penalidade de XP para as perguntas não respondidas. A missão será encerrada permanentemente!");
      if (!confirmed) {
        return;
      }
      
      let newHearts = currentHearts;
      if (newHearts > 0) {
        newHearts -= 1;
        await updateUserHearts(newHearts);
      }

      const remainingQuestions = quest!.questions.length - currentQIndex;
      const basePenalty = remainingQuestions * quest!.xpPenaltyPerRetry;
      const actualPenalty = calculatePenalty(basePenalty);
      const finalXp = Math.max(0, currentXp - actualPenalty);
      
      finishGame(false, finalXp, `Você abandonou a missão. Recebeu apenas ${finalXp} XP (penalidade aplicada).`);
    } else {
      exitToCamp();
    }
  };

  const collectCoin = (coin: { id: number; x: number; y: number; value: number }) => {
    if (!userData) return;
    // Recompensa VALIDADA NO SERVIDOR (teto + anti-spam)
    supabase.rpc('collect_combat_coin', { p_student_id: userData.uid, p_value: coin.value }).then(({ data, error }) => {
      if (error) {
        console.error("collect_combat_coin:", error);
      } else if (data && data.ok) {
        userData.coins = data.coins;
      }
    });
    setDroppedCoins(prev => prev.filter(c => c.id !== coin.id));
    setCoinPops(prev => [...prev, { id: Date.now() + Math.random(), x: coin.x, y: coin.y, value: coin.value }]);
    // Som de coleta da moeda (coinSoundUrl da moeda ativa ou blip padrão)
    playCoinCollect((activeCoinModel as any)?.coinSoundUrl);
  };

  // Recupera uma moeda perdida do jogador (clicada antes de sumir, em até 3s)
  const collectLostCoin = (coin: { id: number; x: number; y: number; value: number }) => {
    const value = playerLostCoinsRef.current[coin.id] ?? coin.value ?? 0;
    delete playerLostCoinsRef.current[coin.id];
    setFallingCoins(prev => prev.filter(c => c.id !== coin.id));
    setCoinPops(prev => [...prev, { id: Date.now() + Math.random(), x: coin.x, y: coin.y, value }]);
    playCoinCollect((activeCoinModel as any)?.coinSoundUrl);
    if (!userData?.uid) return;
    supabase.rpc('collect_combat_coin', { p_student_id: userData.uid, p_value: value }).then(({ data, error }) => {
      if (error) { console.error('collect_combat_coin (recuperação):', error); }
      else if (data && data.ok) { userData.coins = data.coins; updateUserDataLocally({ coins: data.coins }); }
    });
  };

  const dropCoins = (isCrit = false) => {
    if (!economySettings?.coinsDropInCombat) return;
    const tr = transformRef.current;
    // Porco enfurecido NÃO dropa moedas
    if (tr?.animal === 'porco' && tr.enraged) return;
    // Coelho: o drop DOBRA a cada golpe recebido (quantidade E valor) — generoso
    const coelhoMult = tr?.animal === 'coelho' ? Math.pow(2, coelhoDropRef.current) : 1;
    // Som quando as moedas CAEM no chão (coinSoundUrl da moeda ativa ou blip padrão)
    playCoinCollect((activeCoinModel as any)?.coinSoundUrl);
    const cfg = combatCoinConfigRef.current;
    let dropped: number;

    if (cfg.minCoins && cfg.maxCoins) {
      // Aleatório entre o MÍNIMO e o MÁXIMO configurados (sem bônus fixo de patente)
      const minC = Math.max(1, Math.floor(cfg.minCoins));
      const maxC = Math.max(minC, Math.floor(cfg.maxCoins));
      dropped = Math.floor(Math.random() * (maxC - minC + 1)) + minC;
    } else {
      // Sem config da missão → fallback baseado na patente
      const rankObj = getRankForXp(userData?.xp || 0);
      const rankIndex = Math.max(1, RANKS.findIndex(r => r.name === rankObj.name));
      dropped = Math.floor(Math.random() * rankIndex) + 1;
    }

    // Golpe crítico DOBRA o drop de moedas (e coelho também, exponencial por golpe)
    if (isCrit) dropped = dropped * 2;
    dropped = dropped * coelhoMult;

    const minV = Math.max(1, cfg.minValue ?? 1);
    const maxV = Math.max(minV, cfg.maxValue ?? minV);

    // Moedas caem espalhadas dentro do retângulo (grade + jitter, sem enfileirar).
    const cX = arenaDebug?.coinAreaX ?? 0;
    const cY = arenaDebug?.coinAreaY ?? (arenaRenderMode === '3d' ? 48 : 0);
    const cW = arenaDebug?.coinAreaW ?? 0;
    const cH = arenaDebug?.coinAreaH ?? 0;
    const padX = cW > 0 ? Math.min(4, cW * 0.15) : 0;
    const padY = cH > 0 ? Math.min(4, cH * 0.2) : 0;
    const n = Math.min(dropped, 8);
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const newCoins = Array.from({ length: n }).map((_, i) => {
      const gx = i % cols;
      const gy = Math.floor(i / cols);
      const jit = () => (Math.random() - 0.5) * 0.7;
      const x = Math.min(cX + cW - padX, Math.max(cX + padX,
        cX + padX + (((gx + 0.5) / cols) + jit() / cols) * Math.max(0, cW - padX * 2)));
      const y = arenaRenderMode === '3d'
        ? cY + ((gy + 0.5) / rows) * Math.max(0, cH) + jit() * 2
        : Math.min(cY + cH - padY, Math.max(cY + padY,
            cY + padY + (((gy + 0.5) / rows) + jit() / rows) * Math.max(0, cH - padY * 2)));
      return {
        id: Date.now() + i,
        x,
        y,
        value: Math.floor(((Math.random() * (maxV - minV + 1)) + minV) * coelhoMult)
      };
    });
    setDroppedCoins(prev => [...prev, ...newCoins]);
    setCoinsToRescue(dropped);
    setTimeout(() => setCoinsToRescue(null), 2500);
  };

  const checkAndDropMonsterItem = () => {
    if (!quest?.monsterDrops || quest.monsterDrops.length === 0) return;
    const candidates = quest.monsterDrops.filter((d: any) => d.itemId && !droppedBattleItemIdsRef.current.has(d.itemId));
    if (candidates.length === 0) return;

    // Embaralha para que qualquer item configurado tenha chance justa
    const shuffled = [...candidates].sort(() => Math.random() - 0.5);

    for (const drop of shuffled) {
      const roll = Math.random() * 100;
      if (roll <= drop.dropChance) {
        const itemData = monsterStoreItemsMapRef.current.get(drop.itemId);
        if (!itemData) continue;

        // Marca como dropado nesta batalha (garante que caia apenas 1 por vez e não duplique)
        droppedBattleItemIdsRef.current.add(drop.itemId);

        const _padX = (arenaDebug?.coinAreaW ?? 0) > 0 ? Math.min(4, (arena.coinAreaW) * 0.15) : 0;
        const _padY = (arenaDebug?.coinAreaH ?? 0) > 0 ? Math.min(4, (arena.coinAreaH) * 0.2) : 0;
        const dropX = (arenaDebug?.coinAreaX != null && (arena.coinAreaW ?? 0) > 0)
          ? (arena.coinAreaX + _padX + Math.random() * Math.max(0, arena.coinAreaW - _padX * 2))
          : (60 + Math.random() * 25);
        const dropY = (arenaDebug?.coinAreaY != null && (arena.coinAreaH ?? 0) > 0)
          ? (arenaRenderMode === '3d' ? arena.coinAreaY : (arena.coinAreaY + _padY + Math.random() * Math.max(0, arena.coinAreaH - _padY * 2)))
          : (arenaRenderMode === '3d' ? (48 + Math.random() * 8) : (75 + Math.random() * 12));

        const newDrop: DroppedBattleItem = {
          id: `drop-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          itemId: drop.itemId,
          title: itemData.title || itemData.name || 'Item Misterioso',
          imageUrl: itemData.imageUrl || itemData.image_url || '',
          rarity: itemData.rarity || 'common',
          x: dropX,
          y: dropY,
          dropData: itemData,
          createdAt: Date.now()
        };

        setDroppedBattleItems(prev => [...prev, newDrop]);
        playCoinCollect((activeCoinModel as any)?.coinSoundUrl);
        // Regra "apenas 1 por vez": interrompe imediatamente após o primeiro sorteado
        break;
      }
    }
  };

  const collectBattleItem = async (drop: DroppedBattleItem) => {
    setDroppedBattleItems(prev => prev.filter(d => d.id !== drop.id));
    setItemPops(prev => [
      ...prev,
      { id: Date.now() + Math.random(), x: drop.x, y: drop.y, title: drop.title, rarity: drop.rarity }
    ]);
    playCoinCollect((activeCoinModel as any)?.coinSoundUrl);
    collectedBattleDropsRef.current.push({ ...drop.dropData, quantity: 1, isMonsterDrop: true });

    if (userData?.uid && !isStudyMode) {
      recordBestiaryDropDiscovery(userData.uid, drop.itemId || drop.dropData?.id).catch(() => {});
      try {
        const globalGachaConfig = await fetchGlobalGachaConfig();
        const item = drop.dropData;
        const itemData = {
          studentId: userData.uid,
          itemId: item.id,
          itemTitle: item.title || item.name || 'Item Dropado',
          itemType: item.type || 'other',
          itemImageUrl: item.imageUrl || item.image_url || '',
          gameEffect: item.gameEffect || 'none',
          usableInQuest: item.usableInQuest || false,
          gameModelUrl: item.gameModelUrl || '',
          modelTextureUrl: item.modelTextureUrl || '',
          minecraftHeadValue: item.minecraftHeadValue || '',
          quantity: 1,
          equipped: false,
          purchasedAt: Date.now(),
          giftedBy: `Drop de Monstro (${quest?.monsterName || 'Desconhecido'})`,
          avatarPart: item.avatarPart || null,
          itemCategory: item.itemCategory || 'none',
          baseAttributeType: item.baseAttributeType || 'none',
          baseAttributeValue: item.baseAttributeValue || 0,
          modelTransforms: item.modelTransforms || null,
          adds: item.type === 'equippable' ? rollItemAdds(item.gachaConfig, item.fixedAttributes, (item.useGlobalGacha ?? true) ? globalGachaConfig : undefined, getMaxAddsLimit(item.minRankRequired), { rollDamage: true }) : [],
          forgeLevel: drop.dropData?.forgeLevel || 0,
          scrollChanceBonus: item.scrollChanceBonus ?? (item.gameEffect === 'blacksmith_scroll' ? 30 : null)
        };
        await supabase.from('user_items').insert({
          student_id: userData.uid,
          item_id: item.id,
          equipped: false,
          data: itemData
        });
      } catch (err) {
        console.error("Erro ao registrar drop de monstro no mobile:", err);
      }
    }
  };

  // Pet equipado coleta automaticamente moedas e itens dropados no chão da batalha!
  useEffect(() => {
    if (!battlePet) return;
    if (droppedCoins.length === 0 && droppedBattleItems.length === 0) return;
    const timers: any[] = [];
    // Inicia a corrida do pet até o lado dos drops antes da coleta
    timers.push(setTimeout(() => setPetCollectTick(t => t + 1), 450));
    droppedCoins.forEach((coin, idx) => {
      timers.push(setTimeout(() => {
        collectCoin(coin);
      }, 950 + idx * 130));
    });
    droppedBattleItems.forEach((itemDrop, idx) => {
      timers.push(setTimeout(() => {
        collectBattleItem(itemDrop);
      }, 1150 + idx * 180));
    });
    return () => { timers.forEach(t => clearTimeout(t)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battlePet?.id, droppedCoins.length, droppedBattleItems.length]);

  // SANGRAMENTO DO RATO (CUMULATIVO) e VENENO DO SAPO no JOGADOR.
  // Cada pilha de sangramento dura 2 turnos (ações de ataque) e drena 0,5 coração por
  // tick; 2 pilhas drenam 1 coração por tick. O veneno dura 3 turnos e drena 0,5/tick.
  const bleedsRef = useRef(playerBleeds);
  useEffect(() => { bleedsRef.current = playerBleeds; }, [playerBleeds]);
  const poisonRef = useRef(playerPoisonTurns);
  useEffect(() => { poisonRef.current = playerPoisonTurns; }, [playerPoisonTurns]);

  // Consome 1 turno de sangramento/veneno/fogo/raio a cada ação de ataque (não é ação de ataque)
  const burnRef = useRef(playerBurnTurns);
  useEffect(() => { burnRef.current = playerBurnTurns; }, [playerBurnTurns]);
  const electricRef = useRef(playerElectricTurns);
  useEffect(() => { electricRef.current = playerElectricTurns; }, [playerElectricTurns]);

  const advanceStatusTurns = () => {
    setPlayerBleeds(prev => prev.map(b => ({ ...b, turns: b.turns - 1 })).filter(b => b.turns > 0));
    setPlayerPoisonTurns(t => Math.max(0, t - 1));
    setPlayerBurnTurns(t => Math.max(0, t - 1));
    setPlayerElectricTurns(t => Math.max(0, t - 1));
  };

  // Expira os status NEGATIVOS pelo TEMPO calculado (barra acima da cabeça esvazia).
  // Quando o tempo acaba, remove o efeito e zera os turns correspondentes.
  useEffect(() => {
    if (gameState !== 'playing') return;
    const id = setInterval(() => {
      const now = Date.now();
      setPlayerStatusUntil(prev => {
        const expired: string[] = [];
        const next: Record<string, number> = {};
        for (const k of Object.keys(prev)) {
          if (now >= prev[k]) expired.push(k);
          else next[k] = prev[k];
        }
        if (expired.length) {
          if (expired.includes('poison')) setPlayerPoisonTurns(0);
          if (expired.includes('burn')) setPlayerBurnTurns(0);
          if (expired.includes('electric')) setPlayerElectricTurns(0);
          if (expired.includes('bleed')) setPlayerBleeds([]);
        }
        return expired.length ? next : prev;
      });
    }, 200);
    return () => clearInterval(id);
  }, [gameState]);

  // Expira o efeito ativo no MONSTRO pelo tempo calculado (barra acima do nome esvazia).
  useEffect(() => {
    if (gameState !== 'playing' || monsterStatusUntil === 0) return;
    const id = setInterval(() => {
      if (Date.now() >= monsterStatusUntil) {
        setMonsterStatusUntil(0);
        setMonsterStatusTotal(0);
        setMonsterStatusType('');
        setMonsterStatusTurns(0);
        setEffectLevel(0);
        clearInterval(id);
      }
    }, 200);
    return () => clearInterval(id);
  }, [gameState, monsterStatusUntil]);

  // Aplica um efeito de MONSTRO no jogador (melee/ranged/special configurados).
  const applyMonsterEffectToPlayer = (effect: string, damageInflicted: number = 1) => {
    if (!effect || effect === 'none') return;
    // Aplica a duração (em tempo) do status com base nos atributos do monstro.
    const applyStatus = (key: string, turns: number) => {
      const durationMs = rollStatusDurationMs(monsterCombatStats);
      const until = Date.now() + durationMs;
      setPlayerStatusUntil(prev => ({ ...prev, [key]: until }));
      setPlayerStatusTotal(prev => ({ ...prev, [key]: durationMs }));
      switch (key) {
        case 'poison': setPlayerPoisonTurns(turns); break;
        case 'burn': setPlayerBurnTurns(turns); break;
        case 'electric': setPlayerElectricTurns(turns); break;
        case 'bleed':
          setPlayerBleeds(prev => [...prev, { id: Date.now() + Math.random(), turns, x: 50, y: 40 }]);
          break;
      }
    };
    switch (effect) {
      case 'bleed': {
        const w = rollBleedWound('monstro');
        const durationMs = rollStatusDurationMs(monsterCombatStats);
        const until = Date.now() + durationMs;
        setPlayerStatusUntil(prev => ({ ...prev, bleed: until }));
        setPlayerStatusTotal(prev => ({ ...prev, bleed: durationMs }));
        setPlayerBleeds(prev => [...prev, { id: Date.now() + Math.random(), turns: 2, x: w.x, y: w.y }]);
        break;
      }
      case 'poison': applyStatus('poison', 3); break;
      case 'burn': applyStatus('burn', 3); break;
      case 'electric': applyStatus('electric', 3); break;
      case 'freeze': setPlayerFrozenAt(Date.now() + 1800); break;
      case 'impact':
        setArenaQuake(true);
        setTimeout(() => setArenaQuake(false), 800);
        break;
      case 'transform': break;
      case 'heal': {
        // Monstro se cura: restaura vida com base na porcentagem do dano infligido e no nível do monstro
        const monsterLvl = Math.max(1, monsterCombatStats?.level || 1);
        const { healAmount } = calculateMonsterHealFromDamage(damageInflicted, monsterLvl);
        setMonsterHeartFrac(1);
        setMonsterHealPulse(true);
        setTimeout(() => setMonsterHealPulse(false), 2000);
        // Exibe a recuperação como número flutuante positivo em verde água sobre o monstro
        spawnFloatingDamage(healAmount, false, 'monster', false, true);
        break;
      }
    }
  };

  // @ts-ignore
  // Rola qual golpe o monstro vai usar no ataque (melee/ranged/special) e aplica.
  const rollMonsterAttack = () => {
    const a = monsterAttacks;
    const roll = Math.random();
    const remaining = quest?.questions.length ? (quest.questions.length - currentQIndex) / quest.questions.length : 1;
    if (a.heal?.enabled && remaining <= a.heal.threshold && Math.random() < 0.4) {
      applyMonsterEffectToPlayer('heal', 1);
      return;
    }
    if (a.ranged?.enabled && roll < 0.4) {
      setMonsterProjectile({ id: Date.now(), effect: a.ranged.effect || 'none', start: Date.now() });
      setTimeout(() => applyMonsterEffectToPlayer(a.ranged?.effect || 'none'), 1450);
      return;
    }
    if (a.special?.enabled && roll < 0.75) {
      setMonsterSpecialActive(true);
      setMonsterSpecialAnim(a.special?.animation || '');
      setTimeout(() => {
        applyMonsterEffectToPlayer(a.special?.effect || 'none');
        setMonsterSpecialActive(false);
        setMonsterSpecialAnim('');
      }, 1300);
      return;
    }
    applyMonsterEffectToPlayer(a.melee.effect);
  };

  // DANO CONTÍNUO (sangramento + veneno + fogo + raio) — consequência dos ataques
  useEffect(() => {
    const active = playerBleeds.length > 0 || playerPoisonTurns > 0 || playerBurnTurns > 0 || playerElectricTurns > 0;
    if (gameState !== 'playing' || !active) return;
    const iv = setInterval(() => {
      if (fatalityActiveRef.current) {
        clearInterval(iv);
        return;
      }
      const bleedCount = bleedsRef.current.length;
      const poisonOn = poisonRef.current > 0;
      const burnOn = burnRef.current > 0;
      const electricOn = electricRef.current > 0;
      if (bleedCount === 0 && !poisonOn && !burnOn && !electricOn) return;
      const total = bleedCount * 0.5 + (poisonOn ? 0.5 : 0) + (burnOn ? 0.5 : 0) + (electricOn ? 0.5 : 0);
      const hp = heartsRef.current;
      if (hp <= total) {
        if (fatalityActiveRef.current) return;
        setPlayerBleeds([]);
        setPlayerPoisonTurns(0);
        setPlayerBurnTurns(0);
        setPlayerElectricTurns(0);
        setPlayerStatusUntil({});
        setPlayerStatusTotal({});
        triggerFatality(false, 0);
        return;
      }
      if (fatalityActiveRef.current) return;
      const newHearts = Math.max(0, hp - total);
      // O hurt do dano contínuo NÃO pode cortar o ataque: só aparece se o personagem
      // está idle (o dano em si sempre acontece).
      if (playerAnimRef.current === 'idle') {
        const seq = animSeqRef.current;
        setPlayerAnim('hurt');
        playPlayerDamageSound();
        setTimeout(() => { if (animSeqRef.current === seq) setPlayerAnim('idle'); }, 600);
      } else {
        playPlayerDamageSound();
      }
      drainHeartsAnimated(newHearts, () => {
        if ((userData?.role === 'student' || !!userData?.studentViewActive) && !isStudyMode) {
          updateUserHearts(newHearts);
        }
      });
      // Perde moedas junto com o sangue (sempre, no sangramento do rato)
      if (userData?.uid && bleedCount > 0) {
        const lostCoins = bleedCount * (1 + Math.floor(Math.random() * 3));
        const currentCoins = userData.coins || 0;
        const newCoins = Math.max(0, currentCoins - lostCoins);
        supabase.from('users').update({ coins: newCoins }).eq('id', userData.uid).then(({ error }) => { if (error) console.error(error); });
        updateUserDataLocally({ coins: newCoins });
      }
    }, 3200);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState, playerBleeds.length > 0, playerPoisonTurns > 0, playerBurnTurns > 0, playerElectricTurns > 0]);

// DEGELO: o HP do gelo drena 1 por SEGUNDO REAL (300 = 300s = 5 min); ao zerar, o
// gelo derrete (Three) e liberta o monstro (sem despedaçar — derretimento normal).
  useEffect(() => {
    if (!frozen || gameState !== 'playing') return;
    const iv = setInterval(() => {
      const cur = iceHpRef.current;
      if (cur <= 0) return;
      const next = cur - 1;
      if (next <= 0) {
        iceHpRef.current = 0;
        setIceHp(0);
        setIceMaxHp(0);
        setFrozen(false);
        setEffectLevel(0);
        setMonsterStatusUntil(0);
        setMonsterStatusTotal(0);
        setMonsterStatusType('');
      } else {
        iceHpRef.current = next;
        setIceHp(next);
      }
    }, 1000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frozen, iceMaxHp, gameState]);

  // VENENO/SANGRAMENTO: drena o coração, pisca em vermelho e dropa moedas extras.
  useEffect(() => {
    if (gameState !== 'playing' || (damageEffect !== 'poison' && damageEffect !== 'bleed') || effectLevel === 0) return;
    const iv = setInterval(() => {
      // Dano de veneno/sangramento pintado no próprio modelo (tint 3D), não com CSS.
      setMonsterHitFlash(true);
      setTimeout(() => setMonsterHitFlash(false), 300);
      setMonsterHeartFrac(f => Math.max(0.06, f - 0.18));
      if (!frozen) playMonsterDamageSound();
      if (economySettings?.coinsDropInCombat) {
        // Dropa dentro da ÁREA de moedas configurada (não em posição fixa).
        const cX = arena.coinAreaX ?? 50;
        const cY = arena.coinAreaY ?? 70;
        const cW = arena.coinAreaW ?? 80;
        const cH = arena.coinAreaH ?? 30;
        const extra = Array.from({ length: 1 + Math.floor(Math.random() * 3) }).map((_, i) => ({
          id: Date.now() + Math.random() * 1000 + i,
          x: cX + Math.random() * cW,
          y: cY + Math.random() * cH,
          value: Math.max(1, Math.floor(Math.random() * (economySettings.maxCoinsValue || 3)) + 1)
        }));
        setDroppedCoins(prev => [...prev, ...extra]);
      }
    }, 5000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState, damageEffect, effectLevel]);

  // FOGO/SANGRAMENTO: moedas caídas queimam/somem após ~4s.
  useEffect(() => {
    if (gameState !== 'playing' || (damageEffect !== 'burn' && damageEffect !== 'bleed')) return;
    const iv = setInterval(() => {
      setDroppedCoins(prev => prev.filter(c => Date.now() - c.id < 4000));
    }, 1000);
    return () => clearInterval(iv);
  }, [gameState, damageEffect, effectLevel]);

  // ESTRONDO: a cada acerto, uma parte aleatória do corpo CAI (a cabeça fica por último).
  // 1% de chance do TRONCO cair PRIMEIRO → vantagem de eliminar 1 alternativa por questão;
  // nesse caso os braços caem junto com o tronco.
  useEffect(() => {
    if (damageEffect !== 'impact' || effectLevel === 0) return;
    const already = fallenPartsRef.current;
    const isFirst = already.length === 0;
    if (isFirst && Math.random() < 0.01) {
      fallenPartsRef.current = ['body', 'leftArm', 'rightArm'];
      setTorsoAdvantage(true);
      setBattleMessage('💥 O tronco do monstro desabou! Vantagem: elimina 1 alternativa por questão.');
      return;
    }
    const available = ['leftLeg', 'rightLeg', 'leftArm', 'rightArm', 'body'].filter(p => !already.includes(p));
    if (available.length > 0) {
      const pick = available[Math.floor(Math.random() * available.length)];
      fallenPartsRef.current = [...already, pick];
    }
  }, [effectLevel, damageEffect]);

  // Mede a posição do canvas do monstro em REPOUSO para posicionar a camada estática
  // das partes caídas (fica parada no chão mesmo durante ataques/dano).
  useEffect(() => {
    const sync = () => {
      const arena = arenaRef.current;
      const wrap = monsterCharWrapRef.current;
      if (!arena || !wrap) return;
      const aRect = arena.getBoundingClientRect();
      // Mede o CANVAS real do boneco (área exata onde as partes aparecem no canvas principal).
      const target = wrap.querySelector('canvas') || wrap;
      const wRect = target.getBoundingClientRect();
      setFallenLayerBox({ left: wRect.left - aRect.left, top: wRect.top - aRect.top, width: wRect.width, height: wRect.height });
    };
    const isRest = !monsterAnim?.startsWith('attack') && monsterAnim !== 'hurt' && monsterAnim !== 'attack-fatal' && monsterAnim !== 'attack-fatal-slow' && !monsterAnim?.startsWith('death-');
    if (isRest) sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [monsterAnim, arenaDebug, currentQIndex]);

  // Detecta se a pergunta ou alguma das alternativas possui figuras/imagens
  const currentQuestion = quest?.questions[currentQIndex];
  const hasQuestionFigure = Boolean(
    (currentQuestion?.imageUrl && currentQuestion.imageUrl.trim() !== '') ||
    (currentQuestion?.title && /<img\b[^>]*>/i.test(currentQuestion.title))
  );
  const hasOptionsFigure = Boolean(
    currentQuestion?.options?.some(opt => 
      (opt.imageUrl && opt.imageUrl.trim() !== '') ||
      (opt.text && /<img\b[^>]*>/i.test(opt.text))
    )
  );
  const hasFigures = hasQuestionFigure || hasOptionsFigure;
  const showAnswersBelow = answersBelow || hasFigures;

  // Decide se as alternativas ficam sobre os bonecos → move para baixo da arena.
  useLayoutEffect(() => {
    if (gameState !== 'playing') return;
    if (hasFigures) {
      setAnswersBelow(true);
      return;
    }
    setAnswersBelow(false);
    const measure = () => {
      const titleEl = questionTitleRef.current;
      const optionsEl = questionOptionsRef.current;
      const playerEl = playerSideRef.current;
      const monsterEl = monsterSideRef.current;
      if (!titleEl || !optionsEl) return;
      const titleBottom = titleEl.getBoundingClientRect().bottom;
      const optionsHeight = optionsEl.getBoundingClientRect().height || 0;
      // Topo do CONTAINER DO AVATAR (corpo), não do wrapper (nome/balões).
      const tops: number[] = [];
      const pAv = playerEl?.querySelector('.quest-arena-avatars');
      const mAv = monsterEl?.querySelector('.quest-arena-avatars');
      if (pAv) tops.push(pAv.getBoundingClientRect().top);
      if (mAv) tops.push(mAv.getBoundingClientRect().top);
      if (tops.length === 0) return;
      // Margem de 15px para evitar tocar nos nomes e corações dos personagens
      setAnswersBelow(titleBottom + optionsHeight > Math.min(...tops) - 15);
    };
    const raf = requestAnimationFrame(measure);
    const timers = [120, 450, 900, 1600].map(t => setTimeout(measure, t));
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(() => measure());
    if (questionTitleRef.current) ro.observe(questionTitleRef.current);
    if (questionOptionsRef.current) ro.observe(questionOptionsRef.current);
    return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); window.removeEventListener('resize', measure); ro.disconnect(); };
  }, [gameState, currentQIndex, hasFigures, arenaDebug, feedback, eliminatedOptions.length]);

  const handleUsePowerup = async (item: UserItem) => {
    if (gameState !== 'playing') {
      showToast("Você só pode usar itens durante a batalha!", "warning");
      return;
    }

    // Resolve configuração audiovisual modular do item
    const effectConfig = resolveConsumableEffect({
      itemTitle: item.itemTitle,
      gameEffect: item.gameEffect,
      consumableAnimPreset: item.consumableAnimPreset,
      consumableEffectColor: item.consumableEffectColor,
      useSoundUrl: item.useSoundUrl
    });

    let targetOptionIndex: number | undefined = undefined;
    
    if (item.gameEffect === 'remove_wrong') {
      const q = quest!.questions[currentQIndex];
      const correctIdx = q.correctIndex;
      const wrongIndices = q.options
        .map((_, i) => (i !== correctIdx && !eliminatedOptions.includes(i) ? i : -1))
        .filter(i => i !== -1);
      
      if (wrongIndices.length === 0) {
        showToast("Não há mais opções erradas para remover!", "info");
        return;
      }
      const randomWrong = wrongIndices[Math.floor(Math.random() * wrongIndices.length)];
      targetOptionIndex = randomWrong;

      // Se não for efeito de raio/projétil, elimina de imediato
      if (effectConfig.category !== 'projectile_strike') {
        setEliminatedOptions(prev => prev.includes(randomWrong) ? prev : [...prev, randomWrong]);
        setBattleMessage('✨ Amuleto usado! Uma opção errada foi eliminada!');
      }
      
    } else if (item.gameEffect === 'add_time') {
      setTimeLeft(prev => prev + 30);
      setBattleMessage('⏳ Ampulheta usada! +30 segundos adicionados!');
      
    } else if (item.gameEffect === 'extra_life') {
      setHasShield(true);
      setBattleMessage('🛡️ Escudo ativado! Você está protegido contra o próximo erro!');
      
    } else if (item.gameEffect === 'restore_hp') {
      const maxHearts = calculatedMaxHearts;
      
      if (currentHearts >= maxHearts) {
         showToast("Sua vida já está cheia!", "info");
         return;
      }
      
      setCurrentHearts(maxHearts);
      setBattleMessage('💖 Elixir usado! Sua vida foi totalmente restaurada!');
      
      if (!isStudyMode) {
        updateUserHearts(maxHearts);
      }
    } else if (item.gameEffect === 'heal_1_hp') {
      const maxHearts = calculatedMaxHearts;
      
      if (currentHearts >= maxHearts) {
         showToast("Sua vida já está cheia!", "info");
         return;
      }
      
      const newHearts = Math.min(maxHearts, currentHearts + 1);
      setCurrentHearts(newHearts);
      const isFood = (item.itemTitle || '').toLowerCase().includes('carne') || (item.itemTitle || '').toLowerCase().includes('comida') || effectConfig.presetId === 'eat_food';
      setBattleMessage(isFood ? '🍖 Alimento consumido! +1 coração recuperado!' : '🧪 Poção de Vida usada! +1 coração recuperado!');
      
      if (!isStudyMode) {
        updateUserHearts(newHearts);
      }
    } else if (item.gameEffect === 'cure_bleed') {
      if (playerBleeds.length === 0) {
        showToast("Você não está sangrando!", "info");
        return;
      }
      setPlayerBleeds([]);
      setPlayerStatusUntil(prev => { const n = { ...prev }; delete n.bleed; return n; });
      setBattleMessage('🩹 Bandagem aplicada! O sangramento foi estancado!');
    } else if (item.gameEffect === 'cure_poison') {
      if (playerPoisonTurns <= 0) {
        showToast("Você não está envenenado!", "info");
        return;
      }
      setPlayerPoisonTurns(0);
      setPlayerStatusUntil(prev => { const n = { ...prev }; delete n.poison; return n; });
      setBattleMessage('🧪 Antídoto usado! O veneno foi removido!');
    } else if (item.gameEffect === 'cure_freeze') {
      setBattleMessage('☕ Chá quente! Você se descongelou!');
    } else if (item.gameEffect === 'cure_burn') {
      setPlayerBurnTurns(0);
      setPlayerStatusUntil(prev => { const n = { ...prev }; delete n.burn; return n; });
      setBattleMessage('🧴 Pomada aplicada! O fogo foi apagado!');
    } else if (item.gameEffect === 'cure_electric') {
      setPlayerElectricTurns(0);
      setPlayerStatusUntil(prev => { const n = { ...prev }; delete n.electric; return n; });
      setBattleMessage('🛡️ Isolante! O choque elétrico foi eliminado!');
    }

    // Toca som do consumível (sintetizado nativo ou customizado do Audio Bank)
    playConsumableSound(effectConfig.soundType, effectConfig.customSoundUrl);

    // Dispara animação visual do item consumível
    setActiveConsumableAnim({
      id: 'anim_' + Date.now(),
      presetId: effectConfig.presetId,
      category: effectConfig.category,
      primaryColor: effectConfig.primaryColor,
      secondaryColor: effectConfig.secondaryColor,
      glowColor: effectConfig.glowColor,
      scale: effectConfig.scale,
      itemTitle: item.itemTitle,
      itemImageUrl: item.itemImageUrl,
      targetOptionIndex,
      onImpact: () => {
        if (targetOptionIndex !== undefined) {
          setEliminatedOptions(prev => prev.includes(targetOptionIndex!) ? prev : [...prev, targetOptionIndex!]);
          setBattleMessage('✨ Uma opção errada foi estilhaçada!');
        }
      }
    });
    
    // Consumir 1 unidade do item no banco (se não estiver em modo de estudo)
    if (!isStudyMode && userData?.uid) {
      try {
        const targetDocId = item.id;
        const { data: rowSnap } = await supabase.from('user_items').select('data').eq('id', targetDocId).maybeSingle();
        const rowData = (rowSnap?.data as any) || {};
        const currentQty = Number(rowData.quantity) || 1;
        
        if (currentQty > 1) {
          await supabase.from('user_items').update({
            data: { ...rowData, quantity: currentQty - 1 }
          }).eq('id', targetDocId);
        } else {
          await supabase.from('user_items').delete().eq('id', targetDocId);
        }
      } catch (err) {
        console.error('Erro ao consumir item do inventário:', err);
      }
    }

    // Atualiza estado local dos powerups decrementando a contagem
    setPowerups(prev => {
      return prev.map(p => {
        if (p.id === item.id) {
          const newCount = (p.count || 1) - 1;
          if (newCount <= 0) return null;
          
          const nextDocIds = (p.docIds || []).slice();
          let nextId = p.id;
          const currentQty = (p.quantity || 1) - 1;
          
          if (currentQty <= 0 && nextDocIds.length > 1) {
            nextDocIds.shift();
            nextId = nextDocIds[0] || p.id;
          }
          
          return {
            ...p,
            id: nextId,
            count: newCount,
            quantity: Math.max(1, currentQty),
            docIds: nextDocIds
          };
        }
        return p;
      }).filter(Boolean) as UserItem[];
    });
  };


  if (gameState === 'loading') {
    return <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}><h2>Carregando Campo de Batalha...</h2></div>;
  }

  const maxHearts = calculatedMaxHearts;
  const hpPercentage = (currentHearts / maxHearts) * 100;

  let baseAnim: 'idle' | 'exhausted' = 'idle';
  let baseExp: 'normal' | 'serious' | 'sad' = 'normal';

  if (hpPercentage >= 75) {
    baseAnim = 'idle';
    baseExp = stressLevel >= 0.5 ? 'serious' : 'normal';
  } else if (hpPercentage >= 50) {
    baseAnim = 'idle';
    baseExp = stressLevel >= 0.6 ? 'sad' : 'serious';
  } else if (hpPercentage >= 25) {
    baseAnim = 'exhausted';
    baseExp = 'serious';
  } else {
    baseAnim = 'exhausted';
    baseExp = 'sad';
  }

  const activePlayerAnim = (playerAnim === 'idle' || playerAnim === 'exhausted') ? baseAnim : playerAnim;

  // Barras de condições negativas ativas no JOGADOR (para o VoxelArena3D).
  // pct = tempo restante / duração total (0-1); esvazia conforme o tempo passa.
  const nowMs = Date.now();
  const playerStatuses: { type: string; pct: number }[] = [];
  const statusGetters: Record<string, { on: boolean; key: string }> = {
    poison: { on: playerPoisonTurns > 0, key: 'poison' },
    burn: { on: playerBurnTurns > 0, key: 'burn' },
    electric: { on: playerElectricTurns > 0, key: 'electric' },
    bleed: { on: playerBleeds.length > 0, key: 'bleed' },
    freeze: { on: playerFrozenAt > nowMs, key: 'freeze' },
  };
  for (const [type, st] of Object.entries(statusGetters)) {
    if (!st.on) continue;
    const until = playerStatusUntil[st.key];
    const total = playerStatusTotal[st.key];
    const pct = (until && total) ? Math.max(0, Math.min(1, (until - nowMs) / total)) : 1;
    playerStatuses.push({ type, pct });
  }

  // Hematomas: fração de vida perdida (0 = cheio, 1 = quase morto) + sangrando.
  const playerBruiseLevel = maxHearts > 0 ? Math.max(0, Math.min(1, (maxHearts - currentHearts) / maxHearts)) : 0;

  // Barras de efeito ativo no MONSTRO (acima do nome), esvaziando por segundo.
  const monsterStatuses: { type: string; pct: number }[] = [];
  if (monsterStatusUntil > 0 && monsterStatusTotal > 0 && monsterStatusType) {
    const pct = Math.max(0, Math.min(1, (monsterStatusUntil - nowMs) / monsterStatusTotal));
    if (pct > 0) monsterStatuses.push({ type: monsterStatusType, pct });
  }

  // O jogador é renderizado DENTRO da cena 3D unificada sempre que ela está ativa:
  // - com customModelUrl: usa o GLB enviado manualmente;
  // - sem ele: usa o boneco NATIVO do skinview3d (fidelidade total).
  // Em ambos os casos o overlay CSS do avatar é escondido.
  const playerHasUnifiedModel = !!(arena.unified3D);
  const playerHasAnyModel = !!(arena.unified3D || userData?.avatarConfig?.customModelUrl || userData?.avatarConfig?.exportedModelUrl);

  return (
    <div className="app-container" style={{ 
      position: 'relative', 
      height: '100vh',
      overflow: 'hidden',
      background: (quest?.battleBgUrl && !quest.battleBgUrl.startsWith('voxel:')) ? `url("${getSafeUrl(quest.battleBgUrl)}") center/cover no-repeat` : (quest?.coverImageUrl ? `url("${getSafeUrl(quest.coverImageUrl)}") center/cover no-repeat` : 'var(--bg-dark)')
    }}>
      {/* Dark overlay for readability */}
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(8px)' }} />

      <div style={{ position: 'relative', zIndex: 10, width: '100%', maxWidth: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', flexShrink: 0 }}>
        
        {/* Header */}
        <div style={{ padding: '0.35rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', background: 'rgba(0, 0, 0, 0.5)', backdropFilter: 'blur(10px)', borderBottom: '1px solid var(--border-glass)', flexShrink: 0 }}>
          {/* Row 1: Abandonar + Desafio */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', justifyContent: 'space-between' }}>
            <button onClick={handleAbandon} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', padding: 0 }}>
              <ArrowLeft size={14} /> Abandonar
            </button>
            {gameState === 'playing' && quest && (
              <span style={{ color: 'var(--gold-primary)', fontWeight: 'bold', letterSpacing: '1px', textTransform: 'uppercase', fontSize: '0.8rem' }}>
                Desafio {currentQIndex + 1} de {quest.questions.length}
              </span>
            )}
          </div>
          
          {/* Row 2: Stats + debug (itens utilizáveis foram movidos para a barra fixa inferior) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'nowrap', overflowX: 'auto' }}>
            {hasShield && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', background: 'rgba(59, 130, 246, 0.3)', padding: '0.2rem 0.5rem', borderRadius: '12px', border: '1px solid var(--accent-blue)', color: 'var(--accent-blue)', animation: 'epicGlow 2s infinite alternate', flexShrink: 0 }}>
                <Shield size={12} />
                <span style={{ fontWeight: 'bold', fontSize: '0.7rem' }}>Escudo</span>
              </div>
            )}
            {gameState === 'playing' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(0,0,0,0.5)', padding: '0.2rem 0.5rem', borderRadius: '12px', border: '1px solid var(--gold-primary)', flexShrink: 0 }}>
                  <Star size={12} color="var(--gold-primary)" />
                  <span style={{ fontWeight: 'bold', color: 'var(--gold-primary)', fontSize: '0.75rem' }}>{currentXp} XP</span>
                </div>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.1rem', background: 'rgba(0,0,0,0.5)', padding: '0.2rem 0.5rem', borderRadius: '12px', border: '1px solid #ef4444', flexShrink: 0 }}>
                  {Array.from({ length: Math.ceil(currentHearts) }).map((_, i) => {
                    const isHalf = i === Math.floor(currentHearts) && heartIsHalf(currentHearts);
                    return (
                      <span key={i} style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
                        <Heart size={12} fill="rgba(239, 68, 68, 0.12)" color="#ef4444" />
                        {isHalf ? (
                          <span style={{ position: 'absolute', inset: 0, width: '50%', overflow: 'hidden' }}>
                            <Heart size={12} fill="#ef4444" color="#ef4444" />
                          </span>
                        ) : (
                          <span style={{ position: 'absolute', inset: 0 }}>
                            <Heart size={12} fill="#ef4444" color="#ef4444" />
                          </span>
                        )}
                      </span>
                    );
                  })}
                  {healAuraTurns > 0 && (
                    <span title={`Aura de cura ativa por ${healAuraTurns} turno(s)`} style={{ display: 'flex', alignItems: 'center', gap: '0.15rem', color: '#34d399', fontWeight: 'bold', fontSize: '0.6rem', marginLeft: '0.3rem' }}>
                      💚 +{healAuraTurns}
                    </span>
                  )}
                </div>

                <div title="Moedas que você tem" style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(0,0,0,0.5)', padding: '0.2rem 0.5rem', borderRadius: '12px', border: '1px solid var(--gold-primary)', flexShrink: 0 }}>
                  {activeCoinModel && activeCoinModel.url ? (
                    <img src={activeCoinModel.open_url || activeCoinModel.url} alt="Moeda" style={{ width: '14px', height: '14px', objectFit: 'contain' }} />
                  ) : (
                    <Coins size={12} color="var(--gold-primary)" fill="rgba(245, 158, 11, 0.4)" />
                  )}
                  <span style={{ fontWeight: 'bold', color: 'var(--gold-primary)', fontSize: '0.75rem' }}>{userData?.coins ?? 0}</span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDamageRankingModal(true)}
                  style={{
                    background: 'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(220,38,38,0.25) 100%)',
                    border: '1px solid rgba(245,158,11,0.6)',
                    borderRadius: '12px',
                    color: '#fbbf24',
                    cursor: 'pointer',
                    padding: '0.2rem 0.5rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                    fontSize: '0.65rem',
                    fontWeight: 'bold',
                    flexShrink: 0
                  }}
                  title="Top 10 Maiores Danos"
                >
                  <Swords size={12} />
                  <span>Danos</span>
                </button>

                <button
                  onClick={toggleArenaRenderMode}
                  title={`Alternar Cenário (Atualmente: ${arenaRenderMode.toUpperCase()})`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                    background: arenaRenderMode === '3d'
                      ? 'linear-gradient(135deg, rgba(34,197,94,0.3) 0%, rgba(20,184,166,0.3) 100%)'
                      : 'rgba(0,0,0,0.5)',
                    border: arenaRenderMode === '3d'
                      ? '1px solid #2dd4bf'
                      : '1px solid var(--border-glass)',
                    borderRadius: '12px',
                    padding: '0.2rem 0.5rem',
                    color: arenaRenderMode === '3d' ? '#2dd4bf' : 'var(--text-secondary)',
                    fontSize: '0.65rem',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <span>{arenaRenderMode === '3d' ? '🧱 3D' : '🖼️ 2D'}</span>
                </button>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: timeLeft <= 5 ? 'rgba(239, 68, 68, 0.3)' : 'rgba(0,0,0,0.5)', padding: '0.2rem 0.5rem', borderRadius: '12px', border: `1px solid ${timeLeft <= 5 ? 'var(--accent-red)' : 'var(--text-secondary)'}`, color: timeLeft <= 5 ? 'var(--accent-red)' : 'var(--text-primary)', flexShrink: 0 }}>
                  <Clock size={12} />
                  <span style={{ fontWeight: 'bold', fontSize: '0.85rem' }}>{timeLeft}s</span>
                  {(isSuperAdmin || userData?.role === 'admin') && (
                    <button onClick={() => { setTimerPaused(p => { timerPausedRef.current = !p; return !p; }); }} style={{ background: 'transparent', border: 'none', color: timerPaused ? 'var(--gold-primary)' : 'var(--text-secondary)', cursor: 'pointer', padding: '0', marginLeft: '0.1rem', fontSize: '0.7rem' }} title={timerPaused ? 'Retomar timer' : 'Pausar timer'}>
                      {timerPaused ? '▶' : '⏸'}
                    </button>
                  )}
                </div>
                {(canArenaDebug('arena_debug', 'view') || (isSuperAdmin || userData?.role === 'admin')) && (
                  <button onClick={() => setShowDebugPanel(v => !v)} style={{ background: showDebugPanel ? 'rgba(245,158,11,0.3)' : 'rgba(0,0,0,0.5)', border: `1px solid ${showDebugPanel ? 'var(--gold-primary)' : 'var(--border-glass)'}`, borderRadius: '12px', color: showDebugPanel ? 'var(--gold-primary)' : 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem 0.5rem', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.65rem', fontWeight: 'bold', flexShrink: 0 }} title="Arena Debug">
                    🏟️ Debug
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Battle Arena Fixed */}
        {(() => {
          const combatDist2D = isNarrowScreen
            ? Math.max(70, Math.min(130, (arenaWidth || 360) * 0.25)) + (arena.arenaGap || 0)
            : Math.max(140, Math.min(260, (arenaWidth || 1200) * 0.22)) + (arena.arenaGap || 0);
          // 150 era o default antigo — trata como 0 (Automático) para não prejudicar configs existentes
          const effectiveAttackDist = (arena.attackDist && arena.attackDist !== 150) ? arena.attackDist : 0;
          const autoDist2D = Math.max(120, Math.round(combatDist2D * 2));
          const finalAttackDist2D = effectiveAttackDist > 0 ? effectiveAttackDist : autoDist2D;
          return gameState === 'playing' && (
            <div ref={arenaRef} className={`battle-arena-bg quest-arena ${arenaRenderMode === '3d' ? 'is-3d-arena' : ''} ${arenaQuake ? 'arena-quake' : ''}`} style={{ '--attack-dist': arenaRenderMode === '3d' ? (effectiveAttackDist > 0 ? `${effectiveAttackDist}px` : 'var(--shadow-attack-dist, 200px)') : `${finalAttackDist2D}px`, '--arena-char-bottom-padding': '16px', '--player-lift-x': `${arena.playerOffsetX3D || 0}px`, '--monster-lift-x': `${arena.monsterOffsetX3D || 0}px`, '--player-lift-3d': `${arena.playerOffsetY3D || 0}px`, '--monster-lift-3d': `${arena.monsterOffsetY3D || 0}px`, position: 'relative', width: '100%', display: 'block', padding: `${arena.arenaPaddingTop}px 0.5rem 1rem`, flex: '1 1 auto', maxHeight: `${arena.arenaHeight}px`, zIndex: 20, overflow: 'hidden', userSelect: 'none', WebkitUserSelect: 'none' } as any}>
            {/* Cenário: 3D Voxel Minecraft ou Imagem 2D Clássica */}
            {arenaRenderMode === '3d' ? (
              <VoxelArena3D
                deviceMode={effectiveDevice}
                onStageSizeChange={setStage3DSize}
                unified3D={!!arena.unified3D}
                // Bioma: sempre o da missão (voxel:<bioma>); fallback = Planícies.
                // Exceção: admin com o painel Debug ABERTO pré-visualiza outro bioma em tela
                // (sem salvar, sem afetar jogadores). Fechando o painel, volta ao da missão.
                biome={((showDebugPanel && (userData?.role === 'admin' || isSuperAdmin))
                  ? (arena.biome3D || 'plains')
                  : ((quest as any)?.battleBiome || 'plains')) as any}
                cameraPitch={arena.cameraPitch3D}
                cameraDist={arena.cameraDist3D}
                cameraTargetY={arena.cameraTargetY3D}
                healActive={monsterHealPulse}
                arenaQuake={arenaQuake}
                attackDist={effectiveAttackDist}
                playerConfig={userData?.avatarConfig || null}
                playerEquippedItems={playerEquippedItems}
                playerAnim={activePlayerAnim}
                playerModelUrl={userData?.avatarConfig?.customModelUrl}
                playerSkinUrl={userData?.avatarConfig?.customSkinUrl}
                playerName="Você"
                playerBubble={playerBubble}
                petModelUrl={petModelUrl}
                petSkinUrl={petSkinUrl}
                petName={battlePet?.name || battlePet?.species_name || undefined}
                petAttackTick={petAttackTick}
                petCollectTick={petCollectTick}
                petAppearance={(battlePet as any)?.stats?.appearance || null}
                playerStatuses={playerStatuses}
                playerBruiseLevel={playerBruiseLevel}
                playerBleeding={playerBleeds.length > 0}
                playerStressLevel={stressLevel}
                monsterModelUrl={effectiveMonsterModelUrl}
                monsterSkinUrl={effectiveMonsterSkinUrl}
                monsterConfig={quest?.monsterAvatarConfig}
                monsterName={quest?.monsterName || 'Inimigo'}
                monsterBubble={monsterBubble}
                monsterHearts={monsterHearts}
                monsterHeartFrac={monsterHeartFrac}
                monsterStatuses={monsterStatuses}
                monsterAnim={monsterAnim}
                monsterProceduralAnim={monsterProceduralAnim}
                monsterSpecialAnim={monsterSpecialAnim}
                monsterBodyThrow={monsterBodyThrow}
                monsterTransformModelUrl={transformState ? getTransformModelUrl(transformState.animal) : undefined}
                monsterTransformRotY={transformState?.animal === 'porco' ? 180 : 0}
                monsterDamageEffect={damageEffect}
                monsterEffectLevel={effectLevel}
                monsterSlowFactor={frozen ? 0 : (damageEffect === 'freeze' && effectLevel > 0 ? Math.max(0.22, 1 - effectLevel * 0.27) : 1)}
                monsterFrozen={frozen}
                monsterFreezeMelt={frozen ? Math.max(0.15, iceMaxHp > 0 ? iceHp / iceMaxHp : 1) : 1}
                iceBreakTick={iceBreakTick}
                playerRecoil={playerRecoil}
                monsterZoom={effectiveMonsterZoom}
                monsterRotY={effectiveMonsterRotY}
                monsterEnraged={monsterRageActive}
                monsterEffectTint={frozen ? '#3f9bff' : (monsterHitFlash ? '#ff2222' : (monsterHealPulse ? '#2dd4bf' : (effectLevel > 0 ? (damageEffect === 'burn' ? '#ff8833' : damageEffect === 'poison' ? '#44ff66' : damageEffect === 'bleed' ? '#ff3333' : damageEffect === 'freeze' ? (effectLevel >= 3 ? '#3f9bff' : effectLevel === 2 ? '#7fc0ff' : '#cfe9ff') : undefined) : undefined)))}
                monsterEffectTintAmount={frozen ? Math.max(0, iceMaxHp > 0 ? iceHp / iceMaxHp : 1) : 1}
                playerEffectTint={
                  playerHitFlash ? '#ff2222'
                  : playerFrozenAt > Date.now() ? '#9fd8ff'
                  : playerBurnTurns > 0 ? '#ff8833'
                  : playerPoisonTurns > 0 ? '#44ff66'
                  : playerElectricTurns > 0 ? '#ffe94a'
                  : (playerBleeds.length > 0 ? '#ff3333' : (healAuraTurns > 0 ? '#2dd4bf' : undefined))
                }
                playerEffectTintAmount={1}
                playerEffectTintStrength={playerHitFlash ? 0.85 : 0.4}
              />
            ) : (
              <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 0 }}>
                <div 
                  className="battle-arena-bg-image" 
                  style={(quest?.battleBgUrl && !quest.battleBgUrl.startsWith('voxel:')) ? ({
                    background: `url("${getSafeUrl(quest.battleBgUrl)}") ${quest.battleBgPosX ?? 50}% ${quest.battleBgPosY ?? 50}% / ${(quest.battleBgScale ?? 1.2) * 100}% no-repeat`,
                    ...(quest.battleBgMoveEnabled !== false
                      ? {
                          '--bg-move-x': `${quest.battleBgMoveDirection === 'horizontal' || quest.battleBgMoveDirection === 'diagonal' ? (quest.battleBgMoveSpeed ?? 10) : 0}%`,
                          '--bg-move-y': `${quest.battleBgMoveDirection === 'vertical' ? (quest.battleBgMoveSpeed ?? 10) : quest.battleBgMoveDirection === 'diagonal' ? -(quest.battleBgMoveSpeed ?? 10) / 2 : 0}%`,
                          '--bg-move-duration': `${quest.battleBgMoveDuration ?? 30}s`,
                        }
                      : { '--bg-move-play': 'paused' })
                  } as any) : undefined}
                />
              </div>
            )}
            
            {/* Números de Dano Flutuante */}
            {activeFloatingDamages.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 65, pointerEvents: 'none', overflow: 'visible' }}>
                {activeFloatingDamages.map(dmg => (
                  <FloatingDamageNumber
                    key={dmg.id}
                    id={dmg.id}
                    damage={dmg.damage}
                    isCritical={dmg.isCritical}
                    isEvasion={dmg.isEvasion}
                    isHeal={dmg.isHeal}
                    isBlocked={dmg.isBlocked}
                    target={dmg.target}
                    x={dmg.x}
                    y={dmg.y}
                    onComplete={handleFloatingDamageComplete}
                  />
                ))}
              </div>
            )}

            {/* Coin Drop Area Debug Rectangle (Monster) */}
            {(userData?.role === 'admin' || isSuperAdmin) && arena.showCoinArea && (
              <div style={{ position: 'absolute', left: `${arena.coinAreaX}%`, top: `${arena.coinAreaY}%`, width: `${arena.coinAreaW}%`, height: `${arena.coinAreaH}%`, border: '2px solid #10b981', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '8px', zIndex: 39, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: '0.6rem', color: '#10b981', background: 'rgba(0,0,0,0.7)', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>💰 Drop Monstro</span>
              </div>
            )}
            {/* Player Coin Drop Area Debug Rectangle */}
            {(userData?.role === 'admin' || isSuperAdmin) && arena.showPlayerCoinArea && (
              <div style={{ position: 'absolute', left: `${arena.playerCoinAreaX}%`, top: `${arena.playerCoinAreaY}%`, width: `${arena.playerCoinAreaW}%`, height: `${arena.playerCoinAreaH}%`, border: '2px solid #3b82f6', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '8px', zIndex: 39, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: '0.6rem', color: '#3b82f6', background: 'rgba(0,0,0,0.7)', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>💧 Queda Jogador</span>
              </div>
            )}
            {droppedCoins.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 40, pointerEvents: 'none' }}>
                {droppedCoins.map(coin => (
                  <button
                    key={coin.id}
                    onClick={() => collectCoin(coin)}
                    title={damageEffect === 'burn' ? 'Moeda queimando — colete rápido!' : damageEffect === 'bleed' ? 'Moeda coberta de sangue — colete rápido!' : 'Coletar moeda'}
                    style={{
                      position: 'absolute',
                      left: `${coin.x}%`,
                      top: `${coin.y}%`,
                      pointerEvents: 'auto',
                      background: activeCoinModel ? 'transparent' : (damageEffect === 'burn' ? 'rgba(255,120,0,0.25)' : damageEffect === 'bleed' ? 'rgba(220,30,30,0.3)' : 'rgba(245, 158, 11, 0.2)'),
                      border: activeCoinModel ? 'none' : (damageEffect === 'burn' ? '2px solid #ff8800' : damageEffect === 'bleed' ? '2px solid #dc2626' : '2px solid var(--gold-primary)'),
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      animation: `coin-pop 0.4s ease-out${damageEffect === 'burn' ? ', coin-burn 0.5s ease-in infinite alternate' : ''}${damageEffect === 'bleed' ? ', de-bleed-drop 0.8s ease-in infinite' : ''}`,
                      zIndex: 40,
                      boxShadow: activeCoinModel ? 'none' : (damageEffect === 'burn' ? '0 0 14px rgba(255,120,0,0.8)' : damageEffect === 'bleed' ? '0 0 12px rgba(220,30,30,0.7)' : '0 0 12px rgba(245, 158, 11, 0.6)')
                    }}
                  >
                    {activeCoinModel ? (
                      activeCoinModel.open_url ? (
                        <img src={activeCoinModel.open_url} alt="Moeda" className="drop-coin-glow" style={{ width: '26px', height: '26px', objectFit: 'contain' }} />
                      ) : (
                        <img src={activeCoinModel.url} alt="Moeda" className="drop-coin-glow" style={{ width: '26px', height: '26px', objectFit: 'contain' }} />
                      )
                    ) : (
                      <Coins size={15} color="var(--gold-primary)" fill="rgba(245, 158, 11, 0.4)" />
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* Pops de valor das moedas (monstro E jogador) — independentes */}
            {coinPops.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 60, pointerEvents: 'none' }}>
                {coinPops.map(pop => (
                  <div
                    key={pop.id}
                    className="coin-value-pop"
                    style={{ left: `${pop.x}%`, top: `${pop.y}%` }}
                    onAnimationEnd={() => setCoinPops(prev => prev.filter(p => p.id !== pop.id))}
                  >
                    +{pop.value}
                  </div>
                ))}
              </div>
            )}

            {/* Monster Loot Drops na arena mobile com Auras de Raridade */}
            {droppedBattleItems.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 45, pointerEvents: 'none' }}>
                {droppedBattleItems.map(itemDrop => (
                  <LootBeamDrop key={itemDrop.id} drop={itemDrop} onCollect={collectBattleItem} />
                ))}
              </div>
            )}
            {itemPops.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 46, pointerEvents: 'none' }}>
                {itemPops.map(pop => (
                  <div
                    key={pop.id}
                    className="coin-value-pop"
                    style={{
                      left: `${pop.x}%`,
                      top: `${pop.y}%`,
                      color: pop.rarity && pop.rarity !== 'common' ? `var(--rarity-${pop.rarity})` : '#ffffff',
                      fontSize: '0.8rem',
                      fontWeight: 'bold',
                      textShadow: '0 0 10px rgba(0,0,0,0.9), 0 2px 4px black',
                      whiteSpace: 'nowrap'
                    }}
                    onAnimationEnd={() => setItemPops(prev => prev.filter(p => p.id !== pop.id))}
                  >
                    +1 {pop.title}
                  </div>
                ))}
              </div>
            )}

            {/* Moedas perdidas do jogador: caem na área de queda, clicáveis por 3s */}
            {fallingCoins.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 45, pointerEvents: 'none' }}>
                {fallingCoins.map(coin => (
                  <button
                    key={coin.id}
                    onClick={() => collectLostCoin(coin)}
                    title="Recuperar moeda perdida!"
                    style={{
                      position: 'absolute',
                      left: `${coin.x}%`,
                      top: `${coin.y}%`,
                      pointerEvents: 'auto',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      cursor: 'pointer',
                      animation: 'coin-pop 0.35s ease-out',
                    }}
                  >
                    {activeCoinModel?.url ? (
                      <img src={activeCoinModel.open_url || activeCoinModel.url} alt="Moeda" className="drop-coin-glow" style={{ width: 22, height: 22, objectFit: 'contain' }} />
                    ) : (
                      <Coins size={18} className="drop-coin-glow" color="var(--gold-primary)" fill="rgba(245, 158, 11, 0.5)" />
                    )}
                  </button>
                ))}
              </div>
            )}
            
            {/* Question Overlay - Sobre a arena, abaixo dos balões de fala */}
            <div className="quest-question-overlay">
              <div className="quest-question-title" ref={questionTitleRef}>
                {quest?.questions[currentQIndex].imageUrl && (
                  <img src={getSafeUrl(quest?.questions[currentQIndex].imageUrl)} alt="Quest" />
                )}
                <h2 dangerouslySetInnerHTML={{ __html: quest?.questions[currentQIndex].title || '' }} />
              </div>
              
              {!showAnswersBelow && (
                <div className="quest-options-compact" ref={questionOptionsRef}>
                  {quest?.questions[currentQIndex].options
                    .map((opt, idx) => ({ opt, idx }))
                    .filter(({ opt }) => (opt.text && opt.text.trim() !== '') || (opt.imageUrl && opt.imageUrl.trim() !== ''))
                    .map(({ opt, idx: i }) => {
                    const isEliminated = eliminatedOptions.includes(i);
                    const isCorrectAnswer = feedback === 'correct' && i === quest?.questions[currentQIndex].correctIndex;
                    const isWrongSelected = feedback === 'wrong' && i === lastSelectedOption;
                    
                    return (
                      <button 
                        key={i} 
                        id={`quest-opt-${i}`}
                        onClick={() => !isEliminated && handleAnswer(i)}
                        disabled={feedback !== null || isEliminated || playerFrozenAt > Date.now()}
                        className={`quest-option-btn ${isEliminated ? 'eliminated' : ''} ${isCorrectAnswer ? 'correct' : ''} ${isWrongSelected ? 'wrong' : ''}`}
                      >
                        {isEliminated && <XCircle size={16} color="rgba(239, 68, 68, 0.5)" style={{ position: 'absolute' }} />}
                        <span className="option-letter">{String.fromCharCode(65 + i)}</span>
                        {opt.imageUrl && <img src={getSafeUrl(opt.imageUrl)} alt="" className="option-img" />}
                        {opt.text && (
                          /<[a-z][\s\S]*>/i.test(opt.text) ? (
                            <span className="option-text" dangerouslySetInnerHTML={{ __html: opt.text }} />
                          ) : (
                            <span className="option-text">{opt.text}</span>
                          )
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Alternativas ABAIXO DA ARENA (renderizadas dentro da arena na grama, abaixo das pedras) */}
            {showAnswersBelow && (
              <div ref={questionOptionsRef} className="quest-question-overlay quest-options-on-grass">
                {quest?.questions[currentQIndex].options
                  .map((opt, idx) => ({ opt, idx }))
                  .filter(({ opt }) => (opt.text && opt.text.trim() !== '') || (opt.imageUrl && opt.imageUrl.trim() !== ''))
                  .map(({ opt, idx: i }) => {
                  const isEliminated = eliminatedOptions.includes(i);
                  const isCorrectAnswer = feedback === 'correct' && i === quest?.questions[currentQIndex].correctIndex;
                  const isWrongSelected = feedback === 'wrong' && i === lastSelectedOption;
                  return (
                    <button 
                      key={i} 
                      id={`quest-opt-${i}`}
                      onClick={() => !isEliminated && handleAnswer(i)}
                      disabled={feedback !== null || isEliminated || playerFrozenAt > Date.now()}
                      className={`quest-option-btn ${isEliminated ? 'eliminated' : ''} ${isCorrectAnswer ? 'correct' : ''} ${isWrongSelected ? 'wrong' : ''}`}
                    >
                      {isEliminated && <XCircle size={16} color="rgba(239, 68, 68, 0.5)" style={{ position: 'absolute' }} />}
                      <span className="option-letter">{String.fromCharCode(65 + i)}</span>
                      {opt.imageUrl && <img src={getSafeUrl(opt.imageUrl)} alt="" className="option-img" />}
                      {opt.text && (
                        /<[a-z][\s\S]*>/i.test(opt.text) ? (
                          <span className="option-text" dangerouslySetInnerHTML={{ __html: opt.text }} />
                        ) : (
                          <span className="option-text">{opt.text}</span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            
            {/* Player Side */}
            <div 
              ref={playerSideRef}
              className={`quest-arena-side-player ${fleeMoveActive ? 'flee-to-center' : ''} ${playerHasUnifiedModel ? '' : (playerAnim === 'attack' ? 'teleport-player' : (playerAnim === 'attack-fatal' || playerAnim === 'attack-fatal-slow') ? `teleport-player-fatal${playerAnim === 'attack-fatal-slow' ? '-slow' : ''}` : (playerAnim === 'idle-victory' || playerAnim.startsWith('victory-')) ? 'teleport-player-victory' : '')} ${(playerHasAnyModel || arenaRenderMode === '3d') ? 'is-3d' : ''}`}
              style={{
                position: 'absolute',
                left: arenaRenderMode === '3d'
                  ? `calc(var(--shadow-player-x, 25%) + ${(arena.playerOffsetX3D ?? 0)}px)`
                  : `calc(50% - ${combatDist2D}px + ${(arena.playerOffsetX ?? 0)}px)`,
                bottom: arenaRenderMode === '3d'
                  ? `calc(var(--shadow-player-bottom, 60px) + ${(arena.playerOffsetY3D ?? 0)}px)`
                  : `calc(16px + ${(arena.playerOffsetY ?? 0)}px)`,
                width: '160px',
                marginLeft: '-80px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.5rem',
                transform: playerAnim === 'hurt' ? 'translateX(-20px) rotate(-10deg)' : undefined,
                transition: playerAnim.startsWith('attack') ? 'none' : 'transform 1s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                zIndex: (playerAnim.startsWith('attack') || playerAnim === 'idle-victory' || playerAnim.startsWith('victory-')) ? 30 : (monsterAnim.startsWith('death-') ? 20 : 26),
                pointerEvents: 'none'
              }}
            >
              {arenaRenderMode !== '3d' && (playerBubble || arena.playerBubbleAlwaysOn) && (
                <div className="speech-bubble player debug-bubble" style={{ '--bubble-max-w': `${arena.playerBubbleMaxWidth || 200}px`, '--bubble-font': `${arena.playerBubbleFontSize || 14}px`, '--bubble-rotate': `${arena.playerBubbleRotate || 0}deg`, position: 'absolute', left: `calc(50% + ${arena.playerBubbleX}px)`, top: `${arena.playerBubbleY}px`, bottom: 'auto', transform: 'translateX(-50%)', zIndex: 30 } as any}>
                  {playerBubble || 'Olá!'}
                </div>
              )}
              {(userData?.role === 'admin' || isSuperAdmin) && arena.showBubbleOrigins && (
                <div style={{ position: 'absolute', left: `calc(50% + ${arena.playerBubbleX}px)`, top: `${arena.playerBubbleY}px`, width: `${arena.bubbleOriginSize}px`, height: `${arena.bubbleOriginSize}px`, borderRadius: '50%', border: '2px dashed #3b82f6', background: 'rgba(59,130,246,0.15)', transform: 'translate(-50%, -50%)', zIndex: 29, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: '0.5rem', color: '#3b82f6', fontWeight: 'bold' }}>F</span>
                </div>
              )}
              {/* Nome do jogador — no modo 2D usa o offset; no 3D unificado replica a estrutura do
                  monstro: wrapper externo (não escalado) com altura = head-lift e o nome em top:-36px. */}
              {playerHasUnifiedModel ? (
                <div style={{ position: 'relative', width: '130px', height: 'var(--shadow-player-head-lift, 170px)', pointerEvents: 'none' }}>
                  {/* Nome do jogador agora é renderizado como sprite 3D dentro da cena
                      (acompanha o boneco em qualquer resolução). Mantém apenas o espaço. */}
                </div>
              ) : (
                <div style={{ position: 'absolute', top: `${arena.playerNameY}px`, left: '50%', transform: `translateX(calc(-50% + ${arena.playerNameX}px))`, zIndex: 5, whiteSpace: 'nowrap' }}>
                  <span style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '0.65rem', background: 'rgba(0,0,0,0.6)', padding: '2px 6px', borderRadius: '4px' }}>Você</span>
                </div>
              )}
              <div className="quest-arena-avatars" style={{ position: 'relative', width: (playerAnim.startsWith('attack-fatal') && arenaRenderMode !== '3d') ? '170px' : '130px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', height: playerHasUnifiedModel ? 'var(--shadow-player-head-lift, 170px)' : undefined, transition: 'width 0.3s ease', outline: ((userData?.role === 'admin' || isSuperAdmin) && arena.showBoxes) ? '2px solid lime' : 'none', outlineOffset: '2px', transform: `scale(${arenaRenderMode === '3d' ? (arena.playerScale3D ?? 1) : arena.playerScale})` }}>
                {/* Sombra dinâmica do personagem */}
                <div className="avatar-ground-shadow" style={(!playerHasUnifiedModel ? undefined : { opacity: 0 })} />
                <div style={{ position: 'relative', display: 'inline-block', marginBottom: playerHasAnyModel ? `-${Math.round(170 * 0.2236)}px` : '-60px', transform: `scale(${userData?.avatarConfig?.customZoom || 1})`, transformOrigin: 'bottom center' }}>
                  {healAuraTurns > 0 && <div className="heal-aura" />}
                  <ConsumableAnimationOverlay anim={activeConsumableAnim} onComplete={() => setActiveConsumableAnim(null)} />
                  <div
                    className={(() => {
                      if (playerFrozenAt > Date.now()) return 'freeze-tint';
                      if (playerBurnTurns > 0) return 'burn-tint';
                      if (playerPoisonTurns > 0) return 'poison-tint';
                      if (playerElectricTurns > 0) return 'electric-tint';
                      return undefined;
                    })()}
                    title={playerFrozenAt > Date.now() ? 'Congelado!' : playerPoisonTurns > 0 ? `Envenenado por ${playerPoisonTurns} turno(s)` : playerBurnTurns > 0 ? 'Queimando!' : playerElectricTurns > 0 ? 'Eletrocutado!' : undefined}
                    style={{ position: 'relative' }}
                  >
                    {!playerHasUnifiedModel && (
                      <AvatarCharacter config={userData?.avatarConfig || null} equippedItems={playerEquippedItems} size={170} animation={activePlayerAnim as any} expression={baseExp} interactive={false} hurt={playerAnim === 'hurt'} />
                    )}
                  </div>
                  {!playerHasUnifiedModel && playerBleeds.map(b => (
                    <div key={b.id} className="bleed-wound" style={{ top: `${b.y}%`, left: `${b.x}%` }} title="Sangrando!">
                      <span className="bleed-drip" />
                      <span className="bleed-drip" style={{ animationDelay: '0.45s', left: '65%' }} />
                      <span className="bleed-drip" style={{ animationDelay: '0.9s', left: '32%' }} />
                    </div>
                  ))}
                  {!playerHasUnifiedModel && (
                  <div className="bruise-overlay" style={{ '--damage-opacity': Math.max(0, Math.min(1, (maxHearts - currentHearts) / maxHearts)) } as any} />
                  )}
                  {(() => {
                    // Suor baseado em estresse real (tempo, vida, erros)
                    const sweatLevel = stressLevel >= 0.75 ? 1 : stressLevel >= 0.5 ? 0.7 : stressLevel >= 0.25 ? 0.4 : 0;
                    if (sweatLevel === 0) return null;
                    return (
                      <div className="sweat-overlay" style={{ '--sweat-opacity': sweatLevel } as any}>
                        {stressLevel >= 0.25 && <div className="sweat-drop" />}
                        {stressLevel >= 0.5 && <div className="sweat-drop" />}
                        {stressLevel >= 0.75 && <div className="sweat-drop" />}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Partículas de estilhaço / impacto no jogador */}
              {shatterDebris.length > 0 && (
                <div className="projectile-shatter-debris">
                  {shatterDebris.map(p => (
                    <div
                      key={p.id}
                      className="shatter-piece"
                      style={{
                        '--tx': `${p.tx}px`,
                        '--ty': `${p.ty}px`,
                        '--rot': `${p.rot}deg`,
                      } as any}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Battle Message */}
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', zIndex: 20, opacity: battleMessage ? 1 : 0, transition: 'opacity 0.3s', pointerEvents: 'none' }}>
              <div style={{ background: 'rgba(0,0,0,0.6)', border: '1px solid var(--border-glass)', borderRadius: '12px', padding: '1rem', textAlign: 'center', minWidth: '250px', backdropFilter: 'blur(10px)', boxShadow: 'var(--shadow-glass)' }}>
                <p style={{ margin: 0, fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--text-primary)', minHeight: '1.5em', fontStyle: 'italic', textShadow: battleMessage.includes('FATALITY') ? '0 0 10px red' : 'none' }}>
                  {battleMessage}
                </p>
              </div>
            </div>

            {/* Monster Side */}
            <div 
              ref={monsterSideRef}
              className={`quest-arena-side-monster ${
                arena.unified3D ? '' : (
                  monsterAnim === 'attack' ? 'teleport-monster' :
                  (monsterAnim === 'attack-fatal' || monsterAnim === 'attack-fatal-slow') ? `teleport-monster-fatal${monsterAnim === 'attack-fatal-slow' ? '-slow' : ''}` :
                  (monsterAnim === 'idle-victory' || monsterAnim.startsWith('victory-')) ? 'teleport-monster-victory' :
                  monsterProceduralAnim === 'jump_slam' ? 'anim-jump-slam' :
                  monsterProceduralAnim === 'spin_tornado' ? 'anim-spin-tornado' :
                  monsterProceduralAnim === 'rush_charge' ? 'anim-rush-charge' :
                  monsterProceduralAnim === 'dance_transform' ? 'anim-dance-magic' :
                  monsterProceduralAnim === 'roar_shockwave' ? 'anim-roar-wave' :
                  monsterBodyThrow ? 'monster-body-throw' : ''
                )
              } ${(effectiveMonsterModelUrl || arenaRenderMode === '3d') ? 'is-3d' : ''}`}
              style={{
                position: 'absolute',
                left: arenaRenderMode === '3d'
                  ? `calc(var(--shadow-monster-x, 75%) + ${(arena.monsterOffsetX3D ?? 0)}px)`
                  : `calc(50% + ${combatDist2D}px + ${(arena.monsterOffsetX ?? 0)}px)`,
                bottom: arenaRenderMode === '3d'
                  ? `calc(var(--shadow-monster-bottom, 60px) + ${(arena.monsterOffsetY3D ?? 0)}px)`
                  : `calc(16px + ${(arena.monsterOffsetY ?? 0)}px)`,
                width: '160px',
                marginLeft: '-80px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.5rem',
                transform: monsterAnim === 'hurt' ? 'translateX(20px) rotate(10deg)' : undefined,
                transition: monsterAnim.startsWith('attack') ? 'none' : 'transform 1s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                zIndex: (monsterAnim === 'attack-fatal' || monsterAnim === 'attack-fatal-slow') ? 35 : (monsterAnim.startsWith('attack') || monsterAnim.startsWith('death-') || monsterProceduralAnim || monsterBodyThrow) ? 30 : 26,
                pointerEvents: 'none'
              }}
            >
              {arenaRenderMode !== '3d' && (monsterBubble || arena.monsterBubbleAlwaysOn) && (
                <div className="speech-bubble monster debug-bubble" style={{ '--bubble-max-w': `${arena.monsterBubbleMaxWidth || 200}px`, '--bubble-font': `${arena.playerBubbleFontSize || 14}px`, '--bubble-rotate': `${arena.monsterBubbleRotate || 0}deg`, position: 'absolute', left: `calc(50% + ${arena.monsterBubbleX}px)`, top: `${arena.monsterBubbleY}px`, bottom: 'auto', transform: 'translateX(-50%)', zIndex: 30 } as any}>
                  {monsterBubble || 'Grrr!'}
                </div>
              )}
              {(userData?.role === 'admin' || isSuperAdmin) && arena.showBubbleOrigins && (
                <div style={{ position: 'absolute', left: `calc(50% + ${arena.monsterBubbleX}px)`, top: `${arena.monsterBubbleY}px`, width: `${arena.bubbleOriginSize}px`, height: `${arena.bubbleOriginSize}px`, borderRadius: '50%', border: '2px dashed #ef4444', background: 'rgba(239,68,68,0.15)', transform: 'translate(-50%, -50%)', zIndex: 29, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: '0.5rem', color: '#ef4444', fontWeight: 'bold' }}>F</span>
                </div>
              )}
              {(userData?.role === 'admin' || isSuperAdmin) && arena.showDeathArea && (
                <div style={{ position: 'absolute', top: 0, left: 'calc(50% - 20px)', transform: `translate(calc(-50% + ${arena.monsterOffsetX + arena.deathOffsetX}px), ${arena.monsterOffsetY + arena.deathOffsetY}px) scale(${arena.monsterScale})`, width: '130px', height: '200px', border: '2px dashed #fbbf24', borderRadius: '8px', background: 'rgba(251,191,36,0.08)', zIndex: 29, pointerEvents: 'none', boxSizing: 'border-box' }}>
                  <span style={{ position: 'absolute', top: '-20px', left: 0, fontSize: '0.6rem', color: '#fbbf24', fontWeight: 'bold', background: 'rgba(0,0,0,0.75)', padding: '0 5px', borderRadius: '4px', whiteSpace: 'nowrap' }}>⚰️ X:{arena.deathOffsetX} Y:{arena.deathOffsetY}</span>
                </div>
              )}
              {monsterAnim === 'death-slice' && !arena.unified3D ? (
                <div className="quest-arena-avatars" style={{ position: 'relative', width: '130px', height: '200px', transform: `translate(${arena.monsterOffsetX + arena.deathOffsetX}px, ${arena.monsterOffsetY + arena.deathOffsetY}px)` }}>
                  {/* Nome do monstro - acompanha death-slice */}
                  <div style={{ position: 'absolute', top: `${arena.unified3D ? -36 : (arena.monsterNameY - (effectiveMonsterZoom - 1) * (effectiveMonsterModelUrl ? 150 : 230))}px`, left: '50%', transform: 'translateX(-50%)', zIndex: 5, whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                    <span style={{ fontWeight: 'bold', color: 'var(--accent-red)', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '0.65rem', background: 'rgba(0,0,0,0.6)', padding: '2px 6px', borderRadius: '4px', opacity: 0.3 }}>{quest?.monsterName || 'Inimigo'}</span>
                  </div>
                  <div className="death-slice-left" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                    {effectiveMonsterModelUrl && sliceSnapshot
                      ? <img src={sliceSnapshot} alt="" style={{ width: '190px', height: '190px', objectFit: 'contain', imageRendering: 'auto', marginBottom: `-${Math.round(190 * 0.2236)}px` }} />
                      : effectiveMonsterModelUrl ? <div style={{ marginBottom: `-${Math.round(190 * 0.2236)}px` }}><CustomModelViewer modelUrl={effectiveMonsterModelUrl} textureUrl={effectiveMonsterSkinUrl} size={190} animation="none" role="monster" zoom={effectiveMonsterZoom} configRotY={effectiveMonsterRotY} /></div> : <div style={{ marginBottom: '-60px', transform: `scale(${effectiveMonsterZoom})`, transformOrigin: 'bottom center' }}><AvatarCharacter config={quest?.monsterAvatarConfig || null} equippedItems={[]} size={170} animation="idle" interactive={false} role="monster" /></div>}
                  </div>
                  <div className="death-slice-right" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                    {effectiveMonsterModelUrl && sliceSnapshot
                      ? <img src={sliceSnapshot} alt="" style={{ width: '190px', height: '190px', objectFit: 'contain', imageRendering: 'auto', marginBottom: `-${Math.round(190 * 0.2236)}px` }} />
                      : effectiveMonsterModelUrl ? <div style={{ marginBottom: `-${Math.round(190 * 0.2236)}px` }}><CustomModelViewer modelUrl={effectiveMonsterModelUrl} textureUrl={effectiveMonsterSkinUrl} size={190} animation="none" role="monster" zoom={effectiveMonsterZoom} configRotY={effectiveMonsterRotY} /></div> : <div style={{ marginBottom: '-60px', transform: `scale(${effectiveMonsterZoom})`, transformOrigin: 'bottom center' }}><AvatarCharacter config={quest?.monsterAvatarConfig || null} equippedItems={[]} size={170} animation="idle" interactive={false} role="monster" /></div>}
                  </div>
                </div>
              ) : (
                <div 
                  className="quest-arena-avatars"
                  style={{ position: 'relative', width: '130px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', height: arena.unified3D ? 'var(--shadow-monster-head-lift, 190px)' : undefined, outline: ((userData?.role === 'admin' || isSuperAdmin) && arena.showBoxes) ? '2px solid red' : 'none', outlineOffset: '2px', transform: `translate(${monsterAnim.startsWith('death-') ? arena.deathOffsetX : 0}px, ${monsterAnim.startsWith('death-') ? arena.deathOffsetY : 0}px) scale(${arenaRenderMode === '3d' ? (arena.monsterScale3D ?? 1) : arena.monsterScale})`, transformOrigin: 'bottom center' }}
                >
                  {/* Sombra dinâmica do monstro (segue transforms e offsets do GLB) */}
                  {(() => {
                    const isMonsterGlb = !!(effectiveMonsterModelUrl || transformState);
                    const monsterModelCfg = getMonsterModelCfg(effectiveMonsterModelUrl);
                    const monsterModelScale = monsterModelCfg?.scale ?? 1;
                    const monsterModelOX = monsterModelCfg?.offsetX ?? 0;
                    const monsterModelOY = monsterModelCfg?.offsetY ?? 0;
                    const monsterShadowOY = monsterModelCfg?.shadowOffsetY ?? 0;
                    const monsterShadowScale = monsterModelCfg?.shadowScale ?? 1;
                    return (
                      <div
                        className="avatar-ground-shadow"
                        style={isMonsterGlb ? {
                          transform: `translateX(calc(-50% + ${monsterModelOX}px)) translateY(${monsterModelOY + monsterShadowOY}px) scale(${monsterModelScale * monsterShadowScale})`,
                          bottom: arenaRenderMode === '3d' ? '-6px' : '-4px',
                          opacity: arena.unified3D ? 0 : ((monsterAnim.startsWith('death-') || monsterAnim === 'spider-flip') ? 0 : 1),
                        } : undefined}
                      />
                    );
                  })()}
                  {/* A animação fica num FILHO para não sobrescrever a posição (transform) do pai */}
                  <div className={`${
                    arena.unified3D ? '' : (
                      monsterAnim === 'death-evaporate' ? 'anim-death-evaporate' : 
                      monsterAnim === 'death-fall' ? 'anim-death-fall' :
                      monsterAnim === 'death-explode' ? 'anim-death-explode' :
                      monsterAnim === 'spider-flip' ? 'anim-spider-flip' : ''
                    )
                  }`} style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', transformOrigin: 'bottom center', height: arena.unified3D ? 'var(--shadow-monster-head-lift, 190px)' : undefined }}>
                  <div style={{ position: 'absolute', top: `${arena.unified3D ? -36 : (arena.monsterNameY - (effectiveMonsterZoom - 1) * ((quest?.monsterModelUrl || quest?.monsterAvatarConfig?.customModelUrl) ? 150 : 230))}px`, left: '50%', transform: `translateX(calc(-50% + ${arena.monsterNameX}px))`, zIndex: 5, whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', opacity: (monsterAnim.startsWith('death-') || monsterAnim === 'spider-flip') ? 0.3 : 1, transition: 'opacity 2s' }}>
                    {(!arena.unified3D) && (
                    <span style={{ fontWeight: 'bold', color: 'var(--accent-red)', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '0.65rem', background: 'rgba(0,0,0,0.6)', padding: '2px 6px', borderRadius: '4px' }}>{quest?.monsterName || 'Inimigo'}</span>
                    )}
                    {(!arena.unified3D) && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1px' }}>
                      {(() => {
                        const remainingHearts = Math.max(0, monsterHearts - (monsterAnim.startsWith('death-') ? 1 : 0));
                        if (remainingHearts <= 0) return null;
                        // Corações cheios (todos, exceto o atual que pode estar danificado por crítico)
                        const fullHearts = Math.max(0, remainingHearts - 1);
                        const hearts = [];
                        for (let i = 0; i < fullHearts; i++) {
                          hearts.push(<Heart key={`f${i}`} size={10} fill="#ef4444" color="#ef4444" />);
                        }
                        // Coração ATUAL renderizado conforme o RNG do crítico (1 = cheio, 1/2, 1/3, 1/4)
                        const frac = Math.max(0.01, Math.min(1, monsterHeartFrac));
                        hearts.push(
                          <span key="cur" style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
                            <Heart size={10} fill="rgba(239, 68, 68, 0.12)" color="#ef4444" />
                            <span style={{ position: 'absolute', inset: 0, width: `${frac * 100}%`, overflow: 'hidden' }}>
                              <Heart size={10} fill="#ef4444" color="#ef4444" />
                            </span>
                          </span>
                        );
                        return hearts;
                      })()}
                    </div>
                    )}
                    {frozen && iceMaxHp > 0 && (
                      <div style={{ width: '90px', height: '7px', background: 'rgba(0,0,0,0.55)', borderRadius: '4px', border: '1px solid #38bdf8', overflow: 'hidden', marginTop: '2px' }}>
                        <div style={{ width: `${Math.max(0, Math.min(100, (iceHp / iceMaxHp) * 100))}%`, height: '100%', background: 'linear-gradient(to right, #7dd3fc, #38bdf8)', transition: 'width 0.4s' }} />
                      </div>
                    )}
                  </div>
                <div className={`quest-arena-monster-inner ${monsterHealPulse ? 'monster-healing-active' : ''} ${monsterDodge ? 'monster-dodge-anim' : ''}`} style={{ position: 'relative', display: 'inline-block' }}>
                  {monsterHealPulse && <MonsterHealAura />}
                  {(() => {
                    const healTint = monsterHealPulse ? '#2dd4bf' : null;
                    if (transformState && !arena.unified3D) {
                      const tr = transformState;
                      const animalUrl = getTransformModelUrl(tr.animal);
                      const isRat = tr.animal === 'rato';
                      const isFrog = tr.animal === 'sapo';
                      const isPig = tr.animal === 'porco';
                      // Rato: PARADO, olhando para o personagem (esperando para atacar) — só as
                      // linhas de velocidade atrás indicam rapidez. Fica um pouco maior AUMENTANDO
                      // o canvas do viewer (não CSS scale, que cortava o topo).
                      const animCls = isFrog ? 'transform-hop' : '';
                      const viewerSize = isRat ? 210 : 190;
                      const trFeetBottom = Math.round(viewerSize * 0.2236);
                      // Porco: em repouso olha para a câmera (180°); ao ATACAR vira para o JOGADOR
                      // (esquerda = 90°) e golpeia de frente, não de lado.
                      const rotY = isPig ? (monsterAnim === 'attack' ? 90 : 180) : 0;
                      const tint = healTint || (isPig && tr.enraged ? '#ff2222' : null);
                      return (
                        <div style={{ transformOrigin: 'bottom center', marginBottom: `-${trFeetBottom}px` }}>
                          <div className={animCls || undefined} style={{ position: 'relative' }}>
                            {isRat && (
                              <>
                                <span className="rat-speed-line" style={{ top: '28%' }} />
                                <span className="rat-speed-line" style={{ top: '52%', animationDelay: '0.15s' }} />
                                <span className="rat-speed-line" style={{ top: '74%', animationDelay: '0.3s' }} />
                              </>
                            )}
                            <CustomModelViewer modelUrl={animalUrl} size={viewerSize} configRotY={rotY} animation="none" role="monster" effectTint={tint} preserveDrawingBuffer onCanvasReady={handleMonsterCanvasReady} />
                            {/* Badge da transformação — perto do topo do modelo */}
                            <div style={{ position: 'absolute', top: 4, left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap', zIndex: 6 }}>
                              <span style={{ fontSize: '0.55rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.5px', background: isPig && tr.enraged ? 'rgba(239,68,68,0.9)' : 'rgba(168,85,247,0.9)', color: 'white', padding: '1px 6px', borderRadius: '8px' }}>
                                {TRANSFORM_LABELS[tr.animal]}{isPig && tr.enraged ? ' (ENFURECIDO!)' : ''} · {Math.max(1, tr.turnsLeft - 1)} turno{Math.max(1, tr.turnsLeft - 1) > 1 ? 's' : ''}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }
                    const modelUrl = effectiveMonsterModelUrl;
                    const modelCfg = getMonsterModelCfg(modelUrl);
                    const modelScale = modelCfg?.scale ?? 1;
                    const modelOX = modelCfg?.offsetX ?? 0;
                    const modelOY = modelCfg?.offsetY ?? 0;

                    if (modelUrl) {
                      // Fase B (teste): em cena unificada, o GLB é renderizado dentro do VoxelArena3D.
                      if (arena.unified3D) return null;
                      const meltPct = damageEffect === 'burn' ? Math.max(0.55, 1 - effectLevel * 0.09) : 1;
                      const effectTintColor = (monsterHitFlash ? '#ff2222' : null) || healTint || (effectLevel > 0 ? (damageEffect === 'burn' ? '#ff8833' : damageEffect === 'poison' ? '#44ff66' : damageEffect === 'bleed' ? '#ff3333' : damageEffect === 'freeze' ? (effectLevel >= 3 ? '#3f9bff' : effectLevel === 2 ? '#7fc0ff' : '#cfe9ff') : null) : null);
                      const monsterSlowFactor = frozen ? 0 : (damageEffect === 'freeze' && effectLevel > 0 ? Math.max(0.22, 1 - effectLevel * 0.27) : 1);
                      const monsterZoom = effectiveMonsterZoom;
                      const mSize = Math.round(190 * Math.max(1, monsterZoom * 0.7));
                      const mCam = 10 * Math.max(1, monsterZoom * 0.7);
                      const glbFeetBottom = Math.round(mSize * 0.2236);
                      return <div style={{ transform: `translate(${modelOX}px, ${modelOY}px) scale(${modelScale}) scaleY(${meltPct})`, transformOrigin: 'bottom center', marginBottom: `-${glbFeetBottom}px` }}><CustomModelViewer modelUrl={modelUrl} textureUrl={effectiveMonsterSkinUrl} size={mSize} cameraDistance={mCam} animation={frozen ? 'none' : (monsterSpecialAnim || monsterAnim)} role="monster" zoom={effectiveMonsterZoom} configRotY={effectiveMonsterRotY} effectTint={effectTintColor} enraged={monsterRageActive} shatteredCount={fallenPartsRef.current.length} slowFactor={monsterSlowFactor} preserveDrawingBuffer onCanvasReady={handleMonsterCanvasReady} /></div>;
                    } else if (quest?.monsterAvatarConfig) {
                      if (arena.unified3D) return null;
                      const meltPct = damageEffect === 'burn' ? Math.max(0.55, 1 - effectLevel * 0.09) : 1;
                      const effectTintColor = healTint || (effectLevel > 0 ? (damageEffect === 'burn' ? '#ff8833' : damageEffect === 'poison' ? '#44ff66' : damageEffect === 'bleed' ? '#ff3333' : damageEffect === 'freeze' ? (effectLevel >= 3 ? '#3f9bff' : effectLevel === 2 ? '#7fc0ff' : '#cfe9ff') : null) : null);
                      const monsterSlowFactor = frozen ? 0 : (damageEffect === 'freeze' && effectLevel > 0 ? Math.max(0.22, 1 - effectLevel * 0.27) : 1);
                      return <div ref={monsterCharWrapRef} style={{ marginBottom: '-60px', transform: `scale(${effectiveMonsterZoom}) scaleY(${meltPct})`, transformOrigin: 'bottom center' }}><AvatarCharacter config={quest.monsterAvatarConfig} equippedItems={[]} size={170} animation={frozen ? 'idle' : ((monsterAnim === 'hurt' || monsterAnim === 'attack' || monsterAnim === 'attack-fatal-slow') ? monsterAnim as any : 'idle')} interactive={false} role="monster" hurt={!frozen && monsterAnim === 'hurt'} effectTint={healTint || (monsterRageActive ? '#ff2222' : (monsterHitFlash ? '#ff2222' : effectTintColor))} slowFactor={monsterSlowFactor} fallenBodyParts={fallenPartsRef.current} fallenLayerPortal={fallenLayerEl} /></div>;
                    } else {
                      return <img src={`https://api.dicebear.com/7.x/bottts/svg?seed=${quest?.title || 'monster'}&colors=red,orange,yellow`} alt="Monster" style={{ width: '100%', height: '100%', objectFit: 'contain', filter: healTint ? 'drop-shadow(0 0 15px #2dd4bf) hue-rotate(65deg)' : 'drop-shadow(0 0 10px rgba(239, 68, 68, 0.5))' }} />;
                    }
                  })()}
                  {/* Rocha de GELO 3D envolvendo o monstro congelado (derrete a cada turno) */}
                  {frozen && !arena.unified3D && (
                    <div style={{ position: 'absolute', left: '50%', bottom: 0, transform: 'translateX(-50%)', zIndex: 4, pointerEvents: 'none' }}>
                      <IceRockView size={Math.round(200 * Math.max(1, effectiveMonsterZoom))} melt={Math.max(0.15, iceMaxHp > 0 ? iceHp / iceMaxHp : 1)} />
                    </div>
                  )}
                  <div className="bruise-overlay" style={{ '--damage-opacity': Math.max(0, Math.min(1, (currentQIndex / Math.max(1, quest?.questions.length || 1)) * (damageEffect === 'impact' ? 2 : 1))) } as any} />
                  {/* No modo 3D o efeito é embutido no próprio modelo (tint 3D) — evita a
                      camada 2D desalinhada (ex.: bolhas de veneno fora do monstro). */}
                  {arenaRenderMode !== '3d' && <DamageEffectOverlay effect={damageEffect} level={effectLevel} justHit={effectFlash} frozen={frozen} />}
                  {transformPuff && (
                    <div key={transformPuff.id} className={`transform-puff${transformPuff.kind === 'revert' ? ' puff-revert' : ''}`}>
                      <div className="puff-shockwave-ring" />
                      <span className="puff-blob puff-blob-center" />
                      <span className="puff-blob" style={{ left: '22%', top: '24%', animationDelay: '0.03s' }} />
                      <span className="puff-blob" style={{ left: '76%', top: '26%', animationDelay: '0.06s' }} />
                      <span className="puff-blob" style={{ left: '18%', top: '64%', animationDelay: '0.08s' }} />
                      <span className="puff-blob" style={{ left: '78%', top: '66%', animationDelay: '0.10s' }} />
                      <span className="puff-blob" style={{ left: '50%', top: '16%', animationDelay: '0.04s' }} />
                      <span className="puff-blob" style={{ left: '50%', top: '80%', animationDelay: '0.09s' }} />
                      <span className="puff-blob" style={{ left: '34%', top: '46%', animationDelay: '0.07s' }} />
                      <span className="puff-blob" style={{ left: '66%', top: '50%', animationDelay: '0.11s' }} />

                      <span className="puff-sparkle" style={{ left: '16%', top: '18%', animationDelay: '0.03s', '--sparkle-x': '-30px', '--sparkle-y': '-30px' } as any} />
                      <span className="puff-sparkle" style={{ left: '84%', top: '20%', animationDelay: '0.07s', '--sparkle-x': '30px', '--sparkle-y': '-30px' } as any} />
                      <span className="puff-sparkle" style={{ left: '20%', top: '78%', animationDelay: '0.10s', '--sparkle-x': '-30px', '--sparkle-y': '30px' } as any} />
                      <span className="puff-sparkle" style={{ left: '82%', top: '76%', animationDelay: '0.13s', '--sparkle-x': '30px', '--sparkle-y': '30px' } as any} />
                      <span className="puff-sparkle" style={{ left: '50%', top: '8%', animationDelay: '0.02s', '--sparkle-x': '0px', '--sparkle-y': '-35px' } as any} />
                      <span className="puff-sparkle" style={{ left: '50%', top: '88%', animationDelay: '0.09s', '--sparkle-x': '0px', '--sparkle-y': '35px' } as any} />

                      <div className="puff-comic-badge">
                        <span className="puff-comic-text">PUFT!</span>
                      </div>
                    </div>
                  )}

                  {/* Onda de choque sônica (Rugido) */}
                  {shockwaveActive && <div className="monster-shockwave-ring" />}
                </div>
                </div>
                </div>
              )}

              {/* Projétil arremessado pelo monstro (surge no chão aos pés/mãos do monstro e voa na frente dele até o jogador) */}
              {monsterProjectile && (
                <div
                  key={monsterProjectile.id}
                  className="monster-projectile"
                  style={{
                    '--proj-size': `${Math.round(50 * effectiveMonsterZoom)}px`,
                    '--proj-start-x': `${arena.projStartX ?? 0}px`,
                    '--proj-start-y': `${arena.projStartY ?? 40}px`,
                    '--effective-proj-dist': `${monsterProjectile.distPx ?? getProjectileDistPx()}px`,
                    '--proj-target-y': `${arena.projTargetY ?? 80}px`,
                    '--proj-arc': `${arena.projArcHeight ?? 245}px`,
                  } as any}
                  onAnimationEnd={() => setMonsterProjectile(null)}
                >
                  <MonsterProjectileView
                    type={monsterProjectile.type}
                    customUrl={monsterProjectile.customUrl}
                    size={Math.round(50 * effectiveMonsterZoom)}
                  />
                </div>
              )}

              {/* Retângulo de Range / Campo de Ação da Magia (Apenas para o usuário no Debug) */}
              {((userData?.role === 'admin' || isSuperAdmin) && arena.showProjRange) && (
                <div
                  className="proj-range-debug-box"
                  style={{
                    position: 'absolute',
                    right: `calc(50% - ${(arena.projStartX ?? 0)}px)`,
                    bottom: `${arena.projStartY ?? 40}px`,
                    width: `${(arena.projTargetDist && arena.projTargetDist > 0) ? arena.projTargetDist : Math.max(50, (arena.attackDist || 240) + (arena.projStartX ?? 0))}px`,
                    height: `${Math.max(arena.projArcHeight ?? 245, (arena.projTargetY ?? 80) + 30)}px`,
                    border: '2px dashed #f59e0b',
                    borderRadius: '10px',
                    background: 'linear-gradient(to top, rgba(245, 158, 11, 0.05), rgba(245, 158, 11, 0.16))',
                    boxShadow: '0 0 15px rgba(245, 158, 11, 0.2), inset 0 0 15px rgba(245, 158, 11, 0.1)',
                    zIndex: 58,
                    pointerEvents: 'none',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* Trajetória Parabólica em SVG */}
                  <svg
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}
                    preserveAspectRatio="none"
                    viewBox="0 0 100 100"
                  >
                    <path
                      d={`M 100 100 Q 50 0 0 ${Math.max(0, Math.min(100, 100 - (((arena.projTargetY ?? 80)) / Math.max(arena.projArcHeight ?? 245, (arena.projTargetY ?? 80) + 30)) * 100))}`}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="2.5"
                      strokeDasharray="5 3"
                    />
                  </svg>

                  {/* Badge Origem (Monstro) */}
                  <div style={{ position: 'absolute', bottom: -12, right: -6, transform: 'translateY(100%)', background: 'rgba(239, 68, 68, 0.95)', color: '#fff', fontSize: '0.58rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '3px', border: '1px solid rgba(255,255,255,0.2)', boxShadow: '0 2px 6px rgba(0,0,0,0.5)' }}>
                    🔴 Origem ({arena.projStartX ?? 0}px, {arena.projStartY ?? 40}px)
                  </div>

                  {/* Badge Impacto (Jogador) */}
                  <div style={{ position: 'absolute', top: `${Math.max(0, Math.min(100, 100 - (((arena.projTargetY ?? 80)) / Math.max(arena.projArcHeight ?? 245, (arena.projTargetY ?? 80) + 30)) * 100))}%`, left: -6, transform: 'translate(-100%, -50%)', background: 'rgba(59, 130, 246, 0.95)', color: '#fff', fontSize: '0.58rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '3px', border: '1px solid rgba(255,255,255,0.2)', boxShadow: '0 2px 6px rgba(0,0,0,0.5)' }}>
                    🎯 Impacto ({arena.projTargetY ?? 80}px)
                  </div>

                  {/* Badge Topo do Arco & Alcance */}
                  <div style={{ position: 'absolute', top: -14, left: '50%', transform: 'translate(-50%, -100%)', background: 'rgba(245, 158, 11, 0.95)', color: '#000', fontSize: '0.58rem', fontWeight: 'bold', padding: '2px 8px', borderRadius: '4px', whiteSpace: 'nowrap', border: '1px solid rgba(0,0,0,0.2)', boxShadow: '0 2px 6px rgba(0,0,0,0.5)' }}>
                    ⚡ Range: { (arena.projTargetDist && arena.projTargetDist > 0) ? arena.projTargetDist : Math.max(50, (arena.attackDist || 240) + (arena.projStartX ?? 0)) }px · Arco: {arena.projArcHeight ?? 245}px
                  </div>
                </div>
              )}
            </div>

            {/* Camada ESTÁTICA das partes caídas (fora do contêiner animado do monstro) */}
            <div
              ref={(el) => { fallenLayerElRef.current = el; if (el && !fallenLayerEl) setFallenLayerEl(el); }}
              style={{ position: 'absolute', left: fallenLayerBox?.left ?? 0, top: fallenLayerBox?.top ?? 0, width: fallenLayerBox?.width ?? 0, height: fallenLayerBox?.height ?? 0, zIndex: 24, pointerEvents: 'none', overflow: 'hidden' }}
            />
            </div>
          );
        })()}

        {/* Content Area */}
        <div className="quest-content-area" style={{ flex: gameState === 'playing' ? '0 0 auto' : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: gameState === 'playing' ? 'flex-start' : 'center', overflowY: gameState === 'playing' ? 'visible' : 'auto', minHeight: 0, userSelect: 'none', WebkitUserSelect: 'none' }}>

          
          {gameState === 'intro' && quest && (
            <div className="glass-panel quest-victory-panel" style={{ width: '100%', maxWidth: '800px', textAlign: 'center', animation: 'epicZoom 0.5s ease-out', display: 'flex', flexDirection: 'column', maxHeight: '85vh', padding: '1.5rem' }}>
              <div style={{ flex: 1, overflowY: 'auto', paddingBottom: '1rem', msOverflowStyle: 'none', scrollbarWidth: 'none' }}>
                <Swords size={48} color="var(--gold-primary)" style={{ margin: '0 auto 1rem auto' }} />
                <h1 className="title-glow" style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>{quest.title}</h1>
                <p style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '1.5rem', lineHeight: 1.4 }}>{quest.description}</p>
              
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '0.75rem 1rem', borderRadius: '12px', border: '1px solid var(--border-glass)', flex: '1 1 140px' }}>
                  <h4 style={{ color: 'var(--text-secondary)', margin: '0 0 0.25rem 0', fontSize: '0.9rem' }}>Recompensa</h4>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--gold-primary)', fontSize: '1.1rem', fontWeight: 'bold' }}>
                    <Star size={20} /> {isStudyMode ? '0 XP (Estudo)' : `${Math.floor(quest.baseXp * (1 + (totalEquippedStats.xp / 100)))} XP`}
                  </div>
                </div>
                <div style={{ background: 'rgba(0,0,0,0.3)', padding: '0.75rem 1rem', borderRadius: '12px', border: '1px solid var(--border-glass)', flex: '1 1 140px' }}>
                  <h4 style={{ color: 'var(--text-secondary)', margin: '0 0 0.25rem 0', fontSize: '0.9rem' }}>Modo de Batalha</h4>
                  <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: quest.allowRetries ? 'var(--accent-green)' : 'var(--accent-red)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                    <ShieldAlert size={18} /> {quest.allowRetries ? 'Vidas Extras' : 'Hardcore'}
                  </div>
                </div>
              </div>
              </div>

              <div style={{ marginTop: 'auto', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                <button className="login-btn" onClick={() => beginQuest()} style={{ background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000000)', border: 'none', padding: '1rem 2rem', fontSize: '1.25rem', borderRadius: '50px', width: '100%' }}>
                  {isMapScenarioActive((quest as any)?.mapConfig) ? '🗺️ Explorar Cenário' : 'Iniciar Batalha'}
                </button>
              </div>
            </div>
          )}

          {gameState === 'playing' && quest && (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem', animation: 'fadeIn 0.3s ease-out', flex: 1 }}>
              {/* Feedback visual quando responde */}
              {feedback && (
                <div style={{ 
                  textAlign: 'center', 
                  padding: '1rem',
                  animation: 'fadeIn 0.3s ease-out',
                  background: feedback === 'correct' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                  borderRadius: '12px',
                  border: `1px solid ${feedback === 'correct' ? 'var(--accent-green)' : 'var(--accent-red)'}`,
                }}>
                  <p style={{ margin: 0, fontSize: '1.1rem', fontWeight: 'bold', color: feedback === 'correct' ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {feedback === 'correct' ? '✓ Resposta Correta!' : '✗ Resposta Incorreta!'}
                  </p>
                </div>
              )}
            </div>
          )}

          {gameState === 'result' && (
            <div className="glass-panel quest-victory-panel" style={{ margin: 'auto', width: '100%', maxWidth: '600px', textAlign: 'center', animation: 'epicZoom 0.5s ease-out', border: won ? '2px solid var(--gold-primary)' : '2px solid var(--accent-red)' }}>
              
              {errorMessage ? (
                <>
                  <ShieldAlert size={64} color="var(--text-secondary)" style={{ margin: '0 auto 2rem auto' }} />
                  <h2 style={{ fontSize: '2rem', marginBottom: '1rem' }}>Aviso</h2>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', marginBottom: '3rem' }}>{errorMessage}</p>
                </>
              ) : won ? (
                <>
                  <div className="quest-victory-avatar">
                    <div style={{ position: 'relative', display: 'inline-block' }}>
                      <AvatarCharacter 
                        config={userData?.avatarConfig || null} 
                        equippedItems={playerEquippedItems} 
                        size={120} 
                        animation={hpPercentage === 100 ? 'cheer' : baseAnim} 
                        expression={hpPercentage === 100 ? 'normal' : baseExp}
                        interactive={false} 
                      />
                      {battlePet && (
                        <div
                          title={`${battlePet.name || battlePet.species_name || 'Pet'} (Nv.${battlePet.level || 1})`}
                          style={{ position: 'absolute', right: -54, bottom: -6, display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 5, animation: 'float 3s ease-in-out infinite' }}
                        >
                          {petModelUrl ? (
                            <MonsterThumb
                              thumbKey={`vic_pet_${battlePet.id}_${petModelUrl}_${JSON.stringify((battlePet as any)?.stats?.appearance || null)}`}
                              modelUrl={getSafeUrl(petModelUrl) || petModelUrl}
                              rotY={180}
                              zoom={1}
                              size={72}
                              petAppearance={(battlePet as any)?.stats?.appearance || null}
                              transparentBg
                              fallbackIcon={<span style={{ fontSize: '1.8rem' }}>🐾</span>}
                            />
                          ) : (
                            <span style={{ fontSize: '1.8rem' }}>🐾</span>
                          )}
                          <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#fde68a', background: 'rgba(15,23,42,0.85)', padding: '1px 6px', borderRadius: 999, border: '1px solid rgba(251,191,36,0.45)', whiteSpace: 'nowrap' }}>
                            {battlePet.name || battlePet.species_name} 🐾
                          </span>
                        </div>
                      )}
                      <div className="bruise-overlay" style={{ '--damage-opacity': Math.max(0, Math.min(1, (maxHearts - currentHearts) / maxHearts)) } as any} />
                      {(() => {
                        // Suor baseado em estresse real na tela de vitória
                        const sweatLevel = stressLevel >= 0.75 ? 1 : stressLevel >= 0.5 ? 0.7 : stressLevel >= 0.25 ? 0.4 : 0;
                        if (sweatLevel === 0) return null;
                        return (
                          <div className="sweat-overlay" style={{ '--sweat-opacity': sweatLevel } as any}>
                            {stressLevel >= 0.25 && <div className="sweat-drop" />}
                            {stressLevel >= 0.5 && <div className="sweat-drop" />}
                            {stressLevel >= 0.75 && <div className="sweat-drop" />}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  <h1 className="title-glow quest-victory-title" style={{ marginBottom: '0.5rem', color: 'var(--gold-primary)' }}>VITÓRIA!</h1>
                  <p style={{ fontSize: '1.1rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>O monstro foi derrotado e o desafio foi superado.</p>
                  <div style={{ background: 'rgba(251, 191, 36, 0.1)', padding: '1rem', borderRadius: '12px', display: 'inline-block', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', gap: '2rem', justifyContent: 'center', alignItems: 'center' }}>
                      <div className="quest-victory-xp" style={{ fontWeight: 'bold', color: 'var(--gold-primary)', fontSize: '1.5rem' }}>+{isStudyMode ? 0 : Math.floor(currentXp * xpMultiplier)} XP</div>
                      <div className="quest-victory-xp" style={{ fontWeight: 'bold', color: 'var(--gold-secondary)', fontSize: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>+{isStudyMode ? 0 : Math.floor(currentXp * coinsMultiplier)} <Coins size={24}/></div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <XCircle size={64} color="var(--accent-red)" style={{ margin: '0 auto 1rem auto' }} />
                  <h1 className="title-glow quest-victory-title" style={{ marginBottom: '0.5rem', color: 'var(--accent-red)' }}>FALHA</h1>
                  <p style={{ fontSize: '1.1rem', color: 'var(--text-secondary)', marginBottom: '2rem' }}>Você foi derrotado. O tempo acabou ou você errou o ataque fatal.</p>
                </>
              )}

              <div style={{ display: 'flex', gap: '0.8rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="login-btn" onClick={() => exitToCamp()} disabled={saving} style={{ background: 'var(--btn-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)', padding: '0.8rem 2rem', fontSize: '1.1rem' }}>
                  {saving ? 'Salvando progresso...' : 'Retornar ao Acampamento'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDamageRankingModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    background: 'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(220,38,38,0.25) 100%)',
                    color: '#fbbf24',
                    border: '1px solid #f59e0b',
                    borderRadius: '12px',
                    padding: '0.8rem 1.4rem',
                    fontSize: '1rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 15px rgba(245,158,11,0.2)',
                  }}
                >
                  <Swords size={18} />
                  Ver Ranking Danos
                </button>
              </div>
            </div>
          )}

          {showChest && (
            <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.9)', zIndex: 100, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              {!chestOpened ? (
                <ChestReveal
                  onOpen={() => { setChestOpened(true); fadeOutMusic(1500); fadeOutAllSounds(1500); }}
                  chestModelUrl={selectedChestModel?.url}
                  chestOpenUrl={selectedChestModel?.open_url}
                  rarity={selectedChestModel?.rarity}
                  chestScale={selectedChestModel?.chestScale}
                  chestZoom={selectedChestModel?.chestZoom}
                  chestOffsetX={selectedChestModel?.chestOffsetX}
                  chestOffsetY={selectedChestModel?.chestOffsetY}
chestRotY={selectedChestModel?.chestRotY}
                  chestOpenOffsetX={selectedChestModel?.chestOpenOffsetX}
                  chestOpenOffsetY={selectedChestModel?.chestOpenOffsetY}
                  chestSwapSides={selectedChestModel?.chestSwapSides}
                  chestAudioUrl={selectedChestModel?.chestAudioUrl}
                  chestAudioRate={selectedChestModel?.chestAudioRate}
                  chestAudioStart={selectedChestModel?.chestAudioStart}
                  chestAudioDuration={selectedChestModel?.chestAudioDuration}
                />
              ) : (
                <div style={{ textAlign: 'center', animation: 'epicZoom 0.5s ease-out' }}>
                  <h2 style={{ fontSize: '3rem', color: 'var(--gold-primary)', marginBottom: '3rem', textShadow: '0 0 20px var(--gold-primary)' }}>Recompensas Adquiridas!</h2>
                  
                  <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '800px' }}>
                    <div style={{ background: 'rgba(255,215,0,0.1)', padding: '2rem', borderRadius: '16px', border: '1px solid var(--gold-primary)', minWidth: '150px', animation: 'popInChest 0.3s ease-out forwards', animationDelay: '0.1s', opacity: 0 }}>
                      <Coins size={48} color="var(--gold-primary)" style={{ margin: '0 auto 1rem auto' }} />
                      <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'white' }}>+{chestRewards.coins}</div>
                      <div style={{ color: 'var(--text-secondary)' }}>Moedas</div>
                    </div>
                    
                    {chestRewards.items.map((item, idx) => (
                      <div key={idx} style={{ background: 'var(--btn-bg)', padding: '2rem', borderRadius: '16px', border: '1px solid var(--border-glass)', minWidth: '150px', animation: 'popInChest 0.3s ease-out forwards', animationDelay: `${0.2 + idx * 0.1}s`, opacity: 0 }}>
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt={item.title} style={{ width: '64px', height: '64px', objectFit: 'contain', margin: '0 auto 1rem auto' }} />
                        ) : (
                          <Package size={48} color="var(--text-secondary)" style={{ margin: '0 auto 1rem auto' }} />
                        )}
                        <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: 'white' }}>{item.title}</div>
                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                          {item.isMonsterDrop ? <span style={{color: 'var(--accent-red)'}}>Drop!</span> : ''} {item.type === 'equippable' ? 'Equipamento' : `Consumível (x${item.quantity})`}
                        </div>
                      </div>
                    ))}
                  </div>
                  
                  <button className="login-btn" onClick={() => exitToCamp()} style={{ marginTop: '4rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000000)', padding: '1rem 3rem', fontSize: '1.2rem', animation: 'popInChest 0.3s ease-out forwards', animationDelay: '1s', opacity: 0 }}>
                    Coletar Tudo e Continuar
                  </button>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Barra fixa de itens utilizáveis (movida do cabeçalho) */}
        {gameState === 'playing' && powerups.length > 0 && (() => {
          const VISIBLE = 6;
          const maxScroll = Math.max(0, Math.ceil(powerups.length / VISIBLE) - 1) * VISIBLE;
          const scroll = Math.min(itemScrollIndex, maxScroll);
          const visible = powerups.slice(scroll, scroll + VISIBLE);
          const canLeft = scroll > 0;
          const canRight = scroll + VISIBLE < powerups.length;
          return (
            <div style={{ flexShrink: 0, width: '100%', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)', borderTop: '1px solid var(--border-glass)', padding: '0.4rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', zIndex: 25 }}>
              <button
                type="button"
                onClick={() => setItemScrollIndex(Math.max(0, scroll - VISIBLE))}
                disabled={!canLeft}
                aria-label="Itens anteriores"
                style={{ width: '28px', height: '28px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: canLeft ? 'rgba(245,158,11,0.2)' : 'transparent', border: canLeft ? '1px solid var(--gold-primary)' : '1px solid transparent', borderRadius: '50%', color: canLeft ? 'var(--gold-primary)' : 'transparent', cursor: canLeft ? 'pointer' : 'default', padding: 0 }}
              >
                <ChevronLeft size={18} />
              </button>

              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexShrink: 0 }}>
                {visible.map(p => {
                  const qty = p.count ?? p.quantity;
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleUsePowerup(p)}
                      title={`Usar: ${p.itemTitle}`}
                      style={{ position: 'relative', width: '44px', height: '44px', background: 'rgba(0,0,0,0.5)', border: '1px solid var(--border-glass)', borderRadius: '8px', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                    >
                      {p.itemImageUrl ? (
                        <img src={getSafeUrl(p.itemImageUrl)} alt={p.itemTitle} style={{ width: '32px', height: '32px', borderRadius: '4px', objectFit: 'contain' }} />
                      ) : (
                        <Zap size={22} color="var(--gold-primary)" />
                      )}
                      {qty && qty > 1 && (
                        <span style={{ position: 'absolute', top: -4, right: -4, background: 'var(--accent-red)', color: 'white', fontSize: '0.6rem', fontWeight: 'bold', padding: '1px 4px', borderRadius: '8px', zIndex: 2 }}>
                          {qty}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setItemScrollIndex(Math.min(maxScroll, scroll + VISIBLE))}
                disabled={!canRight}
                aria-label="Próximos itens"
                style={{ width: '28px', height: '28px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: canRight ? 'rgba(245,158,11,0.2)' : 'transparent', border: canRight ? '1px solid var(--gold-primary)' : '1px solid transparent', borderRadius: '50%', color: canRight ? 'var(--gold-primary)' : 'transparent', cursor: canRight ? 'pointer' : 'default', padding: 0 }}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          );
        })()}
      </div>

      {/* Arena Debug Panel - floating control for admins, only during gameplay */}
      {gameState === 'playing' && showDebugPanel && canArenaDebug('arena_debug', 'view') && (
        <ArenaDebugPanel
          config={arenaDebug}
          onChange={handleArenaDebugChange}
          onSave={handleSaveArenaDebug}
          onTestPlayerBubble={handleTestPlayerBubble}
          onTestMonsterBubble={handleTestMonsterBubble}
          onTestProjectile={triggerTestProjectile}
          onTestPlayerAttack={() => { setPlayerAnim('attack'); setTimeout(() => setPlayerAnim('idle'), 1600); }}
          onTestMonsterAttack={() => { setMonsterAnim('attack'); setTimeout(() => setMonsterAnim('idle'), 1600); }}
          isAdmin={userData?.role === 'admin' || isSuperAdmin}
          activeModeKey={activeModeKey}
          windowWidth={windowWidth}
          manualModeOverride={manualModeOverride}
          onSelectMode={handleSelectMode}
          currentMonsterModelUrl={effectiveMonsterModelUrl}
        />
      )}

      {/* FASE DO CENÁRIO (mapa explorável): antes da batalha, quando a missão tem cenário. */}
      {gameState === 'map' && quest && mapSetup && isMapScenarioActive((quest as any)?.mapConfig) && (
        <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 999999, display: 'flex', flexDirection: 'column' }}>
          <MapExplorerPoC
            playerMode
            scenarioConfig={mapSetup.config}
            scenarioTheme={mapSetup.theme as any}
            bossOverride={{ name: quest.monsterName, config: quest.monsterAvatarConfig }}
            missionQuestions={quest.questions}
            onBossTouched={handleMapBossFound}
            onVictory={(res) => {
              setMapSetup(null);
              finishGame(true, (currentXp || 0) + (res?.xp || 100));
            }}
            onDefeat={() => {
              setMapSetup(null);
              finishGame(false, 0, 'Você foi derrotado pelo chefe do cenário.');
            }}
            onExit={() => navigate('/dashboard')}
          />
        </div>
      )}

      {/* Transição de batalha estilo FF7 */}
      <BattleTransition
        active={transition !== 'none'}
        direction={transition === 'exit' ? 'exit' : 'enter'}
        onComplete={() => {
          if (transition === 'exit') navigate('/dashboard');
          else if (pendingBattleFromMapRef.current) {
            pendingBattleFromMapRef.current = false;
            startGame();
          }
          setTransition('none');
        }}
      />
      {/* Modal de Ranking de Dano */}
      {showDamageRankingModal && quest?.id && (
        <QuestDamageRankingModal
          questId={quest.id}
          questTitle={quest.title}
          monsterName={quest.monsterName || 'Monstro'}
          currentUserId={userData?.uid}
          currentEquippedItems={playerEquippedItems}
          tenantId={tenantId}
          onClose={() => setShowDamageRankingModal(false)}
        />
      )}
    </div>
  );
}
