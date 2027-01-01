// @ts-ignore
import React, { useEffect, useRef, useState, useCallback } from 'react';
// @ts-ignore
void React;
import { SkinViewer, IdleAnimation, WalkingAnimation, HitAnimation, PlayerAnimation, PlayerObject } from 'skinview3d';
// @ts-ignore - Three do skinview3d (mesma versão do boneco)
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { generateMinecraftSkinUrl } from '../lib/SkinGenerator';
import { applyPetCoatColor, attachPetAccessories } from '../lib/petCustomization';
import {
  computePetLifeState, formatPetAgeShort, lineageLabel, maybeInflictScenarioInjury,
  resolvePetVisualAppearance, rollWildAnimalGenome, type WildAnimalGenome,
} from '../lib/petGenetics';
import { fetchStrayRunawayPets, rescueRunawayPet, type Pet } from '../lib/pets';
import { addRanchMaterialsDelta, getBrasiliaDayString, loadRanchMaterials, type RanchMaterialKey } from '../lib/ranchMaterials';
import { generateSeedDesignUrl } from '../lib/seedDesigner';
import { generateVoxelItemFromImage } from '../lib/VoxelItemGenerator';
import { fetchUserInventorySpace } from '../lib/inventorySlots';
import { applyForgeGlowToModel, applyForgeGlint, resolveModelTransform, type AvatarConfig, type EquippedItem } from './AvatarCharacter';
import { useAuth } from '../contexts/AuthContext';
import { fetchEquippedItems, invalidateEquippedItems } from '../lib/equippedItems';
import { supabase } from '../lib/supabase';
import { calculateTotalStats } from '../lib/gacha';
import { RANKS, getRankForXp } from '../lib/ranks';
import { fetchActiveCoin, fetchActiveChest, fetchActiveDoor, fetchActiveKey, fetchModel3DById, fetchModelsByCategory, fetchSceneryModels, fetchAnimalModels, isImageUrl } from '../lib/model3d';
import { calculatePlayerHitDamage } from '../lib/combatDamage';
import { getEquippedDamageEffectInfo, FATALITY_BY_EFFECT } from '../lib/damageEffects';
import { resolveConsumableEffect } from '../lib/consumableEffects';
import { playConsumableSound, resolveAudioUrl, playCoinCollect } from '../lib/audioBank';
import { fetchPlayerBattleQuotes, pickPlayerBattleQuote, type PlayerBattleQuotes } from '../lib/playerQuotes';
import { computePlayerMoodProfile, recordMoodEvent } from '../lib/playerMood';
import ConsumableAnimationOverlay from './ConsumableAnimationOverlay';
import MapVirtualControls from './MapVirtualControls';

// Ordem personalizada da MOCHILA do mapa (persistida por aluno para não se perder).
const consumableOrderKey = (uid?: string) => `map_consumable_order_${uid || 'anon'}`;
const loadConsumableOrder = (uid?: string): string[] => {
  try { const raw = localStorage.getItem(consumableOrderKey(uid)); if (raw) { const arr = JSON.parse(raw); return Array.isArray(arr) ? arr.filter(x => typeof x === 'string') : []; } } catch { /* noop */ }
  return [];
};
const saveConsumableOrder = (uid?: string, list: any[] = []) => {
  try { localStorage.setItem(consumableOrderKey(uid), JSON.stringify(list.map(c => c.key).filter(Boolean))); } catch { /* noop */ }
};

// Tocador de efeitos ROBUSTO (WebAudio): desbloqueia no 1º gesto e pré-decodifica os
// áudios, para tocarem SEM depender do autoplay do HTMLAudio (que às vezes é bloqueado).
const sfx = (() => {
  let ctx: AudioContext | null = null;
  const cache = new Map<string, AudioBuffer>();
  let lastError = '';
  const ensure = (): AudioContext | null => { if (!ctx) { try { ctx = new ((window as any).AudioContext || (window as any).webkitAudioContext)(); } catch (e: any) { lastError = 'ctx:' + (e?.message || e); ctx = null; } } return ctx; };
  const preload = async (url: string) => {
    if (!url || cache.has(url)) return;
    const c = ensure(); if (!c) return;
    try { const r = await fetch(url); const ab = await r.arrayBuffer(); const buf = await c.decodeAudioData(ab); cache.set(url, buf); } catch (e: any) { lastError = 'decode:' + (e?.message || e); }
  };
  return {
    unlock() { const c = ensure(); if (c && c.state === 'suspended') c.resume().catch((e: any) => { lastError = 'resume:' + (e?.message || e); }); },
    preload,
    play(url: string, vol = 0.8, rate = 1.0) {
      if (!url) { lastError = 'no-url'; return; }
      const c = ensure(); if (!c) return;
      if (c.state === 'suspended') c.resume().catch((e: any) => { lastError = 'resume:' + (e?.message || e); });
      const buf = cache.get(url);
      if (buf) {
        try {
          const s = c.createBufferSource();
          s.buffer = buf;
          s.playbackRate.value = rate;
          const g = c.createGain();
          g.gain.value = vol;
          s.connect(g);
          g.connect(c.destination);
          s.start();
          return;
        } catch (e: any) { lastError = 'buf:' + (e?.message || e); }
      }
      try {
        const a = new Audio(url);
        a.volume = vol;
        a.playbackRate = rate;
        a.play().catch((e: any) => { lastError = 'html5:' + (e?.name || e?.message || e); });
      } catch (e: any) { lastError = 'new:' + (e?.message || e); }
      preload(url);
    },
    status() { const c = ensure(); return { state: c ? c.state : 'none', buffers: cache.size, error: lastError }; },
    // Tom SINTETIZADO (sem arquivo) — para testar a saída de áudio do dispositivo.
    beep(vol = 0.35) {
      const c = ensure(); if (!c) return;
      if (c.state === 'suspended') c.resume().catch((e: any) => { lastError = 'resume:' + (e?.message || e); });
      try {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 660;
        const g = c.createGain(); g.gain.value = vol;
        o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.8);
      } catch (e: any) { lastError = 'beep:' + (e?.message || e); }
    },
  };
})();

// Efeitos de consumível ÚTEIS no cenário de exploração (cura HP e cura de efeitos).
// Ex.: "calmante" e outros sem serventia aqui NÃO entram no inventário.
const USEFUL_CONSUMABLE_EFFECTS = new Set(['restore_hp', 'heal_1_hp', 'cure_freeze', 'cure_burn', 'cure_poison', 'cure_bleed', 'cure_electric', 'cure_stun']);

/* ============================================================
   MAP EXPLORER POC (Three puro) — personagem 3D REAL no mapa,
   câmera 3ª pessoa, corpo gira ao andar, colisão e NÉVOA de
   exploração (áreas não exploradas cobertas por película preta).
   ============================================================ */

type ThemeKey = 'plains' | 'desert' | 'nether' | 'tundra' | 'end';

const THEMES: Record<ThemeKey, {
  label: string; ground: string; wall: string; sky: string; fog: string;
  hazardLabel: string; hazardColor: string; hazardOn: boolean; fatal?: boolean;
}> = {
  plains: { label: '🌿 Planície Verdejante', ground: '#6ab04c', wall: '#2f6b22', sky: '#7ec8ee', fog: '#aee3b8', hazardLabel: '—', hazardColor: '#ffffff', hazardOn: false },
  desert: { label: '🏜️ Deserto', ground: '#e0b063', wall: '#a9742f', sky: '#f8d99b', fog: '#f0cf94', hazardLabel: '🌵 Cacto (sangra)', hazardColor: '#2f9e44', hazardOn: true },
  nether: { label: '🌋 Nether Vulcânico', ground: '#4a2323', wall: '#8a4433', sky: '#2a0d0d', fog: '#4a1a1a', hazardLabel: '🌋 Lava (fogo)', hazardColor: '#ff8c00', hazardOn: true, fatal: true },
  tundra: { label: '❄️ Tundra Congelada', ground: '#cfe3f2', wall: '#8fb6dd', sky: '#a9cde8', fog: '#d7e8f5', hazardLabel: '🧊 Frio (congela)', hazardColor: '#8fc0ff', hazardOn: true },
  end: { label: '🟣 O Fim (apocalíptico)', ground: '#4a4657', wall: '#241f2f', sky: '#100f16', fog: '#1c1a26', hazardLabel: '💥 Solo instável', hazardColor: '#b06bff', hazardOn: true, fatal: true },
};

const DEF_COLS = 48, DEF_ROWS = 18;
const DEF_REVEAL_RADIUS = 7;
// Resistência dos quebráveis (picareta precisa vencer a DEFESA; o excedente + ataque vira dano).
const WALL_HP = 1000, WALL_DEF = 250;
// @ts-ignore
const ROCK_DEF = 5;
void ROCK_DEF;
const HAZARD_DEF = 5, DOOR_HP = 600, DOOR_DEF = 120;
// Dano da picareta de DEBUG (fallback para testar quebra de rochas sem item).
const DEBUG_PICKAXE_DMG = 25;
// Cores dos status negativos (mesma paleta da batalha) para o TINT do monstro.
const STATUS_COLORS: Record<string, string> = { poison: '#44ff66', burn: '#ff8833', electric: '#ffe94a', bleed: '#ff3333', freeze: '#9fd8ff' };
const STATUS_DUR_MS = 3000;
// Detecta dispositivo de toque (mobile) para adaptar as dicas de interação.
const IS_TOUCH = typeof window !== 'undefined' && (('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0);

// Animação de ataque: sobe o braço e DESCE com força (corte completo), como na batalha.
function makeAttack(): any {
  return new (class extends PlayerAnimation {
    animate(player: any) {
      const t = Math.min(1, (this as any).progress);
      // 0 → 0.35: levanta o braço; 0.35 → 1: desce com força (corte)
      const swing = t < 0.35 ? (t / 0.35) : (1 - (t - 0.35) / 0.65);
      const a = Math.max(0, Math.min(1, swing));
      const ra = player.skin.rightArm; const la = player.skin.leftArm;
      if (ra) { ra.rotation.x = -Math.PI * 0.95 * a; ra.rotation.z = -0.25 * a; }
      if (la) { la.rotation.x = Math.PI * 0.2 * a; la.rotation.z = Math.PI * 0.02; }
      if (player.skin.body) player.skin.body.rotation.x = -0.12 * a;
    }
  })();
}

interface Grid { wall: boolean[][]; start: { x: number; z: number }; end: { x: number; z: number }; doorCells: { x: number; z: number }[] }

// Layout PINTADO no editor: cada string é uma linha. '.'=livre, '#'=parede, 'D'=porta, 'S'=início, 'E'=fim.
function gridFromLayout(layout: string[]): Grid | null {
  const rows = layout.length; if (!rows) return null;
  const cols = layout[0].length;
  if (cols < 3 || layout.some(r => r.length !== cols)) return null;
  const wall: boolean[][] = [];
  const doorCells: { x: number; z: number }[] = [];
  let start = { x: 1, z: Math.floor(rows / 2) };
  let end = { x: cols - 2, z: Math.floor(rows / 2) };
  let hasStart = false, hasEnd = false;
  for (let z = 0; z < rows; z++) {
    const row: boolean[] = [];
    for (let x = 0; x < cols; x++) {
      const ch = layout[z][x];
      if (ch === '#') { row.push(true); continue; }
      row.push(false);
      if (ch === 'D') doorCells.push({ x, z });
      else if (ch === 'S') { start = { x, z }; hasStart = true; }
      else if (ch === 'E') { end = { x, z }; hasEnd = true; }
    }
    wall.push(row);
  }
  if (!hasStart) wall[start.z][start.x] = false;
  if (!hasEnd) wall[end.z][end.x] = false;
  return { wall, start, end, doorCells };
}

function generateGrid(cols: number, rows: number, opts?: { wallDensity?: number; doorCount?: number }): Grid {
  const wallDensity = Math.max(0.05, Math.min(0.7, opts?.wallDensity ?? 0.26));
  const doorCount = Math.max(1, Math.min(6, opts?.doorCount ?? 2));
  const isWallCell = (wall: boolean[][], x: number, z: number) => x < 0 || x >= cols || z < 0 || z >= rows || wall[z][x];
  const reachable = (wall: boolean[][], start: { x: number; z: number }) => {
    const seen = new Set<string>([`${start.x},${start.z}`]); const q = [start];
    while (q.length) { const c = q.shift()!; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = c.x + dx, nz = c.z + dz; if (isWallCell(wall, nx, nz)) continue; const k = `${nx},${nz}`; if (!seen.has(k)) { seen.add(k); q.push({ x: nx, z: nz }); } } }
    return seen;
  };
  // Colunas de portas distribuídas uniformemente.
  const DOOR_COLS: number[] = [];
  for (let i = 1; i <= doorCount; i++) DOOR_COLS.push(Math.floor(cols * (i / (doorCount + 1))));
  // Tenta gerar labirinto orgânico conectando início e fim
  for (let attempt = 0; attempt < 40; attempt++) {
    const wall: boolean[][] = [];
    for (let z = 0; z < rows; z++) { const row: boolean[] = []; for (let x = 0; x < cols; x++) row.push(Math.random() < wallDensity); wall.push(row); }
    for (let x = 0; x < cols; x++) { wall[0][x] = true; wall[rows - 1][x] = true; }
    for (let z = 0; z < rows; z++) { wall[z][0] = true; wall[z][cols - 1] = true; }
    const start = { x: 1, z: Math.floor(rows / 2) };
    const end = { x: cols - 2, z: Math.floor(rows / 2) };
    wall[start.z][start.x] = false; wall[end.z][end.x] = false;
    const doorCells: { x: number; z: number }[] = [];
    for (const xd of DOOR_COLS) {
      const freeCol: number[] = [];
      for (let z = 0; z < rows; z++) if (!wall[z][xd]) freeCol.push(z);
      const zc = freeCol.length ? freeCol[Math.floor(Math.random() * freeCol.length)] : Math.floor(rows / 2);
      for (let z = 0; z < rows; z++) wall[z][xd] = (z !== zc);
      doorCells.push({ x: xd, z: zc });
    }
    const seen = reachable(wall, start);
    if (!seen.has(`${end.x},${end.z}`)) continue;
    for (let z = 0; z < rows; z++) for (let x = 0; x < cols; x++) {
      if (!wall[z][x] && !seen.has(`${x},${z}`)) wall[z][x] = true;
    }
    if (doorCells.some(d => wall[d.z][d.x])) continue;
    return { wall, start, end, doorCells };
  }

  // Se não conectou aleatoriamente em 40 tentativas, gera com caminho escavado garantido (NUNCA vazio!)
  const wall: boolean[][] = [];
  for (let z = 0; z < rows; z++) {
    const row: boolean[] = [];
    for (let x = 0; x < cols; x++) row.push(Math.random() < wallDensity);
    wall.push(row);
  }
  for (let x = 0; x < cols; x++) { wall[0][x] = true; wall[rows - 1][x] = true; }
  for (let z = 0; z < rows; z++) { wall[z][0] = true; wall[z][cols - 1] = true; }
  const start = { x: 1, z: Math.floor(rows / 2) };
  const end = { x: cols - 2, z: Math.floor(rows / 2) };
  wall[start.z][start.x] = false;
  wall[end.z][end.x] = false;

  const doorCells: { x: number; z: number }[] = [];
  for (const xd of DOOR_COLS) {
    const zc = 1 + Math.floor(Math.random() * (rows - 2));
    for (let z = 0; z < rows; z++) wall[z][xd] = (z !== zc);
    doorCells.push({ x: xd, z: zc });
  }

  // Escava caminho navegável interligando start -> portas -> end
  const pathPoints = [start, ...doorCells, end];
  for (let i = 0; i < pathPoints.length - 1; i++) {
    const p1 = pathPoints[i];
    const p2 = pathPoints[i + 1];
    let cx = p1.x;
    let cz = p1.z;
    while (cx !== p2.x) {
      cx += (p2.x > cx ? 1 : -1);
      if (cx > 0 && cx < cols - 1 && cz > 0 && cz < rows - 1) {
        wall[cz][cx] = false;
        if (cz + 1 < rows - 1 && Math.random() < 0.4) wall[cz + 1][cx] = false;
      }
    }
    while (cz !== p2.z) {
      cz += (p2.z > cz ? 1 : -1);
      if (cx > 0 && cx < cols - 1 && cz > 0 && cz < rows - 1) {
        wall[cz][cx] = false;
        if (cx + 1 < cols - 1 && Math.random() < 0.4) wall[cz][cx + 1] = false;
      }
    }
  }

  for (const d of doorCells) wall[d.z][d.x] = false;
  wall[start.z][start.x] = false;
  wall[end.z][end.x] = false;
  for (let x = 0; x < cols; x++) { wall[0][x] = true; wall[rows - 1][x] = true; }
  for (let z = 0; z < rows; z++) { wall[z][0] = true; wall[z][cols - 1] = true; }

  const seen = reachable(wall, start);
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      if (!wall[z][x] && !seen.has(`${x},${z}`)) wall[z][x] = true;
    }
  }
  return { wall, start, end, doorCells };
}

// Bal�o de fala 3D (sprite com texto) � usado pelo jogador e pelos monstros no mapa.
function makeBubbleTexture(text: string): { tex: any; w: number; h: number } {
  const cv = document.createElement('canvas'); const g = cv.getContext('2d')!;
  const fs = 22; g.font = `bold ${fs}px sans-serif`;
  const tw = Math.ceil(g.measureText(text).width);
  cv.width = Math.min(300, Math.max(110, tw + 26)); cv.height = 64;
  const c = cv.getContext('2d')!;
  const rr = (x: number, y: number, w: number, h: number, r: number) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  c.fillStyle = 'rgba(255,255,255,0.97)'; rr(3, 3, cv.width - 6, 40, 10); c.fill();
  c.beginPath(); c.moveTo(cv.width / 2 - 8, 42); c.lineTo(cv.width / 2 + 8, 42); c.lineTo(cv.width / 2, 56); c.closePath(); c.fill();
  c.fillStyle = '#0b1220'; c.font = `bold ${fs}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, cv.width / 2, 23, cv.width - 18);
  const tex = new THREE.CanvasTexture(cv); (tex as any).colorSpace = (THREE as any).SRGBColorSpace; return { tex, w: cv.width, h: cv.height };
}
// Falas gen�ricas dos monstros do mapa (ataque / dano / derrota).

export default function MapExplorerPoC({
  onExit,
  config: configProp,
  equippedItems: itemsProp,
  scenarioConfig,
  playerMode = false,
  scenarioTheme,
  bossOverride,
  missionQuestions,
  onBossTouched,
  onVictory,
  onDefeat,
  tenantId: tenantIdProp,
}: {
  onExit?: () => void;
  config?: AvatarConfig | null;
  equippedItems?: EquippedItem[];
  scenarioConfig?: any;
  playerMode?: boolean;
  scenarioTheme?: ThemeKey;
  bossOverride?: { name?: string; config?: any };
  missionQuestions?: any[];
  onBossTouched?: (remainingHp: number) => void;
  onVictory?: (result: { coins: number; xp: number }) => void;
  onDefeat?: () => void;
  tenantId?: string | null;
}) {
  void onBossTouched;
  const { userData } = useAuth();
  const missionQuestionsRef = useRef<any[] | null>(missionQuestions || null);
  missionQuestionsRef.current = missionQuestions || null;
  const [themeKey, setThemeKey] = useState<ThemeKey>(scenarioTheme || 'plains');
  const [seed, setSeed] = useState(0);
  const [msg, setMsg] = useState('WASD: Andar · ESPAÇO: Pular · F ou Clique: Atacar · E: Interagir · Q: Nadar · Explore até o BOSS à direita.');
  const [coins, setCoins] = useState(0);
  const [dead, setDead] = useState(false);
  const [bossTouched, setBossTouched] = useState(false);
  const [playerHearts, setPlayerHearts] = useState<number>((userData as any)?.hp ?? 3);
  const [playerItems, setPlayerItems] = useState<EquippedItem[]>(itemsProp || []);
  const [consumables, setConsumables] = useState<any[]>([]);
  const [itemsReady, setItemsReady] = useState(false);
  const [showPetTutorial, setShowPetTutorial] = useState(false);
  const [stamina, setStamina] = useState(100);
  const [oxygen, setOxygen] = useState(100);
  const [heldKeysCount, setHeldKeysCount] = useState(0);
  const [damagePops, setDamagePops] = useState<any[]>([]);
  const [critFx, setCritFx] = useState<{ id: number; side: 'out' | 'in'; msg?: string } | null>(null);
  const [activeConsumableAnim, setActiveConsumableAnim] = useState<any>(null);
  const [sfxOn, setSfxOn] = useState(false);
  const [sfxDiag, setSfxDiag] = useState('');
  // Tutorial de 1ª visita: instruções de controles; monstros ficam PASSIVOS até terminar.
  // Persistido no PERFIL do aluno (users.inventory_preferences) → vale em qualquer dispositivo.
  const [tutorialStep, setTutorialStep] = useState<number>(() => {
    return (userData as any)?.inventoryPreferences?.mapTutorialDone ? -1 : 0;
  });
  const tutorialActiveRef = useRef(tutorialStep >= 0);
  tutorialActiveRef.current = tutorialStep >= 0;
  const finishTutorial = () => {
    const uid = userData?.uid;
    if (uid) {
      const prefs = { ...((userData as any)?.inventoryPreferences || {}), mapTutorialDone: true };
      Promise.resolve(supabase.from('users').update({ inventory_preferences: prefs }).eq('id', uid)).catch((e: any) => console.warn('[MapPoC] falha ao marcar tutorial como visto:', e));
    }
    setTutorialStep(-1);
  };
  const tutorialSteps = IS_TOUCH ? [
    { icon: '🕹️', title: 'Stick L (Andar / Correr)', text: 'Use o analógico esquerdo para mover seu personagem. Incline mais longe para correr!' },
    { icon: '🎥', title: 'Stick R (Girar a Câmera)', text: 'Use o analógico direito para girar a câmera 360° suavemente ao redor do seu herói.' },
    { icon: '🎮', title: 'D-Pad de Itens', text: 'Use as setas embaixo do Stick L para trocar de arma (◀ ▶), alternar a picareta (⛏️) e usar poções (🧪).' },
    { icon: '⚔️', title: 'Botões de Ação', text: 'Use os botões na direita para bater (⚔️), pular (🦘), correr (🏃), interagir/abrir portas (🔑) e mudar a visão (👁️).' },
  ] : [
    { icon: '🏃', title: 'Andar e Correr', text: 'Use WASD ou as setas para andar pelo mapa. Segure SHIFT para correr (+25% vel., consome vigor)!' },
    { icon: '⚔️', title: 'Atacar', text: 'Pressione ESPAÇO, F ou clique com o mouse para atacar com a arma equipada (o vigor drena e regenera parado).' },
    { icon: '🦘', title: 'Pular e Nadar', text: 'Pressione Q para saltar no solo ou bater pernas para nadar e subir na água!' },
    { icon: '⛏️', title: 'Picareta', text: 'Pressione P para equipar a picareta e quebrar rochas.' },
    { icon: '👁️', title: 'Primeira pessoa', text: 'Pressione V para alternar entre 3ª e 1ª pessoa.' },
    { icon: '🔑', title: 'Interagir', text: 'Pressione E em portas e baús para interagir com eles.' },
  ];
  const playerScreenRef = useRef({ x: 0, y: 0 });
  const animAnchorRef = useRef<'feet' | 'head'>('feet');
  const animWrapRef = useRef<HTMLDivElement>(null);
  const dragIdxRef = useRef<number | null>(null);

  // Controles MOBILE: Dual Stick (L: Movimento, R: Câmera) + D-Pad + Ações
  const joyRef = useRef({ x: 0, y: 0 });
  const joyCamRef = useRef({ x: 0, y: 0 });
  const sprintActiveRef = useRef(false);
  const [isSprinting, setIsSprinting] = useState(false);
  const [mobileControlsVisible, setMobileControlsVisible] = useState(() => {
    return IS_TOUCH || (typeof window !== 'undefined' && window.innerWidth < 1024);
  });
  const attackActionRef = useRef<() => void>(() => {});
  const jumpActionRef = useRef<() => void>(() => {});
  const fpToggleRef = useRef<() => void>(() => {});
  const [doorQuestion, setDoorQuestion] = useState<any>(null);
  const [doorBusy, setDoorBusy] = useState(false);
  const [doorTarget, setDoorTarget] = useState<any>(null);

  // LUTA CONTRA O BOSS por PERGUNTAS E TURNOS 3D
  const [bossFight, setBossFight] = useState<any>(null);
  const [bossTimeLeft, setBossTimeLeft] = useState<number | null>(null);
  const [bossFeedback, setBossFeedback] = useState<string | null>(null);
  const [bossFlash, setBossFlash] = useState<string | null>(null);
  void bossFlash; void setBossFlash;
  const [scenarioResult, setScenarioResult] = useState<'victory' | 'defeat' | null>(null);
  const bossBaseHpRef = useRef(300);
  const bossFightRef = useRef<any>(null);
  const bossAnswerRef = useRef<(i: number) => void>(() => {});
  const bossFinishRef = useRef<() => void>(() => {});
  const bossQuestionLoadingRef = useRef(false);
  const bossGruntTimerRef = useRef<number | null>(null);
  const victoryAudioRef = useRef<HTMLAudioElement | null>(null);
  const usedQuestionIdsRef = useRef<Set<string>>(new Set());

  // Encerra imediatamente a música de vitória quando o jogador recebe recompensas ou sai
  const stopVictoryMusic = useCallback(() => {
    if (victoryAudioRef.current) {
      try {
        victoryAudioRef.current.pause();
        victoryAudioRef.current.currentTime = 0;
      } catch { /* noop */ }
      victoryAudioRef.current = null;
    }
  }, []);

  // Cronômetro da pergunta ativa do chefe (se esgotar sem resposta, o chefe contra-ataca)
  useEffect(() => {
    if (!bossFight?.question || bossFight.done) {
      setBossTimeLeft(null);
      return;
    }
    const limit = Math.max(5, Number(bossFight.question.timeLimit) || 30);
    setBossTimeLeft(limit);
    const startTime = performance.now();
    const interval = window.setInterval(() => {
      const elapsed = (performance.now() - startTime) / 1000;
      const remaining = Math.max(0, limit - elapsed);
      setBossTimeLeft(remaining);
      if (remaining <= 0) {
        window.clearInterval(interval);
        if (bossAnswerRef.current) {
          bossAnswerRef.current(-1);
        }
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [bossFight?.question]);

  // Câmera cinematográfica lateral (Perfil)
  const cinematicCamActive = useRef(false);
  const cinematicCamTargetPos = useRef<THREE.Vector3 | null>(null);
  const cinematicCamLookAt = useRef<THREE.Vector3 | null>(null);
  const currentCamLookAt = useRef<THREE.Vector3>(new THREE.Vector3());
  const [puffs, setPuffs] = useState<any[]>([]);
  // Overlay de recompensa ao abrir um baú (itens em círculos por raridade).
  const [chestReward, setChestReward] = useState<{ items: any[]; coins: number } | null>(null);
  useEffect(() => {
    if (!chestReward) return;
    const t = window.setTimeout(() => setChestReward(null), 4800);
    return () => window.clearTimeout(t);
  }, [chestReward]);
  const [hint, setHint] = useState('');
  const mountRef = useRef<HTMLDivElement>(null);
  const theme = THEMES[themeKey];
  // HP em CORAÇÕES (estilo Zelda) IGUAL AO PERFIL: 3 + patente + vitalidade.
  // O que sobrar aqui é o que entra na batalha contra o chefe.
  const totalEquippedStats = calculateTotalStats(playerItems as any[], (userData as any)?.distributedStats);
  // Picareta REAL no inventário (para o HUD saber se usa o item ou a debug de fallback).
  const hasRealPickaxeItem = (playerItems || []).some(i => String(i.avatarPart) === 'pickaxe' || /picareta|pickaxe/i.test(String(i.itemTitle || '')) || ['tool', 'pickaxe'].includes(String(i.itemCategory)));
  // A picareta de DEBUG só existe para STAFF (admin/superadmin/coordinator/teacher), nunca para alunos.
  const canDebugPickaxe = userData?.role === 'admin' || userData?.role === 'superadmin' || userData?.role === 'coordinator' || userData?.role === 'teacher';
  const currentRankObj = getRankForXp((userData as any)?.xp || 0, (userData as any)?.classId);
  const rankIndex = Math.max(0, RANKS.findIndex(r => r.name === currentRankObj.name));
  const moodMod = computePlayerMoodProfile(userData?.uid, userData);
  const maxHearts = Math.max(2, Math.round((Math.max(3, 3 + Math.floor(rankIndex / 2)) + Math.floor((totalEquippedStats.vitality || 0) / 30)) * moodMod.combatHpMult));
  const profileHp = (userData as any)?.hp;
  const startHearts = (profileHp !== undefined && profileHp !== null) ? Math.min(maxHearts, Number(profileHp)) : maxHearts;
  const rawPlayerSpeed = Number(
    (totalEquippedStats as any)?.speed ||
    (userData as any)?.distributedStats?.speed ||
    scenarioConfig?.playerSpeed ||
    4.2
  );
  const basePlayerSpeed = (rawPlayerSpeed > 0 ? rawPlayerSpeed : 4.2) * moodMod.moveSpeedMult;

  // Valores "vivos" lidos pelo loop Three (evita reiniciar o jogo a cada render).
  const statsRef = useRef({ maxHearts, startHearts, attack: totalEquippedStats.attack, critChance: 5, speed: basePlayerSpeed });
  statsRef.current = {
    maxHearts, startHearts,
    attack: Math.max(1, Math.round(totalEquippedStats.attack * moodMod.combatDamageMult)),
    critChance: Math.min(50, 5 + (totalEquippedStats.persuasion || 0) + Math.floor((totalEquippedStats.fortitude || 0) / 2)),
    speed: basePlayerSpeed,
  };
  // Config do avatar lida por REF (o AuthContext atualiza o userData em visibilitychange/focus,
  // mudando a identidade do objeto — se ficasse nas deps do efeito, o mapa regenerava sozinho).
  const cfgRef = useRef<any>(null);
  cfgRef.current = configProp || (userData as any)?.avatarConfig || null;
  // Portas: ponte entre a UI (React) e o loop Three (declarado cedo por causa do TDZ).
  const askDoorRef = useRef<(x: number, z: number) => void>(() => {});
  const openDoorRef = useRef<(x: number, z: number) => void>(() => {});
  const spawnMonstersRef = useRef<(x: number, z: number, n: number) => void>(() => {});
  const doorWrongRef = useRef<(x: number, z: number) => void>(() => {});
  const gamePausedRef = useRef(false);
  const interactRef = useRef<() => void>(() => {});
  const pickaxeToggleRef = useRef<() => void>(() => {});

  // Callback para o POC "usar" um consumível (curar HP) — acionado pela UI.
  const useConsumableRef = useRef<(heal: number) => void>(() => {});
  const healPlayer = useCallback((amount: number) => { useConsumableRef.current(amount); }, []);

// Usa o item de um slot (clique, toque ou tecla 1-0): cura + animação de uso.
  // DEDUZ o item da mochila do aluno (user_items) — não é só "efeito visual".
  const consumeAtRef = useRef<(i: number) => void>(() => {});
  const consumeAt = useCallback((i: number) => {
    const c = consumables[i];
    if (!c) return;
    const heal = c.effect === 'restore_hp' ? maxHearts : (c.effect === 'heal_1_hp' ? 1 : (c.heal || 0));
    if (heal > 0 && playerHearts >= maxHearts) return;
    if (heal > 0) healPlayer(heal);
    const cfg = resolveConsumableEffect({ ...c, gameEffect: c.effect });
    animAnchorRef.current = cfg.category === 'eating' ? 'head' : 'feet';
    try { playConsumableSound(cfg.soundType, cfg.customSoundUrl); } catch { /* noop */ }
    setActiveConsumableAnim({
      id: String(Date.now()) + '_' + Math.random().toString(36).slice(2), presetId: cfg.presetId, category: cfg.category,
      primaryColor: cfg.primaryColor, secondaryColor: cfg.secondaryColor, glowColor: cfg.glowColor,
      scale: cfg.scale, itemTitle: cfg.itemTitle, itemImageUrl: cfg.itemImageUrl,
    });
    // Deduz UMA unidade da pilha real (user_items): atualiza quantity ou apaga se zerar.
    const stacks: { id: string; qty: number }[] = c.stacks || [];
    const stack = stacks.find(s => s.qty > 0);
    if (stack) {
      stack.qty -= 1;
      if (stack.qty <= 0) {
        Promise.resolve(supabase.from('user_items').delete().eq('id', stack.id)).catch(() => {});
      } else {
        Promise.resolve(supabase.from('user_items').select('data').eq('id', stack.id).maybeSingle())
          .then(({ data: row }) => {
            if (row && row.data) {
              Promise.resolve(supabase.from('user_items').update({ data: { ...row.data, quantity: stack.qty } }).eq('id', stack.id)).catch(() => {});
            }
          }).catch(() => {});
      }
    }
    setConsumables(prev => prev.map((x, j) => j === i ? { ...x, qty: x.qty - 1, stacks } : x).filter(x => x.qty > 0));
  }, [consumables, playerHearts, maxHearts, healPlayer]);
  consumeAtRef.current = consumeAt;

  // ---- Perguntas das PORTAS: filtradas pela SÉRIE do jogador (via turma) ----
  const gradeCacheRef = useRef<string | null>(null);
  const getStudentGrade = useCallback(async (): Promise<string> => {
    if (gradeCacheRef.current !== null) return gradeCacheRef.current;
    const cid = (userData as any)?.class_id || (userData as any)?.classId;
    if (!cid) { gradeCacheRef.current = ''; return ''; }
    try {
      const { data } = await supabase.from('classes').select('name').eq('id', cid).maybeSingle();
      const m = String((data as any)?.name || '').match(/(\d+)/);
      gradeCacheRef.current = m ? m[1] : '';
    } catch { gradeCacheRef.current = ''; }
    return gradeCacheRef.current;
  }, [userData]);

  const pickDoorQuestion = useCallback(async () => {
    const tenantId = tenantIdProp || (userData as any)?.tenantId || (userData as any)?.tenant_id || null;
    let query = supabase.from('question_bank').select('*');
    if (tenantId) query = query.or(`tenant_id.is.null,tenant_id.eq.${tenantId}`);
    const { data } = await query;
    const all = ((data as any[]) || []).filter((q: any) => Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 4 && Number.isInteger(q.correct_index));
    if (!all.length) return null;
    const grade = await getStudentGrade();
    let pool = all;
    if (grade) {
      const g = all.filter((q: any) => (q.tags || []).some((t: any) => String(t || '').toLowerCase().includes(grade)));
      if (g.length) pool = g;
    }
    // Não repete perguntas que já foram acertadas ou respondidas nesta sessão
    let available = pool.filter((q: any) => !usedQuestionIdsRef.current.has(String(q.id || q.title)));
    if (!available.length) {
      // Se todas as perguntas foram esgotadas, limpa o histórico da série para permitir novo ciclo
      pool.forEach((q: any) => usedQuestionIdsRef.current.delete(String(q.id || q.title)));
      available = pool;
    }
    const q = available[Math.floor(Math.random() * available.length)];
    const qId = String(q.id || q.title);
    const timeLimit = Math.max(5, Math.min(180, Number(q.time_limit || q.timeLimit || 30)));
    const opts = (q.options as any[]).map((o, i) => ({ ...o, _i: i }));
    for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
    return { id: qId, title: q.title, imageUrl: q.image_url, options: opts, timeLimit, correctIndex: opts.findIndex((o: any) => o._i === q.correct_index) };
  }, [userData, getStudentGrade]);

  askDoorRef.current = (x: number, z: number) => {
    setDoorTarget({ x, z }); setDoorBusy(true);
    pickDoorQuestion().then(q => {
      setDoorBusy(false);
      if (!q) { setMsg('Sem perguntas cadastradas para a sua série ainda.'); setDoorTarget(null); return; }
      setDoorQuestion(q);
    }).catch(() => { setDoorBusy(false); setDoorTarget(null); });
  };
  const answerDoor = (idx: number) => {
    const q = doorQuestion; const t = doorTarget;
    setDoorQuestion(null); setDoorTarget(null);
    if (!q || !t) return;
    if (idx === q.correctIndex) { setMsg('✅ Resposta correta! A porta se abriu.'); openDoorRef.current(t.x, t.z); }
    else { setMsg('❌ Resposta errada! Monstros surgiram perto da porta.'); doorWrongRef.current(t.x, t.z); }
  };
  // Pausa o cenário só enquanto a pergunta da porta está aberta
  // (a luta do boss não trava o render loop do Three.js, os mixers e animações continuam rodando).
  gamePausedRef.current = !!doorQuestion || doorBusy;
  bossFightRef.current = bossFight;

  // Busca os itens equipados (para o personagem 3D), consumíveis e modelos padrão (moeda/baú).
  useEffect(() => {
    const uid = userData?.uid;
    if (itemsProp || !uid) { /* catálogos de monstros e modelos continuam carregando */ }
    let cancelled = false;
    const tenantId = tenantIdProp || (userData as any)?.tenantId || (userData as any)?.tenant_id || null;

    // Molde da moeda/baú: PNG (plano) ou GLB. Guardado para clonar no mapa.
    const buildTemplate = async (model: any, kind: 'coin' | 'chest' | 'door' | 'scenery' | 'animal' | 'key'): Promise<any> => {
      if (!model) return null;
      const url = model.url || model.open_url || '';
      if (!url) return null;
      try {
        if (isImageUrl(url)) {
          const tex = await new THREE.TextureLoader().loadAsync(url);
          (tex as any).colorSpace = (THREE as any).SRGBColorSpace;
          if (kind === 'scenery' || kind === 'animal' || kind === 'key') {
            // Imagem 2D → billboard (sempre de frente para a câmera).
            const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
            spr.scale.set(1, 1, 1);
            return spr;
          }
          if (kind === 'coin') {
            // Moeda com ESPESSURA (profundidade 3D; não "some" ao girar de lado).
            const g = new THREE.Group();
            const faceMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
            const m1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), faceMat); m1.position.z = 0.06;
            const m2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), faceMat.clone()); m2.rotation.y = Math.PI; m2.position.z = -0.06;
            const edge = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xf2c14e, metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide }));
            edge.rotation.x = Math.PI / 2;
            g.add(edge); g.add(m1); g.add(m2);
            return g;
          }
          return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
        }
        const g = await new GLTFLoader().loadAsync(url);
        return g.scene as any;
      } catch { return null; }
    };

    const loadItems = fetchEquippedItems(uid).then(rows => {
      const mapped = (rows || []).map((d: any) => {
        const data = d.data || {};
        return {
          docId: d.id, itemId: d.item_id || data.itemId, imageUrl: data.itemImageUrl, avatarPart: data.avatarPart,
          itemTitle: data.itemTitle, itemCategory: data.itemCategory, baseAttributeType: data.baseAttributeType,
          baseAttributeValue: data.baseAttributeValue, adds: data.adds, fixedAttributes: data.fixedAttributes,
          forgeConfig: data.forgeConfig, damageEffect: data.damageEffect,
          battleSoundUrl: data.battleSoundUrl, criticalSoundUrl: data.criticalSoundUrl, gameModelUrl: data.gameModelUrl,
          modelTextureUrl: data.modelTextureUrl, minecraftHeadValue: data.minecraftHeadValue,
          modelTransforms: data.modelTransforms, backColor: data.backColor || '', forgeLevel: data.forgeLevel || 0
        } as EquippedItem;
      });
      if (!cancelled) setPlayerItems(mapped);
    }).catch(() => {});

    // Consumíveis ÚTEIS (cura de HP / cura de efeitos), AGRUPADOS por item (pilha, como na batalha).
    const loadConsumables = Promise.resolve(supabase.from('user_items').select('*').eq('student_id', uid)).then(({ data }) => {
      const groups = new Map<string, any>();
(data || []).forEach((d: any) => {
        const da = d.data || {};
        if (d.item_id) ownedItemIdsRef.current.add(String(d.item_id));
        if (da.itemId) ownedItemIdsRef.current.add(String(da.itemId));
        // Coleta itens de MÃO (armas, escudos e picaretas) para os slots de equipamento do cenário.
        const part = String(da.avatarPart || '');
        const isPickItem = part === 'pickaxe' || /picareta|pickaxe/i.test(String(da.itemTitle || '')) || ['tool', 'pickaxe'].includes(String(da.itemCategory || ''));
        if ((['hand', 'rightHand', 'leftHand', 'two_handed', 'pickaxe'].includes(part) || isPickItem) && (da.gameModelUrl || da.itemImageUrl || da.minecraftHeadValue)) {
          handInventoryRef.current.push({
            docId: d.id, itemId: d.item_id || da.itemId || d.id, imageUrl: da.itemImageUrl, avatarPart: da.avatarPart,
            itemTitle: da.itemTitle, itemCategory: da.itemCategory, baseAttributeType: da.baseAttributeType,
            baseAttributeValue: da.baseAttributeValue, adds: da.adds, fixedAttributes: da.fixedAttributes, forgeConfig: da.forgeConfig,
            damageEffect: da.damageEffect, battleSoundUrl: da.battleSoundUrl, criticalSoundUrl: da.criticalSoundUrl,
            gameModelUrl: da.gameModelUrl, modelTextureUrl: da.modelTextureUrl, minecraftHeadValue: da.minecraftHeadValue,
            modelTransforms: da.modelTransforms, backColor: da.backColor || '', forgeLevel: da.forgeLevel || 0, rarity: (da as any).rarity, weight: (da as any).weight,
          } as EquippedItem);
        }
        if (da.itemType !== 'consumable' || d.equipped || !USEFUL_CONSUMABLE_EFFECTS.has(da.gameEffect)) return;
        const key = d.item_id || da.itemId || da.itemTitle || d.id;
        const heal = da.gameEffect === 'restore_hp' ? 5 : da.gameEffect === 'heal_1_hp' ? 1 : 0;
        // Cada pilha real do banco (id + quantidade) para DEDUZIR de verdade na mochila.
        const stack = { id: d.id, qty: da.quantity || 1 };
        const existing = groups.get(key);
        if (existing) { existing.qty += stack.qty; existing.stacks.push(stack); }
        else groups.set(key, { key, title: da.itemTitle || 'Item', imageUrl: da.itemImageUrl, heal, effect: da.gameEffect, qty: stack.qty, stacks: [stack], consumableAnimPreset: da.consumableAnimPreset, consumableEffectColor: da.consumableEffectColor, useSoundUrl: da.useSoundUrl });
      });
if (!cancelled) {
        const ordered = [...groups.values()];
        const saved = loadConsumableOrder(uid);
        if (saved.length > 0) {
          ordered.sort((a, b) => {
            const ia = saved.indexOf(a.key), ib = saved.indexOf(b.key);
            if (ia === -1 && ib === -1) return 0;
            if (ia === -1) return 1;
            if (ib === -1) return -1;
            return ia - ib;
          });
        }
        setConsumables(ordered);
      }
    }).catch(() => {});

    // Moeda, baú (específico ou padrão) e chave (ativa) do tenant (arte do cenário).
    const customChestId = scenarioRef.current?.chestConfig?.chestModelId;
    const loadModels = Promise.all([
      fetchActiveCoin(tenantId),
      customChestId ? fetchModel3DById(customChestId, tenantId) : fetchActiveChest(tenantId),
      fetchActiveDoor(tenantId),
      fetchActiveKey(tenantId)
    ]).then(async ([coinM, chestMInit, doorM, keyM]) => {
      let chestM = chestMInit || (await fetchActiveChest(tenantId));
      const c = await buildTemplate(coinM, 'coin');
      const ch = await buildTemplate(chestM, 'chest');
      const dr = await buildTemplate(doorM, 'door');
      const ky = await buildTemplate(keyM, 'key');
      if (!cancelled) {
        coinTemplateRef.current = c;
        chestTemplateRef.current = ch;
        doorTemplateRef.current = dr;
        keyTemplateRef.current = ky;
        coinConfigRef.current = coinM;
        chestConfigRef.current = chestM;
        keyConfigRef.current = keyM;
      }
      // Modelos de PORTA por ID (categoria 'door') — cada tipo de porta usa o SEU modelo.
      const allDoorModels = await fetchModelsByCategory('door', tenantId).catch(() => []);
      const doorMap = new Map<string, any>();
      for (const dm of (allDoorModels || [])) { const t = await buildTemplate(dm, 'door'); if (t) doorMap.set((dm as any).id, t); }
      if (!cancelled) doorTemplatesRef.current = doorMap;
      // CENÁRIO configurável (árvores/arbustos/flores/pedras/água/chão) por tipo.
      const sceneryModels = await fetchSceneryModels(tenantId).catch(() => []);
      const sceneryMap = new Map<string, any[]>();
      // Infere o TIPO pelo NOME quando o modelo não tem `kind` (ex.: cadastrados antes do campo).
      const inferKind = (nm: string) => {
        const s = String(nm || '').toLowerCase();
        if (/arvor|árvor|tree|pine|oak|cedar|carvalho|pinheiro/.test(s)) return 'tree';
        if (/flor|flower|tulip|l[ií]rio|rose|rosa|daisy|margarida|girassol/.test(s)) return 'flower';
        if (/arbusto|bush|shrub|moita/.test(s)) return 'bush';
        if (/pedra|rock|stone|boulder|rocha/.test(s)) return 'rock';
        if (/[aá]gua|water|lake|river|lago|rio/.test(s)) return 'water';
        if (/ch[aã]o|floor|ground|grama|grass|tile/.test(s)) return 'floor';
        return 'tree';
      };
      for (const sm of (sceneryModels || [])) {
        const t = await buildTemplate(sm, 'scenery');
        const kind = String((sm as any).kind || '').trim() || inferKind((sm as any).name || (sm as any).itemTitle || '');
        if (!t && kind !== 'mineral') continue; // veio mineral pode usar o FALLBACK procedural (sem .glb)
        // Normaliza TAMANHO/ORIGEM (GLB costuma vir com escala/origem próprias) para ficar VISÍVEL no mapa.
        let holder: any = t;
        if (t) {
          try {
            const targetH = kind === 'flower' ? 0.55 : kind === 'bush' ? 0.8 : kind === 'rock' ? 0.7 : (kind === 'water' || kind === 'floor') ? 1 : kind === 'tree' ? 1.9 : 1.2;
            if ((t as any).isSprite) {
              t.scale.set(targetH, targetH, 1);
              const g = new THREE.Group(); g.add(t); holder = g;
            } else {
              t.updateMatrixWorld(true);
              const bb = new THREE.Box3().setFromObject(t);
              const h = Math.max(0.001, bb.max.y - bb.min.y);
              const fit = targetH / h;
              t.scale.setScalar(fit);
              t.position.y = -bb.min.y * fit;
              const g = new THREE.Group(); g.add(t); holder = g;
            }
          } catch { /* noop */ }
        }
        const arr = sceneryMap.get(kind) || [];
        arr.push({ id: (sm as any).id, template: holder, scale: Number((sm as any).renderScale) || 1, height: Number((sm as any).renderHeight) || 1, soundUrl: (sm as any).soundUrl || '', config: (sm as any).config || {}, name: (sm as any).name || '', kind });
        sceneryMap.set(kind, arr);
      }
      if (!cancelled) sceneryByKindRef.current = sceneryMap;
      try { console.log('[SCENERY] tipos:', Array.from(sceneryMap.entries()).map(([k, v]) => `${k}:${(v as any[]).length}`).join(', ') || '(nenhum)'); } catch { /* noop */ }
      // ANIMAIS configuráveis (modelo + som + falas em balão).
      const animalModels = await fetchAnimalModels(tenantId).catch(() => []);
      const animalList: any[] = [];
      for (const am of (animalModels || [])) {
        const t = await buildTemplate(am, 'animal'); if (!t) continue;
        animalList.push({ id: (am as any).id, template: t, url: (am as any).url || '', name: (am as any).name || 'Animal', config: (am as any).config || {}, scale: Number((am as any).renderScale) || 1, soundUrl: (am as any).soundUrl || '', lines: String((am as any).lines || '').split(';').map((s: string) => s.trim()).filter(Boolean) });
        if ((am as any).soundUrl) sfx.preload((am as any).soundUrl);
        if ((am as any).config?.gruntSound) sfx.preload((am as any).config.gruntSound);
        if ((am as any).config?.attackSound) sfx.preload((am as any).config.attackSound);
        if ((am as any).config?.damageSound) sfx.preload((am as any).config.damageSound);
      }
      if (!cancelled) animalsRef.current = animalList;
      // Pré-carrega os SONS de moeda/baú configurados na edição.
      if (coinM?.coinSoundUrl) sfx.preload(coinM.coinSoundUrl);
      if (chestM?.chestAudioUrl) sfx.preload(chestM.chestAudioUrl);
    }).catch(() => {});

    // Cenário ativo (tipos de parede, portas, loot). Sem tabela/config → usa os padrões.
    // Se uma `scenarioConfig` veio por prop (preview no editor), usa ela direto.
    const loadScenario = scenarioRef.current ? Promise.resolve()
      : Promise.resolve(supabase.from('scenarios').select('config').eq('is_active', true).order('created_at', { ascending: true }).limit(1)).then(async ({ data }) => {
        if (!cancelled && data && data.length) {
          scenarioRef.current = (data[0] as any).config || {};
          const customChestId = scenarioRef.current?.chestConfig?.chestModelId;
          if (customChestId) {
            const specificChest = await fetchModel3DById(customChestId, tenantId);
            if (specificChest && !cancelled) {
              chestConfigRef.current = specificChest;
              const ch = await buildTemplate(specificChest, 'chest');
              if (ch && !cancelled) chestTemplateRef.current = ch;
            }
          }
        }
      }).catch(() => {});

    // Catálogo de itens (store_items) para o loot ligado ao catálogo.
    const loadCatalog = Promise.resolve(supabase.from('store_items').select('*')).then(({ data }) => {
      (data || []).forEach((r: any) => {
        const d = typeof r.data === 'string' ? JSON.parse(r.data) : (r.data || {});
        itemCatalogRef.current.set(String(r.id), {
          id: r.id,
          title: r.name || r.title || d.title || r.id,
          imageUrl: r.image_url || r.imageUrl || d.imageUrl || d.image_url || '',
          gameEffect: r.gameEffect || d.gameEffect || 'none',
          type: r.type || d.type || 'item',
          rarity: d.rarity || r.rarity || 'common',
          feedHours: Number(d.feedHours) || 0,
          storeData: d, // dados completos do item (título/tipo/imagem/atributos) p/ gravar no inventário
        });
      });
    }).catch(() => {});

    // Catálogo de monstros (preset_skins type=monster) para povoar o mapa e o boss.
    const loadMonsters = Promise.resolve(supabase.from('preset_skins').select('*').eq('type', 'monster')).then(({ data }) => {
      (data || []).forEach((r: any) => {
        const d = typeof r.config === 'string' ? JSON.parse(r.config) : (r.config || {});
        monsterCatalogRef.current.set(String(r.id), { id: r.id, name: r.name || d.name || r.id, config: d });
      });
    }).catch(() => {});

    // RAÇÕES do jogador (pet_feed) — usadas para DOMESTICAR animais no mapa.
    const loadFeed = loadCatalog.then(() => Promise.resolve(supabase.from('user_items').select('*').eq('student_id', uid)).then(({ data }) => {
      const map = new Map<string, any>();
      (data || []).forEach((r: any) => {
        if (r.data?.gameEffect === 'ranch_seed') return;
        const it: any = itemCatalogRef.current.get(String(r.item_id));
        if (!it || it.gameEffect !== 'pet_feed') return;
        map.set(String(r.id), { userItemId: r.id, itemId: r.item_id, qty: Number(r.data?.quantity) || 1, title: it.title, imageUrl: it.imageUrl, feedHours: Number(it.feedHours) || 1 });
      });
      feedItemsRef.current = map;
    })).catch(() => {});

    // Equipamentos do rancho do aluno (condições básicas p/ domesticar).
    const loadRanch = Promise.resolve(supabase.from('ranch_items').select('kind').eq('student_id', uid)).then(({ data }) => {
      ranchKindsRef.current = ((data as any[]) || []).map(r => String(r.kind));
    }).catch(() => {});

    Promise.all([loadItems, loadConsumables, loadModels, loadScenario, loadCatalog, loadMonsters, loadFeed, loadRanch]).finally(() => { if (!cancelled) setItemsReady(true); });
    return () => { cancelled = true; };
  }, [userData?.uid, itemsProp]);

  // Estado mutável compartilhado com o loop Three
  const callbacks = useRef({ setMsg, setCoins, setDead, setBossTouched, setPlayerHearts, setStamina, setHint: (_t: string) => {}, addPotion: () => {}, pingSfx: () => {}, setChestReward: (_r: any) => {} });
  callbacks.current = {
    setMsg, setCoins, setDead, setBossTouched, setPlayerHearts, setStamina,
    setHint: (t: string) => setHint(prev => (prev === t ? prev : t)),
    addPotion: () => setConsumables(prev => {
      const ex = prev.find(c => c.key === 'loot_potion');
      if (ex) return prev.map(c => c.key === 'loot_potion' ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, { key: 'loot_potion', title: 'Poção de Cura (drop)', imageUrl: '', heal: 1, effect: 'heal_1_hp', qty: 1 }];
    }),
    pingSfx: () => { setSfxOn(true); window.setTimeout(() => setSfxOn(false), 400); },
    setChestReward: (r: any) => setChestReward(r),
  };
  // Modelos 3D (moeda/baú padrão ativo) pré-carregados para clonar no mapa.
  const coinTemplateRef = useRef<any>(null);
  const chestTemplateRef = useRef<any>(null);
  const coinConfigRef = useRef<any>(null);
  const chestConfigRef = useRef<any>(null);
  const doorTemplateRef = useRef<any>(null);
  const keyTemplateRef = useRef<any>(null);
  const keyConfigRef = useRef<any>(null);
  // Modelos 3D de porta POR ID (associados a cada tipo de porta no cenário).
  const doorTemplatesRef = useRef<Map<string, any>>(new Map());
  // Cenário configurável: modelos por TIPO (tree/bush/flower/rock/water/floor).
  const sceneryByKindRef = useRef<Map<string, any[]>>(new Map());
  // Animais configuráveis (modelo + som + falas).
  const animalsRef = useRef<any[]>([]);
  const scenarioRef = useRef<any>(scenarioConfig || null);
  // Catálogo de itens (store_items) por id — usado no loot ao quebrar blocos.
  const itemCatalogRef = useRef<Map<string, any>>(new Map());
  // Rações do jogador (pet_feed) para domesticar: userItemId → { itemId, qty, feedHours, ... }
  const feedItemsRef = useRef<Map<string, any>>(new Map());
  // Equipamentos do rancho (para exigir condições básicas antes de domesticar).
  const ranchKindsRef = useRef<string[]>([]);
  // Catálogo de monstros (preset_skins type=monster) por id — povoam o mapa e o boss.
  const monsterCatalogRef = useRef<Map<string, any>>(new Map());
  const ownedItemIdsRef = useRef<Set<string>>(new Set());
  // Itens de MÃO do jogador (armas, escudos e PICARETAS) — para os slots de equipamento.
  const handInventoryRef = useRef<EquippedItem[]>([]);
  const equipHandRef = useRef<(itemId: string | null) => void>(() => {});
  const [handOptions, setHandOptions] = useState<{ id: string; title: string; imageUrl?: string; isPickaxe: boolean }[]>([]);
  const hasRealPickaxeAnywhere = hasRealPickaxeItem || handOptions.some(o => o.isPickaxe);
  const [handPage, setHandPage] = useState(0);
  const [handActiveShieldId, setHandActiveShieldId] = useState<string | null>(null);
  const [handActiveId, setHandActiveId] = useState<string | null>(null);
  // @ts-ignore
  const [handViewPickaxes, setHandViewPickaxes] = useState(false);
  void handViewPickaxes; void setHandViewPickaxes;

  // Navegação do D-PAD: ciclo entre as armas disponíveis
  const cycleWeapon = useCallback((dir: 1 | -1) => {
    const weaponList = handOptions.filter(o => !o.isPickaxe);
    if (!weaponList.length) return;
    const currentIdx = weaponList.findIndex(w => w.id === handActiveId);
    let nextIdx = (currentIdx === -1 ? 0 : currentIdx) + dir;
    if (nextIdx < 0) nextIdx = weaponList.length - 1;
    if (nextIdx >= weaponList.length) nextIdx = 0;
    const nextItem = weaponList[nextIdx];
    if (nextItem) {
      equipHandRef.current(nextItem.id);
      if (battleSoundsRef.current.punch) sfx.play(battleSoundsRef.current.punch, 0.45);
      setMsg(`⚔️ Equipado: ${nextItem.title}`);
    }
  }, [handOptions, handActiveId]);

  // Ação D-PAD Cima: consumir a poção ou item ativo da mochila
  const useActiveConsumable = useCallback(() => {
    if (consumables.length > 0) {
      consumeAt(0);
    } else {
      setMsg('🧪 Mochila sem poções no momento!');
    }
  }, [consumables, consumeAt]);

  // Alterna o modo de corrida rápida
  const toggleSprint = useCallback(() => {
    if (!sprintActiveRef.current && stamina <= 0) {
      setMsg('😮‍💨 Sem vigor suficiente para correr! Aguarde recuperar.');
      return;
    }
    sprintActiveRef.current = !sprintActiveRef.current;
    setIsSprinting(sprintActiveRef.current);
    setMsg(sprintActiveRef.current ? '🏃 Modo Corrida: ATIVADO (+25% vel.)' : '🚶 Modo Corrida: DESATIVADO.');
  }, [stamina]);

  const activeWeaponObj = handOptions.find(o => o.id === handActiveId) || (handActiveId ? null : (handOptions.find(o => !o.isPickaxe) || null));
  const activeConsumableObj = consumables.length > 0 ? consumables[0] : null;

  // Áudio: sons de batalha (espada/soco), fatalidades, vitória e derrota.
  const battleSoundsRef = useRef<{
    punch: string;
    fatalEvaporate: string;
    fatalFall: string;
    fatalSlice: string;
    fatalExplode: string;
    victory: string;
    fail: string;
    deathMale: string;
    deathFemale: string;
  }>({
    punch: '',
    fatalEvaporate: '',
    fatalFall: '',
    fatalSlice: '',
    fatalExplode: '',
    victory: '',
    fail: '',
    deathMale: '',
    deathFemale: '',
  });
  const playerDamageSoundsRef = useRef<{ male: string; female: string }>({ male: '', female: '' });
  // Sons das portas (configuráveis no admin, doc "door_sounds").
  const doorSoundsRef = useRef<{ open: string; locked: string }>({ open: '', locked: '' });
  // Falas do jogador (balões de diálogo no cenário, em 3D).
  const quotesRef = useRef<PlayerBattleQuotes | null>(null);
  useEffect(() => {
    let active = true;
    supabase.from('system_collections').select('data').eq('collection_name', 'audio').eq('doc_id', 'battle_sounds').then(async ({ data }) => {
      if (!active) return; let b: any = {}; (data || []).forEach((r: any) => b = { ...b, ...(r.data || {}) });
      let sounds: Record<string, string> = {
        punch: b.punch || b.punch_sound || '',
        fatalEvaporate: b.fatalEvaporate || b.fatal_evaporate || '',
        fatalFall: b.fatalFall || b.fatal_fall || '',
        fatalSlice: b.fatalSlice || b.fatal_slice || '',
        fatalExplode: b.fatalExplode || b.fatal_explode || '',
        victory: b.victory || b.victory_sound || '',
        fail: b.fail || b.fail_sound || '',
        deathMale: b.deathMale || b.death_male || '',
        deathFemale: b.deathFemale || b.death_female || '',
      };
      if (!sounds.fatalFall || !sounds.fatalEvaporate || !sounds.fatalSlice || !sounds.fatalExplode || !sounds.victory) {
        try {
          const { data: audioBank } = await supabase.from('audio_bank').select('name, url');
          const kw: Record<string, string[]> = {
            fatalFall: ['queda', 'fall', 'cai', 'tombo'],
            fatalEvaporate: ['evapor', 'pulver', 'desapare'],
            fatalSlice: ['corte', 'slice', 'lamina', 'espada'],
            fatalExplode: ['explos', 'explod', 'bomba'],
            victory: ['vitoria', 'vitória', 'victory', 'win', 'fanfare'],
          };
          (audioBank || []).forEach((a: any) => {
            const name = ((a.name || '') + ' ' + (a.url || '')).toLowerCase();
            for (const [key, kws] of Object.entries(kw)) {
              if (!sounds[key] && kws.some(k => name.includes(k))) sounds[key] = a.url;
            }
          });
          const firstFatal = ['fatalFall', 'fatalEvaporate', 'fatalSlice', 'fatalExplode'].map(k => sounds[k]).find(Boolean) || '';
          for (const key of ['fatalFall', 'fatalEvaporate', 'fatalSlice', 'fatalExplode']) {
            if (!sounds[key]) sounds[key] = firstFatal;
          }
        } catch { /* ignore fallback */ }
      }
      battleSoundsRef.current = {
        punch: sounds.punch,
        fatalEvaporate: sounds.fatalEvaporate,
        fatalFall: sounds.fatalFall,
        fatalSlice: sounds.fatalSlice,
        fatalExplode: sounds.fatalExplode,
        victory: sounds.victory,
        fail: sounds.fail,
        deathMale: sounds.deathMale,
        deathFemale: sounds.deathFemale,
      };
      ['punch', 'fatalEvaporate', 'fatalFall', 'fatalSlice', 'fatalExplode', 'victory', 'fail'].forEach(k => {
        const u = (battleSoundsRef.current as any)[k];
        if (u) sfx.preload(u);
      });
    });
    supabase.from('system_collections').select('data').eq('collection_name', 'audio').eq('doc_id', 'player_damage_sounds').then(({ data }) => {
      if (!active) return; let d: any = {}; (data || []).forEach((r: any) => d = { ...d, ...(r.data || {}) });
      playerDamageSoundsRef.current = { male: d.male || '', female: d.female || '' };
      if (playerDamageSoundsRef.current.male) sfx.preload(playerDamageSoundsRef.current.male);
      if (playerDamageSoundsRef.current.female) sfx.preload(playerDamageSoundsRef.current.female);
    });
    supabase.from('system_collections').select('data').eq('collection_name', 'audio').eq('doc_id', 'door_sounds').then(({ data }) => {
      if (!active) return; let d: any = {}; (data || []).forEach((r: any) => d = { ...d, ...(r.data || {}) });
      doorSoundsRef.current = { open: d.open || d.doorOpen || '', locked: d.locked || d.doorLocked || '' };
      if (doorSoundsRef.current.open) sfx.preload(doorSoundsRef.current.open);
      if (doorSoundsRef.current.locked) sfx.preload(doorSoundsRef.current.locked);
    });
    return () => { active = false; };
  }, []);

  // Busca as falas configuradas do jogador (balões de diálogo).
  useEffect(() => {
    let active = true;
    fetchPlayerBattleQuotes((userData as any)?.tenantId || null).then(q => { if (active && q) quotesRef.current = q; }).catch(() => {});
    return () => { active = false; };
  }, [userData?.uid]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !itemsReady) return;
    const playFx = (url: string, vol = 0.8, rate = 1.0) => { sfx.play(url, vol, rate); callbacks.current.pingSfx(); };
    // Dimensões e raio de visão vindos da config do cenário (com fallback).
    const sc0: any = scenarioRef.current || {};
    const layout: string[] | null = (Array.isArray(sc0.layout) && sc0.layout.length && typeof sc0.layout[0] === 'string') ? sc0.layout as string[] : null;
const randSize = sc0.randomizeSize === true && !layout;
    const ROWS = layout ? layout.length : (randSize ? (12 + Math.floor(Math.random() * 8)) : Math.max(8, Math.min(60, Number(sc0.rows) || DEF_ROWS)));
    const COLS = layout ? layout[0].length : (randSize ? (32 + Math.floor(Math.random() * 16)) : Math.max(10, Math.min(100, Number(sc0.cols) || DEF_COLS)));
    const REVEAL_RADIUS = Math.max(2, Math.min(15, Number(sc0.revealRadius) || DEF_REVEAL_RADIUS));
    // Parâmetros de geração (densidade de paredes, elaboração estratégica, chave do boss).
    const cfgWallDensity = Math.max(0.05, Math.min(0.7, Number(sc0.wallDensity) || 0.28));
    const cfgElaboration = Math.max(0, Math.min(1, Number(sc0.elaboration) ?? 0.5));
    const cfgGenDoors = (sc0.genDoors !== undefined && sc0.genDoors !== null && sc0.genDoors !== '') ? Math.round(Number(sc0.genDoors)) : 2;
    const cfgGenChests = (sc0.genChests !== undefined && sc0.genChests !== null && sc0.genChests !== '') ? Math.max(0, Number(sc0.genChests)) : 4;
    // @ts-ignore
    const cfgMonsterChance = Number(sc0.genMonsterChance) > 0 ? Math.min(1, Number(sc0.genMonsterChance)) : (0.03 + cfgElaboration * 0.06);
    void cfgMonsterChance;
    const cfgGenMonsterCount = Math.max(0, Math.round(Number(sc0.genMonsterCount) || 0));
    // Parâmetros de geração: -1 = nenhum, 0/undefined = auto, >0 = quantidade exata.
    const genNum = (v: any, def = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : def);
    const cfgGenRocks = (sc0.genRocks !== undefined && sc0.genRocks !== null && sc0.genRocks !== '') ? genNum(sc0.genRocks) : 14;
    const cfgGenTrees = genNum(sc0.genTrees, 0);
    const cfgGenFlowers = genNum(sc0.genFlowers, 0);
    const cfgGenAnimals = (sc0.genAnimals !== undefined && sc0.genAnimals !== null && sc0.genAnimals !== '') ? genNum(sc0.genAnimals) : 4;
    const cfgAnimalMode: 'varied' | 'specific' = sc0.animalMode === 'specific' ? 'specific' : 'varied';
    const cfgAnimalIds: string[] = Array.isArray(sc0.animalIds) ? sc0.animalIds.map((s: any) => String(s)) : [];
    const cfgBossKeyMode = sc0.bossKeyMode || 'none';
    const cfgMapType: 'closed' | 'open' = sc0.mapType === 'open' ? 'open' : 'closed';
    // Mapa ABERTO: menos paredes e sem anel de borda (vira campo com obstáculos).
    const genWallDensity = cfgMapType === 'open' ? cfgWallDensity * 0.5 : cfgWallDensity;
    const grid = (layout ? gridFromLayout(layout) : null) || generateGrid(COLS, ROWS, { wallDensity: genWallDensity, doorCount: cfgGenDoors === -1 ? 0 : (cfgGenDoors > 0 ? Math.round(cfgGenDoors) : (2 + Math.round(cfgElaboration * 2))) });
    let disposed = false;
    const cleanups: Array<() => void> = [];

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(theme.sky);
    scene.fog = new THREE.Fog(new THREE.Color(theme.fog), 14, 42);
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(14, 26, 10); dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -40; dir.shadow.camera.right = 40; dir.shadow.camera.top = 40; dir.shadow.camera.bottom = -40;
    scene.add(dir);

    const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / mount.clientHeight, 0.1, 400);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    mount.appendChild(renderer.domElement);

    // Viewmodel de 1ª pessoa (aparece ao atacar) + câmera no grafo da cena.
    const viewModel = new THREE.Group();
    {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.04), new THREE.MeshStandardMaterial({ color: 0xcfd8e3, metalness: 0.8, roughness: 0.25 }));
      blade.position.y = 0.3; viewModel.add(blade);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.04), new THREE.MeshStandardMaterial({ color: 0x8a5a2b }));
      guard.position.y = 0.02; viewModel.add(guard);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), new THREE.MeshStandardMaterial({ color: 0x5a3a1b }));
      grip.position.y = -0.07; viewModel.add(grip);
      viewModel.position.set(0.32, -0.52, -0.5);
      viewModel.rotation.set(-0.2, -0.15, 0.12);
      viewModel.visible = false;
    }
    camera.add(viewModel);
    scene.add(camera);

    const wx = (x: number) => (x - (COLS - 1) / 2);
    const wz = (z: number) => (z - (ROWS - 1) / 2);

    // ---- Texturas procedurais (grama com textura + pedra mesclada) ----
    const makeTex = (size: number, draw: (g: CanvasRenderingContext2D) => void): any => {
      const cv = document.createElement('canvas'); cv.width = cv.height = size;
      const g = cv.getContext('2d')!; draw(g);
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    };
    const grassTex = makeTex(64, (g) => {
      g.fillStyle = theme.ground; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 2600; i++) { const shade = Math.random(); g.fillStyle = shade < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)'; g.fillRect(Math.random() * 64, Math.random() * 64, 1, 1); }
      for (let i = 0; i < 60; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(15,55,10,0.28)' : 'rgba(120,190,80,0.22)'; g.fillRect(Math.random() * 64, Math.random() * 64, 2, 2); }
    });
    grassTex.repeat.set(26, 26);
    // Textura de PEDRA com estágios de TRINCA (0=inteira ... 3=muito rachada).
    // Base NEUTRA (cinza) para o material.cor tingir por tipo de parede.
    const makeStoneTex = (crackLevel: number) => {
      const t = makeTex(64, (g) => {
        g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, 64, 64);
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
        for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) {
          if (((x / 16 + y / 16) % 2) === 0) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 1, y + 1, 14, 14); }
          g.strokeRect(x + 0.5, y + 0.5, 15, 15);
        }
        const n = [0, 3, 8, 16][crackLevel] || 0;
        g.strokeStyle = 'rgba(10,5,0,0.8)'; g.lineWidth = 1.6;
        for (let i = 0; i < n; i++) { g.beginPath(); let x = Math.random() * 64, y = Math.random() * 64; g.moveTo(x, y); for (let j = 0; j < 3; j++) { x += (Math.random() - 0.5) * 22; y += (Math.random() - 0.5) * 22; g.lineTo(x, y); } g.stroke(); }
      });
      t.repeat.set(1, 2); return t;
    };
    const stoneCrackTex = [0, 1, 2, 3].map(l => makeStoneTex(l));

    // Textura de PORTA (tábuas + painéis + maçaneta).
    const doorTex = makeTex(64, (g) => {
      g.fillStyle = '#7a4a22'; g.fillRect(0, 0, 64, 64);
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2;
      for (let x = 0; x <= 64; x += 16) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, 64); g.stroke(); }
      g.strokeRect(6, 6, 20, 24); g.strokeRect(38, 6, 20, 24);
      g.strokeRect(6, 36, 20, 22); g.strokeRect(38, 36, 20, 22);
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(7, 7, 18, 22); g.fillRect(39, 7, 18, 22);
      g.fillStyle = '#e6c34a'; g.beginPath(); g.arc(50, 34, 3, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 500; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.06)'; g.fillRect(Math.random() * 64, Math.random() * 64, 1, 1); }
    });

    // ---- Chão GRANDE (com textura) + base temática abaixo (evita z-fighting) ----
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: grassTex }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = 0; ground.receiveShadow = true; scene.add(ground);
    const base = new THREE.Mesh(new THREE.BoxGeometry(COLS + 6, 1.4, ROWS + 6), new THREE.MeshStandardMaterial({ color: theme.wall }));
    base.position.set(0, -0.92, 0); base.receiveShadow = true; scene.add(base);

    // ---- CONFIG DO CENÁRIO (tabela `scenarios`) — tipos de parede, portas, loot ----
    const sc: any = scenarioRef.current || {};
    const cfgWallTypes: any[] = (Array.isArray(sc.wallTypes) && sc.wallTypes.length) ? sc.wallTypes
      : [{ id: 'stone', name: 'Pedra', hp: WALL_HP, def: WALL_DEF, breakable: true, chance: 1, color: theme.wall }];
    const cfgLoot: any[] = (Array.isArray(sc.lootTable) && sc.lootTable.length) ? sc.lootTable
      : [{ kind: 'coins', weight: 45, min: 1, max: 10 }, { kind: 'heart', weight: 17 }, { kind: 'potion', weight: 14 }, { kind: 'nothing', weight: 24 }];
    const cfgDoor: any = (Array.isArray(sc.doorTypes) && sc.doorTypes[0]) || { hp: DOOR_HP, def: DOOR_DEF, color: '#8b5a2b', openMode: 'challenge', challengeChance: 1 };
    const cfgDoorTypes: any[] = (Array.isArray(sc.doorTypes) && sc.doorTypes.length) ? sc.doorTypes : [cfgDoor];
    const cfgDefaultDoor: any = cfgDoorTypes.find((t: any) => t.id === sc.defaultDoorType) || cfgDoorTypes[0];
    // Tipos específicos por célula (pintados no editor: "x,z" → id do tipo).
    const cfgWallTypeCells: Record<string, string> = (sc.wallTypeCells && typeof sc.wallTypeCells === 'object') ? sc.wallTypeCells : {};
    const cfgDoorTypeCells: Record<string, string> = (sc.doorTypeCells && typeof sc.doorTypeCells === 'object') ? sc.doorTypeCells : {};
    // Chaves do cenário (para portas "chave" e loot de chave).
    const cfgKeys: any[] = (Array.isArray(sc.keys) && sc.keys.length) ? sc.keys : [];
    // Loot configurável dos BAÚS (por cenário). Sem config → moedas 1..10 (comportamento antigo).
    const cfgChestConfig: any = (sc && typeof sc.chestConfig === 'object') ? sc.chestConfig : {};
    // População de monstros do cenário (catálogo + células pintadas + regiões + boss).
    const cfgMonster: any = sc.monsterConfig || {};
    const cfgMonsterIds: string[] = Array.isArray(cfgMonster.monsters) ? cfgMonster.monsters : [];
    const cfgMonsterRegions: any[] = Array.isArray(cfgMonster.regions) ? cfgMonster.regions : [];
    const cfgMonsterCells: Record<string, string> = (sc.monsterCells && typeof sc.monsterCells === 'object') ? sc.monsterCells : {};
    const cfgBossMonsterId: string = String(cfgMonster.bossMonsterId || '');
    const cfgGlobalTrap = Math.max(0, Math.min(1, Number(sc.wallTrapChance) || 0));

    // Música de fundo do cenário (banco de sons): toca em loop. Autoplay costuma ser
    // bloqueado → inicia no 1º gesto do jogador (pointerdown/keydown).
    const musicUrl = sc.musicUrl || '';
    let musicEl: HTMLAudioElement | null = null;
    if (musicUrl) {
      musicEl = new Audio(resolveAudioUrl(musicUrl));
      musicEl.loop = true;
      const musicVol = Number(sc.musicVolume);
      musicEl.volume = Number.isFinite(musicVol) ? Math.max(0, Math.min(1, musicVol)) : 0.5;
      const startMusic = () => { if (musicEl && musicEl.paused) { musicEl.play().catch(() => {}); } };
      window.addEventListener('pointerdown', startMusic, { once: true });
      window.addEventListener('keydown', startMusic, { once: true });
    }
    // Encerra a música do cenário de forma SUAVE (usada ao encontrar o chefe, para a
    // música do boss começar).
    const fadeOutMapMusic = (duration = 1600) => {
      if (!musicEl) return;
      const initial = musicEl.volume;
      const start = performance.now();
      const iv = window.setInterval(() => {
        const t = (performance.now() - start) / duration;
        if (!musicEl) { window.clearInterval(iv); return; }
        if (t >= 1) {
          window.clearInterval(iv);
          musicEl.volume = 0;
          musicEl.pause();
        } else {
          musicEl.volume = Math.max(0, initial * (1 - t));
        }
      }, 50);
    };
    let playerCelebrateUntil = 0;
    // Posiciona a câmera cinematográfica na DIAGONAL SUPERIOR (visão de cima e lateral elevada)
    // para que nenhuma parede do labirinto ou corredor bloqueie a visão dos combatentes.
    const setupSideCamera = () => {
      if (!bossSlime) return;
      const px = wx(playerPos.x), pz = wz(playerPos.z);
      const bx = bossSlime.root.position.x, bz = bossSlime.root.position.z;
      const mx = (px + bx) / 2, mz = (pz + bz) / 2;
      const dx = bx - px, dz = bz - pz;
      const dist = Math.hypot(dx, dz) || 1;
      const sideX = -dz / dist, sideZ = dx / dist;
      // Distância diagonal e elevação bem acima das paredes (paredes têm altura ~3.0)
      const camDist = Math.max(3.2, dist * 1.15);
      const camHeight = Math.max(4.8, 3.4 + dist * 0.7);
      const camPosX = mx + (sideX * 0.85 - (dx / dist) * 0.5) * camDist;
      const camPosZ = mz + (sideZ * 0.85 - (dz / dist) * 0.5) * camDist;

      cinematicCamTargetPos.current = new THREE.Vector3(camPosX, camHeight, camPosZ);
      cinematicCamLookAt.current = new THREE.Vector3(mx, 0.95, mz);
      cinematicCamActive.current = true;
    };

    // Vira jogador e chefe para se encararem frente a frente no duelo
    const faceCombatants = () => {
      if (!bossSlime) return;
      const dx = bossSlime.root.position.x - wx(playerPos.x);
      const dz = bossSlime.root.position.z - wz(playerPos.z);
      playerRoot.rotation.y = Math.atan2(dx, dz);
      bossSlime.root.rotation.y = Math.atan2(-dx, -dz) + (bossSlime.faceOffset || 0);
    };

    // Normaliza a pergunta definida na missão para o formato consumido pelo card do boss
    const formatMissionQuestion = (rawQ: any, idx: number) => {
      const qId = String(rawQ.id || rawQ._id || `mission_q_${idx}`);
      const title = String(rawQ.title || rawQ.question || rawQ.prompt || '');
      const imageUrl = rawQ.imageUrl || rawQ.image_url || '';
      const timeLimit = Math.max(5, Math.min(180, Number(rawQ.timeLimit ?? rawQ.time_limit) || 30));
      const rawOpts = Array.isArray(rawQ.options) ? rawQ.options : [];
      const options = rawOpts.map((opt: any) => {
        if (typeof opt === 'string') return { text: opt, imageUrl: '' };
        return {
          text: String(opt?.text || opt?.title || opt?.label || ''),
          imageUrl: opt?.imageUrl || opt?.image_url || '',
        };
      });
      const correctIndex = Number.isInteger(rawQ.correctIndex)
        ? rawQ.correctIndex
        : (Number.isInteger(rawQ.correct_index) ? rawQ.correct_index : 0);
      return { id: qId, title, imageUrl, options, timeLimit, correctIndex };
    };

    // Carrega a próxima pergunta garantindo que NUNCA haja carregamento duplo/concorrente.
    // SE for dentro de uma missão: usa estritamente as perguntas definidas na missão.
    // SE for testado por fora de uma missão: usa perguntas aleatórias e diversas do question_bank.
    const loadNextBossQuestion = () => {
      if (disposed || bossQuestionLoadingRef.current) return;
      const cur = bossFightRef.current;
      if (!cur || cur.done) return;

      const qIndex = cur.qIndex;
      const mQuestions = missionQuestionsRef.current;
      if (Array.isArray(mQuestions) && mQuestions.length > 0) {
        if (qIndex >= mQuestions.length) return;
        const rawQ = mQuestions[qIndex];
        const formattedQ = formatMissionQuestion(rawQ, qIndex);
        const nb = { ...cur, question: formattedQ };
        bossFightRef.current = nb;
        setBossFight(nb);
        setupSideCamera();
        faceCombatants();
        return;
      }

      bossQuestionLoadingRef.current = true;
      pickDoorQuestion().then(q => {
        bossQuestionLoadingRef.current = false;
        const c = bossFightRef.current;
        if (c && !c.done && q) {
          const nb = { ...c, question: q };
          bossFightRef.current = nb;
          setBossFight(nb);
          setupSideCamera();
          faceCombatants();
        }
      }).catch(() => {
        bossQuestionLoadingRef.current = false;
      });
    };

    // LUTA CONTRA O CHEFE: inicia a batalha em turnos
    const startBossFight = (source: 'player' | 'boss') => {
      if (disposed) return;
      setupSideCamera();
      faceCombatants();
      const baseHp = Math.max(50, Number(bossBaseHpRef.current) || 300);
      const mQuestions = missionQuestionsRef.current;
      const totalQ = (Array.isArray(mQuestions) && mQuestions.length > 0) ? mQuestions.length : 10;
      const cur = bossFightRef.current;
      if (!cur) {
        const bf = {
          hp: baseHp * totalQ,
          maxHp: baseHp * totalQ,
          qIndex: 0,
          totalQuestions: totalQ,
          perHit: baseHp,
          question: null,
          done: false,
          fatality: false,
          qSource: source
        };
        bossFightRef.current = bf;
        setBossFight(bf);
      }
      loadNextBossQuestion();
    };

    // Abre uma pergunta do boss (com proteção contra múltiplos disparos)
    const openBossQuestion = (source: 'player' | 'boss') => {
      const cur = bossFightRef.current;
      if (cur && (cur.done || cur.question)) return;
      if (bossQuestionLoadingRef.current) return;
      startBossFight(source);
    };

    // Chefe avista o jogador: toca o GRUNIDO do chefe e SÓ DEPOIS começa a luta
    const bossGruntThenBattle = (gruntUrl: string) => {
      fadeOutMapMusic();
      if (bossGruntTimerRef.current) {
        window.clearTimeout(bossGruntTimerRef.current);
        bossGruntTimerRef.current = null;
      }
      let fired = false;
      const triggerOnce = () => {
        if (fired || disposed) return;
        fired = true;
        if (bossGruntTimerRef.current) {
          window.clearTimeout(bossGruntTimerRef.current);
          bossGruntTimerRef.current = null;
        }
        startBossFight('boss');
      };
      if (gruntUrl) {
        const au = new Audio(resolveAudioUrl(gruntUrl));
        au.volume = 0.9;
        au.play().catch(() => {});
        au.addEventListener('ended', triggerOnce, { once: true });
        au.addEventListener('error', triggerOnce, { once: true });
        bossGruntTimerRef.current = window.setTimeout(triggerOnce, 2200);
      } else {
        bossGruntTimerRef.current = window.setTimeout(triggerOnce, 350);
      }
    };

    // Resposta do jogador no duelo contra o boss:
    // ACERTO -> jogador ataca, impacto no chefe, chefe toma dano. Se HP acabar OU 10 perguntas acabarem -> Golpe fatal!
    // ERRO / TIMEOUT -> chefe contra-ataca, jogador toma dano. Se morrer -> Derrota cinematográfica!
    bossAnswerRef.current = (choiceIdx: number) => {
      const bf = bossFightRef.current;
      if (!bf || bf.done || !bf.question || bossQuestionLoadingRef.current) return;
      const q = bf.question;
      const isTimeout = choiceIdx === -1;
      const correct = !isTimeout && choiceIdx === q.correctIndex;
      const qIndex = bf.qIndex + 1;

      // Oculta a pergunta de imediato para liberar a visão completa da ação 3D
      bossFightRef.current = { ...bf, question: null, qIndex };
      setBossFight(bossFightRef.current);

      setupSideCamera();
      faceCombatants();

      if (correct) {
        if (q.id) usedQuestionIdsRef.current.add(String(q.id));
        setBossFeedback(`✅ Acertou! Golpe certeiro no chefe!`);
        // Jogador disfere o ataque:
        setPlayerAnim('attack');
        restartAttack();
        playSword(false);

        // Impacto do golpe do jogador no chefe:
        window.setTimeout(() => {
          if (disposed) return;
          const dmg = Math.max(1, Math.round(activeWeaponAtk || bf.perHit || 50));
          try {
            if (bossSlime) {
              bossSlime.hp = Math.max(0, bossSlime.hp - dmg);
              flashMonster(bossSlime);
              playMonsterHurtSound(bossSlime);
              speakMonster(bossSlime, 'hurt');
              spawnPop(new THREE.Vector3(bossSlime.root.position.x, (bossSlime.barY || 1.5) + 0.4, bossSlime.root.position.z), `-${dmg}`, false);
            }
          } catch { /* noop */ }
          try { playFx(battleSoundsRef.current.punch, 0.85); } catch { /* noop */ }

          const bossHp = bossSlime ? bossSlime.hp : 0;
          // O que acontecer primeiro: HP zerar OU as perguntas terminarem!
          // Se as perguntas terminarem primeiro, o golpe fatal tira todo o restante do HP do monstro!
          const totalQ = bf.totalQuestions || (Array.isArray(missionQuestionsRef.current) && missionQuestionsRef.current.length > 0 ? missionQuestionsRef.current.length : 10);
          const reachedLastQuestion = qIndex >= totalQ;
          const isDead = bossHp <= 0 || reachedLastQuestion;
          if (isDead) {
            if (bossSlime && bossSlime.hp > 0) {
              const remainingHp = bossSlime.hp;
              bossSlime.hp = 0;
              spawnPop(new THREE.Vector3(bossSlime.root.position.x, (bossSlime.barY || 1.5) + 0.6, bossSlime.root.position.z), `GOLPE FATAL! -${remainingHp}`, true);
            }
            if (bossFightRef.current) {
              bossFightRef.current = { ...bossFightRef.current, hp: 0 };
              setBossFight(bossFightRef.current);
            }
            startBossFatalityCinematic();
          } else {
            window.setTimeout(() => {
              if (disposed) return;
              setBossFeedback(null);
              loadNextBossQuestion();
            }, 1200);
          }
        }, 380);
      } else {
        // Chefe avança e ataca o jogador:
        const bossCritChance = Math.min(50, Number((bossSlime as any)?.critChance || 20));
        const isBossCrit = Math.random() * 100 < bossCritChance;
        const bossHeartsDmg = isBossCrit ? 2 : 1; // Golpe crítico causa o DOBRO de dano (2 corações)!

        try {
          if (bossSlime) {
            if (bossSlime.block) {
              bossSlime.blockPunch = 1.0;
              bossSlime.lunge = isBossCrit ? 0.58 : 0.42;
            } else if (bossSlime.mixer && bossSlime.clips?.attack) {
              try {
                const act = (bossSlime.mixer as any).clipAction(bossSlime.clips.attack);
                act.reset(); act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; act.play();
              } catch { /* noop */ }
            } else {
              bossSlime.lunge = isBossCrit ? 0.58 : 0.42;
              bossSlime.lungeHit = true;
            }
            if (isBossCrit) {
              triggerCritFx('in', '💥 CRÍTICO DO CHEFE! Golpe devastador!');
            } else {
              const sp = bossAttacksConfig?.special;
              if (sp && sp.enabled !== false) {
                spawnPop(new THREE.Vector3(wx(playerPos.x), 1.7, wz(playerPos.z)), '💥 ESPECIAL!', true);
              }
            }
            playFx(bossSlime.attackSound || battleSoundsRef.current.punch, 0.85);
            speakMonster(bossSlime, 'attack');
          }
        } catch { /* noop */ }

        // Impacto do golpe do chefe no jogador:
        window.setTimeout(() => {
          if (disposed) return;
          const msg = isBossCrit
            ? '💥 CRÍTICO DO CHEFE! Você levou dano dobrado: -2 ❤️'
            : (isTimeout ? '⏱️ Tempo esgotado! O chefe te acertou! -1 ❤️' : '❌ Errou! O chefe te acertou! -1 ❤️');
          setBossFeedback(msg);
          hurtPlayer(bossHeartsDmg, msg, true);
          setPlayerAnim('hurt');
          spawnPop(new THREE.Vector3(wx(playerPos.x), 1.6, wz(playerPos.z)), isBossCrit ? 'CRÍTICO -2 ❤️' : '-1 ❤️', isBossCrit);
          try { applyBossMeleeEffect(); } catch { /* noop */ }

          if (playerHeartsRun <= 0) {
            startPlayerDefeatCinematic();
          } else {
            const totalQ = bf.totalQuestions || (Array.isArray(missionQuestionsRef.current) && missionQuestionsRef.current.length > 0 ? missionQuestionsRef.current.length : 10);
            if (qIndex >= totalQ) {
              if (bossSlime && bossSlime.hp > 0) {
                const remainingHp = bossSlime.hp;
                bossSlime.hp = 0;
                spawnPop(new THREE.Vector3(bossSlime.root.position.x, (bossSlime.barY || 1.5) + 0.6, bossSlime.root.position.z), `GOLPE FATAL! -${remainingHp}`, true);
              }
              if (bossFightRef.current) {
                bossFightRef.current = { ...bossFightRef.current, hp: 0 };
                setBossFight(bossFightRef.current);
              }
              startBossFatalityCinematic();
            } else {
              window.setTimeout(() => {
                if (disposed) return;
                setBossFeedback(null);
                loadNextBossQuestion();
              }, 1300);
            }
          }
        }, 420);
      }
    };

    // Aplica o EFEITO do golpe MELEE configurado do boss no jogador (conforme nível e chance)
    const applyBossMeleeEffect = () => {
      try {
        const melee = bossAttacksConfig?.melee;
        if (!melee || melee.enabled === false) return;
        const lvl = Number((bossSlime as any)?.level) || 1;
        if (melee.minLevel && lvl < Number(melee.minLevel)) return;
        const ef = String(melee.effect || 'none');
        if (ef === 'none' || melee.effectEnabled === false) return;
        if (melee.effectMinLevel && lvl < Number(melee.effectMinLevel)) return;
        const chance = Number(melee.effectChance ?? 100) + Math.max(0, lvl - Number(melee.effectMinLevel || 1)) * Number(melee.effectChancePerLevel ?? 3);
        if (Math.random() * 100 >= chance) return;
        if (ef === 'bleed' || ef === 'poison') { playerBleedUntil = performance.now() + 4000; playerBleedTick = 1.0; }
        const label: any = { bleed: '🩸 Sangramento', poison: '☠️ Veneno', burn: '🔥 Queimadura', freeze: '❄️ Congelamento', electric: '⚡ Choque' };
        callbacks.current.setMsg(`${label[ef] || ef} — o chefe usou um golpe com efeito!`);
      } catch { /* noop */ }
    };

    // FATALITY CINEMATOGRÁFICO: Câmera de perfil elevada, música para suavemente, fala "Eu venci!", golpe fatal, comemoração e vitória oficial
    const startBossFatalityCinematic = () => {
      const bf = bossFightRef.current;
      const ft = (weaponEffect && FATALITY_BY_EFFECT[weaponEffect]) ? FATALITY_BY_EFFECT[weaponEffect] : 'death-fall';
      bossFightRef.current = { ...bf, hp: 0, done: true, fatality: true, fatalityType: ft };
      setBossFight(bossFightRef.current);
      setBossFeedback(null);

      setupSideCamera();
      faceCombatants();

      // Suspense inicial: música de fundo diminui suavemente
      fadeOutMapMusic(2200);
      setPlayerAnim('idle');
      speakBubble('Eu venci!');
      if (bossSlime) speakMonster(bossSlime, 'defeat');

      // Aguarda 2.4s com a câmera elevada antes do golpe fatal
      window.setTimeout(() => {
        if (disposed) return;
        setPlayerAnim('attack');
        restartAttack();

        // Impacto do golpe fatal:
        window.setTimeout(() => {
          if (disposed) return;
          try {
            if (bossSlime) {
              const gx = Math.round(bossSlime.root.position.x + (COLS - 1) / 2);
              const gz = Math.round(bossSlime.root.position.z + (ROWS - 1) / 2);
              const col = ft === 'death-evaporate' ? 0x9ca3af : ft === 'death-slice' ? 0xef4444 : ft === 'death-fall' ? 0x7c3aed : 0xff8800;
              spawnShatter(gx, gz, col, 16);
              const sound = (ft === 'death-evaporate' ? battleSoundsRef.current.fatalEvaporate :
                             ft === 'death-fall' ? battleSoundsRef.current.fatalFall :
                             ft === 'death-slice' ? battleSoundsRef.current.fatalSlice :
                             ft === 'death-explode' ? battleSoundsRef.current.fatalExplode : '') || battleSoundsRef.current.punch;
              try { playFx(sound, 1.0); } catch { /* noop */ }
              triggerMonsterDefeat(bossSlime, ft);
            }
          } catch { /* noop */ }

          // Música de vitória e início da comemoração do herói:
          window.setTimeout(() => {
            if (disposed) return;
            const vicUrl = battleSoundsRef.current.victory;
            if (vicUrl) {
              try {
                stopVictoryMusic();
                const au = new Audio(resolveAudioUrl(vicUrl));
                au.volume = 0.9;
                victoryAudioRef.current = au;
                au.play().catch(() => {});
              } catch { /* noop */ }
            }
            playerCelebrateUntil = performance.now() + 4000;
          }, 1100);

          // Encerra o cenário após a comemoração (~4.5s) e transiciona para a tela de recompensa
          window.setTimeout(() => {
            if (disposed) return;
            if (userData?.uid) recordMoodEvent(userData.uid, (userData as any)?.tenantId, 'game_victory').catch(() => {});
            if (onVictory) {
              onVictory({ coins: coins + 100, xp: 120 });
            } else {
              setScenarioResult('victory');
            }
          }, 4600);
        }, 480);
      }, 2400);
    };

    // DERROTA CINEMATOGRÁFICA: Câmera de perfil, queda do jogador, música de derrota e encerramento
    const startPlayerDefeatCinematic = () => {
      const bf = bossFightRef.current;
      bossFightRef.current = { ...bf, done: true, fatality: false };
      setBossFight(bossFightRef.current);
      setBossFeedback(null);

      setupSideCamera();
      faceCombatants();

      fadeOutMapMusic(1800);
      setPlayerAnim('hurt');
      speakBubble('NÃO!!!');
      if (bossSlime) speakMonster(bossSlime, 'attack');

      // Jogador tomba após o impacto fatal
      window.setTimeout(() => {
        if (disposed) return;
        try {
          playerRoot.rotation.z = Math.PI / 2;
          playerRoot.position.y = 0.2;
        } catch { /* noop */ }
        const pGen = (cfgRef.current as any)?.gender;
        const dSound = pGen === 'female' ? battleSoundsRef.current.deathFemale : battleSoundsRef.current.deathMale;
        if (dSound) playFx(dSound, 0.9);

        // Música de derrota entra após a queda
        window.setTimeout(() => {
          if (disposed) return;
          const failUrl = battleSoundsRef.current.fail;
          if (failUrl) {
            try {
              const f = new Audio(resolveAudioUrl(failUrl));
              f.volume = 0.9; f.play().catch(() => {});
            } catch { /* noop */ }
          }
        }, 1200);

        // Encerra o cenário
        window.setTimeout(() => {
          if (disposed) return;
          if (userData?.uid) recordMoodEvent(userData.uid, (userData as any)?.tenantId, 'game_defeat').catch(() => {});
          if (onDefeat) {
            onDefeat();
          } else {
            setScenarioResult('defeat');
          }
        }, 3600);
      }, 420);
    };

    // Encerra a luta manualmente (se chamado pelo botão continuar)
    bossFinishRef.current = () => {
      try {
        if (bossSlime) { bossSlime.hp = 0; bossSlime.root.visible = false; if (bossSlime.bar) bossSlime.bar.visible = false; if (bossSlime.label) bossSlime.label.visible = false; }
      } catch { /* noop */ }
      setBossFight(null); setBossFeedback(null);
      callbacks.current.setMsg('🏆 Chefe derrotado!');
      if (onVictory) { onVictory({ coins: coins + 100, xp: 120 }); }
      else { setScenarioResult('victory'); }
    };
    // Materiais por TIPO de parede (4 estágios de trinca), tingidos pela cor do tipo.
    const wallTypeMats: Record<string, any[]> = {};
    const wallTypeTex: Record<string, any> = {};
    const wallTexLoader = new THREE.TextureLoader();
    // Aplica o material (textura custom ou trinca) a uma parede, conforme o estágio de dano.
    const applyWallMaterial = (mesh: THREE.Mesh, wt: any, stage: number) => {
      const color = new THREE.Color(wt.color || '#6b7280');
      const tex = wallTypeTex[wt.id];
      if (tex) { (mesh as any).material = new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.9 }); return; }
      const mats = wallTypeMats[wt.id] || [];
      (mesh as any).material = mats[stage] || new THREE.MeshStandardMaterial({ map: stoneCrackTex[stage] || stoneCrackTex[0], color });
    };
    // Referência preenchida depois que as paredes existirem (para recarregar com a textura).
    const refreshWallsRef: { fn?: (typeId: string) => void } = {};
    for (const wt of cfgWallTypes) {
      const col = new THREE.Color(wt.color || '#6b7280');
      wallTypeMats[wt.id] = stoneCrackTex.map(tex => new THREE.MeshStandardMaterial({ map: tex, color: col }));
      if (wt.textureUrl) {
        wallTexLoader.load(wt.textureUrl, (tex: any) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(1, 1);
          tex.colorSpace = THREE.SRGBColorSpace;
          wallTypeTex[wt.id] = tex;
          refreshWallsRef.fn?.(wt.id);
        }, undefined, () => { /* fallback: mantém textura de trinca */ });
      }
    }
    const pickWallType = (): any => {
      const weights = cfgWallTypes.map(w => Math.max(0, Number(w.chance) || 0));
      const total = weights.reduce((s, v) => s + v, 0);
      if (total <= 0) return cfgWallTypes[Math.floor(Math.random() * cfgWallTypes.length)];
      let r = Math.random() * total;
      for (let i = 0; i < cfgWallTypes.length; i++) { r -= weights[i]; if (r <= 0) return cfgWallTypes[i]; }
      return cfgWallTypes[cfgWallTypes.length - 1];
    };
    const unbreakableWall = cfgWallTypes.find(w => w.breakable === false) || cfgWallTypes[0];
    const wallTypeById = (id: string) => cfgWallTypes.find(w => w.id === id) || cfgWallTypes[0];

    // ---- Paredes SÓLIDAS (altas) e QUEBRÁVEIS (tipo/HP/defesa/armadilha por config) ----
    const cfgWallHeight = randSize ? (Math.round((1 + Math.random() * 4) * 10) / 10) : Math.max(1, Math.min(5, Number(sc0.wallHeight) || 3.4));
    const wallGeo = new THREE.BoxGeometry(1, cfgWallHeight, 1);
    type WallCell = { mesh: THREE.Mesh; hp: number; maxHp: number; def: number; typeId: string; breakable: boolean; trap: number; stage?: number };
    const wallCells = new Map<string, WallCell>();
    for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
      if (!grid.wall[z][x]) continue;
      // Borda = tipo INDESTRUTÍVEL (não deixa o jogador cavar para fora do mapa). No mapa ABERTO não há anel de borda.
      const isBorder = cfgMapType === 'closed' && (x === 0 || x === COLS - 1 || z === 0 || z === ROWS - 1);
      const cellKey = `${x},${z}`;
      let wt = isBorder ? unbreakableWall : pickWallType();
      if (!isBorder && cfgWallTypeCells[cellKey]) wt = wallTypeById(cfgWallTypeCells[cellKey]) || wt;
      const m = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(wt.color || '#6b7280') }));
      applyWallMaterial(m, wt, 0);
      m.position.set(wx(x), cfgWallHeight / 2, wz(z)); m.castShadow = true; m.receiveShadow = true; scene.add(m);
      wallCells.set(cellKey, {
        mesh: m, hp: Number(wt.hp) || WALL_HP, maxHp: Number(wt.hp) || WALL_HP, def: Number(wt.def) || 0,
        typeId: wt.id, breakable: wt.breakable !== false, trap: Number(wt.trapChance ?? cfgGlobalTrap) || 0, stage: 0,
      });
    }
    // Quando uma textura de parede carrega, reaplica nos blocos já criados desse tipo.
    refreshWallsRef.fn = (typeId: string) => {
      const wt = wallTypeById(typeId);
      for (const [, cell] of wallCells.entries()) if (cell.typeId === typeId) applyWallMaterial(cell.mesh, wt, cell.stage || 0);
    };

    // ---- Névoa de exploração (BLOCOS pretos altos — cobrem também as laterais) ----
    const explored = new Set<string>();
    const fogGroup = new THREE.Group();
    const fogMat = new THREE.MeshBasicMaterial({ color: 0x02040a, side: THREE.DoubleSide, depthWrite: true });
    // Bloco ALTO (mín. 3,8) para não deixar ver o terreno atrás/lateralmente.
    const fogHeight = Math.max(3.8, cfgWallHeight + 0.4);
    const fogGeo = new THREE.BoxGeometry(1.04, fogHeight, 1.04);
    // UM ÚNICO InstancedMesh (desempenho em mapas grandes): célula não explorada = escala 0 (invisível).
    const fogCells = new Map<string, number>();
    const fogMesh = new THREE.InstancedMesh(fogGeo, fogMat, ROWS * COLS);
    const hideM4 = new THREE.Matrix4().makeScale(0, 0, 0);
    const m4f = new THREE.Matrix4();
    let fi = 0;
    for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
      m4f.makeTranslation(wx(x), fogHeight / 2, wz(z));
      fogMesh.setMatrixAt(fi, m4f);
      fogCells.set(`${x},${z}`, fi);
      fi++;
    }
    fogMesh.instanceMatrix.needsUpdate = true;
    fogGroup.add(fogMesh);
    scene.add(fogGroup);
    // Célula da criatura ainda está sob a NÉVOA (não explorada) → esconde HUD e silencia sons.
    const cellFogged = (s: { root: any }) => !explored.has(`${Math.round(s.root.position.x + (COLS - 1) / 2)},${Math.round(s.root.position.z + (ROWS - 1) / 2)}`);

    // ---- Estilhaços (quebra de blocos) ----
    const debrisGroup = new THREE.Group(); scene.add(debrisGroup);
    const debris: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number; spin: number }[] = [];
    const spawnShatter = (gx: number, gz: number, color: number, count = 14) => {
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), new THREE.MeshStandardMaterial({ color }));
        m.position.set(wx(gx) + (Math.random() - 0.5) * 0.6, 1.0 + Math.random() * 1.4, wz(gz) + (Math.random() - 0.5) * 0.6);
        debrisGroup.add(m);
        debris.push({ mesh: m, vx: (Math.random() - 0.5) * 3.5, vy: 2 + Math.random() * 3.5, vz: (Math.random() - 0.5) * 3.5, life: 0.9, spin: (Math.random() - 0.5) * 0.5 });
      }
      playFx(battleSoundsRef.current.punch, 0.6);
    };

    // ---- Itens aleatórios ----
type Slime = { x: number; z: number; root: THREE.Group; mesh: THREE.Mesh; tx: number; tz: number; t: number; hp: number; maxHp: number; vision: number; defense: number; evasion: number; bar: THREE.Group; fg: THREE.Mesh; attackCd: number; pathT: number; pnx: number; pnz: number; lunge: number; lungeHit: boolean; kb: number; kbx: number; kbz: number; stagger?: number; hurtTimer?: number; drownTimer?: number; drownHurtT?: number; canSwim?: boolean; survivesUnderwater?: boolean; name?: string; monsterId?: string; isKeyHolder?: boolean; isChestKeyHolder?: boolean; chestKeyId?: string; dodgeTimer?: number; dodgeTotal?: number; dodgeDirX?: number; dodgeDirZ?: number; dodgeBackX?: number; dodgeBackZ?: number; dodgeSideSign?: number; isBoss?: boolean; gruntUrl?: string; grunting?: boolean; attackSound?: string; damageSound?: string; hasGruntted?: boolean; visual?: THREE.Object3D; visualRestY?: number; level?: number; drops?: any[]; isAnimal?: boolean; hostile?: boolean; hostileChance?: number; damageEffect?: string; label?: THREE.Sprite; labelY?: number; xp?: number; atkPower?: number; rewardXp?: number; lines?: string[]; quotes?: any; nextVoice?: number; fleeTable?: any[]; fleeMode?: boolean; fleeTimer?: number; fleeSoundAt?: number; status?: { type: 'poison' | 'bleed' | 'burn' | 'electric' | 'freeze'; until: number; total: number }; statusBar?: { g: THREE.Group; fg: THREE.Mesh }; tintedType?: string; bubble?: THREE.Sprite; bubbleUntil?: number; bubbleY?: number; aggression?: string; aggressionByLevel?: any[]; provoked?: boolean; mixer?: any; clips?: { walk?: any; attack?: any; idle?: any; death?: any; dodge?: any }; animAction?: any; anim?: { current?: string; t: number }; hasAnim?: boolean; moveSpeed?: number; attackInterval?: number; damageEffectByLevel?: any[]; faceOffset?: number; barY?: number; critChance?: number; block?: any; blockPunch?: number; legPhase?: number; attacks?: any; rangedCd?: number; specialCd?: number; supportUsed?: boolean; buffUntil?: number; buffMult?: number; favoriteFoodIds?: string[]; giveUpDist?: number; following?: boolean; followFedAt?: number; initX?: number; initZ?: number; tameBalloon?: THREE.Sprite; tameTarget?: { x: number; z: number } | null; tameRing?: THREE.Object3D; strayPetRecord?: Pet; wildGenome?: WildAnimalGenome; hasMissingLeg?: boolean; dead?: boolean; defeatAnimation?: string; dying?: { type: string; start: number; duration: number; origScale?: { x: number; y: number; z: number }; origY?: number; origRotZ?: number; origRotX?: number } };
    const slimes: Slime[] = [];
    // Projéteis de golpes À DISTÂNCIA dos monstros (guia Golpes → ranged).
    const projectiles: { mesh: THREE.Object3D; vx: number; vz: number; life: number; dmg: number; effect: string }[] = [];
    type RockEntry = { x: number; z: number; mesh: THREE.Object3D; hp: number; maxHp: number; def: number; sizeScale?: number; baseScale?: number; sizeName?: string; isVein?: boolean; veinModelId?: string; dropItemId?: string; dropMin?: number; dropMax?: number; depleteItemId?: string; depleteQty?: number; veinCooldownKey?: string };
    const rocks: RockEntry[] = [];
    // Árvores derrubáveis (Machado + HP + Troncos proporcionais + cooldown diário real) e Materiais de Rancho no chão
    type TreeEntry = { x: number; z: number; mesh: THREE.Object3D; hp: number; maxHp: number; sizeTier: 'small' | 'medium' | 'large'; logCount: number; resourceId: string };
    const trees: TreeEntry[] = [];
    type GroundMaterialEntry = { id: string; kind: RanchMaterialKey; amount: number; x: number; z: number; mesh: THREE.Object3D; collected: boolean };
    const groundMaterials: GroundMaterialEntry[] = [];
    const scenarioGatherKey = String(sc0.id || sc0.name || themeKey || 'map');
    const gatherTodayKey = getBrasiliaDayString();
    const gatheredTodaySet = new Set<string>();
    try {
      const uidTmp = userData?.uid;
      if (uidTmp) {
        const rawLS = localStorage.getItem(`math_mastery_ranch_materials_${uidTmp}`);
        const parsedLS = rawLS ? JSON.parse(rawLS) : null;
        const arr = parsedLS?.dailyScenarioGathered?.[scenarioGatherKey]?.[gatherTodayKey];
        if (Array.isArray(arr)) arr.forEach((id: any) => gatheredTodaySet.add(String(id)));
      }
    } catch { /* noop */ }
    const spawnGroundMaterial = (id: string, kind: RanchMaterialKey, amount: number, gx: number, gz: number) => {
      if (gatheredTodaySet.has(id)) return;
      const g = new THREE.Group();
      if (kind === 'woodLogs') {
        const bark = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
        const cut = new THREE.MeshStandardMaterial({ color: 0xd6b07c, roughness: 0.85 });
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.64, 7), [bark, cut, cut] as any);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = Math.random() * Math.PI;
        log.position.y = 0.14;
        log.castShadow = true;
        g.add(log);
      } else if (kind === 'stones') {
        const sMat = new THREE.MeshStandardMaterial({ color: 0x8d99ae, roughness: 0.92, flatShading: true });
        const m1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), sMat);
        m1.scale.set(1.2, 0.72, 1.0); m1.position.y = 0.13;
        const m2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), sMat);
        m2.position.set(0.15, 0.09, 0.1);
        g.add(m1, m2);
      } else if (kind === 'branches') {
        const bMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
        const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.68, 5), bMat);
        b1.rotation.z = Math.PI / 2; b1.rotation.y = 0.4; b1.position.y = 0.06;
        const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.36, 5), bMat);
        b2.rotation.z = Math.PI / 2; b2.rotation.y = -0.6; b2.position.set(0.08, 0.09, 0.05);
        g.add(b1, b2);
      } else {
        const pMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.92 });
        for (let i = 0; i < 3; i++) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.12), pMat);
          st.position.set((i - 1) * 0.06, 0.06 + i * 0.02, 0);
          st.rotation.y = i * 0.75;
          g.add(st);
        }
      }
      g.position.set(wx(gx) + (Math.random() - 0.5) * 0.25, 0, wz(gz) + (Math.random() - 0.5) * 0.25);
      g.userData.groundMaterialId = id;
      scene.add(g);
      groundMaterials.push({ id, kind, amount, x: gx, z: gz, mesh: g, collected: false });
    };
    const collectGroundMaterial = (gm: GroundMaterialEntry) => {
      if (gm.collected) return;
      gm.collected = true;
      try { scene.remove(gm.mesh); } catch { /* noop */ }
      gatheredTodaySet.add(gm.id);
      playCoinCollect(coinConfigRef.current?.coinSoundUrl);
      const labelMap: Record<RanchMaterialKey, string> = {
        woodLogs: `+${gm.amount} 🪵 Tronco${gm.amount > 1 ? 's' : ''}`,
        stones: `+${gm.amount} 🪨 Pedra${gm.amount > 1 ? 's' : ''}`,
        branches: `+${gm.amount} 🌿 Galho${gm.amount > 1 ? 's' : ''}`,
        strawHandfuls: `+${gm.amount} 🌾 Palha`,
      };
      spawnPop(new THREE.Vector3(gm.mesh.position.x, 0.95, gm.mesh.position.z), labelMap[gm.kind], false);
      callbacks.current.setMsg(`🧰 Material do Rancho: ${labelMap[gm.kind]}!`);
      if (userData?.uid) {
        addRanchMaterialsDelta(
          userData.uid,
          tenantIdProp || (userData as any)?.tenantId || (userData as any)?.tenant_id || null,
          { [gm.kind]: gm.amount },
          { scenarioKey: scenarioGatherKey, resourceId: gm.id }
        ).catch(() => {});
      }
    };
    type HazardEntry = { x: number; z: number; mesh: THREE.Mesh; hp: number; maxHp: number; def: number; scale?: number };
    const hazards: HazardEntry[] = [];
    type ChestEntry = { x: number; z: number; mesh: THREE.Object3D; idx?: number; isLocked?: boolean; requiresKey?: boolean; keyId?: string; opened?: boolean; openAnim?: () => void; lockVisual?: THREE.Sprite; scale?: number };
    const chests: ChestEntry[] = [];
    const chestMixers: THREE.AnimationMixer[] = [];
    const doors: { x: number; z: number; mesh: THREE.Object3D; open: boolean; hp: number; maxHp: number; def: number; typeId: string }[] = [];
    const coinsList: { x: number; z: number; mesh: THREE.Object3D; value: number }[] = [];
    const coinGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.08, 16);
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffaa00, emissiveIntensity: 0.6 });
    const slimeGeo = new THREE.SphereGeometry(0.4, 14, 12);
    // @ts-ignore
    const rockGeo = new THREE.DodecahedronGeometry(0.4, 0);
    void rockGeo;
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x9c8a7a, roughness: 0.9 });
    // Rocha: usa o .glb do cenário (tipo 'rock') se houver; senão fallback VARIADO (formas/tamanhos).
    // Filtra modelos de cenário/animal pelo TEMA do mapa (config.themes vazio = todos).
    const themeAllowed = (cfg: any) => { const th = cfg?.themes; return !Array.isArray(th) || th.length === 0 || th.includes(themeKey); };
    const sceneryFor = (kind: string) => (sceneryByKindRef.current.get(kind) || []).filter((e: any) => themeAllowed(e.config));
    const mkRock = (x: number, z: number, sizeScale = 1): THREE.Object3D => {
      const tmpls = sceneryFor('rock');
      let obj: THREE.Object3D;
      if (tmpls.length) {
        const pick = tmpls[Math.floor(Math.random() * tmpls.length)];
        obj = pick.template.clone(true);
        obj.scale.setScalar((pick.scale || 1) * sizeScale * (0.9 + Math.random() * 0.2));
        obj.rotation.y = Math.random() * Math.PI * 2;
        obj.position.set(wx(x), 0, wz(z));
      } else {
        const geos = [new THREE.DodecahedronGeometry(0.42, 0), new THREE.IcosahedronGeometry(0.44, 0), new THREE.DodecahedronGeometry(0.5, 0), new THREE.IcosahedronGeometry(0.34, 0)];
        const geo = geos[Math.floor(Math.random() * geos.length)];
        const m = new THREE.Mesh(geo, rockMat);
        const s = sizeScale * (0.9 + Math.random() * 0.3);
        m.scale.set(0.8 * s, 1.0 * s, 0.8 * s);
        m.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6);
        m.position.set(wx(x), 0.42 * sizeScale, wz(z)); m.castShadow = true;
        obj = m;
      }
      scene.add(obj);
      return obj;
    };
    // ---- ROCHAS por CLASSE DE TAMANHO (minúscula→grande). HP e DEFESA crescem com o tamanho.
    const ROCK_SIZES = [
      { name: 'minúscula', scale: 0.45, hpMin: 100, hpMax: 250, def: 3 },
      { name: 'pequena', scale: 0.85, hpMin: 250, hpMax: 450, def: 6 },
      { name: 'média', scale: 1.5, hpMin: 450, hpMax: 700, def: 12 },
      { name: 'grande', scale: 2.4, hpMin: 700, hpMax: 1000, def: 20 },
    ];
    const pickRockSize = () => {
      const r = Math.random();
      if (r < 0.35) return ROCK_SIZES[0];
      if (r < 0.68) return ROCK_SIZES[1];
      if (r < 0.9) return ROCK_SIZES[2];
      return ROCK_SIZES[3];
    };
    const mkRockSized = (x: number, z: number) => {
      const size = pickRockSize();
      const mesh = mkRock(x, z, size.scale);
      const hp = size.hpMin + Math.floor(Math.random() * (size.hpMax - size.hpMin + 1));
      return { x, z, mesh, hp, maxHp: hp, def: size.def, sizeScale: size.scale, sizeName: size.name };
    };
    // FALLBACK procedural do VEIO MINERAL: rocha angular + cristais na cor do minério.
    // Usado quando o veio não tem .glb (ou o modelo não carrega).
    const makeFallbackVein = (oreColor: number): THREE.Group => {
      const g = new THREE.Group();
      const rockA = new THREE.MeshStandardMaterial({ color: 0x5a5a60, roughness: 0.96, flatShading: true });
      const rockB = new THREE.MeshStandardMaterial({ color: 0x44444a, roughness: 0.96, flatShading: true });
      const stack: [number, number, number, number, number][] = [
        [0.95, 0.45, 0.92, 0, 0],
        [0.74, 0.55, 0.72, 0.05, 0.02],
        [0.52, 0.68, 0.52, -0.06, 0.01],
        [0.34, 0.72, 0.34, 0.04, -0.03],
      ];
      let y = 0;
      stack.forEach(([w, h, d, x, z], i) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), i % 2 ? rockB : rockA);
        m.position.set(x, y + h / 2, z);
        m.rotation.y = (Math.random() - 0.5) * 0.5; m.rotation.z = (Math.random() - 0.5) * 0.12;
        m.castShadow = true; g.add(m);
        y += h * 0.92;
      });
      const oreMat = new THREE.MeshStandardMaterial({ color: oreColor, emissive: oreColor, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.25, flatShading: true });
      const nGems = 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < nGems; i++) {
        const s = 0.08 + Math.random() * 0.08;
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(s, 0), oreMat);
        const ang = Math.random() * Math.PI * 2, rr = 0.14 + Math.random() * 0.34, hh = 0.22 + Math.random() * Math.max(0.2, y * 0.9);
        gem.position.set(Math.cos(ang) * rr, hh, Math.sin(ang) * rr);
        gem.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        gem.castShadow = true; g.add(gem);
      }
      return g;
    };
    const hzGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.22, 12); const hzMat = new THREE.MeshStandardMaterial({ color: theme.hazardColor, emissive: theme.hazardColor, emissiveIntensity: 0.6 });
    const chestGeo = new THREE.BoxGeometry(0.5, 0.44, 0.4); const chestMat = new THREE.MeshStandardMaterial({ color: 0xb07d3a });
    void chestGeo; void chestMat;
const barBgGeo = new THREE.PlaneGeometry(1.0, 0.16);
    const barFgGeo = new THREE.PlaneGeometry(1.0, 0.16);
    // Barra pequena de DURAÇÃO de status (acima do HP).
    const stBgGeo = new THREE.PlaneGeometry(0.7, 0.1);
    const stFgGeo = new THREE.PlaneGeometry(0.7, 0.1);
    const wallAt = (x: number, z: number) => x < 0 || x >= COLS || z < 0 || z >= ROWS || grid.wall[z][x];
    const freeNeighbors = (x: number, z: number) => { let n = 0; for (const [ddx, ddz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (!wallAt(x + ddx, z + ddz)) n++; return n; };

    // Visual da moeda/baú: clona o MOLDE (arte padrão ativa) ou usa o fallback geométrico.
    const fitScale = (obj: THREE.Object3D, size: number) => { const box = new THREE.Box3().setFromObject(obj); const s = Math.max(0.001, Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)); return size / s; };
    const makeCoinVisual = (): THREE.Object3D => {
      const g = new THREE.Group();
      if (coinTemplateRef.current) { const c = coinTemplateRef.current.clone(true); c.scale.setScalar(fitScale(c, 0.5)); g.add(c); }
      else { const m = new THREE.Mesh(coinGeo, coinMat); m.rotation.x = Math.PI / 2; g.add(m); }
      return g;
    };
    const visibleBox = (obj: THREE.Object3D) => {
      const box = new THREE.Box3(); obj.updateMatrixWorld(true);
      obj.traverse((ch: any) => { if (ch.isMesh && ch.visible) { const b = new THREE.Box3().setFromObject(ch); if (!b.isEmpty()) box.union(b); } });
      return box;
    };
    const makeFallbackChest = (): THREE.Group => {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x5a3a1b, roughness: 0.85 });
      const gold = new THREE.MeshStandardMaterial({ color: 0xd9b24a, metalness: 0.6, roughness: 0.3 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.46), wood); body.position.y = 0.2; body.castShadow = true; g.add(body);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.48), dark); lid.position.y = 0.48; lid.castShadow = true; g.add(lid);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.08), dark); band.position.y = 0.24; g.add(band);
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.06), gold); latch.position.set(0, 0.3, 0.25); g.add(latch);
      return g;
    };
    const USE_CHEST_GLB = true;

    // Detecta se o GLB do baú possui duas referências lado a lado (fechado e aberto)
    const detectTwoStateChest = (scene: THREE.Object3D): { closedX: number; openX: number } | null => {
      try {
        const s = scene.clone(true);
        s.updateMatrixWorld(true);
        const meshes: { box: THREE.Box3; center: THREE.Vector3 }[] = [];
        const totalBox = new THREE.Box3();
        s.traverse((child: any) => {
          if (child.isMesh) {
            const box = new THREE.Box3().setFromObject(child);
            if (!box.isEmpty()) {
              totalBox.union(box);
              meshes.push({ box, center: box.getCenter(new THREE.Vector3()) });
            }
          }
        });
        if (meshes.length < 2) return null;
        const midX = (totalBox.min.x + totalBox.max.x) / 2;
        const leftMeshes = meshes.filter(m => m.center.x <= midX);
        const rightMeshes = meshes.filter(m => m.center.x > midX);
        if (leftMeshes.length === 0 || rightMeshes.length === 0) return null;

        const leftBox = new THREE.Box3();
        leftMeshes.forEach(m => leftBox.union(m.box));
        const rightBox = new THREE.Box3();
        rightMeshes.forEach(m => rightBox.union(m.box));

        // Detecção: o baú fechado é mais baixo (tampa abaixada) ou tem topo (max.y) menor
        let closedBox = leftBox;
        let openBox = rightBox;
        const leftH = leftBox.max.y - leftBox.min.y;
        const rightH = rightBox.max.y - rightBox.min.y;
        if (Math.abs(leftH - rightH) > Math.max(leftH, rightH) * 0.05) {
          if (rightH < leftH) { closedBox = rightBox; openBox = leftBox; }
        } else if (rightBox.max.y < leftBox.max.y) {
          closedBox = rightBox; openBox = leftBox;
        }

        return {
          closedX: closedBox.getCenter(new THREE.Vector3()).x,
          openX: openBox.getCenter(new THREE.Vector3()).x
        };
      } catch {
        return null;
      }
    };

    // Ícone de CADEADO flutuante para baús trancados que requerem chave
    const makeLockSprite = (): THREE.Sprite => {
      try {
        const cv = document.createElement('canvas');
        cv.width = 128; cv.height = 128;
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.beginPath();
          ctx.arc(64, 64, 52, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.75)';
          ctx.fill();
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#f87171';
          ctx.stroke();
          ctx.font = '54px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🔒', 64, 66);
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
          spr.scale.set(0.55, 0.55, 1);
          return spr;
        }
      } catch { /* noop */ }
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xef4444 }));
      spr.scale.set(0.4, 0.4, 1);
      return spr;
    };

    const makeChestVisual = (rotY?: number, chestScaleMult = 1): { group: THREE.Group; openAnim: () => void } => {
      const g = new THREE.Group();
      if (!USE_CHEST_GLB || !chestTemplateRef.current) {
        const fb = makeFallbackChest();
        if (rotY !== undefined) fb.rotation.y = rotY;
        const baseScale = Math.max(0.1, Number(chestConfigRef.current?.chestScale) || 1);
        fb.scale.setScalar(baseScale * chestScaleMult);
        g.add(fb);
        const lid = fb.children[1] as THREE.Mesh;
        const openAnim = () => {
          if (lid) {
            lid.rotation.x = -Math.PI * 0.45;
            lid.position.z -= 0.1;
            lid.position.y += 0.06;
          }
        };
        return { group: g, openAnim };
      }
      const tmpl = chestTemplateRef.current;
      try {
        const cfg: any = chestConfigRef.current || {};
        const swap = !!cfg.chestSwapSides;
        const c = tmpl.clone(true);
        c.updateMatrixWorld(true);
        if (c.isMesh || c.isSprite) {
          const baseScale = Math.max(0.1, Number(cfg.chestScale) || 1);
          c.scale.setScalar(0.85 * baseScale * chestScaleMult);
          c.position.y = 0.42 * baseScale;
          if (rotY !== undefined) c.rotation.y = rotY;
          g.add(c);
          return { group: g, openAnim: () => {} };
        }

        const twoState = detectTwoStateChest(c);
        let openAnim: () => void = () => {};

        if (twoState) {
          // Modelo com 2 estados lado a lado no mesmo GLB:
          const closedX = swap ? twoState.openX : twoState.closedX;
          const openX = swap ? twoState.closedX : twoState.openX;

          const closedMeshes: THREE.Object3D[] = [];
          const openMeshes: THREE.Object3D[] = [];
          const seenSig = new Set<string>();

          c.traverse((ch: any) => {
            if (!ch.isMesh) return;
            ch.castShadow = true;
            ch.receiveShadow = true;
            const b = new THREE.Box3().setFromObject(ch);
            const sig = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(v => (Math.round(v * 10) / 10)).join(',');
            if (seenSig.has(sig)) { ch.visible = false; return; }
            seenSig.add(sig);

            const cx = b.getCenter(new THREE.Vector3()).x;
            if (Math.abs(cx - closedX) <= Math.abs(cx - openX)) {
              closedMeshes.push(ch);
              ch.visible = true;
            } else {
              openMeshes.push(ch);
              ch.visible = false;
            }
          });

          // Centraliza inicialmente o baú fechado na origem (0, 0, 0)
          c.position.x = -closedX;

          openAnim = () => {
            closedMeshes.forEach(m => { m.visible = false; });
            openMeshes.forEach(m => { m.visible = true; });
            c.position.x = -openX;
            // Salto/bounce de abertura no baú
            holder.scale.multiplyScalar(1.12);
            window.setTimeout(() => { try { holder.scale.divideScalar(1.12); } catch { /* noop */ } }, 180);
          };
        } else {
          // GLB único: remove duplicatas sobrepostas se houver
          const seenSig = new Set<string>();
          c.traverse((ch: any) => {
            if (!ch.isMesh) return;
            ch.castShadow = true;
            ch.receiveShadow = true;
            const b = new THREE.Box3().setFromObject(ch);
            const sig = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(v => (Math.round(v * 10) / 10)).join(',');
            if (seenSig.has(sig)) ch.visible = false; else seenSig.add(sig);
          });
          c.updateMatrixWorld(true);
          const kb = visibleBox(c);
          if (!kb.isEmpty()) {
            c.position.x -= (kb.min.x + kb.max.x) / 2;
            c.position.z -= (kb.min.z + kb.max.z) / 2;
          }

          // Se tiver clipe nativo de animação 'open', reproduz
          const anims = ((tmpl as any).animations as any[]) || [];
          const openClip = anims.find((a: any) => /open|abrir/i.test(a.name || ''));
          if (openClip) {
            const mixer = new THREE.AnimationMixer(c);
            chestMixers.push(mixer);
            const act = mixer.clipAction(openClip);
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
            openAnim = () => { act.reset().play(); };
          }
        }

        const holder = new THREE.Group();
        holder.add(c);
        const baseRotY = Math.PI + (((Number(cfg.chestRotY) || 0) % 360) * Math.PI) / 180;
        holder.rotation.y = rotY !== undefined ? rotY : baseRotY;
        holder.updateMatrixWorld(true);
        const kb2 = visibleBox(c);
        const maxDim = Math.max(0.001, Math.max(kb2.max.x - kb2.min.x, kb2.max.y - kb2.min.y, kb2.max.z - kb2.min.z));
        const baseScale = Math.max(0.1, Number(cfg.chestScale) || 1);
        const scale = (0.85 / maxDim) * baseScale * chestScaleMult;
        holder.scale.setScalar(scale);
        holder.position.y = -kb2.min.y * scale;
        g.add(holder);

        return { group: g, openAnim };
      } catch {
        const fb = makeFallbackChest();
        if (rotY !== undefined) fb.rotation.y = rotY;
        const baseScale = Math.max(0.1, Number(chestConfigRef.current?.chestScale) || 1);
        fb.scale.setScalar(baseScale * chestScaleMult);
        g.add(fb);
        const lid = fb.children[1] as THREE.Mesh;
        return {
          group: g,
          openAnim: () => {
            if (lid) {
              lid.rotation.x = -Math.PI * 0.45;
              lid.position.z -= 0.1;
              lid.position.y += 0.06;
            }
          }
        };
      }
    };

    // Visual da CHAVE (modelo .glb ou png ativo em Moldes 3D > Chaves; senão chave 3D dourada)
    const makeKeyVisual = (): THREE.Group => {
      const g = new THREE.Group();
      if (keyTemplateRef.current) {
        try {
          const c = keyTemplateRef.current.clone(true);
          if (c.isMesh || c.isSprite) {
            c.scale.setScalar(0.55);
            g.add(c);
          } else {
            const kb = visibleBox(c);
            const maxDim = Math.max(0.001, Math.max(kb.max.x - kb.min.x, kb.max.y - kb.min.y, kb.max.z - kb.min.z));
            const fit = 0.55 / maxDim;
            c.scale.setScalar(fit);
            if (!kb.isEmpty()) {
              c.position.x -= ((kb.min.x + kb.max.x) / 2) * fit;
              c.position.y -= ((kb.min.y + kb.max.y) / 2) * fit;
              c.position.z -= ((kb.min.z + kb.max.z) / 2) * fit;
            }
            g.add(c);
          }
        } catch { /* fallback */ }
      }
      if (g.children.length === 0) {
        const goldMat = new THREE.MeshStandardMaterial({
          color: 0xffd700,
          metalness: 0.85,
          roughness: 0.2,
          emissive: 0xb8860b,
          emissiveIntensity: 0.45,
        });
        const bow = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 12, 24), goldMat);
        bow.position.y = 0.22;
        g.add(bow);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.36, 12), goldMat);
        stem.position.y = 0.02;
        g.add(stem);
        const bit1 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.03), goldMat);
        bit1.position.set(0.05, -0.09, 0);
        g.add(bit1);
        const bit2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.03), goldMat);
        bit2.position.set(0.04, -0.02, 0);
        g.add(bit2);
      }
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xffea75, transparent: true, opacity: 0.35, depthWrite: false });
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), glowMat);
      g.add(glow);
      return g;
    };

    // Rótulo 3D "Nv.X Nome" (sprite com texto) exibido acima da barra de HP.
    const makeLabelSprite = (text: string): THREE.Sprite => {
      const c = document.createElement('canvas');
      const font = 34; const pad = 10;
      const g0 = c.getContext('2d')!;
      g0.font = `bold ${font}px sans-serif`;
      c.width = Math.max(64, Math.ceil(g0.measureText(text).width) + pad * 2); c.height = font + pad * 2;
      const g = c.getContext('2d')!;
      g.font = `bold ${font}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(text, c.width / 2, c.height / 2);
      g.fillStyle = '#ffffff'; g.fillText(text, c.width / 2, c.height / 2);
      const tex = new THREE.CanvasTexture(c);
      (tex as any).colorSpace = (THREE as any).SRGBColorSpace;
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
      spr.renderOrder = 998;
      spr.scale.set(c.width * 0.006, c.height * 0.006, 1);
      return spr;
    };
// Cria um monstro numa célula. Se `monsterId` (catálogo preset_skins) for dado,
    // usa stats/visual do monstro cadastrado; senão cai no slime genérico.
    const addMonster = (gx: number, gz: number, visionOverride?: number, monsterId?: string, monsterOverride?: { name?: string; config?: any }) => {
      let monster: any = monsterOverride || null;
      if (!monster && monsterId) {
        monster = monsterCatalogRef.current.get(String(monsterId));
        if (!monster) {
          for (const m of monsterCatalogRef.current.values()) {
            if (String(m.id).toLowerCase() === String(monsterId).toLowerCase() || String(m.name).toLowerCase() === String(monsterId).toLowerCase()) {
              monster = m; break;
            }
          }
        }
      }
      if (!monster && cfgMonsterIds.length) {
        const pickId = cfgMonsterIds[Math.floor(Math.random() * cfgMonsterIds.length)];
        monster = monsterCatalogRef.current.get(String(pickId));
        if (!monster) {
          for (const m of monsterCatalogRef.current.values()) {
            if (String(m.id).toLowerCase() === String(pickId).toLowerCase() || String(m.name).toLowerCase() === String(pickId).toLowerCase()) {
              monster = m; break;
            }
          }
        }
      }
      const wg = (monster as any)?.config?.wildGenome as WildAnimalGenome | undefined;
      const st = monster?.config?.stats || {};
      const level = wg ? wg.level : (Number(st.level) || 1);
      // HP configurado no monstro; vazio → automático pelo nível.
      const hp = wg ? wg.hp : ((Number(st.hp) > 0) ? Math.round(Number(st.hp)) : Math.max(40, Math.round(40 + level * 35)));
      const defense = wg ? wg.defense : (Number(st.defense) || (5 + Math.floor(Math.random() * 16)));
      const evasion = wg ? wg.evasion : (Number(st.evasion) || Math.floor(Math.random() * 8));
      const root = new THREE.Group(); root.position.set(wx(gx), 0, wz(gz));
      const m = new THREE.Mesh(slimeGeo, new THREE.MeshStandardMaterial({ color: 0x7ee06f }));
      m.position.set(0, 0.4, 0); m.castShadow = true; root.add(m); scene.add(root);
      // Se o monstro tem modelo 3D, troca o visual do slime quando o GLB carregar.
      const modelUrl = monster?.config?.customModelUrl;
      if (modelUrl) {
        new GLTFLoader().load(modelUrl, (gltf: any) => {
          if (disposed) return;
          const model = gltf.scene as any;
          const box = new THREE.Box3().setFromObject(model);
          const h = Math.max(0.001, box.max.y - box.min.y);
          // Escala: usa o TAMANHO definido na edição de monstros (customZoom), padrão 1.
          const zoom = Math.max(0.6, Math.min(1.5, Number(monster?.config?.customZoom) || 1));
          const wildVisScale = Math.max(0.32, Math.min(1.35, Number((monster as any)?.config?.wildVisualScale) || 1));
          const scale = (1.25 / h) * zoom * wildVisScale;
          model.scale.setScalar(scale);
          model.position.y = 0;
          // Garante que materiais unlit (MeshBasicMaterial) nunca carreguem emissive órfão
          model.traverse((ch: any) => {
            if (ch.isMesh && ch.material) {
              const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
              mats.forEach((mat: any) => {
                if (mat.isMeshBasicMaterial && 'emissive' in mat) {
                  delete mat.emissive;
                  delete mat.emissiveIntensity;
                }
              });
            }
          });
          // Aplica a SKIN/textura do monstro ao GLB (mesma lógica do CustomModelViewer),
          // senão aparece só o "esqueleto" do modelo.
          const texUrl = monster?.config?.customSkinUrl || monster?.config?.modelTextureUrl;
          if (texUrl) {
            const tl = new THREE.TextureLoader();
            tl.crossOrigin = 'anonymous';
            tl.load(texUrl, (texture: any) => {
              if (disposed) return;
              texture.flipY = false;
              texture.magFilter = THREE.NearestFilter;
              texture.minFilter = THREE.NearestFilter;
              model.traverse((child: any) => {
                if (!child.isMesh || !child.material) return;
                const newMat = (child.material as THREE.Material).clone() as any;
                newMat.map = texture;
                newMat.transparent = false;
                newMat.alphaTest = 0.5;
                newMat.needsUpdate = true;
                child.material = newMat;
              });
            }, undefined, () => { /* mantém material original do GLB */ });
          }
          root.remove(m);
          root.add(model);
          // O modelo passa a ser o VISUAL que recebe o bote (lunge) na IA.
          slime.visual = model;
          const wildApp = (monster as any)?.config?.wildAppearance || (monster as any)?.config?.strayAppearance;
          if (wildApp) {
            if (wildApp?.coatColor) applyPetCoatColor(model, wildApp.coatColor);
            attachPetAccessories(model, wildApp);
          }
          // Assenta os PÉS no chão (cada GLB tem origem própria: pés/centro/etc.). O loop de
          // animação controla a posição Y do visual via visualRestY, então compensamos aqui.
          try {
            model.position.y = 0;
            model.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(model);
            slime.visualRestY = -bb.min.y;
            const modelTop = bb.max.y - bb.min.y;
            slime.barY = Math.max(1.15, (slime.visualRestY || 0) + modelTop + 0.35);
            slime.labelY = slime.barY + 0.22;
            slime.bubbleY = slime.barY + 1.1;
            slime.bar.position.set(slime.root.position.x, slime.barY, slime.root.position.z);
            relabelSlime(slime);
          } catch { /* mantém posições padrão */ }
          // ANIMAÇÕES do modelo (walk/attack/idle etc.): usa o mixer em vez do fallback (bote).
          if (gltf.animations && gltf.animations.length) {
            try {
              const mixer = new THREE.AnimationMixer(model);
              const find = (names: string[]) => (gltf.animations as any[]).find((a: any) => names.some((n: string) => String(a.name || '').toLowerCase().includes(n))) || null;
              slime.clips = {
                walk: find(['walk', 'run', 'move', 'loop', 'desloc']),
                attack: find(['attack', 'hit', 'strike', 'punch', 'bite', 'claw', 'swing', 'golpe']),
                idle: find(['idle', 'stand', 'breath', 'pose', 'wait', 'parado']),
                death: find(['death', 'die', 'dead', 'fall', 'defeat', 'morte', 'morrer']),
                dodge: find(['dodge', 'evade', 'esquiva', 'side', 'roll', 'jump', 'backstep', 'avoid', 'defend', 'parry']),
              };
              // GOLPE ESPECIAL configurado (guia Golpes): se houver animação nativa com esse nome,
              // usa como ATAQUE do monstro/boss.
              const spCfg: any = (monster as any)?.config?.attacks?.special;
              const spName = String(spCfg?.animation || '');
              if (spCfg && spCfg.enabled !== false && spName) {
                const sp = (gltf.animations as any[]).find((a: any) => String(a.name || '').toLowerCase().includes(spName.toLowerCase()));
                if (sp) slime.clips.attack = sp;
              }
              if (slime.clips.walk || slime.clips.attack || slime.clips.idle) {
                slime.mixer = mixer; slime.hasAnim = true; slime.anim = { current: '', t: 0 };
              }
            } catch { /* modelo sem animações */ }
          }
        }, undefined, () => { /* mantém slime */ });
      }
      const bar = new THREE.Group();
      const bg = new THREE.Mesh(barBgGeo, new THREE.MeshBasicMaterial({ color: 0x1a0505 }));
      // Monstro/hostil = VERMELHO; animal pacífico = VERDE.
      const isAnimal = !!(monster as any)?.isAnimal;
      const fg = new THREE.Mesh(barFgGeo, new THREE.MeshBasicMaterial({ color: isAnimal ? 0x44dd55 : 0xdd3333 }));
      fg.position.z = 0.01; bar.add(bg); bar.add(fg); bar.position.set(wx(gx), 1.15, wz(gz)); scene.add(bar);
      // Rótulo "Nv.X Nome" logo ACIMA da barra de HP (junto, não mais flutuando alto).
      const label = makeLabelSprite(`Nv.${level} ${monster?.name || (isAnimal ? 'Animal' : 'Monstro')}`);
      const labelY = 1.5;
      label.position.set(wx(gx), labelY, wz(gz)); scene.add(label);
      // Barra de DURAÇÃO de status negativo (acima do HP), igual à batalha.
      const stBar = new THREE.Group();
      const stBg = new THREE.Mesh(stBgGeo, new THREE.MeshBasicMaterial({ color: 0x1a0505 }));
      const stFg = new THREE.Mesh(stFgGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      stFg.position.z = 0.01; stBar.add(stBg); stBar.add(stFg);
      stBar.visible = false; scene.add(stBar);
      // Balão de fala 3D do monstro (sprite na cena, acima da cabeça — independe do zoom).
      const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
      bubble.visible = false; bubble.renderOrder = 999; scene.add(bubble);
      const bubbleY = modelUrl ? 2.3 : 1.95;
      const monsterQuotes = (monster as any)?.config?.quotes || (monster as any)?.quotes || null;
      const rawMonsterLines = (monster as any)?.config?.lines || (monster as any)?.lines;
      const monsterLines = Array.isArray(rawMonsterLines)
        ? rawMonsterLines
        : (typeof rawMonsterLines === 'string' && rawMonsterLines.trim())
          ? rawMonsterLines.split(';').map((str: string) => str.trim()).filter(Boolean)
          : [];
const slime: Slime = { x: gx, z: gz, root, mesh: m, tx: wx(gx), tz: wz(gz), t: 0, hp, maxHp: hp, vision: visionOverride ?? 8, defense, evasion, bar, fg, attackCd: 0, pathT: 0, pnx: NaN, pnz: NaN, lunge: 0, lungeHit: false, kb: 0, kbx: 0, kbz: 0, name: monster?.name, monsterId: monster?.id, isKeyHolder: false, gruntUrl: monster?.config?.gruntSound || (monster as any)?.soundUrl || '', attackSound: monster?.config?.attackSound || monster?.config?.gruntSound || (monster as any)?.soundUrl || '', damageSound: monster?.config?.damageSound || monster?.config?.gruntSound || (monster as any)?.soundUrl || '', hasGruntted: false, level, drops: monster?.config?.drops || [], statusBar: { g: stBar, fg: stFg }, bubble, bubbleUntil: 0, bubbleY, isAnimal: !!isAnimal, hostile: !isAnimal, hostileChance: Number((monster as any)?.config?.stats?.hostileChance) || 0, damageEffect: (monster as any)?.config?.stats?.damageEffect || 'none', damageEffectByLevel: (monster as any)?.config?.stats?.damageEffectByLevel || [], label, labelY, xp: 0, atkPower: wg ? wg.attack : (Number(st.attack) || (8 + level * 4)), rewardXp: Number(st.xp) || Math.round(40 * level), lines: monsterLines, quotes: monsterQuotes, nextVoice: 0, fleeTable: (monster as any)?.config?.stats?.fleeChanceTable || [], fleeMode: false, fleeTimer: 0, aggression: (monster as any)?.config?.stats?.aggression || (isAnimal ? 'peaceful' : 'aggressive'), aggressionByLevel: (monster as any)?.config?.stats?.aggressionByLevel || [], provoked: false, moveSpeed: wg ? wg.speed : (Number(st.speed) > 0 ? Math.max(0.1, Number(st.speed)) : 1), attackInterval: Number(st.attackSpeed) > 0 ? (1 / Number(st.attackSpeed)) : 1.8, faceOffset: (monster as any)?.config?.modelForward === '-z' ? Math.PI : (monster as any)?.config?.modelForward === 'x' ? -Math.PI / 2 : (monster as any)?.config?.modelForward === '-x' ? Math.PI / 2 : 0, barY: 1.15, critChance: wg ? wg.critChance : (Number(st.critChance) > 0 ? Math.min(50, Number(st.critChance)) : 5), attacks: (monster as any)?.config?.attacks || null, favoriteFoodIds: (monster as any)?.config?.stats?.favoriteFoodIds || [], giveUpDist: Number((monster as any)?.config?.stats?.followGiveUpDistance) || 2, defeatAnimation: (monster as any)?.config?.defeatAnimation || (monster as any)?.config?.stats?.defeatAnimation || 'auto', canSwim: (monster as any)?.config?.stats?.canSwim !== undefined ? !!(monster as any)?.config?.stats?.canSwim : ((monster as any)?.config?.canSwim !== undefined ? !!(monster as any)?.config?.canSwim : undefined), survivesUnderwater: (monster as any)?.config?.stats?.survivesUnderwater !== undefined ? !!(monster as any)?.config?.stats?.survivesUnderwater : ((monster as any)?.config?.survivesUnderwater !== undefined ? !!(monster as any)?.config?.survivesUnderwater : undefined), wildGenome: wg, hasMissingLeg: !!wg?.injuries?.some(i => i.kind === 'missing_leg') };
      slimes.push(slime);
      // ---- Tipos de MONSTRO/BOSS ----
      // .glb COM animação: caminha com a própria animação (mixer acima).
      // .glb SEM animação: é "empurrado" pelo mapa (só translada).
      // BLOCO (skin, sem .glb): avatar com PERNAS que ANDAM conforme a velocidade.
      if (!modelUrl) {
        const skinUrl = (monster as any)?.config?.customSkinUrl || (monster as any)?.url || (monster as any)?.config?.modelTextureUrl || '';
        if (skinUrl) {
          try {
            const po: any = new PlayerObject();
            po.skin.modelType = ((monster as any)?.config?.gender === 'female') ? 'slim' : 'default';
            const tl = new THREE.TextureLoader();
            tl.setCrossOrigin?.('anonymous');
            tl.load(skinUrl, (tex: any) => {
              if (disposed) return;
              tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
              try { po.skin.map = tex; } catch { /* noop */ }
            }, undefined, () => { /* mantém sem skin */ });
            po.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(po);
            const ph = Math.max(0.001, bb.max.y - bb.min.y);
            const sc = 1.4 / ph;
            po.scale.setScalar(sc);
            try { slime.root.remove(slime.mesh); } catch { /* noop */ }
            slime.root.add(po);
            slime.block = po;
            slime.visual = po;
            slime.visualRestY = -bb.min.y * sc;
            slime.barY = 1.75; slime.labelY = slime.barY + 0.2; slime.bubbleY = slime.barY + 1.1;
            slime.bar.position.set(slime.root.position.x, slime.barY, slime.root.position.z);
            relabelSlime(slime);
          } catch { /* mantém slime */ }
        }
      }
      return slime;
    };
    // Registra a derrota de um monstro do catálogo no Mapa Explorável → Bestiário/Conquistas.
    const recordMonsterKill = (s: { name?: string; monsterId?: string }) => {
      if ((s as any)?.isAnimal) return; // animais não entram no bestiário de monstros
      const studentId = userData?.uid;
      if (!studentId || !s?.name) return;
      Promise.resolve(supabase.from('monster_encounters').insert({
        student_id: studentId,
        monster_name: s.name,
        monster_id: s.monsterId || null,
        status: 'completed',
        source: 'map',
      })).catch((e: any) => console.warn('[MapPoC] não registrou encontro (tabela monster_encounters existe?):', e));
    };
    const pickRandomSeedLoot = (preferDropMaze = false): any | null => {
      const seeds: any[] = [];
      itemCatalogRef.current.forEach((it: any) => {
        if (it.gameEffect === 'pet_feed') {
          const d = it.storeData || {};
          const vType = d.plantVisualType || 'plant';
          const seedName = d.seedName || `Semente de ${it.title}`;
          seeds.push({
            id: it.id,
            title: seedName,
            imageUrl: generateSeedDesignUrl(it.title, vType, it.imageUrl),
            type: 'ranch',
            gameEffect: 'ranch_seed',
            rarity: d.seedSource === 'drop_maze' ? 'rare' : 'uncommon',
            isDropOnly: d.seedSource === 'drop_maze',
            storeData: {
              ...d,
              itemType: 'ranch',
              gameEffect: 'ranch_seed',
              seedTargetFoodId: it.id,
              plantVisualType: vType,
              itemTitle: seedName,
            },
          });
        } else if (it.gameEffect === 'ranch_seed') {
          const d = it.storeData || {};
          seeds.push({
            id: it.id,
            title: it.title,
            imageUrl: it.imageUrl || generateSeedDesignUrl(it.title, d.plantVisualType || 'plant'),
            type: 'ranch',
            gameEffect: 'ranch_seed',
            rarity: it.rarity || 'rare',
            isDropOnly: d.seedSource === 'drop_maze' || d.seedSource === 'drop_only',
            storeData: { ...d, itemType: 'ranch', gameEffect: 'ranch_seed' },
          });
        }
      });
      if (seeds.length === 0) return null;
      const exclusive = seeds.filter(x => x.isDropOnly);
      const pool = (preferDropMaze && exclusive.length > 0) ? exclusive : seeds;
      return pool[Math.floor(Math.random() * pool.length)];
    };

    // ROLLA os DROPS configurados do monstro quando ele morre no mapa.
    const rollMonsterDrops = (s: Slime) => {
      const drops = s.drops || [];
      // O NÍVEL do monstro aumenta a chance de cada drop (até o teto de 100%).
      const lvl = Math.max(1, Number(s.level) || 1);
      const levelMult = 1 + (lvl - 1) * 0.12;
      for (const d of drops) {
        const base = Math.min(100, Math.max(0, Number(d.dropChance) || 0)) / 100;
        const chance = Math.min(1, base * levelMult);
        if (Math.random() >= chance) continue;
        const item = itemCatalogRef.current.get(String(d.itemId));
        if (!item) continue;
        // Cai onde o monstro/animal morreu (posição atual em células). Qtde min..max.
        const gx = Math.round(s.root.position.x + (COLS - 1) / 2);
        const gz = Math.round(s.root.position.z + (ROWS - 1) / 2);
        const min = Math.max(1, Number((d as any).min) || 1);
        const max = Math.max(min, Number((d as any).max) || min);
        const qty = min + Math.floor(Math.random() * (max - min + 1));
        for (let i = 0; i < qty; i++) spawnLootPickup(gx, gz, 'item', item);
      }
      // Chance bônus de dropar uma Semente para a horta do Rancho (monstros não-animais)
      if (!s.isAnimal && Math.random() < Math.min(0.42, 0.16 + (lvl - 1) * 0.03)) {
        const seedDrop = pickRandomSeedLoot(Math.random() < 0.65);
        if (seedDrop) {
          const gx = Math.round(s.root.position.x + (COLS - 1) / 2);
          const gz = Math.round(s.root.position.z + (ROWS - 1) / 2);
          spawnLootPickup(gx, gz, 'item', seedDrop, 0x22c55e, true);
        }
      }
    };
    // @ts-ignore
    const setObjectOpacity = (obj: THREE.Object3D, opacity: number) => {
      obj.traverse((child: any) => {
        if (child.isMesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m: any) => {
            m.transparent = true;
            m.alphaTest = 0; // Desativa corte brusco de pixel para fade suave
            m.depthWrite = opacity > 0.8;
            m.opacity = Math.max(0, Math.min(1, opacity));
            m.needsUpdate = true;
          });
        }
      });
    };
    void setObjectOpacity;
    // @ts-ignore
    const triggerMonsterDefeat = (s: Slime, forcedAnimType?: string) => {
      void triggerMonsterDefeat;
      if (s.dying || s.dead) return;
      s.hp = 0;
      if (s.bar) s.bar.visible = false;
      if (s.statusBar && s.statusBar.g) s.statusBar.g.visible = false;
      if (s.label) s.label.visible = false;
      if (s.bubble) { s.bubble.visible = false; s.bubbleUntil = 0; }
      s.lines = []; // Cessa balões de fala/pensamento imediatamente ao morrer
      if (s.tameBalloon) s.tameBalloon.visible = false;
      recordMonsterKill(s);
      rollMonsterDrops(s);
      if ((s as any).isKeyHolder) spawnBossKey(s);
      if ((s as any).isChestKeyHolder) spawnChestKey(s);
      // Som de hurt mais lento na derrota (~0.72x taxa de reprodução)
      playMonsterHurtSound(s, 0.72);
      speakMonster(s, 'defeat');

      const nameLower = (s.name || '').toLowerCase();
      const isPureSlime = (!s.visual && !s.block) || nameLower.includes('slime') || nameLower.includes('geléia') || nameLower.includes('geleia');

      let animType = forcedAnimType || s.defeatAnimation || 'auto';
      let duration = 2400;

      if (animType === 'clip') {
        if (s.clips?.death && s.mixer) {
          duration = 2400;
          try {
            s.mixer.stopAllAction();
            const act = s.mixer.clipAction(s.clips.death);
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
            act.play();
          } catch { animType = 'fall-side'; }
        } else {
          animType = isPureSlime ? 'splat' : 'fall-side';
        }
      } else if (animType === 'auto' || !animType) {
        // Modo inteligente (auto):
        // 1. Efeito de status ativo no monstro ou arma que deferiu o golpe
        const stType = s.status?.type;
        const eff = stType || (weaponEffect as string);
        if (eff === 'burn' || eff === 'impact' || eff === 'electric') {
          animType = 'death-explode';
          duration = 2000;
        } else if (eff === 'poison') {
          animType = 'evaporate';
          duration = 2200;
        } else if (eff === 'bleed') {
          animType = 'death-slice';
          duration = 2200;
        } else if (s.clips?.death && s.mixer) {
          animType = 'clip';
          duration = 2400;
          try {
            s.mixer.stopAllAction();
            const act = s.mixer.clipAction(s.clips.death);
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = true;
            act.play();
          } catch { animType = 'fall-side'; }
        } else if (nameLower.includes('aranha') || nameLower.includes('spider')) {
          animType = 'spider-flip';
          duration = 2800;
        } else if (isPureSlime) {
          animType = 'splat';
          duration = 2400;
        } else if (s.isAnimal) {
          animType = 'fall-side';
          duration = 2000;
        } else {
          const r = Math.random();
          if (r < 0.45) animType = 'fall-side';
          else if (r < 0.7) animType = 'fall-forward';
          else if (r < 0.88) animType = 'evaporate';
          else animType = 'death-slice';
          duration = 2200;
        }
      } else {
        duration = animType === 'splat' ? 2400 : animType === 'death-explode' ? 1800 : animType === 'spider-flip' ? 2800 : 2200;
      }

      // Para animações físicas/procedurais, interrompe o mixer de andar/atacar
      if (animType !== 'clip' && s.mixer) {
        try { s.mixer.stopAllAction(); } catch { /* noop */ }
      }

      // Efeitos de som temáticos e estilhaços
      const gx = Math.round(s.root.position.x + (COLS - 1) / 2);
      const gz = Math.round(s.root.position.z + (ROWS - 1) / 2);
      if (animType === 'splat') {
        spawnShatter(gx, gz, 0x7ee06f, 12);
        playFx(battleSoundsRef.current.fatalFall || battleSoundsRef.current.punch, 0.85);
      } else if (animType === 'evaporate' || animType === 'death-evaporate') {
        spawnShatter(gx, gz, 0xa78bfa, 14);
        playFx(battleSoundsRef.current.fatalEvaporate || battleSoundsRef.current.punch, 0.85);
      } else if (animType === 'death-explode') {
        spawnShatter(gx, gz, 0xff7700, 16);
        playFx(battleSoundsRef.current.fatalExplode || battleSoundsRef.current.punch, 0.9);
      } else if (animType === 'death-slice') {
        spawnShatter(gx, gz, 0xef4444, 12);
        playFx(battleSoundsRef.current.fatalSlice || battleSoundsRef.current.punch, 0.85);
      } else if (animType === 'spider-flip') {
        spawnShatter(gx, gz, 0x475569, 14);
        playFx(battleSoundsRef.current.fatalFall || battleSoundsRef.current.punch, 0.85);
      } else {
        playFx(battleSoundsRef.current.fatalFall || battleSoundsRef.current.punch, 0.85);
      }

      s.dying = {
        type: animType,
        start: performance.now(),
        duration,
        origScale: { x: s.root.scale.x, y: s.root.scale.y, z: s.root.scale.z },
        origY: s.root.position.y,
        origRotZ: s.root.rotation.z,
        origRotX: s.root.rotation.x,
      };
    };
    // ---- XP/NÍVEL das criaturas: animal sobe com METADE da curva do monstro ----
    const xpToNext = (level: number, isAnimal: boolean) => Math.round((isAnimal ? 300 : 600) * Math.max(1, level));
    const relabelSlime = (s: Slime) => {
      try { if (s.label) scene.remove(s.label); } catch { /* noop */ }
      const lbl = makeLabelSprite(`Nv.${s.level || 1} ${s.name || (s.isAnimal ? 'Animal' : 'Monstro')}`);
      lbl.position.set(s.root.position.x, s.labelY || 1.5, s.root.position.z); scene.add(lbl);
      s.label = lbl;
    };
    const gainXp = (killer: Slime, victim: Slime, mult = 1) => {
      if (!killer || killer.hp <= 0) return;
      const reward = Math.round((Number((victim as any).rewardXp) || Math.round(40 * (victim.level || 1))) * mult);
      killer.xp = (killer.xp || 0) + reward;
      const isA = !!killer.isAnimal;
      let lvl = killer.level || 1;
      while (killer.xp >= xpToNext(lvl, isA) && lvl < 99) {
        killer.xp -= xpToNext(lvl, isA); lvl++;
        killer.maxHp = Math.round(killer.maxHp * 1.08); killer.hp = killer.maxHp;
        killer.atkPower = Math.round((killer.atkPower || 10) * 1.08);
        killer.defense = Math.round((killer.defense || 0) * 1.05 + 1);
        killer.rewardXp = Math.round((killer.rewardXp || 40) * 1.1);
      }
      if (lvl !== (killer.level || 1)) {
        killer.level = lvl; relabelSlime(killer);
        callbacks.current.setMsg(`⬆️ ${killer.name || 'Criatura'} subiu para o nível ${lvl}!`);
      }
    };
    // Efeito de dano EFETIVO da criatura: base + faixas por NÍVEL (animal que já inflige naturalmente).
    const resolveDamageEffect = (s: Slime) => {
      let eff = s.damageEffect || 'none';
      for (const e of (s.damageEffectByLevel || [])) if ((s.level || 1) >= (Number(e.level) || 1)) eff = String(e.effect || eff);
      return eff;
    };
    // Aplica o golpe da criatura no ALVO (jogador ou outra criatura).
    const resolveCreatureHit = (s: Slime, tgt: { x: number; z: number; s?: Slime; player?: boolean; dist: number } | null) => {
      // CHEFE: inicia a batalha quando o ALVO é o JOGADOR; se for criatura/animal, causa dano real!
      if (s.isBoss) {
        if (tgt && !tgt.s) {
          // Primeiro contato com jogador → rugido/luta. Nos seguintes → abre pergunta
          if (!bossFightRef.current) { if (!s.grunting) { s.grunting = true; bossGruntThenBattle(s.gruntUrl || ''); } }
          else openBossQuestion('boss');
        } else if (tgt && tgt.s) {
          // Chefe atacou outra criatura / animal!
          damageSlime(tgt.s, s);
        }
      } else if (tgt && tgt.s) {
        // Acertou OUTRA criatura (combate monstro ↔ animal).
        damageSlime(tgt.s, s);
      } else {
        // Salto: se o jogador saltou no ar, o golpe da criatura passa por baixo!
        if (jumpY > 0.35) return;
        // Água profunda: monstros não podem atacar o jogador se o jogador estiver submerso na água profunda,
        // a não ser que o monstro também esteja no mesmo nível submerso!
        const playerWDepth = waterDepthAt(playerPos.x, playerPos.z);
        const isPlayerSubmerged = submergedNow || (playerWDepth >= 2 && waterSinkY < -0.8);
        const smgx = Math.round(s.root.position.x + (COLS - 1) / 2);
        const smgz = Math.round(s.root.position.z + (ROWS - 1) / 2);
        const monWDepth = waterDepthAt(smgx, smgz);
        const yDiff = Math.abs(s.root.position.y - (waterSinkY + jumpY));
        if (isPlayerSubmerged && (monWDepth < 2 || yDiff > 1.2)) return;

        const who = s.isAnimal ? 'O animal' : 'O monstro';
        // Efeito do golpe MELEE configurado (guia Golpes) tem prioridade; senão o do cadastro.
        const melee = s.attacks?.melee;
        let meleeEf: string | null = null;
        if (melee && melee.enabled !== false && melee.effectEnabled !== false) {
          const lvl = Number(s.level) || 1;
          if (!(melee.minLevel && lvl < Number(melee.minLevel)) && !(melee.effectMinLevel && lvl < Number(melee.effectMinLevel))) {
            const e = String(melee.effect || 'none'); if (e !== 'none') meleeEf = e;
          }
        }
        const eff = meleeEf || (resolveDamageEffect(s) !== 'none' ? resolveDamageEffect(s) : null);
        const buffed = !!(s.buffUntil && performance.now() < s.buffUntil);
        // Golpe básico SEMPRE tira exatamente 1 coração.
        const baseDmg = 1;
        lastPlayerAttacker = s;
        // GOLPE CRÍTICO da criatura (tira 2 corações e exibe o aviso com som/pop).
        // Se a criatura estiver em fúria (buffed), a chance de crítico dobra.
        const critChance = buffed ? Math.min(50, (s.critChance || 5) * 2) : (s.critChance || 5);
        const cCrit = Math.random() * 100 < critChance;
        if (cCrit) {
          triggerCritFx('in', `💥 CRÍTICO! ${who} te acertou em cheio!`);
          spawnPop(new THREE.Vector3(wx(playerPos.x), 1.5, wz(playerPos.z)), `CRÍTICO -2 ❤️`, true);
          hurtPlayer(2, `💥 CRÍTICO! ${who} te acertou em cheio! -2 ❤️`);
          return;
        }
        if (eff && Math.random() < 0.4) {
          if (eff === 'bleed' || eff === 'poison') {
            playerBleedUntil = performance.now() + 4000;
            playerBleedTick = 1.0;
          }
          hurtPlayer(baseDmg, `☠️ ${who} te atacou com ${eff}! -${baseDmg} ❤️`);
        } else {
          hurtPlayer(baseDmg, `👾 ${who} te atacou! -${baseDmg} ❤️`);
        }
      }
    };
    // Dano de uma criatura em OUTRA criatura (combate monstro ↔ animal).
    const damageSlime = (victim: Slime, attacker: Slime) => {
      if (!victim || victim.hp <= 0) return;
      const raw = attacker.isBoss
        ? Math.max(65, (attacker.atkPower || 40) * 2)
        : (attacker.atkPower || (10 + (attacker.level || 1) * 5));
      const real = Math.max(1, Math.round(raw - (victim.defense || 0) * 0.3));
      victim.hp -= real;
      // Quem foi atacado fica PROVOCADO (reage conforme a agressividade) e, se animal, HOSTIL (revida).
      victim.provoked = true;
      // Animal atacado por um monstro REVIDA (fica hostil → barra vermelha).
      if (victim.isAnimal && !victim.hostile) {
        victim.hostile = true;
        try { (victim.fg.material as THREE.MeshBasicMaterial).color.set(0xdd3333); } catch { /* noop */ }
      }
      flashMonster(victim);
      if (!cellFogged(victim)) {
        playMonsterHurtSound(victim);
        speakMonster(victim, 'hurt');
      }
      // STAGGER & HURT & RECÚO (jogada para trás, atordoada momentaneamente)
      victim.stagger = 0.55;
      victim.hurtTimer = 0.35;
      victim.attackCd = Math.max(victim.attackCd || 0, 0.85);
      victim.lunge = 0;
      victim.lungeHit = true;
      {
        const kdx = victim.root.position.x - attacker.root.position.x;
        const kdz = victim.root.position.z - attacker.root.position.z;
        const kd = Math.hypot(kdx, kdz) || 1;
        victim.kb = 0.45;
        victim.kbx = kdx / kd;
        victim.kbz = kdz / kd;
      }
      if (resolveDamageEffect(attacker) !== 'none' && Math.random() < 0.4) applyStatus(victim, resolveDamageEffect(attacker) as any);
      spawnPop(new THREE.Vector3(victim.root.position.x, victim.root.position.y + 1.5, victim.root.position.z), `-${real}`, false);
      // Trauma selvagem (RimWorld): se animal sobreviver a ferimento grave, pode ganhar cicatriz ou perder parte do corpo (debilitado ou superação!)
      if (victim.isAnimal && victim.hp > 0 && victim.hp < victim.maxHp * 0.45 && victim.wildGenome) {
        const curInj = victim.wildGenome.injuries || [];
        const newInj = maybeInflictScenarioInjury(victim.name, curInj.length, `Ferido por ${attacker.name || 'um monstro'} no cenário`);
        if (newInj) {
          curInj.push(newInj);
          victim.wildGenome.injuries = curInj;
          victim.wildGenome.appearance = { ...(victim.wildGenome.appearance || {}), injuries: [...curInj] };
          if (newInj.kind === 'missing_leg') victim.hasMissingLeg = true;
          if (newInj.outcome === 'hardened') {
            victim.level = (victim.level || 1) + (newInj.levelBonus || 1);
            victim.atkPower = Math.max(4, Math.round((victim.atkPower || 10) * (1 + (newInj.statDelta?.attackPct || 0))));
            victim.defense = Math.max(0, Math.round((victim.defense || 5) * (1 + (newInj.statDelta?.defensePct || 0))));
            victim.wildGenome.isHardened = true;
            relabelSlime(victim);
            callbacks.current.setMsg(`💪 ${victim.name || 'Animal'} sofreu "${newInj.label}", mas se superou (+${newInj.levelBonus || 1} Nv)!`);
          } else {
            victim.moveSpeed = Math.max(0.45, (victim.moveSpeed || 1) * (1 + (newInj.statDelta?.speedPct || 0)));
            victim.evasion = Math.max(0, (victim.evasion || 0) + (newInj.statDelta?.evasionDelta || 0));
            victim.wildGenome.isDebilitated = true;
            callbacks.current.setMsg(`🩹 ${victim.name || 'Animal'} sofreu "${newInj.label}" e ficou debilitado — precisa ser resgatado!`);
          }
          if (victim.visual) {
            attachPetAccessories(victim.visual, victim.wildGenome.appearance);
          }
        }
      }
      if (victim.hp <= 0) {
        const whoAttacker = attacker.isBoss ? 'O chefe' : (attacker.isAnimal ? 'O animal' : 'O monstro');
        const whoVictim = victim.isAnimal ? 'um animal' : 'um monstro';
        callbacks.current.setMsg(`💥 ${whoAttacker} abateu ${whoVictim}!`);
        triggerMonsterDefeat(victim);
        // Criatura x criatura: XP = cálculo existente (derrotar jogador) ÷ 3.
        gainXp(attacker, victim, 1 / 3);
      }
    };
    // Aplica o TINT do status no visual (modelo GLB ou slime), como na batalha.
    const applyMonsterTint = (s: Slime, type: string | null) => {
      s.tintedType = type || undefined;
      const color = type ? new THREE.Color(STATUS_COLORS[type] || '#ffffff') : null;
      const applyToMat = (mat: any) => {
        if (!mat) return;
        // CRÍTICO: Three.js falha fatalmente com "TypeError: Cannot read properties of undefined (reading 'value')"
        // em refreshUniformsCommon se mat.emissive for injetado em MeshBasicMaterial (unlit GLB, ex: aranha).
        // Apenas materiais com suporte real a emissive (Standard, Physical, Phong, Lambert, Toon) podem ter mat.emissive!
        const canEmissive = !mat.isMeshBasicMaterial && 'emissive' in mat && (
          mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial || mat.isMeshToonMaterial
        );

        if (color) {
          if (canEmissive) {
            if (!mat.userData._origEmissive) mat.userData._origEmissive = mat.emissive.clone();
            mat.emissive.copy(color);
            mat.emissiveIntensity = 0.45;
          } else if (mat.color) {
            // Em MeshBasicMaterial (unlit), aplica o tint misturando diretamente na cor difusa
            if (!mat.userData._origColor) mat.userData._origColor = mat.color.clone();
            mat.color.copy(mat.userData._origColor).lerp(color, 0.45);
          }
        } else {
          if (canEmissive && mat.userData._origEmissive) {
            mat.emissive.copy(mat.userData._origEmissive);
            mat.emissiveIntensity = 0;
          } else if (mat.userData._origColor && mat.color) {
            mat.color.copy(mat.userData._origColor);
          }
        }
        // Se porventura 'emissive' foi acidentalmente criado em MeshBasicMaterial, remove-o imediatamente!
        if (mat.isMeshBasicMaterial && 'emissive' in mat) {
          delete mat.emissive;
          delete mat.emissiveIntensity;
        }
        mat.needsUpdate = true;
      };

      if (s.visual) {
        s.visual.traverse((ch: any) => {
          if (!ch.isMesh || !ch.material) return;
          const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
          mats.forEach(applyToMat);
        });
      } else if (s.mesh?.material) {
        const mats = Array.isArray(s.mesh.material) ? s.mesh.material : [s.mesh.material];
        mats.forEach(applyToMat);
      }
    };
    // Aplica um STATUS negativo (com duração) num monstro do cenário.
    const applyStatus = (s: Slime, type: 'poison' | 'bleed' | 'burn' | 'electric' | 'freeze') => {
      const dur = type === 'freeze' ? 2000 : STATUS_DUR_MS;
      s.status = { type, until: performance.now() + dur, total: dur };
      applyMonsterTint(s, type);
      if (s.statusBar) s.statusBar.g.visible = true;
    };

    // Moedas: se o cenário define coinCells (Gerar mapa), usa EXATAMENTE essas células/valores.
    const cfgCoinCellsMap: Record<string, string> = (sc0.coinCells && typeof sc0.coinCells === 'object') ? sc0.coinCells : {};
    const cfgCoinKeys = Object.keys(cfgCoinCellsMap);
    const cfgCoinMin = Math.max(1, Math.round(Number(sc0.coinValueMin) || 1));
    const cfgCoinMax = Math.max(cfgCoinMin, Math.round(Number(sc0.coinValueMax) || 10));
    const cfgNoCoins = Number(sc0.genCoins) === -1;
    for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
      if (grid.wall[z][x]) continue;
      if (x === grid.start.x && z === grid.start.z) continue;
      if (x === grid.end.x && z === grid.end.z) continue;
      const ckey = `${x},${z}`;
      if (cfgCoinKeys.length) {
        if (!(ckey in cfgCoinCellsMap)) continue;
        const val = Math.max(1, Math.round(Number(cfgCoinCellsMap[ckey]) || cfgCoinMin));
        const m = makeCoinVisual(); m.position.set(wx(x), 0.5, wz(z)); scene.add(m); coinsList.push({ x, z, mesh: m, value: val });
        continue;
      }
      if (cfgNoCoins) continue;
      const r = Math.random();
      // Escala com a ELABORAÇÃO: mais moedas/perigos conforme o cenário é mais elaborado.
      const coinChance = 0.06 + cfgElaboration * 0.08;
      const hazardChance = theme.hazardOn ? (0.05 + cfgElaboration * 0.10) : 0;
      if (r < coinChance) { const m = makeCoinVisual(); m.position.set(wx(x), 0.5, wz(z)); scene.add(m); coinsList.push({ x, z, mesh: m, value: cfgCoinMin + Math.floor(Math.random() * (cfgCoinMax - cfgCoinMin + 1)) }); }
      else if (theme.hazardOn && r < coinChance + hazardChance) { const m = new THREE.Mesh(hzGeo, hzMat); m.position.set(wx(x), 0.2, wz(z)); scene.add(m); const hhp = 30 + Math.floor(Math.random() * 40); hazards.push({ x, z, mesh: m, hp: hhp, maxHp: hhp, def: HAZARD_DEF }); }
    }

    // ---- MONSTROS do catálogo: células pintadas OU regiões OU lista padrão OU slime genérico ----
    const safeFromStart = (x: number, z: number) => (x - grid.start.x) ** 2 + (z - grid.start.z) ** 2 >= 81;
    const monsterCellKeys = Object.keys(cfgMonsterCells);
    if (monsterCellKeys.length > 0) {
      // Células PINTADAS no editor: cada célula tem o monstro exato escolhido.
      for (const ck of monsterCellKeys) {
        const [x, z] = ck.split(',').map(Number);
        const mid = cfgMonsterCells[ck];
        if (!mid) continue;
        if (x < 0 || x >= COLS || z < 0 || z >= ROWS || grid.wall[z][x]) continue;
        if (x === grid.start.x && z === grid.start.z) continue;
        if (x === grid.end.x && z === grid.end.z) continue;
        addMonster(x, z, undefined, mid);
      }
    } else if (cfgMonsterRegions.length > 0) {
      // Regiões retangulares: cada uma só spawna os monstros escolhidos (por densidade).
      for (const rg of cfgMonsterRegions) {
        const x1 = Math.max(1, Math.min(rg.x1, rg.x2)), x2 = Math.min(COLS - 2, Math.max(rg.x1, rg.x2));
        const z1 = Math.max(1, Math.min(rg.z1, rg.z2)), z2 = Math.min(ROWS - 2, Math.max(rg.z1, rg.z2));
        for (let z = z1; z <= z2; z++) for (let x = x1; x <= x2; x++) {
          if (grid.wall[z][x]) continue;
          if (x === grid.start.x && z === grid.start.z) continue;
          if (x === grid.end.x && z === grid.end.z) continue;
          if (Math.random() > Math.min(1, Math.max(0, Number(rg.density) || 0.2))) continue;
          const ids = Array.isArray(rg.monsters) && rg.monsters.length ? rg.monsters : cfgMonsterIds;
          const mid = ids.length ? ids[Math.floor(Math.random() * ids.length)] : '';
          addMonster(x, z, undefined, mid);
        }
      }
    } else {
      // Sem células pintadas/regiões: coloca uma QUANTIDADE EXATA de monstros (genMonsterCount).
      const eligible: [number, number][] = [];
      for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
        if (grid.wall[z][x]) continue;
        if (x === grid.start.x && z === grid.start.z) continue;
        if (x === grid.end.x && z === grid.end.z) continue;
        if (!safeFromStart(x, z)) continue;
        eligible.push([x, z]);
      }
      for (let i = eligible.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = eligible[i]; eligible[i] = eligible[j]; eligible[j] = t; }
      const autoN = Math.max(6, Math.min(18, Math.round(eligible.length * (0.018 + cfgElaboration * 0.02))));
      const n = cfgGenMonsterCount > 0 ? cfgGenMonsterCount : autoN;
      const monsterPool = cfgMonsterIds.length > 0 
        ? cfgMonsterIds 
        : Array.from(monsterCatalogRef.current.keys());
      for (const [x, z] of eligible.slice(0, n)) {
        const mid = monsterPool.length ? monsterPool[Math.floor(Math.random() * monsterPool.length)] : '';
        addMonster(x, z, undefined, mid);
      }
    }



    // ---- Rochas: -1 = nenhuma; >0 = quantidade exata; 0 = auto (corredores) ----
    if (cfgGenRocks !== -1) {
      if (cfgGenRocks > 0) {
        const rockSpots: [number, number][] = [];
        for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
          if (grid.wall[z][x]) continue;
          if ((x - grid.start.x) ** 2 + (z - grid.start.z) ** 2 < 100) continue;
          if (x === grid.end.x && z === grid.end.z) continue;
          if (grid.doorCells.some(dd => dd.x === x && dd.z === z)) continue;
          rockSpots.push([x, z]);
        }
        for (let i = rockSpots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = rockSpots[i]; rockSpots[i] = rockSpots[j]; rockSpots[j] = t; }
        for (const [x, z] of rockSpots.slice(0, cfgGenRocks)) rocks.push(mkRockSized(x, z));
      } else {
        for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
          if (grid.wall[z][x]) continue;
          if ((x - grid.start.x) ** 2 + (z - grid.start.z) ** 2 < 100) continue;
          if (x === grid.end.x && z === grid.end.z) continue;
          if (grid.doorCells.some(dd => dd.x === x && dd.z === z)) continue;
          const l = wallAt(x - 1, z), rr = wallAt(x + 1, z), u = wallAt(x, z - 1), d = wallAt(x, z + 1);
          const corridor = (l && rr && !u && !d) || (u && d && !l && !rr);
          if (!corridor || Math.random() > (0.35 + cfgElaboration * 0.45)) continue;
          rocks.push(mkRockSized(x, z));
        }
      }
    }

    // ---- Baús: se o cenário tem chestCells (Gerar mapa ou pintura), usa EXATAMENTE essas células ----
    const cfgChestCellsMap: Record<string, string> = (sc0.chestCells && typeof sc0.chestCells === 'object') ? sc0.chestCells : {};
    const chestCellKeys = Object.keys(cfgChestCellsMap);
    if (chestCellKeys.length) {
      for (const key of chestCellKeys) {
        const [xs, zs] = key.split(',').map(Number);
        if (!Number.isFinite(xs) || !Number.isFinite(zs)) continue;
        if (wallAt(xs, zs)) continue;
        if (xs === grid.start.x && zs === grid.start.z) continue;
        if (xs === grid.end.x && zs === grid.end.z) continue;
        const rawVal = cfgChestCellsMap[key];
        let rotDeg: number | null = null;
        let slotIdx: number | undefined = undefined;
        let isLocked = false;
        if (typeof rawVal === 'string') {
          const parts = rawVal.split('|');
          const rStr = parts[0];
          const sStr = parts[1];
          const lockStr = parts[2];
          if (rStr && rStr !== 'auto' && rStr !== '1') {
            const n = Number(rStr);
            if (!isNaN(n)) rotDeg = n;
          }
          if (sStr && sStr !== 'default') {
            const sn = Number(sStr);
            if (!isNaN(sn)) slotIdx = sn;
          }
          if (lockStr === 'locked') isLocked = true;
        } else if (typeof rawVal === 'object' && rawVal !== null) {
          if ((rawVal as any).rot !== undefined && (rawVal as any).rot !== 'auto') rotDeg = Number((rawVal as any).rot);
          if ((rawVal as any).slot !== undefined) slotIdx = Number((rawVal as any).slot);
          if ((rawVal as any).locked) isLocked = true;
        }
        const cfgs: any[] = Array.isArray(sc.chestConfigs) ? sc.chestConfigs : [];
        const perSlotCfg = (slotIdx !== undefined && cfgs[slotIdx]) ? cfgs[slotIdx] : null;
        if (perSlotCfg?.requiresKey || (slotIdx === undefined && cfgChestConfig?.requiresKey)) {
          isLocked = true;
        }
        let rotY = 0;
        if (rotDeg !== null && !isNaN(rotDeg)) {
          rotY = (rotDeg * Math.PI) / 180;
        } else {
          // Auto: vira para o espaço livre ao redor (abertura para a frente, costas para a parede)
          const freeNb = ([[0, 1], [0, -1], [1, 0], [-1, 0]] as const).find(([dx, dz]) => !wallAt(xs + dx, zs + dz));
          if (freeNb) rotY = Math.atan2(freeNb[0], freeNb[1]) + Math.PI;
        }
        const scenarioScale = Number(sc.chestConfig?.chestScale) || 1;
        const perChestScale = Number(perSlotCfg?.scale) || 1;
        const chestScaleMult = scenarioScale * perChestScale;
        const finalScale = (Math.max(0.1, Number(chestConfigRef.current?.chestScale) || 1)) * chestScaleMult;
        const { group: m, openAnim } = makeChestVisual(rotY, chestScaleMult);
        let lockVisual: THREE.Sprite | undefined;
        if (isLocked) {
          lockVisual = makeLockSprite();
          lockVisual.position.set(0, 0.85, 0);
          m.add(lockVisual);
        }
        m.position.set(wx(xs), 0, wz(zs));
        m.castShadow = true;
        scene.add(m);
        chests.push({
          x: xs,
          z: zs,
          mesh: m,
          idx: slotIdx !== undefined ? slotIdx : chests.length,
          isLocked,
          requiresKey: isLocked,
          keyId: `chest_key_${chests.length}`,
          opened: false,
          openAnim,
          lockVisual,
          scale: finalScale
        });
      }
    } else {
      // ---- Baús RAROS e ESTRATÉGICOS (em becos TRANCADOS por uma rocha na entrada) ----
      const chestCandidates: { x: number; z: number; entrance: { x: number; z: number } }[] = [];
      for (let z = 0; z < ROWS; z++) for (let x = 0; x < COLS; x++) {
        if (wallAt(x, z)) continue;
        if (x === grid.start.x && z === grid.start.z) continue;
        if (x === grid.end.x && z === grid.end.z) continue;
        if (rocks.some(rk => rk.x === x && rk.z === z)) continue;
        if (grid.doorCells.some(dd => dd.x === x && dd.z === z)) continue;
        if (freeNeighbors(x, z) !== 1) continue; // só BECOS (pouco acesso)
        const nb = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).find(([dx, dz]) => !wallAt(x + dx, z + dz));
        if (!nb) continue;
        const ex = x + nb[0], ez = z + nb[1];
        if (grid.doorCells.some(dd => dd.x === ex && dd.z === ez)) continue;
        if (x === grid.start.x || x === grid.end.x) continue;
        chestCandidates.push({ x, z, entrance: { x: ex, z: ez } });
      }
      const chestCap = cfgGenChests > 0 ? Math.round(cfgGenChests) : Math.max(1, Math.round(1 + cfgElaboration * 3));
      chestCandidates.sort(() => Math.random() - 0.5);
      for (const cc of chestCandidates.slice(0, chestCap)) {
        if (!rocks.some(rk => rk.x === cc.entrance.x && rk.z === cc.entrance.z)) {
          rocks.push(mkRockSized(cc.entrance.x, cc.entrance.z));
        }
        // Face virada para a ENTRADA do beco (abertura para a frente, costas para a parede do fundo):
        const rotY = Math.atan2(cc.entrance.x - cc.x, cc.entrance.z - cc.z) + Math.PI;
        const cfgs: any[] = Array.isArray(sc.chestConfigs) ? sc.chestConfigs : [];
        const cIdx = chests.length;
        const perSlotCfg = cfgs[cIdx];
        const isLocked = !!(perSlotCfg?.requiresKey ?? cfgChestConfig?.requiresKey);
        const scenarioScale = Number(sc.chestConfig?.chestScale) || 1;
        const perChestScale = Number(perSlotCfg?.scale) || 1;
        const chestScaleMult = scenarioScale * perChestScale;
        const finalScale = (Math.max(0.1, Number(chestConfigRef.current?.chestScale) || 1)) * chestScaleMult;
        const { group: m, openAnim } = makeChestVisual(rotY, chestScaleMult);
        let lockVisual: THREE.Sprite | undefined;
        if (isLocked) {
          lockVisual = makeLockSprite();
          lockVisual.position.set(0, 0.85, 0);
          m.add(lockVisual);
        }
        m.position.set(wx(cc.x), 0, wz(cc.z));
        m.castShadow = true;
        scene.add(m);
        chests.push({
          x: cc.x,
          z: cc.z,
          mesh: m,
          idx: cIdx,
          isLocked,
          requiresKey: isLocked,
          keyId: `chest_key_${cIdx}`,
          opened: false,
          openAnim,
          lockVisual,
          scale: finalScale
        });
      }
    }

    // ---- SOM de IMPACTO em ROCHA/VEIO (definido em Moldes 3D → Cenário, tipo "Pedra") ----
    // Vale para rochas .glb E fallback (o som é do TIPO rocha) e também para veios minerais.
    const rockHitSoundUrl = (((sceneryByKindRef.current.get('rock') || []) as any[]).find(r => r.soundUrl)?.soundUrl)
      || (((sceneryByKindRef.current.get('mineral') || []) as any[]).find(m => m.soundUrl)?.soundUrl) || '';
    if (rockHitSoundUrl) sfx.preload(rockHitSoundUrl);
    // ---- VEIOS MINERAIS (RAROS) — chance pequena, tipos definidos no cenário, cooldown por tipo ----
    {
      const veinTmpls = (sceneryByKindRef.current.get('mineral') || []);
      const selectedVeins = new Set<string>((sc0 as any).mineralVeins || []);
      const available = veinTmpls.filter((v: any) => selectedVeins.size > 0 && selectedVeins.has(String(v.id)));
      const maxDim = Math.max(COLS, ROWS);
      // Chances CONFIGURÁVEIS no cenário (0/undefined = padrão antigo por tamanho).
      const vc1 = Number((sc0 as any).veinChance);
      const vc2 = Number((sc0 as any).veinChance2);
      const chance1 = vc1 > 0 ? Math.min(1, vc1 / 100) : (maxDim >= 100 ? 0.00777 : 0);  // padrão: 0,777% (mapa > 100)
      const chance2 = vc2 > 0 ? Math.min(1, vc2 / 100) : (maxDim >= 200 ? 0.00123 : 0);  // padrão: 0,123% (2º veio)
      const cdKey = `vein_cd_${(sc0 as any).id || 'default'}`;
      let cooldown: Record<string, number> = {};
      try { cooldown = JSON.parse(localStorage.getItem(cdKey) || '{}') || {}; } catch { /* noop */ }
      const nowMs0 = Date.now();
      const pickVein = () => {
        const pool = available.filter((v: any) => !(Number(cooldown[String(v.id)]) > nowMs0));
        return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      };
      const spawnVein = (v: any) => {
        let gx = 0, gz = 0, okFound = false;
        for (let i = 0; i < 300; i++) {
          gx = 1 + Math.floor(Math.random() * (COLS - 2)); gz = 1 + Math.floor(Math.random() * (ROWS - 2));
          if (grid.wall[gz]?.[gx]) continue;
          if (gx === grid.start.x && gz === grid.start.z) continue;
          if (rocks.some(r => r.x === gx && r.z === gz)) continue;
          okFound = true; break;
        }
        if (!okFound) return;
        const cfg = v.config || {};
        const hp = Math.max(100, Number(cfg.veinHp) || 800);
        const def = Math.max(1, Number(cfg.veinDef) || 15);
        const baseScale = (v.scale || 1) * (Number(cfg.veinScale) || 1);
        // Sem .glb → FALLBACK procedural (rocha + cristais na cor do minério).
        const oreCol = parseInt(String(cfg.veinColor || '#7ea6e0').replace('#', ''), 16) || 0x7ea6e0;
        const obj = v.template ? v.template.clone(true) : makeFallbackVein(oreCol);
        obj.scale.setScalar(baseScale);
        obj.rotation.y = Math.random() * Math.PI * 2;
        obj.position.set(wx(gx), 0, wz(gz)); scene.add(obj);
        rocks.push({ x: gx, z: gz, mesh: obj, hp, maxHp: hp, def, baseScale, isVein: true, veinModelId: v.id, dropItemId: cfg.veinItemId || '', dropMin: Number(cfg.veinDropMin) || 1, dropMax: Number(cfg.veinDropMax) || 7, depleteItemId: cfg.veinDepleteItemId || '', depleteQty: Number(cfg.veinDepleteQty) || 1, veinCooldownKey: cdKey, sizeName: cfg.veinName || v.name || 'Veio' } as any);
        callbacks.current.setMsg(`💎 Encontrado: ${cfg.veinName || v.name || 'veio mineral'}!`);
      };
      if (available.length) {
        if (chance1 > 0 && Math.random() < chance1) { const v = pickVein(); if (v) spawnVein(v); }
        if (chance2 > 0 && Math.random() < chance2) { const v = pickVein(); if (v) spawnVein(v); }
      }
    }

    // ---- PORTAS (divisórias): é preciso responder uma PERGUNTA para abrir ----
    // Material por TIPO de porta (textura custom ou procedural), tingido pela cor.
    const doorTexByType: Record<string, any> = {};
    const doorTexLoader = new THREE.TextureLoader();
    const makeDoorMaterial = (type: any) => {
      const color = new THREE.Color(type.color || '#8b5a2b');
      const tex = doorTexByType[type.id];
      return new THREE.MeshStandardMaterial({ map: tex || doorTex, roughness: 0.85, color });
    };
    // Cria a porta: usa o MODELO 3D ativo (categoria 'door'), se houver; senão a caixa procedural.
    // rotateZ=false → painel fino em X (parede que corre N-S); rotateZ=true → fino em Z (parede L-O).
    const makeDoorMesh = (type: any, rotateZ = false): THREE.Object3D => {
      // Prioridade: MODELO do TIPO escolhido → modelo de porta ativo (global) → procedural.
      const tmpl = (type?.modelId && doorTemplatesRef.current.get(String(type.modelId))) || doorTemplateRef.current;
      if (tmpl) {
        try {
          const clone = tmpl.clone(true);
          clone.rotation.y = rotateZ ? 0 : Math.PI / 2; // painel da divisória seguindo a direção da parede
          clone.updateMatrixWorld(true);
          const bb = new THREE.Box3().setFromObject(clone);
          const maxDim = Math.max(0.001, Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z));
          const s = 1.8 / maxDim;
          clone.scale.setScalar(s);
          clone.position.y = -bb.min.y * s;
          const holder = new THREE.Group(); holder.add(clone);
          return holder;
        } catch { /* fallback abaixo */ }
      }
      const geo = new THREE.BoxGeometry(rotateZ ? 0.98 : 0.3, 1.8, rotateZ ? 0.3 : 0.98); geo.translate(0, 0.9, 0);
      const m = new THREE.Mesh(geo, makeDoorMaterial(type)); m.castShadow = true;
      return m;
    };
    for (const dc of grid.doorCells) {
      const dt = (cfgDoorTypeCells[`${dc.x},${dc.z}`] && cfgDoorTypes.find((t: any) => t.id === cfgDoorTypeCells[`${dc.x},${dc.z}`])) || cfgDefaultDoor;
      const type = dt || cfgDoor;
      // Detecta a direção da parede em que a porta está embutida: paredes N-S (fina em X) ou L-O (fina em Z).
      const wallAtCell = (dx: number, dz: number) => { const nx = dc.x + dx, nz = dc.z + dz; if (nx < 0 || nz < 0 || nx >= COLS || nz >= ROWS) return true; return grid.wall[nz]?.[nx] === true || grid.doorCells.some(dd => dd.x === nx && dd.z === nz); };
      const nsWall = wallAtCell(0, -1) && wallAtCell(0, 1);
      const ewWall = wallAtCell(-1, 0) && wallAtCell(1, 0);
      const rotateZ = ewWall && !nsWall;
      const m = makeDoorMesh(type, rotateZ);
      m.position.set(wx(dc.x), 0, wz(dc.z)); scene.add(m);
      doors.push({ x: dc.x, z: dc.z, mesh: m, open: false, hp: Number(type.hp) || DOOR_HP, maxHp: Number(type.hp) || DOOR_HP, def: Number(type.def) || 0, typeId: type.id });
    }
    // Quando uma textura de porta carrega, reaplica nos objetos já criados desse tipo.
    for (const dt of cfgDoorTypes) if (dt.textureUrl) {
      doorTexLoader.load(dt.textureUrl, (tex: any) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        doorTexByType[dt.id] = tex;
        for (const d of doors) if (d.typeId === dt.id && (d.mesh as any).isMesh) (d.mesh as any).material = makeDoorMaterial(dt);
      }, undefined, () => { /* fallback: textura procedural */ });
    }
    // Abre (some) uma porta respondida corretamente.
    openDoorRef.current = (gx: number, gz: number) => {
      const d = doors.find(dd => dd.x === gx && dd.z === gz);
      if (d) { d.open = true; d.mesh.visible = false; scene.remove(d.mesh); playFx(doorSoundsRef.current.open || battleSoundsRef.current.punch, 0.85); }
    };
    // Spawna monstros ao redor de uma célula (resposta errada na porta).
    spawnMonstersRef.current = (gx: number, gz: number, n: number) => {
      let placed = 0;
      for (let rad = 1; rad <= 4 && placed < n; rad++) {
        for (let dz = -rad; dz <= rad && placed < n; dz++) for (let dx = -rad; dx <= rad && placed < n; dx++) {
          if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
          const cx = gx + dx, cz = gz + dz;
          if (wallAt(cx, cz)) continue;
          if (rocks.some(r => r.x === cx && r.z === cz)) continue;
          if (doors.some(d => d.x === cx && d.z === cz && d.mesh.visible)) continue;
          addMonster(cx, cz, 9); placed++;
        }
      }
    };
    // "PUFF" na porta (animação já existente) e SÓ ENTÃO spawna os monstros.
    doorWrongRef.current = (gx: number, gz: number) => {
      const v = new THREE.Vector3(wx(gx), 1.0, wz(gz)).project(camera);
      const id = Math.random().toString(36).slice(2);
      setPuffs(prev => [...prev, { id, left: (v.x * 0.5 + 0.5) * 100, top: (-v.y * 0.5 + 0.5) * 100 }]);
      playFx(battleSoundsRef.current.fatalEvaporate || battleSoundsRef.current.punch, 0.85);
      // Monstros próprios do TIPO de porta (se configurado); senão 3 aleatórios.
      const doorType: any = cfgDoorTypes.find((t: any) => t.id === doors.find((dd: any) => dd.x === gx && dd.z === gz)?.typeId);
      const mids: string[] = Array.isArray(doorType?.wrongMonsterIds) ? doorType.wrongMonsterIds.filter(Boolean) : [];
      window.setTimeout(() => {
        if (mids.length) {
          let placed = 0;
          for (let rad = 1; rad <= 3 && placed < mids.length; rad++) {
            for (let dz = -rad; dz <= rad && placed < mids.length; dz++) for (let dx = -rad; dx <= rad && placed < mids.length; dx++) {
              if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
              const cx = gx + dx, cz = gz + dz;
              if (wallAt(cx, cz)) continue;
              if (rocks.some(rr => rr.x === cx && rr.z === cz)) continue;
              if (doors.some(dd => dd.x === cx && dd.z === cz && dd.mesh.visible)) continue;
              addMonster(cx, cz, undefined, mids[placed]); placed++;
            }
          }
        } else {
          spawnMonstersRef.current(gx, gz, 3);
        }
        setPuffs(prev => prev.filter(p => p.id !== id));
      }, 900);
    };
// ---- BOSS (extremo oposto) ----
    // Prioridade: monstro da MISSÃO (bossOverride) > boss do cenário > monstro padrão > fallback.
    const bossOverrideMonster = bossOverride && (bossOverride.config || bossOverride.name) ? bossOverride : null;
    let bossAttacksConfig: any = null;
    const bossMonsterInfo = bossOverrideMonster || (cfgBossMonsterId ? monsterCatalogRef.current.get(String(cfgBossMonsterId)) : null);
    const bossSlime = addMonster(grid.end.x, grid.end.z, 12, bossOverrideMonster ? undefined : (cfgBossMonsterId || (cfgMonsterIds.length ? cfgMonsterIds[0] : '')), bossOverrideMonster || undefined);
    if (bossSlime) {
      bossSlime.isBoss = true;
      // GOLPES configurados do boss (guia Golpes): usados no ataque/efeito conforme o nível.
      bossAttacksConfig = (bossOverrideMonster as any)?.config?.attacks || (bossMonsterInfo as any)?.config?.attacks || null;
      // BOSS tem N vezes o HP configurado na edição do monstro (1 porção por pergunta da missão ou 10 em testes).
      const bossConfiguredHp = Math.max(50, Number(bossSlime.maxHp) || 300);
      bossBaseHpRef.current = bossConfiguredHp;
      const mQuestions = missionQuestionsRef.current;
      const totalQ = (Array.isArray(mQuestions) && mQuestions.length > 0) ? mQuestions.length : 10;
      bossSlime.maxHp = bossConfiguredHp * totalQ;
      bossSlime.hp = bossSlime.maxHp;
      bossSlime.barY = (bossSlime.barY || 1.15) + 0.3;
      bossSlime.vision = 14;
      bossSlime.root.scale.setScalar(1.9);
      bossSlime.gruntUrl = (bossOverrideMonster?.config?.gruntSound) || (bossMonsterInfo?.config?.gruntSound) || '';
      bossSlime.quotes = (bossOverrideMonster as any)?.config?.quotes || (bossMonsterInfo as any)?.config?.quotes || (bossOverrideMonster as any)?.quotes || (bossMonsterInfo as any)?.quotes || bossSlime.quotes || null;
      const rawBossLines = (bossOverrideMonster as any)?.config?.lines || (bossMonsterInfo as any)?.config?.lines || (bossOverrideMonster as any)?.lines || (bossMonsterInfo as any)?.lines;
      if (rawBossLines) {
        bossSlime.lines = Array.isArray(rawBossLines)
          ? rawBossLines
          : typeof rawBossLines === 'string'
            ? rawBossLines.split(';').map((str: string) => str.trim()).filter(Boolean)
            : bossSlime.lines;
      }
      // Aura vermelha do chefe (identifica o perseguidor).
      const aura = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 12), new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xcc0000, emissiveIntensity: 0.55, transparent: true, opacity: 0.35 }));
      aura.position.y = 0.6;
      bossSlime.root.add(aura);
    }

    // ---- PORTA DO BOSS (modo "monster_drop"): bloqueia o acesso ao chefe até ter a chave ----
    if (cfgBossKeyMode === 'monster_drop') {
      const bossDoorCell = (() => {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
        for (const [dx, dz] of dirs) {
          const nx = grid.end.x + dx, nz = grid.end.z + dz;
          if (nx < 0 || nx >= COLS || nz < 0 || nz >= ROWS || grid.wall[nz][nx]) continue;
          if (nx === grid.start.x && nz === grid.start.z) continue;
          return { x: nx, z: nz };
        }
        return null;
      })();
      if (bossDoorCell) {
        const dm = makeDoorMesh({ id: 'boss_door', color: '#a16207' });
        dm.position.set(wx(bossDoorCell.x), 0, wz(bossDoorCell.z)); scene.add(dm);
        doors.push({ x: bossDoorCell.x, z: bossDoorCell.z, mesh: dm, open: false, hp: 999999, maxHp: 999999, def: 999999, typeId: 'boss_door' });
      }
    }

    // ---- CHAVE DO BOSS (modo "monster_drop"): APENAS se houver porta do boss trancada! ----
    // Um monstro na área acessível (fora da área trancada do boss, e sem ser o próprio boss) carrega a chave.
    const hasBossDoor = doors.some(d => d.typeId === 'boss_door' && !d.open);
    if (cfgBossKeyMode === 'monster_drop' && hasBossDoor && slimes.length > 0) {
      // BFS a partir do início do jogador para mapear as células livres FORA da porta do boss
      const reachableCells = new Set<string>();
      const queue: [number, number][] = [[grid.start.x, grid.start.z]];
      reachableCells.add(`${grid.start.x},${grid.start.z}`);
      const isBossDoorCell = (cx: number, cz: number) => doors.some(d => d.typeId === 'boss_door' && !d.open && d.x === cx && d.z === cz);
      while (queue.length > 0) {
        const [cx, cz] = queue.shift()!;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = cx + dx, nz = cz + dz;
          const nKey = `${nx},${nz}`;
          if (nx < 0 || nx >= COLS || nz < 0 || nz >= ROWS) continue;
          if (grid.wall[nz][nx] || isBossDoorCell(nx, nz)) continue;
          if (!reachableCells.has(nKey)) {
            reachableCells.add(nKey);
            queue.push([nx, nz]);
          }
        }
      }

      // Monstros elegíveis: não é o boss, não é animal, está vivo e na área externa acessível
      const eligibleKeyHolders = slimes.filter(s => {
        if (s.isBoss || s.isAnimal || s.dead) return false;
        const gx = Math.round(s.root.position.x + (COLS - 1) / 2);
        const gz = Math.round(s.root.position.z + (ROWS - 1) / 2);
        return reachableCells.has(`${gx},${gz}`);
      });

      if (eligibleKeyHolders.length > 0) {
        const holder = eligibleKeyHolders.find(s => s.name) || eligibleKeyHolders[Math.floor(Math.random() * eligibleKeyHolders.length)];
        holder.isKeyHolder = true;
        // Indicador visual: chave 3D / modelo ativo flutuando e girando acima do monstro
        const keyVis = makeKeyVisual();
        keyVis.name = 'boss_key_visual';
        keyVis.position.set(0, (holder.barY || 1.15) + 0.35, 0);
        holder.root.add(keyVis);
        callbacks.current.setMsg('🔑 Um monstro na área externa carrega a CHAVE DO BOSS! Derrote-o para abrir a porta do chefe.');
      } else {
        console.warn('[BossKey] Nenhum monstro elegível encontrado fora da porta do boss.');
      }
    }

    // ---- DISTRIBUIÇÃO DAS CHAVES DOS BAÚS NOS MONSTROS (exceto boss) ----
    const lockedChests = chests.filter(c => c.isLocked);
    if (lockedChests.length > 0) {
      const eligibleHolders = slimes.filter(s => !s.isBoss && !s.isAnimal && !s.dead && !s.isKeyHolder && !(s as any).isChestKeyHolder);
      if (eligibleHolders.length > 0) {
        const shuffled = [...eligibleHolders].sort(() => Math.random() - 0.5);
        lockedChests.forEach((lc, idx) => {
          const holder = shuffled[idx % shuffled.length];
          if (holder) {
            (holder as any).isChestKeyHolder = true;
            (holder as any).chestKeyId = lc.keyId || 'chest_key';
            const kVis = makeKeyVisual();
            kVis.name = 'chest_key_visual';
            kVis.position.set(0, (holder.barY || 1.15) + 0.35, 0);
            holder.root.add(kVis);
          }
        });
        callbacks.current.setMsg('🗝️ Há baús trancados! Derrote os monstros que carregam chaves para abri-los.');
      } else {
        console.warn('[ChestKey] Nenhum monstro comum elegível para carregar chave de baú.');
      }
    }

// ---- MURALHA ao redor do labirinto (não deixa ver o céu do jogo nas laterais) ----
    const ringH = Math.max(3.0, cfgWallHeight);
    const ringMat = new THREE.MeshStandardMaterial({ color: theme.wall });
    const addRing = (px: number, pz: number) => { const m = new THREE.Mesh(wallGeo, ringMat); m.position.set(px, ringH / 2, pz); m.scale.y = ringH / cfgWallHeight; scene.add(m); };
    for (let x = -COLS / 2 - 2; x <= COLS / 2 + 2; x++) { addRing(x, -ROWS / 2 - 2); addRing(x, ROWS / 2 + 2); }
    for (let z = -ROWS / 2 - 1; z <= ROWS / 2 + 1; z++) { addRing(-COLS / 2 - 2, z); addRing(COLS / 2 + 2, z); }

    // ---- CENÁRIO TEMÁTICO ao redor (fora do labirinto): florestas, pirâmides, vulcões, vilarejos... ----
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const propMat = (color: number, flat = true) => new THREE.MeshStandardMaterial({ color, flatShading: flat });
    const mkTree = (x: number, z: number, leafColor: number, snowy = false) => {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.6, 6), propMat(0x6b4423, false));
      trunk.position.y = 0.8; g.add(trunk);
      const leaves = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.2, 7), propMat(leafColor));
      leaves.position.y = 2.2; g.add(leaves);
      if (snowy) { const cap = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.1, 7), propMat(0xf4faff)); cap.position.y = 2.6; g.add(cap); }
      g.position.set(x, 0, z); g.rotation.y = Math.random() * Math.PI; scene.add(g); return g;
    };
    // Cenário configurável: usa o .glb/imagem do tipo cadastrado em Moldes 3D → Cenário; senão o fallback.
    const placeScenery = (kind: string, x: number, z: number, fallback: () => THREE.Object3D): THREE.Object3D => {
      const tmpls = sceneryFor(kind);
      if (tmpls.length) {
        const pick = tmpls[Math.floor(Math.random() * tmpls.length)];
        const obj = pick.template.clone(true) as THREE.Object3D;
        obj.position.set(x, 0, z);
        obj.rotation.y = Math.random() * Math.PI * 2;
        const s = (pick.scale || 1) * (0.9 + Math.random() * 0.25);
        if ((obj as any).isSprite) obj.scale.set(s, s, 1); else obj.scale.setScalar(s);
        scene.add(obj);
        return obj;
      }
      return fallback();
    };
    const mkPillar = (x: number, z: number, color: number, h: number, w: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), propMat(color));
      m.position.set(x, h / 2, z); scene.add(m); return m;
    };
    const mkPyramid = (cx: number, cz: number) => {
      const h = rnd(6, 10); const m = new THREE.Mesh(new THREE.ConeGeometry(rnd(5, 7), h, 4), propMat(0xd9b26a));
      m.position.set(cx, h / 2, cz); m.rotation.y = Math.PI / 4; scene.add(m); return m;
    };
    const mkVillage = (cx: number, cz: number) => {
      const g = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const hx = cx + rnd(-5, 5), hz = cz + rnd(-5, 5), w = rnd(2.4, 3.6), hh = rnd(2, 3);
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, hh, w), propMat(0xcaa472, false)); body.position.set(hx, hh / 2, hz); g.add(body);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.85, 1.4, 4), propMat(0x8b3a2b)); roof.position.set(hx, hh + 0.7, hz); roof.rotation.y = Math.PI / 4; g.add(roof);
      }
      scene.add(g); return g;
    };
    const mkScenery = (x: number, z: number) => {
      if (themeKey === 'desert') {
        if (Math.random() < 0.22) mkPillar(x, z, 0xd9b26a, rnd(2, 6), rnd(1.6, 3.2));
        else { const h = rnd(1.2, 2.6); const cactus = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, h, 6), propMat(0x3f8f3a)); b.position.y = h / 2; cactus.add(b); for (let a = 0; a < 2; a++) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, h * 0.5, 6), propMat(0x3f8f3a)); arm.position.set((a ? 1 : -1) * 0.34, h * 0.6, 0); arm.rotation.z = (a ? -1 : 1) * Math.PI / 3; cactus.add(arm); } cactus.position.set(x, 0, z); scene.add(cactus); }
      } else if (themeKey === 'nether') {
        const h = rnd(4, 9), r = rnd(1.4, 3);
        const v = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), propMat(0x3b2323)); v.position.set(x, h / 2, z); scene.add(v);
        const lava = new THREE.Mesh(new THREE.ConeGeometry(r * 0.4, h * 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0xff3b00, emissiveIntensity: 1.2 })); lava.position.set(x, h - h * 0.08, z); scene.add(lava);
      } else if (themeKey === 'tundra') {
        if (Math.random() < 0.65) placeScenery('tree', x, z, () => mkTree(x, z, 0x2f5d3a, true));
        else { const h = rnd(3, 8); const m = new THREE.Mesh(new THREE.ConeGeometry(rnd(1.3, 3), h, 5), propMat(0xeaf4ff)); m.position.set(x, h / 2, z); scene.add(m); }
      } else if (themeKey === 'end') {
        mkPillar(x, z, 0x2a2530, rnd(5, 12), rnd(0.8, 1.8));
      } else {
        if (Math.random() < 0.7) placeScenery('tree', x, z, () => mkTree(x, z, Math.random() < 0.5 ? 0x3e8f34 : 0x2f7a2a, false));
        else { const h = rnd(0.8, 2.0), w = rnd(1.4, 3); const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), propMat(0x4f9c3a)); m.position.set(x, h / 2, z); scene.add(m); }
      }
    };
    for (let i = 0; i < 140; i++) {
      const x = rnd(-70, 70), z = rnd(-70, 70);
      if (Math.abs(x) < COLS / 2 + 3 && Math.abs(z) < ROWS / 2 + 3) continue; // dentro do labirinto
      mkScenery(x, z);
    }
    // Estruturas marcantes por tema (pirâmides / vulcões / vilarejos / floresta densa / pilares).
    const ringR = Math.max(COLS, ROWS) / 2 + 13;
    if (themeKey === 'desert') { mkPyramid(-ringR, 0); mkPyramid(0, ringR); mkPyramid(ringR, -ringR * 0.5); }
    else if (themeKey === 'nether') { for (let k = 0; k < 4; k++) mkScenery(-60 + k * 40, ringR); }
    else if (themeKey === 'plains') { mkVillage(-(COLS / 2 + 15), -(ROWS / 2 + 15)); mkVillage(COLS / 2 + 17, ROWS / 2 + 11); }
    else if (themeKey === 'tundra') { for (let k = 0; k < 28; k++) mkTree(rnd(-72, 72), rnd(-72, 72), 0x2f5d3a, true); }
    else if (themeKey === 'end') { for (let k = 0; k < 16; k++) mkPillar(rnd(-72, 72), rnd(-72, 72), 0x2a2530, rnd(6, 14), rnd(1, 2.2)); }

    // ---- FLORA & PROPS INTERNOS (não bloqueiam; só em células livres) ----
    // Água (rio/lago): SÓ em células livres — NUNCA sobre paredes. Cada célula tem PROFUNDIDADE:
    // 1 = raso (azul claro), 2 = médio, 3 = fundo/submerso (azul intenso).
    const waterCells = new Map<string, number>();
    // Água vinda do CENÁRIO (pintada/gerada) tem prioridade; senão o rio procedural dos temas vivos.
    const cfgWaterMap: Record<string, string> = (sc0.waterCells && typeof sc0.waterCells === 'object') ? sc0.waterCells : {};
    const cfgWaterKeys = Object.keys(cfgWaterMap);
    const depthToNum: Record<string, number> = { shallow: 1, medium: 2, deep: 3 };
    if (cfgWaterKeys.length) {
      for (const key of cfgWaterKeys) {
        const [gx, gz] = key.split(',').map(Number);
        if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
        if (gx < 1 || gz < 1 || gx >= COLS - 1 || gz >= ROWS - 1) continue;
        if (grid.wall[gz]?.[gx]) continue;
        if (grid.doorCells.some(dd => dd.x === gx && dd.z === gz)) continue;
        waterCells.set(key, depthToNum[String(cfgWaterMap[key])] || 1);
      }
    } else if (sc0.waterEnabled !== false && (themeKey === 'plains' || themeKey === 'tundra')) {
      for (let z = 2; z < ROWS - 2; z += 1) {
        const riverX = Math.round(COLS / 2 + Math.sin(z * 0.6) * 3);
        for (let dx = -1; dx <= 1; dx++) {
          const gx = riverX + dx; if (gx < 1 || gx >= COLS - 1) continue;
          if (grid.wall[z]?.[gx]) continue;
          if (grid.doorCells.some(dd => dd.x === gx && dd.z === z)) continue;
          const center = dx === 0 ? 1 : 0;
          let depth = 1 + center + (Math.random() < 0.32 ? 1 : 0) + (Math.random() < 0.10 ? 1 : 0);
          depth = Math.max(1, Math.min(3, depth));
          waterCells.set(`${gx},${z}`, depth);
        }
      }
    }
    // Árvores plantadas DENTRO do labirinto têm FÍSICA: bloqueiam a passagem na célula.
    const treeCells = new Set<string>();
    const occupiedCell = (gx: number, gz: number) => {
      if (gx < 1 || gz < 1 || gx >= COLS - 1 || gz >= ROWS - 1) return true;
      if (grid.wall[gz]?.[gx]) return true;
      if (waterCells.has(`${gx},${gz}`)) return true;
      if (gx === grid.start.x && gz === grid.start.z) return true;
      if (gx === grid.end.x && gz === grid.end.z) return true;
      if (rocks.some(r => r.x === gx && r.z === gz)) return true;
      if (chests.some((c: any) => c.x === gx && c.z === gz)) return true;
      if (slimes.some(s => s.x === gx && s.z === gz)) return true;
      if (doors.some((d: any) => d.x === gx && d.z === gz)) return true;
      return false;
    };
    const leafForTheme = themeKey === 'desert' ? 0x3f8f3a : themeKey === 'nether' ? 0x7a3b2a : themeKey === 'tundra' ? 0x2f5d3a : themeKey === 'end' ? 0x2a2530 : 0x3e8f34;
    const innerDensity = Math.min(0.22, 0.06 + cfgElaboration * 0.16);
    // Água (rio/lago): abre um BURACO no chão em cada célula e preenche com água por PROFUNDIDADE.
    // 1 = raso, 2 = médio, 3 = fundo (submerso). A cor do azul indica a profundidade.
    if (waterCells.size) {
      // 1) Fura o chão exatamente nas células de água.
      try {
        const shape = new THREE.Shape();
        shape.moveTo(-120, -120); shape.lineTo(120, -120); shape.lineTo(120, 120); shape.lineTo(-120, 120); shape.closePath();
        for (const key of waterCells.keys()) {
          const [gx, gz] = key.split(',').map(Number);
          const hx = wx(gx), hy = -wz(gz);
          const hole = new THREE.Path();
          hole.moveTo(hx - 0.5, hy - 0.5); hole.lineTo(hx + 0.5, hy - 0.5); hole.lineTo(hx + 0.5, hy + 0.5); hole.lineTo(hx - 0.5, hy + 0.5); hole.closePath();
          shape.holes.push(hole);
        }
        const g2 = new THREE.ShapeGeometry(shape);
        ground.geometry.dispose();
        ground.geometry = g2;
      } catch { /* mantém o chão plano */ }
      // 2) Água em CAMADAS empilhadas (mostra a profundidade). Uma InstancedMesh por profundidade.
      const layerH = 0.85, spacing = 0.9; // pequena folga → dá pra ver as camadas
      for (const depth of [1, 2, 3]) {
        const cells = [...waterCells.entries()].filter(([, d]) => d === depth);
        if (!cells.length) continue;
        const layers = depth; // 1/2/3 camadas conforme a profundidade
        const col = depth === 1 ? 0x6fa8dc : depth === 2 ? 0x2b6cff : 0x0a2f7a;
        const inst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, layerH, 1),
          new THREE.MeshStandardMaterial({ color: col, emissive: 0x0a1a3a, emissiveIntensity: 0.22, roughness: 0.15, metalness: 0.1 }),
          cells.length * layers,
        );
        const m4 = new THREE.Matrix4(); let idx = 0;
        for (const [key] of cells) {
          const [gx, gz] = key.split(',').map(Number);
          for (let l = 0; l < layers; l++) {
            // topo de cada camada logo abaixo da superfície (0.02)
            const yCenter = 0.02 - l * spacing - layerH / 2;
            m4.makeTranslation(wx(gx), yCenter, wz(gz)); inst.setMatrixAt(idx++, m4);
          }
        }
        inst.instanceMatrix.needsUpdate = true; scene.add(inst);
      }
    }
    // FLORA interna (árvore/arbusto/flor) — usa o .glb do tipo se cadastrado; senão fallback.
    // ---- Natação / OXIGÊNIO ----
    const mkBushFallback = (cxw: number, czw: number, leafColor: number) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), propMat(leafColor)); b.position.set(cxw, 0.28, czw); scene.add(b); return b; };
    let swimRise = 0;          // subida acumulada ao apertar Q (nadar/ bater os pés)
    let oxygenVal = 100;      // 0..100
    let oxygenHurtT = 0;      // timer do dano por falta de ar
    let lastOxygenSent = 100;
    // @ts-ignore
    let lastOxygenChange = 0;  // controla o dano por segundo submerso
    void lastOxygenChange;
    const W_SURFACE = 0.02;
    const W_UNITS: Record<number, number> = { 1: 0.2, 2: 1.2, 3: 2.6 };
    const waterDepthAt = (x: number, z: number) => waterCells.get(`${Math.round(x)},${Math.round(z)}`) || 0;
    const waterFloorY = (d: number) => W_SURFACE - (W_UNITS[d] || 0);
    // Submerso agora? (usado pelo HUD/oxigênio)
    let submergedNow = false;
    let waterSinkY = 0;
    let wasInWater = false;

    // ---- FÍSICA E PARTÍCULAS DE SPLASH D'ÁGUA ----
    type WaterDrop = { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number; maxLife: number };
    type WaterRipple = { mesh: THREE.Mesh; scale: number; maxScale: number; opacity: number };
    const waterDrops: WaterDrop[] = [];
    const waterRipples: WaterRipple[] = [];

    const dropGeo = new THREE.SphereGeometry(0.065, 6, 6);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.85 });
    const rippleGeo = new THREE.RingGeometry(0.16, 0.28, 24);
    rippleGeo.rotateX(-Math.PI / 2);
    const rippleMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.75, side: THREE.DoubleSide });

    let waterAudioCtx: AudioContext | null = null;
    const playWaterSplashSound = (vol = 0.6) => {
      try {
        waterAudioCtx = waterAudioCtx || new ((window as any).AudioContext || (window as any).webkitAudioContext)();
        const ctx = waterAudioCtx;
        if (!ctx) return;
        const dur = 0.28;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) {
          const t = i / d.length;
          d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 6.5);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(880, ctx.currentTime);
        flt.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * 0.45, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
        src.connect(flt);
        flt.connect(g);
        g.connect(ctx.destination);
        src.start();
      } catch { /* noop */ }
    };

    const spawnWaterSplash = (posX: number, posZ: number, intensity = 1.0) => {
      playWaterSplashSound(Math.min(1, 0.55 * intensity));
      // Cria anel de ondas concêntricas se expandindo na superfície da água
      const rip = new THREE.Mesh(rippleGeo, rippleMat.clone());
      rip.position.set(posX, W_SURFACE + 0.015, posZ);
      scene.add(rip);
      waterRipples.push({ mesh: rip, scale: 0.35, maxScale: 1.8 * intensity, opacity: 0.8 });

      // Cria partículas de gotículas que espirram para cima em arco
      const count = Math.min(18, Math.floor(11 * intensity));
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const spd = (0.75 + Math.random() * 0.85) * intensity;
        const drop = new THREE.Mesh(dropGeo, dropMat.clone());
        drop.position.set(posX + Math.cos(ang) * 0.12, W_SURFACE + 0.06, posZ + Math.sin(ang) * 0.12);
        scene.add(drop);
        waterDrops.push({
          mesh: drop,
          vx: Math.cos(ang) * spd,
          vy: (1.5 + Math.random() * 1.3) * intensity,
          vz: Math.sin(ang) * spd,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.25,
        });
      }
    };

    // PULO (tecla Q no desktop, botão 🦘 no mobile) / NATAÇÃO (na água)
    let isJumping = false;
    let jumpVy = 0;
    let jumpY = 0;
    const JUMP_FORCE = 5.2;
    const GRAVITY = 15.5;

    const doJump = () => {
      if (isJumping) return;
      if (staminaRun < 8) {
        callbacks.current.setMsg('😮‍💨 Sem vigor para pular!');
        return;
      }
      isJumping = true;
      jumpVy = JUMP_FORCE;
      staminaRun = Math.max(0, staminaRun - 8);
      callbacks.current.setStamina(staminaRun);
      playFx((battleSoundsRef.current as any).jump || battleSoundsRef.current.punch, 0.65, 1.3);
    };

    // Ação unificada de Pular / Nadar (tecla Q e botão 🦘)
    const doJumpOrSwim = () => {
      const wDepth = waterDepthAt(playerPos.x, playerPos.z);
      if (wDepth > 0) {
        // Dentro da água: bater braços/pernas para subir suavemente
        const maxRise = Math.abs(waterFloorY(wDepth));
        swimRise = Math.min(maxRise + 0.15, swimRise + 0.48);
        callbacks.current.setMsg('🏊 Você nada para a superfície! (Q)');
        spawnWaterSplash(wx(playerPos.x), wz(playerPos.z), 0.38);
        return;
      }
      doJump();
    };
    jumpActionRef.current = doJumpOrSwim;

    // Detecta se uma criatura (monstro ou animal) pode flutuar / nadar na água
    const canCreatureSwim = (s: Slime): boolean => {
      if (s.canSwim !== undefined) return s.canSwim;
      const nm = (s.name || '').toLowerCase();
      const mid = (s.monsterId || '').toLowerCase();
      const aquatic = [
        'peixe', 'fish', 'tubar', 'shark', 'pato', 'duck', 'sapo', 'frog',
        'jacar', 'croc', 'alligator', 'tartaruga', 'turtle', 'golfinho', 'dolphin',
        'baleia', 'whale', 'polvo', 'octopus', 'lula', 'squid',
        'fantasma', 'ghost', 'espectro', 'specter', 'serpente marinha', 'sea snake',
        'naga', 'sereia', 'tritão', 'tritao', 'salamandra', 'axolote', 'axolotl', 'pingüim', 'pinguim', 'penguin'
      ];
      return aquatic.some(k => nm.includes(k) || mid.includes(k));
    };

    // Detecta se uma criatura consegue respirar e sobreviver dentro d'água (não afoga)
    const canCreatureSurviveUnderwater = (s: Slime): boolean => {
      if (s.survivesUnderwater !== undefined) return s.survivesUnderwater;
      const nm = (s.name || '').toLowerCase();
      const mid = (s.monsterId || '').toLowerCase();
      const underwater = [
        'peixe', 'fish', 'tubar', 'shark', 'polvo', 'octopus', 'lula', 'squid',
        'tritão', 'tritao', 'sereia', 'axolote', 'axolotl', 'golfinho', 'baleia',
        'fantasma', 'ghost', 'espectro', 'specter'
      ];
      return underwater.some(k => nm.includes(k) || mid.includes(k));
    };
    // FLORA interna (árvore/arbusto/flor) — usa o .glb do tipo se cadastrado; senão fallback.
    const mkFlowerFallback = (cxw: number, czw: number) => { const fl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshStandardMaterial({ color: [0xffd166, 0xff6b6b, 0x9b6bff, 0xffffff][Math.floor(Math.random() * 4)] })); fl.position.set(cxw + rnd(-0.3, 0.3), 0.12, czw + rnd(-0.3, 0.3)); scene.add(fl); return fl; };
    // Quantidades: -1 = nenhuma; >0 = exata; 0 = auto (densidade interna).
    {
      const eligibleFlora: [number, number][] = [];
      for (let z = 1; z < ROWS - 1; z++) for (let x = 1; x < COLS - 1; x++) if (!occupiedCell(x, z)) eligibleFlora.push([x, z]);
      for (let i = eligibleFlora.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = eligibleFlora[i]; eligibleFlora[i] = eligibleFlora[j]; eligibleFlora[j] = t; }
      const autoTrees = Math.round(eligibleFlora.length * innerDensity * 0.35);
      const autoFlowers = Math.round(eligibleFlora.length * innerDensity * 0.28);
      const treeCount = cfgGenTrees === -1 ? 0 : (cfgGenTrees > 0 ? cfgGenTrees : autoTrees);
      const flowerCount = cfgGenFlowers === -1 ? 0 : (cfgGenFlowers > 0 ? cfgGenFlowers : autoFlowers);
      let fi = 0;
      for (let k = 0; k < treeCount && fi < eligibleFlora.length; k++) {
        const [x, z] = eligibleFlora[fi++];
        const resId = `tree_${x}_${z}`;
        if (gatheredTodaySet.has(resId)) continue;
        const sizeRoll = Math.random();
        const sizeTier: 'small' | 'medium' | 'large' = sizeRoll < 0.36 ? 'small' : sizeRoll < 0.78 ? 'medium' : 'large';
        const sMult = sizeTier === 'small' ? 0.78 : sizeTier === 'medium' ? 1.04 : 1.32;
        const hpTree = sizeTier === 'small' ? 75 : sizeTier === 'medium' ? 130 : 200;
        const logCount = sizeTier === 'small' ? (2 + Math.floor(Math.random() * 2)) : sizeTier === 'medium' ? (3 + Math.floor(Math.random() * 2)) : (5 + Math.floor(Math.random() * 2));
        const tObj = placeScenery('tree', wx(x), wz(z), () => mkTree(wx(x), wz(z), leafForTheme, themeKey === 'tundra'));
        tObj.scale.multiplyScalar(sMult);
        treeCells.add(`${x},${z}`);
        trees.push({ x, z, mesh: tObj, hp: hpTree, maxHp: hpTree, sizeTier, logCount, resourceId: resId });
      }
      // Materiais de Construção do Rancho espalhados com limite diário por cenário (pedras, galhos e tufos de palha)
      const matQuota: Array<{ kind: RanchMaterialKey; count: number; amount: number; prefix: string }> = [
        { kind: 'stones', count: 6, amount: 1, prefix: 'mat_stone' },
        { kind: 'branches', count: 6, amount: 1, prefix: 'mat_branch' },
        { kind: 'strawHandfuls', count: 5, amount: 8, prefix: 'mat_straw' },
      ];
      for (const mq of matQuota) {
        for (let m = 0; m < mq.count && fi < eligibleFlora.length; m++) {
          const [mx, mz] = eligibleFlora[fi++];
          spawnGroundMaterial(`${mq.prefix}_${m}`, mq.kind, mq.amount, mx, mz);
        }
      }
      // Sincroniza cooldown do Supabase caso o jogador tenha coletado hoje em outro aparelho
      if (userData?.uid) {
        loadRanchMaterials(userData.uid).then(doc => {
          if (disposed) return;
          const remoteArr = doc?.dailyScenarioGathered?.[scenarioGatherKey]?.[gatherTodayKey];
          if (!Array.isArray(remoteArr) || remoteArr.length === 0) return;
          const rSet = new Set(remoteArr);
          for (const tr of trees) {
            if (tr.hp > 0 && rSet.has(tr.resourceId)) {
              tr.hp = 0;
              tr.mesh.visible = false;
              treeCells.delete(`${tr.x},${tr.z}`);
            }
          }
          for (const gm of groundMaterials) {
            if (!gm.collected && rSet.has(gm.id)) {
              gm.collected = true;
              try { scene.remove(gm.mesh); } catch { /* noop */ }
            }
          }
        }).catch(() => {});
      }
      for (let k = 0; k < flowerCount && fi < eligibleFlora.length; k++) { const [x, z] = eligibleFlora[fi++]; placeScenery('flower', wx(x), wz(z), () => mkFlowerFallback(wx(x), wz(z))); }
      if (cfgGenTrees === 0 && cfgGenFlowers === 0) {
        // auto: adiciona arbustos como complemento
        for (let k = 0; k < autoFlowers && fi < eligibleFlora.length; k++) { const [x, z] = eligibleFlora[fi++]; placeScenery('bush', wx(x), wz(z), () => mkBushFallback(wx(x), wz(z), leafForTheme)); }
      }
    }

    // ---- FAUNA / ANIMAIS (entidades VIVAS: HP, hostilidade, fuga, drops) ----
    const animalTmpls = (animalsRef.current || []).filter((a: any) => themeAllowed(a.config));
    // Pool de animais: variados (catálogo) ou específicos (por id).
    const animalPool = (cfgAnimalMode === 'specific' && cfgAnimalIds.length) ? animalTmpls.filter((a: any) => cfgAnimalIds.includes(String(a.id))) : animalTmpls;
    const critters: any[] = []; // (legado visual — agora os animais são entidades com IA)
    const spawnOneAnimal = (x: number, z: number) => {
      const a = animalPool.length ? animalPool[Math.floor(Math.random() * animalPool.length)] : null;
      const wg = rollWildAnimalGenome({ speciesName: a?.name, speciesCfg: a?.config });
      const pseudo = {
        id: a?.id,
        name: a?.name || 'Animal',
        isAnimal: true,
        config: {
          ...(a?.config || {}),
          customModelUrl: a?.url || '',
          customZoom: a?.scale || 1,
          wildVisualScale: wg.visualScale,
          wildAppearance: wg.appearance,
          wildGenome: wg,
          lines: a?.lines || [],
          quotes: (a?.lines && a.lines.length) ? { hp100_80: a.lines[0], defeat: a.lines[a.lines.length - 1] } : undefined,
        },
      };
      const s = addMonster(x, z, 6, undefined, pseudo);
      if (wg.isDebilitated || wg.isHardened || wg.initialAgeDays < 6) {
        try {
          const tag = wg.initialAgeDays < 6 ? 'Jovem' : wg.isHardened ? 'Veterano' : 'Debilitado';
          if (s.label) scene.remove(s.label);
          const lbl = makeLabelSprite(`Nv.${s.level || 1} ${s.name || 'Animal'} (${tag})`);
          lbl.position.set(s.root.position.x, s.labelY || 1.5, s.root.position.z);
          scene.add(lbl);
          s.label = lbl;
        } catch { /* noop */ }
      }
      // Animal com modelo de IMAGEM (2.5D/sprite): usa o template como visual (barra/rótulo ficam).
      if (a && a.url && isImageUrl(a.url) && a.template) {
        try {
          const c = a.template.clone(true) as any;
          const sc = (a.scale || 1) * wg.visualScale;
          c.scale.setScalar(sc);
          c.position.set(0, 0, 0);
          try { s.root.remove(s.mesh); } catch { /* noop */ }
          s.root.add(c);
          s.visual = c;
          // Sprite é um plano CENTRADO na origem → sobe metade para os pés tocarem o chão.
          try { c.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(c); s.visualRestY = -bb.min.y; } catch { s.visualRestY = 0; }
        } catch { /* noop */ }
      }
      // BALÃO DE PENSAMENTO (💭) para animais que podem ser domesticados.
      try {
        const bt = makeBubbleTexture('💭');
        const tb = new THREE.Sprite(new THREE.SpriteMaterial({ map: bt.tex, transparent: true, depthTest: false, depthWrite: false }));
        tb.scale.set(bt.w / 150, bt.h / 150, 1); tb.position.set(0, 2.2, 0); tb.visible = false; tb.renderOrder = 999;
        s.root.add(tb); s.tameBalloon = tb;
      } catch { /* noop */ }
      return s;
    };
    const animalTarget = cfgGenAnimals === -1 ? 0 : (cfgGenAnimals > 0 ? cfgGenAnimals : 10);
    let critPlaced = 0;
    for (let tries = 0; tries < 800 && critPlaced < animalTarget; tries++) {
      const x = Math.floor(rnd(1, COLS - 1)), z = Math.floor(rnd(1, ROWS - 1));
      if (occupiedCell(x, z)) continue; spawnOneAnimal(x, z); critPlaced++;
    }

    // ---- PETS FUGIDOS (EVENTO RARO DE RESGATE NO CENÁRIO, MANTENDO COR, ACESSÓRIOS, NOME E TREINO) ----
    if (userData?.uid) {
      fetchStrayRunawayPets(tenantIdProp || (userData as any)?.tenantId || null, userData.uid)
        .then(strays => {
          if (disposed || !strays.length) return;
          strays.slice(0, 2).forEach(rp => {
            const tmpl = (animalsRef.current || []).find((a: any) =>
              (rp.animal_model_id && String(a.id) === String(rp.animal_model_id)) ||
              (rp.species_name && String(a.name || '').toLowerCase() === String(rp.species_name).toLowerCase())
            );
            let sx = -1, sz = -1;
            for (let tries = 0; tries < 250; tries++) {
              const cx = Math.floor(rnd(1, COLS - 1)), cz = Math.floor(rnd(1, ROWS - 1));
              if (!occupiedCell(cx, cz) && Math.hypot(cx - grid.start.x, cz - grid.start.z) >= 6) {
                sx = cx; sz = cz; break;
              }
            }
            if (sx < 0) return;
            const strayLife = computePetLifeState(rp);
            const strayApp = resolvePetVisualAppearance(rp);
            const pseudo = {
              id: rp.animal_model_id || tmpl?.id,
              name: `🐾 ${rp.name || rp.species_name || 'Pet'} (Perdido)`,
              isAnimal: true,
              config: {
                ...(tmpl?.config || {}),
                customModelUrl: tmpl?.url || '',
                customZoom: tmpl?.scale || 1,
                wildVisualScale: strayLife.visualScale,
                aggression: 'peaceful',
                strayAppearance: strayApp,
              },
            };
            const sp = addMonster(sx, sz, 1, undefined, pseudo);
            sp.strayPetRecord = rp;
            sp.hostile = false;
            sp.hasMissingLeg = strayLife.hasMissingLeg;
            if (sp.visual && strayApp) {
              if (strayApp.coatColor) applyPetCoatColor(sp.visual, strayApp.coatColor);
              attachPetAccessories(sp.visual, strayApp);
            }
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.6, 0.85, 24),
              new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.06;
            sp.root.add(ring);
          });
        })
        .catch(() => {});
    }

    // ---- Personagem 3D REAL (skinview3d) ----
    const playerRoot = new THREE.Group();
    const playerPos = { x: grid.start.x, z: grid.start.z };
    playerRoot.position.set(wx(playerPos.x), 0, wz(playerPos.z));
    scene.add(playerRoot);

    // ---- PET COMPANHEIRO EQUIPADO (segue o jogador nos cenários 3D) ----
    let companionPet: {
      root: THREE.Group;
      visual: THREE.Object3D;
      faceOffset: number;
      mixer?: THREE.AnimationMixer;
      clips?: { idle?: THREE.AnimationClip; walk?: THREE.AnimationClip };
      animAction?: THREE.AnimationAction;
      currentAnim?: string;
    } | null = null;
    (async () => {
      if (!userData?.uid) return;
      try {
        const { data: eqPet } = await supabase
          .from('pets')
          .select('id, name, species_name, level, animal_model_id, stats')
          .eq('student_id', userData.uid)
          .eq('equipped', true)
          .maybeSingle();
        if (!eqPet || disposed) return;

        let modelUrl = '';
        let modelCfg: any = {};
        const fromList = (animalsRef.current || []).find((a: any) =>
          (eqPet.animal_model_id && String(a.id) === String(eqPet.animal_model_id)) ||
          (eqPet.species_name && String(a.name || '').toLowerCase() === String(eqPet.species_name).toLowerCase())
        );
        if (fromList) {
          modelUrl = fromList.url || '';
          modelCfg = fromList.config || {};
        } else if (eqPet.animal_model_id) {
          const { data: mm } = await supabase.from('3d_models').select('url, config').eq('id', eqPet.animal_model_id).maybeSingle();
          if (mm) { modelUrl = (mm as any).url || ''; modelCfg = (mm as any).config || {}; }
        }
        if (!modelUrl || disposed) return;

        const cRoot = new THREE.Group();
        cRoot.position.set(wx(playerPos.x) - 1.1, 0, wz(playerPos.z) - 1.1);
        let visualObj: THREE.Object3D | null = null;
        let mixer: THREE.AnimationMixer | undefined;
        const clips: { idle?: THREE.AnimationClip; walk?: THREE.AnimationClip } = {};
        let faceOffset = 0;

        const eqLife = computePetLifeState(eqPet);
        const eqApp = resolvePetVisualAppearance(eqPet);
        if (isImageUrl(modelUrl)) {
          const tex = await new THREE.TextureLoader().loadAsync(modelUrl);
          const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
          const spSize = 0.95 * eqLife.visualScale;
          spr.scale.set(spSize, spSize, 1);
          spr.position.set(0, spSize * 0.5, 0);
          visualObj = spr;
        } else {
          const gltf: any = await new GLTFLoader().loadAsync(modelUrl);
          if (disposed) return;
          const m = gltf.scene as THREE.Group;
          const fwd = modelCfg?.modelForward || 'z';
          const modelRotY = modelCfg?.customRotY != null
            ? (Number(modelCfg.customRotY) * Math.PI) / 180
            : (fwd === '-z' ? Math.PI : fwd === 'x' ? -Math.PI / 2 : fwd === '-x' ? Math.PI / 2 : 0);
          m.rotation.y = modelRotY;
          m.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(m);
          const sz = new THREE.Vector3(); box.getSize(sz);
          const ctr = new THREE.Vector3(); box.getCenter(ctr);
          const maxDim = Math.max(0.001, Math.max(sz.x, sz.y, sz.z));
          const targetH = 0.85 * eqLife.visualScale;
          const sc = targetH / maxDim;
          m.scale.setScalar(sc);
          m.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
          cRoot.add(m);
          if (eqApp?.coatColor) applyPetCoatColor(m, eqApp.coatColor);
          if (eqApp) attachPetAccessories(m, eqApp);
          faceOffset = 0;
          visualObj = m;
          const anims: THREE.AnimationClip[] = gltf.animations || [];
          if (anims.length > 0) {
            mixer = new THREE.AnimationMixer(m);
            clips.walk = anims.find(c => /walk|run|move/i.test(c.name)) || anims[0];
            clips.idle = anims.find(c => /idle|stand|wait/i.test(c.name)) || anims[0];
          }
        }
        if (!visualObj || disposed) return;
        if (!visualObj.parent) cRoot.add(visualObj);
        const petLabel = eqPet.name || eqPet.species_name || 'Pet';
        const lbl = makeLabelSprite(`${petLabel} 🐾`);
        lbl.position.set(0, 1.15, 0);
        cRoot.add(lbl);
        scene.add(cRoot);
        companionPet = { root: cRoot, visual: visualObj, faceOffset, mixer, clips };
      } catch { /* sem pet equipado */ }
    })();

    // ---- BALÃO DE DIÁLOGO 3D (usa o makeBubbleTexture do módulo) ----
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    bubble.position.set(0, 3.2, 0); bubble.visible = false; bubble.renderOrder = 999; playerRoot.add(bubble);
    let bubbleUntil = 0;
    const speakBubble = (text: string) => {
      try {
        const { tex, w, h } = makeBubbleTexture(text);
        (bubble.material as any).map = tex; (bubble.material as any).needsUpdate = true;
        bubble.scale.set(w / 150, h / 150, 1);
        bubble.visible = true; bubbleUntil = performance.now() + 2800;
      } catch { /* noop */ }
    };
    // Fala do MONSTRO (balão 3D acima da cabeça dele).
    // Se o monstro não tiver falas definidas na edição de monstros, NÃO fala nada (sem fallback/sem balão).
    const speakMonster = (s: any, kind: 'attack' | 'hurt' | 'defeat' | 'win') => {
      if (!s || !s.bubble) return;
      try {
        const customQuotes = s.quotes;
        const customLines = s.lines;
        let chosenText = '';

        if (kind === 'defeat') {
          const rawDefeat = (customQuotes?.defeat || '').trim();
          if (rawDefeat) {
            const arr = rawDefeat.split(';').map((str: string) => str.trim()).filter(Boolean);
            if (arr.length) chosenText = arr[Math.floor(Math.random() * arr.length)];
          }
        } else if (kind === 'win') {
          const rawWin = (customQuotes?.win || '').trim();
          if (rawWin) {
            const arr = rawWin.split(';').map((str: string) => str.trim()).filter(Boolean);
            if (arr.length) chosenText = arr[Math.floor(Math.random() * arr.length)];
          }
        } else {
          // attack ou hurt: faixas de HP configuradas no editor (hp100_80, hp79_50, hp49_25, hp24_0)
          const hpPct = s.maxHp > 0 ? (s.hp / s.maxHp) * 100 : 100;
          let bracket = '';
          if (hpPct >= 80) bracket = (customQuotes?.hp100_80 || '').trim();
          else if (hpPct >= 50) bracket = (customQuotes?.hp79_50 || '').trim();
          else if (hpPct >= 25) bracket = (customQuotes?.hp49_25 || '').trim();
          else bracket = (customQuotes?.hp24_0 || '').trim();

          if (bracket) {
            const arr = bracket.split(';').map((str: string) => str.trim()).filter(Boolean);
            if (arr.length) chosenText = arr[Math.floor(Math.random() * arr.length)];
          } else if (customQuotes) {
            const allQuotes = [customQuotes.hp100_80, customQuotes.hp79_50, customQuotes.hp49_25, customQuotes.hp24_0]
              .filter(Boolean)
              .join(';')
              .split(';')
              .map((str: string) => str.trim())
              .filter(Boolean);
            if (allQuotes.length) chosenText = allQuotes[Math.floor(Math.random() * allQuotes.length)];
          }
        }

        // Se não houver quotes estruturadas, verifica linhas genéricas (s.lines)
        if (!chosenText && customLines) {
          const arr = Array.isArray(customLines)
            ? customLines
            : typeof customLines === 'string'
              ? customLines.split(';').map((str: string) => str.trim()).filter(Boolean)
              : [];
          if (arr.length) chosenText = arr[Math.floor(Math.random() * arr.length)];
        }

        // SEM FALAS DEFINIDAS NA EDIÇÃO DE MONSTROS: FICA QUIETO! NÃO MOSTRA BALÃO!
        if (!chosenText || !chosenText.trim()) {
          s.bubble.visible = false;
          return;
        }

        const { tex, w, h } = makeBubbleTexture(chosenText);
        (s.bubble.material as any).map = tex;
        (s.bubble.material as any).needsUpdate = true;
        s.bubble.scale.set(w / 150, h / 150, 1);
        s.bubble.visible = true;
        s.bubbleUntil = performance.now() + (kind === 'defeat' ? 3500 : 1800);
      } catch {
        if (s.bubble) s.bubble.visible = false;
      }
    };
    const viewer = new SkinViewer({ width: 200, height: 320, renderPaused: true });
    viewer.loadSkin('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=').catch(() => {});
    const loader = new GLTFLoader();
    const playerAnim = { current: new IdleAnimation() as any, name: 'idle' };
    // PICARETA DE DEBUG (tecla P): alterna espada/escudo ↔ picareta (25 de dano).
    let debugPickaxe = false;
    let debugPickaxeObj: any = null;
    const handModels: { model: any; part: string; isPickaxe: boolean; title: string }[] = [];
    const bagModels = new Map<string, any>(); // modelos de armas da mochila (escondidos até equipar)
    let attackUntil = 0;

    // Arma principal equipada → efeito especial (ex.: veneno/sangramento) e dano.
    const weapon: any = playerItems.find(i => ['rightHand', 'leftHand', 'hand', 'two_handed'].includes(String(i.avatarPart)) && String(i.avatarPart) !== 'pickaxe' && i.itemCategory !== 'defense');
    // Efeito especial da ARMA equipada (via ADD de efeito, como na batalha — não o campo legado).
    const weaponEffectInfo = getEquippedDamageEffectInfo(playerItems as any[]);
    const weaponEffect: string | null = weaponEffectInfo.effect && weaponEffectInfo.effect !== 'none' ? weaponEffectInfo.effect : null;
    const weaponEffectChance = (weaponEffectInfo.chance || 0) / 100;
    // PICARETA equipada (quebra rochas). Força = atributo base dela (ou o ataque do jogador).
    const pickaxe: any = playerItems.find(i => String(i.avatarPart) === 'pickaxe' || /picareta|pickaxe/i.test(String(i.itemTitle || '')) || ['tool', 'pickaxe'].includes(String(i.itemCategory)));
    const pickaxePower = pickaxe ? Math.max(1, Number(pickaxe.baseAttributeValue) || 15) : 0;
    // A picareta REAL (item do inventário) tem prioridade; a DEBUG é só fallback p/ testar sem item.
    const hasRealPickaxe = pickaxePower > 0;
    // Pré-decodifica os sons da arma (ataque e crítico).
    if (weapon?.battleSoundUrl) sfx.preload(weapon.battleSoundUrl);
    if (weapon?.criticalSoundUrl) sfx.preload(weapon.criticalSoundUrl);

    // Força efetiva: SÓ é picareta se a arma ATIVAMENTE empunhada for picareta.
    let activePickaxeValue = 0;
    let activePickaxeId: string | null = null;
    let activePickaxeModel: any = null;
    let activeWeaponTitle = '';   // título do item ativo (define espada/lança/picareta na 1ª pessoa)
    let activeWeaponAtk = 0;      // poder de ataque da arma EQUIPADA (dano em monstros)
    let activeWeaponWeight = 0;   // PESO da arma equipada (>= defesa da pedra/parede → quebra)
    let activeWeaponIsPickaxe = false; // a arma ativa é uma PICARETA (quebra sem precisar de peso)
    let activeWeaponBattleSoundUrl = weapon?.battleSoundUrl || '';
    let activeWeaponCriticalSoundUrl = weapon?.criticalSoundUrl || '';
    let lastNonPickaxeWeaponId: string | null = weapon ? String(weapon.itemId || weapon.docId || '') : null;
    let activeShieldModel: any = null; // ESCUDO ativo (mão oposta) — independente da arma
    let activeShieldId: string | null = null;
    let handPickaxeOptions: any[] = [];

    const setPlayerAnim = (name: 'idle' | 'walk' | 'attack' | 'hurt') => {
      if (playerAnim.name === name) return;
      playerAnim.name = name;
      if (name === 'walk') { const a = new WalkingAnimation(); a.speed = 1.8; playerAnim.current = a; }
      else if (name === 'attack') { const a = makeAttack(); a.speed = 2.6; playerAnim.current = a; }
      else if (name === 'hurt') { const a = new HitAnimation(); a.speed = 1.4; playerAnim.current = a; }
      else { const a = new IdleAnimation(); a.speed = 1; playerAnim.current = a; }
    };
    (async () => {
      try {
        const cfg = (cfgRef.current || {}) as AvatarConfig;
        const items = playerItems;
        // Normaliza a URL do skin (igual ao AvatarCharacter): sem esquema → https://.
        const rawSkin = (cfg as any).customSkinUrl || await generateMinecraftSkinUrl(cfg as any);
        const skinUrl = (rawSkin && !/^(https?:|data:|blob:)/i.test(rawSkin)) ? `https://${rawSkin}` : rawSkin;
        await viewer.loadSkin(skinUrl, { model: (cfg as any).gender === 'female' ? 'slim' : 'default' });
        if (disposed) return;
        const player = viewer.playerObject as any;
        // escala/altura do boneco e ancoragem no chão
        player.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(player);
        const h = Math.max(0.001, box.max.y - box.min.y);
        player.scale.setScalar(1.9 / h);
        player.position.y -= box.min.y * (1.9 / h);
        player.rotation.y = 0;
        playerRoot.add(player);
        // anexa itens equipados (mesma lógica do AvatarCharacter)
        const isLeftHanded = (cfg as any).handedness === 'left';
        // @ts-ignore
        const inv = isLeftHanded ? -1 : 1;
        void inv;
        const IMG_EXT_RE = /\.(png|gif|jpe?g|webp|avif)$/i;
        // Normaliza o caminho: itens cadastrados só com o nome do arquivo
        // (ex.: "gold_elmo.glb") passam a apontar para /models/<arquivo>.
        const resolveItemUrl = (u: string) => {
          const s = (u || '').replace(/\\/g, '/').trim();
          if (!s) return s;
          if (/^(https?:|data:|\/)/i.test(s)) return s;
          return `${import.meta.env.BASE_URL}models/${s.replace(/^\.?\//, '')}`;
        };
        // Mapa id do item → modelo anexado à mão (para os slots trocarem corretamente).
        const handModelById = new Map<string, any>();
        // Divide um modelo de CALÇA/BOTA (malha única) em metade ESQUERDA/DIREITA pelos triângulos,
        // para prender cada metade na PERNA correspondente e acompanhar o andar/correr.
        // A divisão aplica a ROTAÇÃO do item aos vértices (frame final do personagem) e corta pelo
        // X do MUNDO (= esquerda↔direita do personagem) — assim nunca separa frente/trás.
        const splitLegsModel = (src: THREE.Object3D, rotX = 0, rotY = 0, rotZ = 0) => {
          // Aplica a rotação do item (frame final do personagem) e decide o eixo de corte:
          // esquerda↔direita é o eixo em que as METADES ficam MAIS LARGAS (perna é mais larga
          // que a espessura de uma placa da frente/trás). Assim nunca separa frente/trás.
          const tmp = src.clone(true);
          tmp.rotation.set(rotX, rotY, rotZ);
          tmp.updateMatrixWorld(true);
          const rootM = tmp.matrixWorld.clone();
          const v = new THREE.Vector3();
          type Tri = { x: number; z: number };
          const tris: Tri[] = [];
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          src.traverse((node: any) => {
            if (!node.isMesh || !node.geometry) return;
            const pos = node.geometry.attributes.position;
            if (!pos) return;
            const n = Math.floor(pos.count / 3);
            for (let t = 0; t < n; t++) {
              let x = 0, z = 0;
              for (let k = 0; k < 3; k++) { const i = t * 3 + k; v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(rootM); x += v.x; z += v.z; }
              x /= 3; z /= 3;
              tris.push({ x, z });
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
            }
          });
          const evalAxis = (useX: boolean) => {
            const center = useX ? (minX + maxX) / 2 : (minZ + maxZ) / 2;
            let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
            for (const t of tris) { const a = useX ? t.x : t.z; if (a < center) { if (a < aMin) aMin = a; if (a > aMax) aMax = a; } else { if (a < bMin) bMin = a; if (a > bMax) bMax = a; } }
            return { center, score: Math.max((aMax - aMin) || 0, (bMax - bMin) || 0) };
          };
          const ex = evalAxis(true), ez = evalAxis(false);
          const useX = ex.score >= ez.score;
          const center = useX ? ex.center : ez.center;
          const mkHalf = (keepLeft: boolean) => {
            const clone = src.clone(true);
            clone.traverse((node: any) => {
              if (!node.isMesh || !node.geometry) return;
              try {
                const geo = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
                const pos = geo.attributes.position;
                if (!pos) { node.visible = keepLeft; return; }
                const triCount = Math.floor(pos.count / 3);
                const keepTri: boolean[] = new Array(triCount).fill(false);
                for (let t = 0; t < triCount; t++) {
                  let c = 0;
                  for (let k = 0; k < 3; k++) { const i = t * 3 + k; v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(rootM); c += useX ? v.x : v.z; }
                  c /= 3;
                  if ((c < center) === keepLeft) keepTri[t] = true;
                }
                const idxArr: number[] = [];
                const remap = new Map<number, number>();
                for (let t = 0; t < triCount; t++) {
                  if (!keepTri[t]) continue;
                  for (let k = 0; k < 3; k++) {
                    const vi = t * 3 + k;
                    let ni = remap.get(vi);
                    if (ni === undefined) { ni = remap.size; remap.set(vi, ni); }
                    idxArr.push(ni);
                  }
                }
                if (idxArr.length < 3) { node.visible = false; return; }
                const newGeo = new THREE.BufferGeometry();
                for (const key of Object.keys(geo.attributes)) newGeo.setAttribute(key, (geo.attributes as any)[key].clone());
                newGeo.setIndex(idxArr);
                node.geometry = newGeo;
                node.visible = true;
              } catch { node.visible = keepLeft; }
            });
            return clone;
          };
          return { left: mkHalf(true), right: mkHalf(false) };
        };
        const attach = (model: any, item: EquippedItem, record = true) => {
          model.traverse((c: any) => { if (c.isMesh) c.frustumCulled = false; });
          try { applyForgeGlowToModel(model, (item as any).forgeLevel || 0, { preserveMetal: !!(item as any).keepMetal }); } catch { /* noop */ }
          try {
            const tier = ((item as any).forgeLevel || 0) >= 9 ? 3 : ((item as any).forgeLevel || 0) >= 8 ? 2 : ((item as any).forgeLevel || 0) >= 7 ? 1 : 0;
            if (tier > 0) model.traverse((c: any) => { if (c.isMesh) (Array.isArray(c.material) ? c.material : [c.material]).forEach((mm: any) => applyForgeGlint(mm, tier, 'reflect' as any)); });
          } catch { /* noop */ }
          const transform = resolveModelTransform(item, (cfg as any).gender, (cfg as any).handedness, false) || (item as any).modelTransforms?.common;
          const p = String(item.avatarPart);
          const addTo = (parent: any, defPos: [number, number, number], defRot: [number, number, number], defScale: number) => {
            const s = transform?.scale ?? defScale;
            model.scale.set(s, s, s * (transform?.thickness ?? 1));
            if (transform) { model.position.set(transform.posX, transform.posY, transform.posZ); model.rotation.set(transform.rotX, transform.rotY, transform.rotZ); model.translateY(transform.slide || 0); }
            else { model.position.set(...defPos); model.rotation.set(...defRot); }
            parent.add(model);
          };
          if (['rightHand', 'leftHand', 'hand', 'two_handed', 'pickaxe'].includes(p)) {
            const _isPick = String(item.avatarPart) === 'pickaxe' || /picareta|pickaxe/i.test(String((item as any).itemTitle || '')) || ['tool', 'pickaxe'].includes(String((item as any).itemCategory));
            // Marca o modelo como ITEM DE MÃO (para o controle de "um por vez" varrer a cena).
            model.userData.__handItem = true;
            model.userData.__handCat = _isPick ? 'pickaxe' : (item.itemCategory === 'defense' ? 'shield' : 'weapon');
            if (!record) model.userData.__handBag = true; // veio da mochila (só aparece se equipado)
            if (record) {
              handModels.push({ model, part: p, isPickaxe: _isPick, title: String((item as any).itemTitle || '') }); handModelById.set(String((item as any).itemId || (item as any).docId || ''), model);
            }
          }
          if (['rightHand', 'leftHand', 'hand', 'two_handed', 'pickaxe'].includes(p)) {
            const arm = item.itemCategory === 'defense' ? (isLeftHanded ? player.skin.rightArm : player.skin.leftArm) : (isLeftHanded ? player.skin.leftArm : player.skin.rightArm);
            addTo(arm, [0, -12, 0], [Math.PI / 2, 0, 0], 10);
          } else if (p === 'head' || p === 'face') addTo(player.skin.head, [0, 0, 0], [0, Math.PI, 0], item.minecraftHeadValue ? 9.2 : 16);
          else if (p === 'legs' || p === 'feet') {
            // Calça/bota: prende em CADA PERNA para acompanhar o andar/correr.
            const scale = transform?.scale ?? 16;
            const thickness = transform?.thickness ?? 1;
            // 1) Detecta lados pelo NOME das malhas (como a batalha). 2) Senão, corta pela geometria.
            const classifySide = (node: any): 'left' | 'right' | 'none' => {
              let name = String(node.name || '').toLowerCase();
              let par = node.parent;
              while (par && par.type !== 'Scene') { name += ' ' + String(par.name || '').toLowerCase(); par = par.parent; }
              const isL = /\b(left|esq|esquerda)\b/.test(name) || /(left_leg|boot_left|leg_left|leggings_left|left_pants|left_boot|left_shoe)/.test(name);
              const isR = /\b(right|dir|direita)\b/.test(name) || /(right_leg|boot_right|leg_right|leggings_right|right_pants|right_boot|right_shoe)/.test(name);
              if (isL && !isR) return 'left';
              if (isR && !isL) return 'right';
              const aL = /([_\.\-]l)($|[^a-z])/.test(name) || /\bl[_\.\-]/.test(name);
              const aR = /([_\.\-]r)($|[^a-z])/.test(name) || /\br[_\.\-]/.test(name);
              if (aL && !aR) return 'left';
              if (aR && !aL) return 'right';
              return 'none';
            };
            let hasL = false, hasR = false;
            model.traverse((n: any) => { if (n.isMesh) { const sd = classifySide(n); if (sd === 'left') hasL = true; if (sd === 'right') hasR = true; } });
            const attachToLeg = (obj: THREE.Object3D, leg: any, side: number) => {
              obj.scale.set(scale, scale, scale * thickness);
              if (transform) obj.rotation.set(transform.rotX, transform.rotY, transform.rotZ); else obj.rotation.set(0, 0, 0);
              obj.position.set(0, -16, 0);
              const wrapper = new THREE.Group();
              wrapper.position.set(side * 2, 4, 0); // cancela o pivot da perna
              wrapper.add(obj);
              leg.add(wrapper);
            };
            if (hasL || hasR) {
              // Malhas já separadas esquerda/direita no modelo → usa por NOME.
              const mkSide = (keep: 'left' | 'right') => {
                const clone = model.clone(true);
                clone.traverse((n: any) => { if (n.isMesh) n.visible = (classifySide(n) === keep); });
                return clone;
              };
              attachToLeg(mkSide('left'), player.skin.leftLeg, 1);
              attachToLeg(mkSide('right'), player.skin.rightLeg, -1);
            } else {
              // Modelo em malha única sem nomes → corta pela geometria.
              const halves = splitLegsModel(model, transform?.rotX || 0, transform?.rotY || 0, transform?.rotZ || 0);
              attachToLeg(halves.left, player.skin.leftLeg, 1);
              attachToLeg(halves.right, player.skin.rightLeg, -1);
            }
          } else addTo(player.skin.body, [0, -6, 0], [0, 0, 0], 16);
        };
        for (const item of items) {
          if (!item.gameModelUrl) continue;
          const raw = resolveItemUrl(item.gameModelUrl);
          try {
            if (IMG_EXT_RE.test(raw.split('?')[0])) { const t = resolveModelTransform(item, (cfg as any).gender, (cfg as any).handedness, false); const m = await generateVoxelItemFromImage(raw, item.backColor, t?.curveX || 0, t?.curveY || 0, undefined, 0.12 * (t?.thickness ?? 1)); attach(m, item); }
            else await new Promise<void>(res => loader.load(raw, (g: any) => { attach(g.scene, item); res(); }, undefined, () => res()));
          } catch { /* noop */ }
        }
        // ---- SLOTS DE MÃO: picaretas disponíveis (do PERFIL e da MOCHILA) ----
        {
          // Detecção AMPLA (igual ao resto do POC): avatarPart OU título/categoria.
          const isPick = (i: any) => String(i.avatarPart) === 'pickaxe' || /picareta|pickaxe/i.test(String(i.itemTitle || '')) || ['tool', 'pickaxe'].includes(String(i.itemCategory));
          const itemKey = (i: any) => String(i.itemId || i.docId || i.itemTitle || '');
          const profilePickaxe = items.find(isPick) || null;
          let profilePickaxeId = profilePickaxe ? itemKey(profilePickaxe) : '';
          let profilePickaxeModel = profilePickaxeId ? (handModelById.get(profilePickaxeId) || null) : null;
          // Se o perfil tem picareta mas o modelo não foi anexado (ex.: só imagem), anexa agora.
          if (profilePickaxe && !profilePickaxeModel) {
            const src = (profilePickaxe as any).gameModelUrl || profilePickaxe.imageUrl || '';
            const raw = src ? resolveItemUrl(src) : '';
            if (raw) {
              try {
                if (IMG_EXT_RE.test(raw.split('?')[0])) {
                  const t = resolveModelTransform(profilePickaxe, (cfg as any).gender, (cfg as any).handedness, false);
                  const m = await generateVoxelItemFromImage(raw, profilePickaxe.backColor, t?.curveX || 0, t?.curveY || 0, undefined, 0.12 * (t?.thickness ?? 1));
                  attach(m, profilePickaxe, true); profilePickaxeModel = m;
                } else {
                  await new Promise<void>((res) => loader.load(raw, (g: any) => { attach(g.scene, profilePickaxe, true); profilePickaxeModel = g.scene; res(); }, undefined, () => res()));
                }
              } catch { /* noop */ }
            }
          }
          // TODOS os itens de MÃO do jogador (armas, lanças, picaretas...) — perfil + mochila.
          const weaponModelById = new Map<string, any>();
          const opts: any[] = [];
          const seenW = new Set<string>();
          const addOpt = (item: any, model: any) => {
            const id = itemKey(item);
            if (!id || seenW.has(id)) return;
            seenW.add(id);
            const isP = isPick(item);
            opts.push({ id, title: item.itemTitle || (isP ? 'Picareta' : 'Arma'), imageUrl: item.imageUrl, isPickaxe: isP, value: Math.max(1, Number((item as any).baseAttributeValue) || (isP ? 15 : 20)), rarity: (item as any).rarity, item });
            if (model) weaponModelById.set(id, model);
          };
          const handItems = handInventoryRef.current.filter(i => ['hand', 'rightHand', 'leftHand', 'two_handed', 'pickaxe'].includes(String((i as any).avatarPart)) || isPick(i));
          for (const item of handItems) {
            const id = itemKey(item);
            let model = handModelById.get(id) || null;
            if (!model) {
              const src = (item as any).gameModelUrl || (item as any).imageUrl || '';
              const raw = src ? resolveItemUrl(src) : '';
              if (raw) {
                try {
                  if (IMG_EXT_RE.test(raw.split('?')[0])) {
                    const t = resolveModelTransform(item, (cfg as any).gender, (cfg as any).handedness, false);
                    model = await generateVoxelItemFromImage(raw, (item as any).backColor, t?.curveX || 0, t?.curveY || 0, undefined, 0.12 * (t?.thickness ?? 1));
                    attach(model, item, false); model.visible = false; bagModels.set(id, model);
                  } else {
                    await new Promise<void>((res) => loader.load(raw, (g: any) => { model = g.scene; attach(model, item, false); model.visible = false; bagModels.set(id, model); res(); }, undefined, () => res()));
                  }
                } catch { /* noop */ }
              }
            }
            addOpt(item, model);
          }
          // PICARETAS (para a tecla P e o slot vertical), ordenadas por RARIDADE (maior primeiro).
          const rarityRank = (r: any) => ({ common: 0, comum: 0, uncommon: 1, incomum: 1, rare: 2, raro: 2, epic: 3, epico: 3, 'épico': 3, legendary: 4, lendario: 4, 'lendário': 4 } as any)[String(r || 'common').toLowerCase()] ?? 0;
          const pickaxeOpts = opts.filter(o => o.isPickaxe).sort((a: any, b: any) => rarityRank(b.rarity) - rarityRank(a.rarity));
          handPickaxeOptions = pickaxeOpts;
          setHandOptions(opts);
          // Estado inicial: se o perfil veio com picareta equipada, mostra ela; senão a arma do perfil.
          if (profilePickaxe && profilePickaxeModel) {
            activePickaxeId = profilePickaxeId;
            activePickaxeValue = Math.max(1, Number((profilePickaxe as any).baseAttributeValue) || 15);
            activePickaxeModel = profilePickaxeModel;
            activeWeaponTitle = (profilePickaxe as any).itemTitle || 'Picareta';
            activeWeaponIsPickaxe = true;
            setHandActiveId(profilePickaxeId);
            for (const h of handModels) h.model.visible = (h.model === profilePickaxeModel);
          }
          // Equipar QUALQUER arma: esconde TODOS os modelos de arma (perfil + mochila) e mostra só o escolhido.
          const allWeaponModels = new Set<any>();
          handModels.forEach(h => { if (h.model) allWeaponModels.add(h.model); });
          handModelById.forEach(m => { if (m) allWeaponModels.add(m); });
          bagModels.forEach(m => { if (m) allWeaponModels.add(m); });
          // @ts-ignore
          const hideAllWeapons = () => { allWeaponModels.forEach(m => { try { (m as any).visible = false; } catch { /* noop */ } }); };
          void hideAllWeapons;
          // PERSISTE no perfil (user_items.equipped), como o StudentInventory: equipar troca a arma
          // (duas-mãos substitui tudo; escudo substitui escudo; arma substitui arma/duas-mãos).
          const persistHandEquip = (choice: any) => {
            const uid = (userData as any)?.uid; if (!uid || !choice) return;
            const HAND = ['hand', 'rightHand', 'leftHand', 'two_handed', 'pickaxe'];
            const selDoc = String(choice.docId || '');
            const isTwo = choice.avatarPart === 'pickaxe' || choice.avatarPart === 'two_handed';
            const isDef = choice.itemCategory === 'defense';
            for (const it of handInventoryRef.current) {
              if (!HAND.includes(String((it as any).avatarPart))) continue;
              const did = String((it as any).docId || ''); if (!did) continue;
              let eq: boolean | null = null;
              if (did === selDoc) eq = true;
              else {
                const oTwo = (it as any).avatarPart === 'pickaxe' || (it as any).avatarPart === 'two_handed';
                const oDef = (it as any).itemCategory === 'defense';
                if (isTwo) eq = false;
                else if (isDef) eq = oDef ? false : null;
                else eq = (oTwo || !oDef) ? false : null;
              }
              if (eq !== null) {
                supabase.from('user_items').update({ equipped: eq }).eq('id', did).then(() => {
                  invalidateEquippedItems(uid);
                }, () => {});
              }
            }
          };
          const persistUnequip = (choice: any) => {
            const uid = (userData as any)?.uid; const did = String(choice?.docId || '');
            if (!uid || !did) return;
            supabase.from('user_items').update({ equipped: false }).eq('id', did).then(() => {
              invalidateEquippedItems(uid);
            }, () => {});
          };
          equipHandRef.current = (id: string | null) => {
            const opt = id ? opts.find(o => o.id === id) : null;
            const item: any = opt?.item;
            const isShield = !!(item && item.itemCategory === 'defense');
            const model = id ? (weaponModelById.get(id) || null) : null;
            if (isShield) {
              // ESCUDO (mão oposta): NÃO mexe na arma. Clicar no mesmo desequipa; em outro, troca.
              if (id && activeShieldModel === model) {
                if (activeShieldModel) try { activeShieldModel.visible = false; } catch { /* noop */ }
                activeShieldModel = null; activeShieldId = null;
                try { persistUnequip(item); } catch { /* noop */ }
              } else {
                if (activeShieldModel && activeShieldModel !== model) try { activeShieldModel.visible = false; } catch { /* noop */ }
                activeShieldModel = model; activeShieldId = id;
                if (model) try { model.visible = true; } catch { /* noop */ }
                try { persistHandEquip(item); } catch { /* noop */ }
              }
            } else if (id) {
              // ARMA (ataque/picareta): NÃO mexe no escudo. Clicar na mesma desequipa; em outra, troca.
              if (activePickaxeModel === model) {
                if (model) try { model.visible = false; } catch { /* noop */ }
                activePickaxeModel = null; activePickaxeId = null; activeWeaponTitle = '';
                activePickaxeValue = 0; activeWeaponAtk = 0; activeWeaponWeight = 0; activeWeaponIsPickaxe = false;
                activeWeaponBattleSoundUrl = ''; activeWeaponCriticalSoundUrl = '';
                try { persistUnequip(item); } catch { /* noop */ }
              } else {
                if (activePickaxeModel && activePickaxeModel !== model) try { activePickaxeModel.visible = false; } catch { /* noop */ }
                for (const h of handModels) {
                  if (h.model && h.model !== model && (!activeShieldModel || h.model !== activeShieldModel)) {
                    try { h.model.visible = false; } catch { /* noop */ }
                  }
                }
                activePickaxeModel = model; activePickaxeId = id; activeWeaponTitle = opt?.title || '';
                activeWeaponAtk = opt?.value || statsRef.current.attack;
                activeWeaponWeight = Number((item as any)?.weight) || 0;
                // SÓ a PICARETA quebra como picareta; outras armas usam o PESO (se houver).
                activeWeaponIsPickaxe = !!opt?.isPickaxe;
                activePickaxeValue = opt?.isPickaxe ? (opt?.value || 15) : 0;
                if (model) try { model.visible = true; } catch { /* noop */ }

                // Carrega sons configurados na arma
                const catItem = item ? itemCatalogRef.current.get(String(item.itemId || item.id || '')) : null;
                activeWeaponBattleSoundUrl = (item as any)?.battleSoundUrl || (item as any)?.data?.battleSoundUrl || catItem?.battleSoundUrl || catItem?.storeData?.battleSoundUrl || '';
                activeWeaponCriticalSoundUrl = (item as any)?.criticalSoundUrl || (item as any)?.data?.criticalSoundUrl || catItem?.criticalSoundUrl || catItem?.storeData?.criticalSoundUrl || '';
                if (activeWeaponBattleSoundUrl) sfx.preload(activeWeaponBattleSoundUrl);
                if (activeWeaponCriticalSoundUrl) sfx.preload(activeWeaponCriticalSoundUrl);

                if (!opt?.isPickaxe) {
                  lastNonPickaxeWeaponId = id;
                }
                try { persistHandEquip(item); } catch { /* noop */ }
              }
            } else {
              // id nulo: desequipa arma (mãos livres)
              if (activePickaxeModel) try { activePickaxeModel.visible = false; } catch { /* noop */ }
              for (const h of handModels) {
                if (h.model && (!activeShieldModel || h.model !== activeShieldModel)) {
                  try { h.model.visible = false; } catch { /* noop */ }
                }
              }
              const oldItem = activePickaxeId ? opts.find(o => o.id === activePickaxeId)?.item : null;
              if (oldItem) {
                try { persistUnequip(oldItem); } catch { /* noop */ }
              }
              activePickaxeModel = null; activePickaxeId = null; activeWeaponTitle = '';
              activePickaxeValue = 0; activeWeaponAtk = 0; activeWeaponWeight = 0; activeWeaponIsPickaxe = false;
              activeWeaponBattleSoundUrl = ''; activeWeaponCriticalSoundUrl = '';
            }
            debugPickaxe = false;
            setHandActiveId(activePickaxeId);
            setHandActiveShieldId(activeShieldId);
            callbacks.current.setMsg(id ? `⚔️ ${isShield ? 'Escudo' : 'Arma'} equipado: ${opt?.title || ''}` : '⚔️ Arma desequipada.');
            buildFpWeapon(true); // SEMPRE reconstrói o item da 1ª pessoa (mesmo equipando em 3ª)
          };
        }
        callbacks.current.setMsg('✅ Personagem 3D carregado! Explore o mapa até o BOSS.');
      } catch (e) { console.warn('[MapPoC] player:', e); }
    })();

    // ---- Teclado ----
    const keys = new Set<string>();

    // ---- PICARETA DE DEBUG (tecla P): modelo procedural (unidades do skin), 25 de dano ----
    const makeDebugPickaxe = () => {
      const g = new THREE.Group();
      // Autorado ao longo de +Y (como as armas .glb): após rotX=PI/2 aponta para FRENTE.
      const handle = new THREE.Mesh(new THREE.BoxGeometry(1.6, 14, 1.6), new THREE.MeshStandardMaterial({ color: 0x8a5a2b }));
      handle.position.y = 6; g.add(handle);
      const head = new THREE.Mesh(new THREE.BoxGeometry(12, 2.4, 2.4), new THREE.MeshStandardMaterial({ color: 0xcfd8e3, metalness: 0.7, roughness: 0.3 }));
      head.position.y = 13.2; g.add(head);
      return g;
    };
    const setDebugPickaxe = (on: boolean) => {
      // Picareta de DEBUG é EXCLUSIVA de staff: alunos nunca usam.
      if (!canDebugPickaxe || hasRealPickaxe) on = false;
      debugPickaxe = on;
      for (const h of handModels) h.model.visible = !on;
      const playerObj = viewer.playerObject as any;
      if (on) {
        if (!debugPickaxeObj) debugPickaxeObj = makeDebugPickaxe();
        activePickaxeModel = debugPickaxeObj;
        const arm = playerObj?.skin?.rightArm; if (!arm) return;
        // Na MÃO (fim do braço) e apontando para frente, como a arma equipada.
        debugPickaxeObj.position.set(0, -12, 0); debugPickaxeObj.rotation.set(Math.PI / 2, 0, 0); debugPickaxeObj.scale.setScalar(1);
        arm.add(debugPickaxeObj);
        callbacks.current.setMsg('⛏️ Picareta de DEBUG equipada (fallback — você não tem picareta no inventário).');
      } else {
        if (debugPickaxeObj && debugPickaxeObj.parent) debugPickaxeObj.parent.remove(debugPickaxeObj);
        if (!activePickaxeId) activePickaxeModel = null;
        callbacks.current.setMsg(hasRealPickaxe ? '⛏️ Picareta do inventário equipada.' : '⚔️ Voltou para a espada e o escudo.');
      }
      // Reconstroi o item da 1ª pessoa (espada ↔ picareta).
      if (firstPerson) buildFpWeapon(true);
    };
    // PICARETA: SÓ tem poder se a ferramenta estiver ATIVAMENTE empunhada na mão (ou debug staff).
    const pickaxeActivePower = () => {
      if (activeWeaponIsPickaxe && activePickaxeValue > 0) return activePickaxeValue;
      if (activeWeaponIsPickaxe && activeWeaponAtk > 0) return activeWeaponAtk;
      if (canDebugPickaxe && debugPickaxe) return DEBUG_PICKAXE_DMG;
      return 0;
    };
    const pickDamage = () => pickaxeActivePower();
    // Dano a um QUEBRÁVEL (veio mineral / rocha / parede / porta):
    // A defesa do bloco absorve o dano conforme a fórmula de combate e acertos críticos dobram o dano.
    const breakDamage = (def: number, isCrit = false): { damage: number; isCritical: boolean } => {
      const pd = pickDamage();
      if (pd <= 0) return { damage: 0, isCritical: false };
      const roll = calculatePlayerHitDamage(pd, def, 0, isCrit);
      return { damage: Math.max(1, roll.damage), isCritical: roll.isCritical };
    };

    // Barras de HP 3D para blocos danificados (paredes, rochas, veios minerais)
    type BlockHpBar = { bar: THREE.Group; fg: THREE.Mesh; obj: any; posY: number; gx: number; gz: number };
    const blockHpBars = new Map<any, BlockHpBar>();
    const updateBlockHpBar = (tgt: any) => {
      let b = blockHpBars.get(tgt.obj);
      if (!b) {
        const bar = new THREE.Group();
        const bg = new THREE.Mesh(barBgGeo, new THREE.MeshBasicMaterial({ color: 0x1a0505 }));
        const fg = new THREE.Mesh(barFgGeo, new THREE.MeshBasicMaterial({ color: 0xe67e22 }));
        fg.position.z = 0.01;
        bar.add(bg);
        bar.add(fg);
        const posY = tgt.kind === 'wall' ? (cfgWallHeight + 0.35) : (tgt.kind === 'rock' ? Math.max(1.3, (tgt.obj.baseScale || 1) * 1.35) : 1.35);
        bar.position.set(wx(tgt.gx), posY, wz(tgt.gz));
        scene.add(bar);
        b = { bar, fg, obj: tgt.obj, posY, gx: tgt.gx, gz: tgt.gz };
        blockHpBars.set(tgt.obj, b);
      }
      const frac = Math.max(0, tgt.obj.hp / Math.max(1, tgt.obj.maxHp));
      b.fg.scale.x = frac;
      b.fg.position.x = -(1 - frac) * 0.5;
    };
    const removeBlockHpBar = (obj: any) => {
      const b = blockHpBars.get(obj);
      if (b) {
        try { scene.remove(b.bar); } catch { /* noop */ }
        blockHpBars.delete(obj);
      }
    };

    // Pickups de ITEM do catálogo / CHAVE do cenário (passar por cima coleta).
    type LootPickup = { x: number; z: number; spr: THREE.Sprite; kind: 'item' | 'key'; data: any; taken: boolean; born: number; highlight: boolean };
    const lootPickups: LootPickup[] = [];
    // Anéis de destaque (loot que sai do baú) — pulsam no chão e desaparecem.
    const lootRings: { mesh: THREE.Mesh; born: number }[] = [];
    const spawnHighlightRing = (wpos: THREE.Vector3) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.72, 28), mat);
      ring.rotation.x = -Math.PI / 2; ring.position.set(wpos.x, 0.06, wpos.z); scene.add(ring);
      lootRings.push({ mesh: ring, born: performance.now() });
    };
    // Chaves coletadas nesta exploração (abrem portas "chave").
    const heldKeys = new Set<string>();
    const spawnLootPickup = (gx: number, gz: number, kind: 'item' | 'key', data: any, fallbackColor = 0xffd34d, highlight = false) => {
      const mat = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true });
      const makeKeyTexture = () => {
        try {
          const cv = document.createElement('canvas');
          cv.width = 128; cv.height = 128;
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.beginPath();
            ctx.arc(64, 64, 52, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(234, 179, 8, 0.45)';
            ctx.fill();
            ctx.lineWidth = 6;
            ctx.strokeStyle = '#facc15';
            ctx.stroke();
            ctx.font = '64px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🔑', 64, 66);
            const tex = new THREE.CanvasTexture(cv);
            tex.colorSpace = THREE.SRGBColorSpace;
            return tex;
          }
        } catch { /* noop */ }
        return null;
      };

      if (data.imageUrl) {
        new THREE.TextureLoader().load(data.imageUrl, (t: any) => {
          t.colorSpace = THREE.SRGBColorSpace;
          mat.map = t; mat.needsUpdate = true;
        }, undefined, () => {
          if (kind === 'key') {
            const kt = makeKeyTexture();
            if (kt) mat.map = kt; else mat.color.set(fallbackColor);
          } else {
            mat.color.set(fallbackColor);
          }
          mat.needsUpdate = true;
        });
      } else if (kind === 'key') {
        const kt = makeKeyTexture();
        if (kt) mat.map = kt; else mat.color.set(fallbackColor);
      } else {
        mat.color.set(fallbackColor);
      }
      const spr = new THREE.Sprite(mat);
      spr.scale.set(0.65, 0.65, 1);
      spr.position.set(wx(gx), 0.75, wz(gz));
      scene.add(spr);
      lootPickups.push({ x: gx, z: gz, spr, kind, data, taken: false, born: performance.now(), highlight });
      if (highlight) spawnHighlightRing(spr.position);
    };

    // ---- SEMENTES RARAS ESCONDIDAS NOS CANTOS DIFÍCEIS DO LABIRINTO ----
    {
      const deadEnds: { x: number; z: number }[] = [];
      for (let z = 1; z < ROWS - 1; z++) {
        for (let x = 1; x < COLS - 1; x++) {
          if (occupiedCell(x, z)) continue;
          const distStart = Math.hypot(x - grid.start.x, z - grid.start.z);
          if (distStart < 9) continue;
          let walls = 0;
          if (grid.wall[z]?.[x - 1]) walls++;
          if (grid.wall[z]?.[x + 1]) walls++;
          if (grid.wall[z - 1]?.[x]) walls++;
          if (grid.wall[z + 1]?.[x]) walls++;
          if (walls >= 3) deadEnds.push({ x, z });
        }
      }
      if (deadEnds.length > 0) {
        for (let i = deadEnds.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = deadEnds[i]; deadEnds[i] = deadEnds[j]; deadEnds[j] = tmp;
        }
        const count = Math.min(2, deadEnds.length);
        for (let k = 0; k < count; k++) {
          const seedItem = pickRandomSeedLoot(true);
          if (seedItem) spawnLootPickup(deadEnds[k].x, deadEnds[k].z, 'item', seedItem, 0x22c55e, true);
        }
      }
    }

    const collectPickup = (p: LootPickup) => {
      const world = new THREE.Vector3(wx(p.x), 0.8, wz(p.z));
      if (p.kind === 'key') {
        heldKeys.add(String(p.data.id));
        setHeldKeysCount(heldKeys.size);
        spawnPop(world, '🔑', false);
        callbacks.current.setMsg(`🔑 Chave coletada: ${p.data.name}!`);
        return;
      }
      const eff = p.data.gameEffect || 'none';
      if (eff === 'heal_1_hp' || eff === 'restore_hp') {
        const amt = eff === 'restore_hp' ? Math.max(1, Number(p.data.healAmount) || 5) : 1;
        useConsumableRef.current(amt);
        spawnPop(world, `+${amt} ❤️`, false);
        callbacks.current.setMsg(`💖 ${p.data.title} restaurou ${amt} ❤️!`);
      } else {
        const studentId = userData?.uid;
        spawnPop(world, p.data.title || 'Item', false);
        if (studentId) {
          // Grava o item COMPLETO no inventário (título/tipo/imagem/atributos do catálogo),
          // senão ele vira "Item Desconhecido" sem serventia. ANTES: verifica se há espaço.
          const d = (p.data.storeData || {}) as any;
          const payload: any = {
            ...d,
            itemTitle: p.data.title || d.itemTitle || d.title || 'Item',
            itemDescription: d.itemDescription || d.description || '',
            itemType: d.itemType || d.type || 'other',
            itemImageUrl: p.data.imageUrl || d.itemImageUrl || d.imageUrl || '',
            gameEffect: p.data.gameEffect || d.gameEffect || 'none',
            seedTargetFoodId: d.seedTargetFoodId || (p.data.gameEffect === 'ranch_seed' ? p.data.id : undefined),
            plantVisualType: d.plantVisualType || undefined,
            rarity: d.rarity || p.data.rarity || 'common',
            usableInQuest: d.usableInQuest || false,
            battleSoundUrl: d.battleSoundUrl || '',
            avatarPart: d.avatarPart || null,
            itemCategory: d.itemCategory || 'none',
            quantity: 1,
            giftedBy: 'Cenário',
          };
          (async () => {
            try {
              const effectiveTenantId = tenantIdProp || (userData as any)?.tenantId || (userData as any)?.tenant_id || null;
              const isStackable = ['consumable', 'other', 'ranch'].includes(String(p.data.type || p.data.itemType || ''));
              if (isStackable) {
                const { data: ex } = await supabase
                  .from('user_items')
                  .select('id, data')
                  .eq('student_id', studentId)
                  .eq('item_id', p.data.id)
                  .eq('equipped', false)
                  .limit(10);
                const matchingRow = (ex || []).find((r: any) => {
                  const qty = Number((r.data as any)?.quantity || 1);
                  const sameKind = ((r.data as any)?.gameEffect === 'ranch_seed') === (payload.gameEffect === 'ranch_seed');
                  return sameKind && qty < 99;
                });
                if (matchingRow) {
                  const currentQty = Number((matchingRow.data as any)?.quantity || 1);
                  const updatedData = { ...matchingRow.data, quantity: currentQty + 1 };
                  await supabase.from('user_items').update({ data: updatedData }).eq('id', matchingRow.id);
                  callbacks.current.setMsg(`🎒 ${payload.itemTitle} coletado (x${currentQty + 1})!`);
                  return;
                }
              }
              const bagSpace = await fetchUserInventorySpace(studentId, userData);
              if (bagSpace.free <= 0) {
                callbacks.current.setMsg('🎒 Inventário cheio! Libere espaço para coletar o item.');
                return;
              }
              await supabase.from('user_items').insert({
                student_id: studentId,
                item_id: p.data.id,
                equipped: false,
                data: payload,
                tenant_id: effectiveTenantId
              });
              callbacks.current.setMsg(`🎒 Item coletado: ${payload.itemTitle}!`);
            } catch (err) {
              console.warn('[MapPoC] Falha ao coletar item:', err);
              callbacks.current.setMsg(`🎒 ${payload.itemTitle} coletado!`);
            }
          })();
        } else callbacks.current.setMsg(`🎒 ${p.data.title} coletado!`);
      }
    };
    // LOOT ao quebrar (linkado ao catálogo + moeda ativa + chaves do cenário).
    const dropLoot = (gx: number, gz: number, typeId?: string) => {
      const world = new THREE.Vector3(wx(gx), 1.2, wz(gz));
      // Drops próprios do TIPO de parede (se configurado); senão a tabela do cenário.
      const wt: any = typeId ? cfgWallTypes.find((w: any) => w.id === typeId) : null;
      const table: any[] = (wt?.drops && wt.drops.length) ? wt.drops : cfgLoot;
      const total = table.reduce((s, e) => s + Math.max(0, Number(e.weight) || 0), 0);
      let r = Math.random() * (total || 1);
      let drop = table[table.length - 1];
      for (const e of table) { r -= Math.max(0, Number(e.weight) || 0); if (r <= 0) { drop = e; break; } }
      if (drop.kind === 'coins') {
        const min = Number(drop.min) || 1, max = Number(drop.max) || 10;
        const v = min + Math.floor(Math.random() * (max - min + 1));
        callbacks.current.setCoins(n => n + v);
        spawnPop(world, `+${v} 🪙`, false, 'coin');
        playCoinCollect(coinConfigRef.current?.coinSoundUrl);
      }
      else if (drop.kind === 'item') {
        const item = itemCatalogRef.current.get(String(drop.itemId || ''));
        if (!item) { callbacks.current.setMsg('… o bloco não guardava nada.'); return; }
        spawnLootPickup(gx, gz, 'item', item);
        callbacks.current.setMsg(`💥 O bloco soltou: ${item.title}!`);
      }
      else if (drop.kind === 'key') {
        const key = cfgKeys.find((k: any) => k.id === drop.keyId);
        const hasLockedDoorNeedingKey = doors.some(d => {
          const type = cfgDoorTypes.find((t: any) => t.id === d.typeId) || cfgDoor;
          return type?.openMode === 'key' && String(type?.keyItemId || '') === String(drop.keyId || '');
        });
        const hasLockedChestNeedingKey = chests.some(c => c.isLocked && !c.opened);
        if (!key || (!hasLockedDoorNeedingKey && !hasLockedChestNeedingKey)) {
          // Cenário sem portas ou baús trancados precisando desta chave: solta moedas como recompensa útil
          const min = 1, max = 10;
          const v = min + Math.floor(Math.random() * (max - min + 1));
          callbacks.current.setCoins(n => n + v);
          spawnPop(world, `+${v} 🪙`, false, 'coin');
          playCoinCollect(coinConfigRef.current?.coinSoundUrl);
          callbacks.current.setMsg(`🪙 O bloco soltou ${v} moeda(s)!`);
          return;
        }
        spawnLootPickup(gx, gz, 'key', key, 0xfbbf24);
        callbacks.current.setMsg(`💥 O bloco soltou uma chave: ${key.name}!`);
      }
      else callbacks.current.setMsg('… o bloco não guardava nada.');
      // Monstros que ESTE tipo de parede solta ao ser quebrada.
      const mids: string[] = Array.isArray(wt?.spawnMonsterIds) ? wt.spawnMonsterIds.filter(Boolean) : [];
      if (mids.length) {
        let placed = 0;
        for (let rad = 1; rad <= 3 && placed < mids.length; rad++) {
          for (let dz = -rad; dz <= rad && placed < mids.length; dz++) for (let dx = -rad; dx <= rad && placed < mids.length; dx++) {
            if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
            const cx = gx + dx, cz = gz + dz;
            if (wallAt(cx, cz)) continue;
            if (rocks.some(rr => rr.x === cx && rr.z === cz)) continue;
            if (doors.some(dd => dd.x === cx && dd.z === cz && dd.mesh.visible)) continue;
            addMonster(cx, cz, undefined, mids[placed]); placed++;
          }
        }
        callbacks.current.setMsg('💥 O bloco estava oco… e soltou monstros!');
      }
    };
    // Solta a CHAVE DO BOSS quando o monstro portador morre (SOMENTE se houver porta do boss trancada no cenário).
    const spawnBossKey = (s: { root?: THREE.Group; x: number; z: number }) => {
      const hasActiveBossDoor = doors.some(d => d.typeId === 'boss_door' && !d.open);
      if (!hasActiveBossDoor) return;
      const gx = s.root ? Math.round(s.root.position.x + (COLS - 1) / 2) : s.x;
      const gz = s.root ? Math.round(s.root.position.z + (ROWS - 1) / 2) : s.z;
      spawnLootPickup(gx, gz, 'key', { id: 'boss_key', name: 'Chave do Boss', imageUrl: keyConfigRef.current?.url || '' }, 0xfbbf24, true);
      callbacks.current.setMsg('🔑 A Chave do BOSS caiu! Pegue e abra a porta do chefe!');
    };
    // Solta a CHAVE DO BAÚ quando o monstro portador morre
    const spawnChestKey = (s: { root?: THREE.Group; x: number; z: number; chestKeyId?: string }) => {
      const gx = s.root ? Math.round(s.root.position.x + (COLS - 1) / 2) : s.x;
      const gz = s.root ? Math.round(s.root.position.z + (ROWS - 1) / 2) : s.z;
      const kid = (s as any).chestKeyId || 'chest_key';
      spawnLootPickup(gx, gz, 'key', { id: kid, name: 'Chave do Baú', imageUrl: keyConfigRef.current?.url || '' }, 0x38bdf8, true);
      callbacks.current.setMsg('🗝️ Uma Chave do Baú caiu! Pegue-a para abrir o baú trancado!');
    };
    let playerBleedUntil = 0; let playerBleedTick = 1.0;
    let playerHurtUntil = 0;
    let playerHeartsRun = statsRef.current.startHearts;
    // Estresse do personagem (0-1): sobe ao sofrer dano e cai com o tempo parado.
    // Usado para escolher falas coerentes — fora de ação o estresse zera e o
    // personagem para de falar como se ainda estivesse em batalha.
    let stressRun = 0;
    // Balões de diálogo: fala SÓ em momentos com nexo (dano, crítico, derrota de
    // monstro). Em golpes normais, respeita o estresse atual (que decai parado).
    const maybeSpeak = (event?: 'critical' | 'hurt' | 'victory') => {
      const q = quotesRef.current; if (!q) return;
      const hpPct = statsRef.current.maxHearts ? (playerHeartsRun / statsRef.current.maxHearts) * 100 : 100;
      const text = pickPlayerBattleQuote(q, hpPct, Math.max(0, Math.min(1, stressRun)), event || null);
      if (text) speakBubble(text);
    };
    const ATTACK_COST = 20;
    const ATTACK_MS = 320;
    let fpAttackDur = ATTACK_MS; // duração do golpe na 1ª pessoa (varia por arma)
    let staminaRun = 100;
    let sprintExhausted = false;
    let nextAttackAt = 0;
    let camYaw = 0; // rotação HORIZONTAL da câmera (não permite giro vertical/livre)
    let firstPerson = false; // visão em 1ª pessoa (tecla V)
    let camPitch = 0; // inclinação da câmera (SOMENTE na 1ª pessoa, para teste)
    callbacks.current.setStamina(staminaRun);

    // Números de dano/moeda flutuantes (DOM) projetando a posição 3D na tela.
    const spawnPop = (world: THREE.Vector3, text: string, crit: boolean, kind: 'dmg' | 'miss' | 'coin' = 'dmg') => {
      const v = world.clone().project(camera);
      const left = (v.x * 0.5 + 0.5) * 100, top = (-v.y * 0.5 + 0.5) * 100;
      const id = Math.random().toString(36).slice(2);
      setDamagePops(prev => [...prev, { id, text, crit, kind, left, top }]);
      setTimeout(() => setDamagePops(prev => prev.filter(p => p.id !== id)), 1100);
    };
    // Overlay de CRÍTICO (como a animação de crítico da batalha): 'out' = você acertou, 'in' = você levou.
    const triggerCritFx = (side: 'out' | 'in', msg?: string) => {
      setCritFx({ id: Date.now(), side, msg });
      window.setTimeout(() => setCritFx(null), 900);
    };
    // Reinicia o corte a CADA aperto do Espaço (senão o early-return não repetia o movimento).
    const restartAttack = () => { playerAnim.name = 'attack'; const a = makeAttack(); a.speed = 3.2; playerAnim.current = a; fpAttackDur = firstPerson ? (fpKind === 'pickaxe' ? 640 : fpKind === 'spear' ? 560 : 380) : ATTACK_MS; attackUntil = performance.now() + fpAttackDur; };

    // --- Sons e TINT vermelho de dano (jogador e monstros) ---
    // Fallback sintetizado (WebAudio) garantindo o "assobio" do corte mesmo sem URL configurada.
    let swingCtx: AudioContext | null = null;
    const swingFallback = () => {
      try {
        swingCtx = swingCtx || new ((window as any).AudioContext || (window as any).webkitAudioContext)();
        const ctx = swingCtx; const dur = 0.16;
        if (!ctx) return;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) { const t = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.5); }
        const src = ctx.createBufferSource(); src.buffer = buf;
        const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = 1500; flt.Q.value = 0.9;
        const g = ctx.createGain(); g.gain.value = 0.28;
        src.connect(flt); flt.connect(g); g.connect(ctx.destination); src.start();
      } catch { /* noop */ }
    };
    const playSword = (isCrit: boolean) => {
      let url = isCrit && activeWeaponCriticalSoundUrl ? activeWeaponCriticalSoundUrl : activeWeaponBattleSoundUrl;
      if (!url) {
        if (activeWeaponIsPickaxe) url = rockHitSoundUrl || battleSoundsRef.current.punch;
        else if (activePickaxeId) url = battleSoundsRef.current.fatalSlice || battleSoundsRef.current.punch;
        else url = weapon?.battleSoundUrl || battleSoundsRef.current.fatalSlice || battleSoundsRef.current.punch;
      }
      if (url) playFx(url, 0.8); else { swingFallback(); callbacks.current.pingSfx(); }
    };
    const playMonsterHurtSound = (s?: any, rate = 1.0) => playFx((s && (s.damageSound || s.gruntUrl || '')) || battleSoundsRef.current.punch, 0.8, rate);
    const playerGender = (cfgRef.current as any)?.gender;
    const playPlayerHurtSound = () => playFx(playerGender === 'female' ? playerDamageSoundsRef.current.female : playerDamageSoundsRef.current.male, 0.8);
    // Abre/interage com uma PORTA conforme o modo configurado (livre / chave / desafio).
    const handleDoor = (door: any) => {
      // Porta do BOSS: exige a chave que cai de um monstro do mapa.
      if (door.typeId === 'boss_door') {
        if (heldKeys.has('boss_key')) {
          heldKeys.delete('boss_key');
          setHeldKeysCount(heldKeys.size);
          openDoorRef.current(door.x, door.z);
          callbacks.current.setMsg('🔑 A Chave do Boss abriu a porta! Encare o chefe!');
        } else callbacks.current.setMsg('🔑 Porta do BOSS TRANCADA! Derrote o monstro que carrega a chave.');
        return;
      }
      const type = cfgDoorTypes.find((t: any) => t.id === door.typeId) || cfgDoor;
      const mode = type.openMode || 'challenge';
      const challengeChance = type.challengeChance === undefined ? 1 : Number(type.challengeChance);
      if (mode === 'free') { openDoorRef.current(door.x, door.z); callbacks.current.setMsg('🚪 A porta abriu!'); return; }
      if (mode === 'key') {
        const keyId = String(type.keyItemId || '');
        if (keyId && heldKeys.has(keyId)) {
          heldKeys.delete(keyId);
          setHeldKeysCount(heldKeys.size);
          openDoorRef.current(door.x, door.z);
          callbacks.current.setMsg('🔑 Você usou a chave e a porta abriu!');
        } else if (keyId && ownedItemIdsRef.current.has(keyId)) {
          openDoorRef.current(door.x, door.z);
          callbacks.current.setMsg('🔑 Você usou a chave e a porta abriu!');
        } else callbacks.current.setMsg(`🔑 Esta porta precisa da chave "${keyId}" que você ainda não possui.`);
        return;
      }
      if (Math.random() >= challengeChance) { openDoorRef.current(door.x, door.z); callbacks.current.setMsg('🚪 A porta cedeu sem desafio!'); return; }
      playFx(doorSoundsRef.current.locked || battleSoundsRef.current.punch, 0.8);
      askDoorRef.current(door.x, door.z);
    };
    const RED = new THREE.Color('#ff2b2b');
    const flashMonster = (s: any) => {
      const targetObj = s?.root || s?.visual || s?.mesh;
      if (!targetObj) return;
      targetObj.traverse((c: any) => {
        if (!c.isMesh || !c.material) return;
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((mat: any) => {
          if (!mat) return;
          if (mat.color) {
            if (!mat.userData._origFlash) mat.userData._origFlash = mat.color.clone();
            mat.color.copy(mat.userData._origFlash).lerp(RED, 0.85);
          }
          if (mat.emissive) {
            if (!mat.userData._origEmissive) mat.userData._origEmissive = mat.emissive.clone();
            if (mat.userData._origEmissiveInt === undefined) mat.userData._origEmissiveInt = mat.emissiveIntensity ?? 1;
            mat.emissive.setHex(0xff1111);
            mat.emissiveIntensity = 0.85;
          }
          setTimeout(() => {
            try {
              if (mat.userData._origFlash && mat.color) mat.color.copy(mat.userData._origFlash);
              if (mat.userData._origEmissive && mat.emissive) mat.emissive.copy(mat.userData._origEmissive);
              if (mat.userData._origEmissiveInt !== undefined) mat.emissiveIntensity = mat.userData._origEmissiveInt;
            } catch { /* noop */ }
          }, 240);
        });
      });
    };
    const flashPlayer = () => {
      try {
        (viewer.playerObject as any).traverse((c: any) => {
          if (!c.isMesh) return;
          (Array.isArray(c.material) ? c.material : [c.material]).forEach((mm: any) => {
            if (mm && mm.color) {
              if (!mm.userData._orig) mm.userData._orig = mm.color.clone();
              mm.color.copy(mm.userData._orig).lerp(RED, 0.6);
              setTimeout(() => { try { mm.color.copy(mm.userData._orig); } catch { /* noop */ } }, 260);
            }
          });
        });
      } catch { /* noop */ }
    };
    // Dano recebido pelo JOGADOR → hurt + som + tint vermelho.
    // Última criatura que atacou o jogador (define quem leva o XP ao derrotá-lo).
    let lastPlayerAttacker: Slime | null = null;
    const awardPlayerKill = () => {
      if (lastPlayerAttacker && lastPlayerAttacker.hp > 0) {
        speakMonster(lastPlayerAttacker, 'win');
        // Criatura derrota o JOGADOR → XP cheio (igual p/ monstro e animal), pelo nível do jogador.
        const plvl = Math.max(1, rankIndex + 1);
        gainXp(lastPlayerAttacker, { rewardXp: Math.round(40 * plvl), level: plvl } as any, 1);
        lastPlayerAttacker = null;
      }
    };
    let playerInvulnerableUntil = 0;
    const hurtPlayer = (hearts: number, message: string, force = false) => {
      const now = performance.now();
      // I-Frames (500ms): impede dano simultâneo/duplo no mesmo instante por múltiplos monstros ou projéteis
      if (!force && now < playerInvulnerableUntil) return;
      playerInvulnerableUntil = now + 500;
      playerHeartsRun = Math.max(0, playerHeartsRun - hearts);
      callbacks.current.setPlayerHearts(playerHeartsRun);
      playerHurtUntil = now + 650;
      flashPlayer(); playPlayerHurtSound();
      stressRun = Math.min(1, stressRun + 0.4);
      maybeSpeak('hurt');
      callbacks.current.setMsg(message);
      if (playerHeartsRun <= 0) { awardPlayerKill(); callbacks.current.setDead(true); disposed = true; }
    };

    // Item da 1ª pessoa: usa a MESMA arte (.glb/.png) da arma equipada (ou a picareta de debug).
    let fpBuilt = false;
    // Tipo da arma na 1ª pessoa (espada/lança/picareta têm pose e ataque próprios).
    let fpKind: 'sword' | 'spear' | 'pickaxe' = 'sword';
    const classifyWeapon = (title: string, isPick: boolean): 'sword' | 'spear' | 'pickaxe' => {
      const t = (title || '').toLowerCase();
      if (isPick || /picareta|pickaxe/.test(t)) return 'pickaxe';
      if (/lan[çc]a|spear|pike|javelin|adaga|dagger|katara|estilete|stiletto|tridente|trident/.test(t)) return 'spear';
      return 'sword';
    };
    const addFpModel = (src: any, isPickaxe = false) => {
      const c = src.clone(true);
      c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.setScalar(1);
      c.traverse((ch: any) => { ch.visible = true; });
      c.updateMatrixWorld(true);
      let b = new THREE.Box3().setFromObject(c);
      const dx = b.max.x - b.min.x, dy = b.max.y - b.min.y, dz = b.max.z - b.min.z;
      if (isPickaxe) {
        // PICARETA: o cabo já vem no eixo Y e a cabeça no topo (modelo "chapado" no plano XY).
        // NÃO usar o alinhamento por eixo mais longo (o eixo empata e ela vira "de lado").
        // Gira 90° em torno do CABO: a cabeça fica de PERFIL (vê-se uma ponta por vez no golpe).
        c.rotation.set(0, Math.PI / 2, 0);
      } else if (dx >= dy && dx >= dz) c.rotation.z = Math.PI / 2;
      else if (dz >= dy && dz >= dx) c.rotation.x = -Math.PI / 2;
      c.updateMatrixWorld(true);
      b = new THREE.Box3().setFromObject(c);
      const maxDim = Math.max(0.001, Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z));
      c.scale.multiplyScalar((isPickaxe ? 0.55 : 0.75) / maxDim);
      c.updateMatrixWorld(true);
      b = new THREE.Box3().setFromObject(c);
      // Pivô na EMPUNHADURA (base): o giro do golpe acontece a partir da mão, não do centro.
      c.position.sub(new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2));
      viewModel.add(c);
    };
    const buildFpWeapon = (force = false) => {
      if (fpBuilt && !force) return; fpBuilt = true;
      while (viewModel.children.length) viewModel.remove(viewModel.children[0]);
      if (debugPickaxe && debugPickaxeObj) { fpKind = 'pickaxe'; addFpModel(debugPickaxeObj, true); return; }
      // Picareta ATIVA (perfil/mochila) tem prioridade na 1ª pessoa.
      if (activePickaxeModel) { try { fpKind = classifyWeapon(activeWeaponTitle, false); addFpModel(activePickaxeModel, fpKind === 'pickaxe'); return; } catch { /* noop */ } }
      // Senão, a arma da mão (excluindo picaretas).
      const wm = handModels.find(h => !h.isPickaxe && ['rightHand', 'leftHand', 'hand', 'two_handed'].includes(h.part)) || handModels.find(h => !h.isPickaxe) || null;
      if (wm?.model) { try { fpKind = classifyWeapon(wm.title, wm.isPickaxe); addFpModel(wm.model, fpKind === 'pickaxe'); return; } catch { /* noop */ } }
      fpKind = 'sword';
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.7, 0.05), new THREE.MeshStandardMaterial({ color: 0xcfd8e3, metalness: 0.8, roughness: 0.25 }));
      blade.position.y = 0.35; viewModel.add(blade);
    };

    // Botão/slot de picareta (desktop e mobile) alterna arma ↔ picareta.
    pickaxeToggleRef.current = () => {
      // Preferência: PICARETA real (perfil/mochila). Sem nenhuma → fallback de debug (só staff).
      if (handPickaxeOptions.length > 0) {
        // A tecla P busca uma PICARETA no inventário e equipa (a de maior raridade). Se já
        // houver uma picareta ativa, desequipa (volta para a arma padrão).
        const activeIsPick = !!activePickaxeId && handPickaxeOptions.some((o: any) => o.id === activePickaxeId);
        equipHandRef.current(activeIsPick ? (lastNonPickaxeWeaponId || null) : handPickaxeOptions[0].id);
        return;
      }
      setDebugPickaxe(!debugPickaxe);
    };

    // Abre um BAÚ aplicando o LOOT configurado no cenário (ou moedas 1..10 no padrão).
    const rollEntry = (table: any[]) => {
      const total = table.reduce((s, e) => s + Math.max(0, Number(e.weight) || 0), 0) || 1;
      let r = Math.random() * total; let pick = table[table.length - 1];
      for (const e of table) { r -= Math.max(0, Number(e.weight) || 0); if (r <= 0) { pick = e; break; } }
      return pick;
    };
    const applyEntry = async (entry: any, world: THREE.Vector3, highlight = false): Promise<{ text: string; item?: any; coins?: number }> => {
      const kind = entry?.kind;
      if (kind === 'coins') {
        const min = Number(entry.min) || 1, max = Number(entry.max) || 10;
        const v = min + Math.floor(Math.random() * (max - min + 1));
        callbacks.current.setCoins(n => n + v);
        spawnPop(world, `+${v} 🪙`, false, 'coin');
        playCoinCollect(coinConfigRef.current?.coinSoundUrl);
        if (highlight) spawnHighlightRing(world);
        return { text: `+${v} 🪙`, coins: v };
      }
      if (kind === 'item') {
        let item = itemCatalogRef.current.get(String(entry.itemId));
        if (!item && entry.itemId) {
          try {
            const { data } = await supabase.from('store_items').select('*').eq('id', entry.itemId).maybeSingle();
            if (data) {
              const d = typeof data.data === 'string' ? JSON.parse(data.data) : (data.data || {});
              item = {
                id: data.id,
                title: data.name || data.title || d.title || data.id,
                imageUrl: data.image_url || data.imageUrl || d.imageUrl || d.image_url || '',
                gameEffect: data.gameEffect || d.gameEffect || 'none',
                type: data.type || d.type || 'item',
                rarity: data.rarity || d.rarity || 'common',
                storeData: d,
              };
              itemCatalogRef.current.set(String(item.id), item);
            }
          } catch { /* noop */ }
        }
        if (item) {
          spawnLootPickup(Math.round(playerPos.x), Math.round(playerPos.z), 'item', item, 0xffd34d, highlight);
          return { text: `📦 ${item.title || 'item'}`, item };
        }
        return { text: '' };
      }
      return { text: '' };
    };
    const openChest = async (chest: any) => {
      if (chest.opened) {
        callbacks.current.setMsg('📦 Este baú já foi aberto.');
        return;
      }
      if (chest.isLocked) {
        const hasKey = (chest.keyId && heldKeys.has(chest.keyId)) || heldKeys.has('chest_key') || (chest.keyId && ownedItemIdsRef.current.has(chest.keyId));
        if (!hasKey) {
          playFx(doorSoundsRef.current.locked || battleSoundsRef.current.punch, 0.8);
          callbacks.current.setMsg('Trancado. Necessita de uma chave.');
          const world = new THREE.Vector3(wx(chest.x), 1.0, wz(chest.z));
          spawnPop(world, '🔒 Trancado', false, 'miss');
          return;
        }
        // Consome a chave correspondente ou genérica de baú
        if (chest.keyId && heldKeys.has(chest.keyId)) heldKeys.delete(chest.keyId);
        else heldKeys.delete('chest_key');
        setHeldKeysCount(heldKeys.size);
        chest.isLocked = false;
        if (chest.lockVisual) {
          try {
            chest.mesh.remove(chest.lockVisual);
            (chest.lockVisual.material as any)?.dispose?.();
            chest.lockVisual = undefined;
          } catch { /* noop */ }
        }
      }

      chest.opened = true;
      if (typeof chest.openAnim === 'function') {
        try { chest.openAnim(); } catch { /* noop */ }
      }

      playFx(chestConfigRef.current?.chestAudioUrl || battleSoundsRef.current.punch, 0.85);
      const world = new THREE.Vector3(wx(chest.x), 1.0, wz(chest.z));
      // Tabela do baú: por ÍNDICE (chestConfigs[idx]) com fallback para a padrão (chestConfig.loot ou itemIds).
      const cfgs: any[] = Array.isArray(sc.chestConfigs) ? sc.chestConfigs : [];
      const idx = Number(chest.idx);
      const perChestConfig = (Number.isFinite(idx) && cfgs[idx]) ? cfgs[idx] : null;

      let table: any[] | null = null;
      if (perChestConfig) {
        if (Array.isArray(perChestConfig.loot) && perChestConfig.loot.length > 0) {
          table = perChestConfig.loot;
        } else if (Array.isArray(perChestConfig.itemIds) && perChestConfig.itemIds.filter(Boolean).length > 0) {
          table = perChestConfig.itemIds.filter(Boolean).map((id: string) => ({ kind: 'item', itemId: id, weight: 10 }));
        }
      }
      if (!table) {
        if (Array.isArray(cfgChestConfig.loot) && cfgChestConfig.loot.length > 0) {
          table = cfgChestConfig.loot;
        } else if (Array.isArray(cfgChestConfig.itemIds) && cfgChestConfig.itemIds.filter(Boolean).length > 0) {
          table = cfgChestConfig.itemIds.filter(Boolean).map((id: string) => ({ kind: 'item', itemId: id, weight: 10 }));
        }
      }

      const rewardItems: any[] = [];
      let rewardCoins = 0;
      if (table && table.length > 0) {
        const entry = rollEntry(table);
        const res = await applyEntry(entry, world, true);
        if (res.coins) rewardCoins = res.coins;
        if (res.item) {
          rewardItems.push({
            title: res.item.title,
            imageUrl: res.item.imageUrl,
            rarity: (res.item as any).rarity || 'common',
            quantity: 1,
          });
        }
        callbacks.current.setMsg(`🎁 Baú aberto! ${res.text}`.trim());
      } else {
        const v = 1 + Math.floor(Math.random() * 10);
        callbacks.current.setCoins(n => n + v);
        spawnPop(world, `+${v} 🪙`, false, 'coin');
        spawnHighlightRing(world);
        rewardCoins = v;
        callbacks.current.setMsg(`🎁 Baú aberto! +${v} 🪙`);
      }
      // Overlay de RECOMPENSA (baú aberto + itens em círculos por raridade + tooltip).
      try { callbacks.current.setChestReward({ items: rewardItems, coins: rewardCoins }); } catch { /* noop */ }
    };

    // Interação por TOQUE/CLIQUE (mobile): porta/baú ou alterna a picareta.
    interactRef.current = () => {
      const gx = Math.round(playerPos.x), gz = Math.round(playerPos.z);
      const door = doors.find(d => d.mesh.visible && Math.abs(d.x - gx) + Math.abs(d.z - gz) <= 1);
      if (door) { handleDoor(door); return; }
      const chest = chests.find(c => c.mesh.visible && !c.opened && (
        Math.abs(c.x - gx) + Math.abs(c.z - gz) <= 1 ||
        Math.hypot(playerPos.x - c.x, playerPos.z - c.z) <= Math.max(1.5, (0.42 * (c.scale || 1)) + 1.1)
      )) || chests.find(c => c.mesh.visible && (
        Math.abs(c.x - gx) + Math.abs(c.z - gz) <= 1 ||
        Math.hypot(playerPos.x - c.x, playerPos.z - c.z) <= Math.max(1.5, (0.42 * (c.scale || 1)) + 1.1)
      ));
      if (chest) { openChest(chest); return; }
      // RESGATE DE PET PERDIDO / FUGIDO: aproxima e resgata preservando cor, acessórios, nome e treino!
      const nearStray = slimes.find(o => o.strayPetRecord && o.hp > 0 && Math.hypot(o.root.position.x - wx(gx), o.root.position.z - wz(gz)) <= 3.2);
      if (nearStray && nearStray.strayPetRecord && userData?.uid) {
        const stray = nearStray.strayPetRecord;
        nearStray.strayPetRecord = undefined;
        rescueRunawayPet(stray, userData.uid, userData.name || 'Explorador')
          .then(restored => {
            removeAnimal(nearStray);
            callbacks.current.setMsg(`🎉 Você resgatou ${restored.name || restored.species_name || 'o pet perdido'} (Treino ${restored.training || 0}% e acessórios preservados)! Ele foi enviado para o seu Rancho.`);
          })
          .catch(() => {
            callbacks.current.setMsg('❌ Não foi possível resgatar o pet neste momento.');
          });
        return;
      }
      // DOMESTICAÇÃO: animal domesticável por perto → tenta; animal SEGUINDO → alimenta.
      const nearTame = slimes.find(o => o.isAnimal && o.hp > 0 && !o.following && baitable(o) && Math.hypot(o.root.position.x - wx(gx), o.root.position.z - wz(gz)) <= 3);
      if (nearTame) { if (tameAttempt(nearTame)) return; }
      const nearFollow = slimes.find(o => o.isAnimal && o.hp > 0 && o.following && Math.hypot(o.root.position.x - wx(gx), o.root.position.z - wz(gz)) <= 3);
      if (nearFollow) { if (feedFollowing(nearFollow)) return; }
      const breakNear = rocks.some(r => r.hp > 0 && r.mesh.visible && Math.hypot(wx(r.x) - wx(gx), wz(r.z) - wz(gz)) <= 1.4)
        || hazards.some(h => h.hp > 0 && h.mesh.visible && Math.hypot(wx(h.x) - wx(gx), wz(h.z) - wz(gz)) <= 1.4)
        || doors.some(d => d.hp > 0 && d.mesh.visible && Math.hypot(wx(d.x) - wx(gx), wz(d.z) - wz(gz)) <= 1.4);
        if (breakNear || IS_TOUCH) pickaxeToggleRef.current();
    };

    // ---- VEIOS MINERAIS: encolher conforme o dano + drops + cooldown ----
    const onVeinHit = (obj: any, gx: number, gz: number) => {
      if (!obj || !obj.isVein) return;
      const frac = Math.max(0, obj.hp / Math.max(1, obj.maxHp));
      try { obj.mesh.scale.setScalar((obj.baseScale || 1) * (0.35 + 0.65 * frac)); } catch { /* noop */ }
      const iid = String(obj.dropItemId || '');
      if (!iid || Math.random() >= 0.10) return; // 10% por golpe
      const item = itemCatalogRef.current.get(iid);
      if (!item) return;
      const dmin = Number(obj.dropMin) || 1, dmax = Number(obj.dropMax) || 7;
      const q = dmin + Math.floor(Math.random() * (dmax - dmin + 1));
      for (let k = 0; k < q; k++) spawnLootPickup(gx + (Math.floor(Math.random() * 3) - 1), gz + (Math.floor(Math.random() * 3) - 1), 'item', item, 0xffd34d, true);
    };
    const onVeinDepleted = (obj: any) => {
      if (!obj || !obj.isVein) return;
      // Drop OPCIONAL ao ESGOTAR o veio (item definido no cadastro do veio).
      const did = String(obj.depleteItemId || '');
      if (did) {
        const it = itemCatalogRef.current.get(did);
        if (it) {
          const q = Math.max(1, Number(obj.depleteQty) || 1);
          const gx = Math.round(obj.mesh.position.x + (COLS - 1) / 2);
          const gz = Math.round(obj.mesh.position.z + (ROWS - 1) / 2);
          for (let k = 0; k < q; k++) spawnLootPickup(gx, gz, 'item', it, 0xffd34d, true);
          callbacks.current.setMsg(`💎 O veio esgotado soltou: ${it.title}${q > 1 ? ` x${q}` : ''}!`);
        }
      }
      const key = String(obj.veinCooldownKey || ''), mid = String(obj.veinModelId || '');
      if (!key || !mid) return;
      try {
        const cd = JSON.parse(localStorage.getItem(key) || '{}') || {};
        const spawnedSame = rocks.filter((r: any) => r.isVein && String(r.veinModelId) === mid).length;
        cd[mid] = Date.now() + Math.max(1, spawnedSame) * 3600_000; // 1h por veio (dobra se 2 do mesmo tipo)
        localStorage.setItem(key, JSON.stringify(cd));
      } catch { /* noop */ }
      callbacks.current.setMsg('💎 Veio mineral esgotado! Ele volta a nascer neste cenário após o resfriamento.');
    };

    // ---- DOMESTICAÇÃO de animais ----
    const baitForAnimal = (s: Slime): any | null => {
      if (!s?.isAnimal || !s.favoriteFoodIds || !s.favoriteFoodIds.length) return null;
      for (const [k, f] of feedItemsRef.current) { if (s.favoriteFoodIds.includes(String(f.itemId))) return { ...f, _uid: k }; }
      return null;
    };
    const consumeBait = async (f: any) => {
      try {
        const { data: row } = await supabase.from('user_items').select('data').eq('id', f.userItemId).maybeSingle();
        const cur = Number((row as any)?.data?.quantity) || 1;
        const q = Math.max(0, cur - 1);
        if (q <= 0) { await supabase.from('user_items').delete().eq('id', f.userItemId); feedItemsRef.current.delete(f._uid); }
        else { await supabase.from('user_items').update({ data: { ...((row as any)?.data || {}), quantity: q } }).eq('id', f.userItemId); f.qty = q; }
      } catch { /* noop */ }
    };
    const hasBasics = () => ['food_trough', 'water_trough', 'hay'].every(k => ranchKindsRef.current.includes(k));
    const spawnTameRing = (gx: number, gz: number) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 28), mat);
      ring.rotation.x = -Math.PI / 2; ring.position.set(wx(gx), 0.07, wz(gz)); scene.add(ring);
      return ring;
    };
    const pickFarValidCell = (fx: number, fz: number): { x: number; z: number } | null => {
      let best: any = null; let bestD = -1;
      for (let i = 0; i < 300; i++) {
        const x = Math.floor(rnd(1, COLS - 1)), z = Math.floor(rnd(1, ROWS - 1));
        if (grid.wall[z]?.[x]) continue;
        if ((x === grid.start.x && z === grid.start.z) || (x === grid.end.x && z === grid.end.z)) continue;
        if (occupiedCell(x, z)) continue;
        const d = Math.hypot(x - fx, z - fz);
        if (d > bestD) { bestD = d; best = { x, z }; }
      }
      return bestD >= 8 ? best : null;
    };
    const domesticate = async (s: Slime): Promise<boolean> => {
      if (!hasBasics()) { callbacks.current.setMsg('🏠 O rancho precisa de 1 cocho de comida, 1 bebedouro e palha para domesticar!'); return false; }
      const wg = s.wildGenome || rollWildAnimalGenome({ speciesName: s.name });
      const stats = {
        hp: Math.round(s.maxHp),
        attack: Math.round(s.atkPower || 10),
        defense: Math.round(s.defense || 0),
        evasion: Math.round(s.evasion || 0),
        critChance: Math.round(s.critChance || 5),
        speed: s.moveSpeed || 1,
        attackSpeed: s.attackInterval ? Math.round((1 / s.attackInterval) * 100) / 100 : 1,
        appearance: wg.appearance,
        genetics: wg.genetics,
        injuries: wg.injuries,
      };
      const tier = lineageLabel(wg.genetics.lineageTier);
      const injSummary = wg.injuries.length > 0
        ? ` Cicatrizes: ${wg.injuries.map(i => `${i.label} (${i.outcome === 'hardened' ? 'Superação' : 'Debilitado'})`).join('; ')}.`
        : '';
      const hist = [{
        at: new Date().toISOString(),
        type: 'record',
        text: `Domesticado na natureza com ${formatPetAgeShort(wg.initialAgeDays)} de idade · ${tier.label} (${wg.genetics.qualityPct}%) · Porte ${(wg.genetics.sizeScale * 100).toFixed(0)}%.${injSummary}`,
      }];
      try {
        await supabase.from('pets').insert({
          student_id: userData?.uid, tenant_id: userData?.tenantId || null,
          animal_model_id: s.monsterId || null, species_name: s.name || 'Animal', name: s.name || 'Animal',
          level: Math.max(1, Number(s.level) || 1), xp: 0, relationship: 1, hunger: 12.5, thirst: 12.5, interaction: 12.5, training: 0,
          state: 'ranch', equipped: false, stats, history: hist,
        });
        callbacks.current.setMsg(`🎉 Você domesticou ${s.name || 'o animal'} (${tier.label}, ${formatPetAgeShort(wg.initialAgeDays)})! Ele foi para o seu rancho.`);
        return true;
      } catch {
        callbacks.current.setMsg('❌ Não foi possível enviar ao rancho (rode a migration_pets.sql no Supabase).');
        return false;
      }
    };
    const removeAnimal = (s: Slime) => { s.hp = 0; try { s.root.visible = false; s.bar.visible = false; if (s.label) s.label.visible = false; if (s.tameBalloon) s.tameBalloon.visible = false; if (s.tameRing) scene.remove(s.tameRing); s.tameRing = undefined; } catch { /* noop */ } };
    const startFollowing = (s: Slime) => {
      s.following = true; s.hostile = false; s.initX = s.x; s.initZ = s.z; s.followFedAt = performance.now() + 8000;
      const dest = pickFarValidCell(Math.round(playerPos.x), Math.round(playerPos.z));
      if (dest) { s.tameTarget = dest; s.tameRing = spawnTameRing(dest.x, dest.z); }
      callbacks.current.setMsg(`💭 ${s.name || 'O animal'} começou a te seguir! Leve-o até o ponto amarelo e dê ração no caminho para ele não perder o interesse.`);
    };
    const baitable = (s: Slime) => !!s.isAnimal && !s.following && s.hp > 0 && !!baitForAnimal(s);
    const tameAttempt = (s: Slime): boolean => {
      if (!baitable(s)) return false;
      if (!hasBasics()) { callbacks.current.setMsg('🏠 Sem as condições básicas do rancho (cocho de comida, bebedouro e palha) você não consegue domesticar.'); return true; }
      const bait = baitForAnimal(s);
      // Animais debilitados na selva buscam proteção mais facilmente!
      const acceptRate = s.wildGenome?.isDebilitated ? 0.65 : 0.45;
      if (Math.random() < acceptRate) { startFollowing(s); if (bait) consumeBait(bait); }
      else {
        callbacks.current.setMsg(`💭 ${s.name || 'O animal'} não se interessou...`);
        // Neutro/agressivo pode atacar; senão foge para longe.
        const aggressive = (s.aggression && s.aggression !== 'peaceful');
        if (aggressive && Math.random() < 0.5) { s.hostile = true; try { (s.fg.material as THREE.MeshBasicMaterial).color.set(0xdd3333); } catch { /* noop */ } callbacks.current.setMsg(`😠 ${s.name || 'O animal'} ficou hostil!`); }
        else { s.fleeMode = true; s.fleeTimer = 6; }
      }
      return true;
    };
    // Alimenta o pet que está SEGUINDO (mantém o interesse).
    const feedFollowing = (s: Slime): boolean => {
      const bait = baitForAnimal(s);
      if (!bait) return false;
      s.followFedAt = performance.now() + 8000;
      consumeBait(bait);
      callbacks.current.setMsg(`🍖 Você deu ${bait.title || 'ração'} — ${s.name || 'o animal'} continua interessado!`);
      return true;
    };


    // Executa a animação e reação física de esquiva ágil do monstro
    const triggerMonsterDodge = (target: any, fromX: number, fromZ: number) => {
      if (!target || !target.root) return;
      const mpx = target.root.position.x;
      const mpz = target.root.position.z;
      const dx = mpx - fromX;
      const dz = mpz - fromZ;
      const dist = Math.hypot(dx, dz) || 1;
      const fx = dx / dist;
      const fz = dz / dist;

      // Direção lateral da esquiva: perpendicular ao vetor do ataque
      const side = Math.random() < 0.5 ? 1 : -1;
      target.dodgeSideSign = side;
      target.dodgeDirX = -fz * side;
      target.dodgeDirZ = fx * side;
      target.dodgeBackX = fx;
      target.dodgeBackZ = fz;
      target.dodgeTimer = 0.45;
      target.dodgeTotal = 0.45;

      // Interrompe bote/ataque e aplica pausa ágil
      target.lunge = 0;
      target.lungeHit = true;
      target.stagger = 0.45;
      target.attackCd = Math.max(target.attackCd || 0, 0.75);

      // Clipe de animação nativo de esquiva (se houver no modelo GLB)
      if (target.mixer && target.clips?.dodge) {
        try {
          if (target.animAction) (target.animAction as any).stop();
          const act = (target.mixer as any).clipAction(target.clips.dodge);
          target.animAction = act;
          target.anim = { current: 'dodge', t: 0 };
          act.reset();
          act.setLoop(THREE.LoopOnce, 1);
          act.clampWhenFinished = true;
          act.play();
        } catch { /* noop */ }
      }

      const dodgeSnd = (battleSoundsRef.current as any).dodge || battleSoundsRef.current.punch;
      playFx(dodgeSnd, 0.85, 1.6);
      spawnPop(new THREE.Vector3(target.root.position.x, target.root.position.y + 1.5, target.root.position.z), '💨 Esquiva!', false, 'miss');
      callbacks.current.setMsg('💨 O monstro esquivou do seu golpe com agilidade!');
    };

    const doAttack = () => {
      const now = performance.now();
      if (now < nextAttackAt) return;
      if (staminaRun < ATTACK_COST) { callbacks.current.setMsg('😮‍💨 Exausto! Pare um instante para recuperar o vigor.'); return; }
      nextAttackAt = now + ATTACK_MS;
      staminaRun = Math.max(0, staminaRun - ATTACK_COST);
      callbacks.current.setStamina(staminaRun);
      restartAttack();
      playSword(false); // som da espada em TODO ataque (mesmo errando)
      const pwx = wx(playerPos.x), pwz = wz(playerPos.z);
      const pgx = Math.round(playerPos.x), pgz = Math.round(playerPos.z);
      let target: any = null; let bestEdgeDist = 1.65;
      for (const s of slimes) {
        if (s.hp <= 0 || s.dead || s.dying) continue;
        const dd = Math.hypot(s.root.position.x - pwx, s.root.position.z - pwz);
        const targetRadius = ((s.isBoss ? 0.95 : (s.isAnimal ? 0.42 : 0.38)) * (s.root.scale.x || 1));
        const edgeDist = Math.max(0, dd - targetRadius);
        if (edgeDist >= bestEdgeDist) continue;
        const sgx = Math.round(s.root.position.x + (COLS - 1) / 2), sgz = Math.round(s.root.position.z + (ROWS - 1) / 2);
        if (!losClear(pgx, pgz, sgx, sgz)) continue;
        bestEdgeDist = edgeDist; target = s;
      }
      if (target) {
        const isCrit = Math.random() * 100 < statsRef.current.critChance;
        if (isCrit) playSword(true);
        const atkPower = activeWeaponAtk > 0 ? activeWeaponAtk : statsRef.current.attack; // dano da ARMA EQUIPADA
        const roll = calculatePlayerHitDamage(atkPower, target.defense, target.evasion, isCrit);
        if (roll.isEvasion) {
          triggerMonsterDodge(target, pwx, pwz);
          return;
        }
        if ((target as any).isBoss) {
          // Atacar o boss abre a PERGUNTA (o dano ao chefe só sai depois de acertar).
          openBossQuestion('player');
          return;
        }
        target.hp -= roll.damage;
        if (!target.isAnimal) (target as any).provoked = true; // marcou o monstro (afeta neutral)
        flashMonster(target);
        playMonsterHurtSound(target);
        speakMonster(target, 'hurt');
        // STAGGER & HURT & RECUO (bloqueia contra-ataque imediato e empurra para trás)
        target.stagger = 0.55;
        target.hurtTimer = 0.35;
        target.attackCd = Math.max(target.attackCd || 0, 0.85);
        target.lunge = 0;
        target.lungeHit = true;
        {
          const kdx = target.root.position.x - pwx, kdz = target.root.position.z - pwz;
          const kd = Math.hypot(kdx, kdz) || 1;
          target.kb = 0.45;
          target.kbx = kdx / kd;
          target.kbz = kdz / kd;
        }
        if (weaponEffect && !debugPickaxe && Math.random() < weaponEffectChance) {
          if (['poison', 'bleed', 'burn', 'electric', 'freeze'].includes(weaponEffect as string)) applyStatus(target, weaponEffect as any);
        }
        spawnPop(new THREE.Vector3(target.root.position.x, target.root.position.y + 1.5, target.root.position.z), `-${roll.damage}`, roll.isCritical);
        if (roll.isCritical) triggerCritFx('out', `💥 CRÍTICO! -${roll.damage}`);
        maybeSpeak(roll.isCritical ? 'critical' : undefined);
        callbacks.current.setMsg(`${roll.isCritical ? '💥 CRÍTICO! ' : '⚔️ '}Acertou o monstro! -${roll.damage} HP${weaponEffect ? ` (${weaponEffect})` : ''}`);
        if (target.hp <= 0) {
          callbacks.current.setMsg(target.isAnimal ? '💥 Animal abatido!' : '💥 Monstro derrotado!');
          callbacks.current.setCoins(n => n + 5);
          maybeSpeak('victory');
          triggerMonsterDefeat(target);
        }
        return;
      }
      const pgx2 = Math.round(playerPos.x), pgz2 = Math.round(playerPos.z);
      type Cand = { obj: any; kind: 'rock' | 'hazard' | 'wall' | 'door' | 'tree'; gx: number; gz: number; dist: number; color: number; key?: string };
      const cands: Cand[] = [];
      for (const rk of rocks) {
        if (rk.hp <= 0 || !rk.mesh.visible) continue;
        const dd = Math.hypot(wx(rk.x) - pwx, wz(rk.z) - pwz);
        const rkRadius = 0.42 * (Number(rk.sizeScale || (rk as any).baseScale) || 1);
        const edgeDist = Math.max(0, dd - rkRadius);
        if (edgeDist < 1.45 && losClear(pgx2, pgz2, rk.x, rk.z)) cands.push({ obj: rk, kind: 'rock', gx: rk.x, gz: rk.z, dist: edgeDist, color: 0x9c8a7a });
      }
      for (const hz of hazards) {
        if (hz.hp <= 0 || !hz.mesh.visible) continue;
        const dd = Math.hypot(wx(hz.x) - pwx, wz(hz.z) - pwz);
        const hzRadius = 0.40 * (Number((hz as any).scale) || 1);
        const edgeDist = Math.max(0, dd - hzRadius);
        if (edgeDist < 1.45 && losClear(pgx2, pgz2, hz.x, hz.z)) cands.push({ obj: hz, kind: 'hazard', gx: hz.x, gz: hz.z, dist: edgeDist, color: 0x2f9e44 });
      }
      for (const d of doors) {
        if (d.hp <= 0 || !d.mesh.visible) continue;
        const dd = Math.hypot(wx(d.x) - pwx, wz(d.z) - pwz);
        if (dd < 1.95 && losClear(pgx2, pgz2, d.x, d.z)) cands.push({ obj: d, kind: 'door', gx: d.x, gz: d.z, dist: dd, color: 0x8b5a2b });
      }
      for (const [wk, wc] of wallCells) {
        if (wc.hp <= 0) continue;
        const [wxg, wzg] = wk.split(',').map(Number);
        const dd = Math.hypot(wx(wxg) - pwx, wz(wzg) - pwz);
        if (dd < 1.95 && losClear(pgx2, pgz2, wxg, wzg)) cands.push({ obj: wc, kind: 'wall', gx: wxg, gz: wzg, dist: dd, color: parseInt(theme.wall.replace('#', ''), 16), key: wk });
      }
      for (const tr of trees) {
        if (tr.hp <= 0 || !tr.mesh.visible) continue;
        const dd = Math.hypot(wx(tr.x) - pwx, wz(tr.z) - pwz);
        if (dd < 1.7 && losClear(pgx2, pgz2, tr.x, tr.z)) cands.push({ obj: tr, kind: 'tree', gx: tr.x, gz: tr.z, dist: dd, color: 0x6b4423 });
      }
      cands.sort((a, b) => a.dist - b.dist);
      const tgt = cands[0];
      if (tgt) {
        if (tgt.kind === 'tree') {
          const hasAxeEquipped = /machado|\baxe\b/i.test(activeWeaponTitle || '') || (canDebugPickaxe && debugPickaxe);
          if (!hasAxeEquipped) {
            callbacks.current.setMsg('🪓 Equipe um Machado (Loja) para cortar árvores e obter troncos para o Rancho!');
            return;
          }
          const isCrit = Math.random() * 100 < statsRef.current.critChance;
          const baseChop = Math.max(20, activeWeaponAtk > 0 ? activeWeaponAtk : 22);
          const dmg = isCrit ? Math.round(baseChop * 1.8) : baseChop;
          tgt.obj.hp = Math.max(0, tgt.obj.hp - dmg);
          playFx(battleSoundsRef.current.punch, 0.85, 0.85);
          spawnPop(new THREE.Vector3(wx(tgt.gx), 1.8, wz(tgt.gz)), isCrit ? `🪓 CRÍTICO -${dmg}` : `🪓 -${dmg}`, isCrit);
          if (tgt.obj.hp <= 0) {
            removeBlockHpBar(tgt.obj);
            tgt.obj.mesh.visible = false;
            treeCells.delete(`${tgt.gx},${tgt.gz}`);
            gatheredTodaySet.add(tgt.obj.resourceId);
            spawnShatter(tgt.gx, tgt.gz, 0x6b4423, 12);
            const dropTotal = Math.max(1, Number(tgt.obj.logCount) || 2);
            for (let l = 0; l < dropTotal; l++) {
              spawnGroundMaterial(`${tgt.obj.resourceId}_log_${l}`, 'woodLogs', 1, tgt.gx, tgt.gz);
            }
            if (userData?.uid) {
              addRanchMaterialsDelta(
                userData.uid,
                tenantIdProp || (userData as any)?.tenantId || (userData as any)?.tenant_id || null,
                { woodLogs: 0 },
                { scenarioKey: scenarioGatherKey, resourceId: tgt.obj.resourceId }
              ).catch(() => {});
            }
            callbacks.current.setMsg(`🪵 Árvore derrubada! Colete os ${dropTotal} troncos no chão (renasce amanhã).`);
          } else {
            updateBlockHpBar(tgt);
            callbacks.current.setMsg(`🪓 Cortando árvore... (${tgt.obj.hp}/${tgt.obj.maxHp} HP)`);
          }
          return;
        }
        if (tgt.kind === 'wall' && tgt.obj.breakable === false) { callbacks.current.setMsg('🧱 Este tipo de parede é INDESTRUTÍVEL.'); return; }
        const canPick = pickaxeActivePower() > 0;
        const canWeight = activeWeaponWeight > tgt.obj.def; // arma PESADA (peso > defesa) também quebra
        if (!canPick && !canWeight) { callbacks.current.setMsg(`⛏️ Precisa de PICARETA ou arma PESADA (peso > ${tgt.obj.def}) para quebrar isso.`); return; }
        const isCrit = Math.random() * 100 < statsRef.current.critChance;
        if (isCrit) playSword(true);
        const hitResult = canPick
          ? breakDamage(tgt.obj.def, isCrit)
          : (() => {
              const roll = calculatePlayerHitDamage(activeWeaponAtk > 0 ? activeWeaponAtk : 20, tgt.obj.def, 0, isCrit);
              return { damage: Math.max(1, roll.damage), isCritical: roll.isCritical };
            })();
        const dmg = hitResult.damage;
        if (dmg <= 0) { callbacks.current.setMsg(`⛏️ Ferramenta fraca demais (precisa vencer ${tgt.obj.def} de defesa).`); return; }
        tgt.obj.hp = Math.max(0, tgt.obj.hp - dmg);
        // Picareta batendo em ROCHA/VEIO → som próprio (mais estridente); demais → som de soco.
        const isRocky = (tgt.kind === 'rock' || tgt.kind === 'hazard');
        playFx(isRocky && rockHitSoundUrl ? rockHitSoundUrl : battleSoundsRef.current.punch, 0.8);
        spawnPop(new THREE.Vector3(wx(tgt.gx), 1.2, wz(tgt.gz)), hitResult.isCritical ? `💥 CRÍTICO -${dmg}` : `-${dmg}`, hitResult.isCritical);
        if (hitResult.isCritical) triggerCritFx('out', `💥 CRÍTICO! -${dmg}`);
        onVeinHit(tgt.obj, tgt.gx, tgt.gz);
        if (tgt.obj.hp <= 0) {
          removeBlockHpBar(tgt.obj);
          if (tgt.kind === 'wall') { grid.wall[tgt.gz][tgt.gx] = false; wallCells.delete(tgt.key!); scene.remove(tgt.obj.mesh); }
          else if (tgt.kind === 'door') { tgt.obj.mesh.visible = false; scene.remove(tgt.obj.mesh); }
          else if (tgt.kind === 'hazard' || tgt.kind === 'rock') { tgt.obj.mesh.visible = false; }
          onVeinDepleted(tgt.obj);
          spawnShatter(tgt.gx, tgt.gz, tgt.color);
          dropLoot(tgt.gx, tgt.gz, (tgt.obj as any)?.typeId);
          callbacks.current.setMsg('💥 Bloco quebrado!');
          if (tgt.kind === 'wall' && Math.random() < (Number(tgt.obj.trap) || 0)) {
            if (Math.random() < 0.5) { const fb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: parseInt(theme.wall.replace('#', ''), 16) })); fb.position.set(wx(Math.round(playerPos.x)), 6, wz(Math.round(playerPos.z))); debrisGroup.add(fb); debris.push({ mesh: fb, vx: 0, vy: -2, vz: 0, life: 1.1, spin: 0.15 }); hurtPlayer(1, '🪨 A parede desabou sobre você! -1 ❤️'); }
            else { addMonster(tgt.gx, tgt.gz, 10); callbacks.current.setMsg('👾 Um monstro emergiu da parede!'); }
          }
        } else {
          updateBlockHpBar(tgt);
          if (tgt.kind === 'wall') {
            const ratio = tgt.obj.hp / tgt.obj.maxHp;
            applyWallMaterial(tgt.obj.mesh, wallTypeById(tgt.obj.typeId), ratio < 0.4 ? 3 : ratio < 0.7 ? 2 : 1);
          }
          callbacks.current.setMsg(`${hitResult.isCritical ? '💥 CRÍTICO! ' : '⛏️ '}Rachou! -${dmg}`);
        }
        return;
      }
    };
    attackActionRef.current = doAttack;
    fpToggleRef.current = () => {
      firstPerson = !firstPerson;
      if (firstPerson) buildFpWeapon(true);
      callbacks.current.setMsg(firstPerson ? '👁️ Visão em 1ª pessoa (botão novamente para voltar).' : '🎥 Visão em 3ª pessoa.');
    };
    const onDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(); keys.add(k);
      sfx.unlock(); // 1º gesto (tecla) destrava o áudio
      if (k === 'shift' && staminaRun < 10) {
        callbacks.current.setMsg('😮‍💨 Sem vigor suficiente para correr! Recupere o fôlego.');
      }
      // Teclas 1-0 → usam o item do slot correspondente do inventário.
      if (k.length === 1) { const slot = '1234567890'.indexOf(k); if (slot >= 0) { consumeAtRef.current(slot); return; } }
      // Rotação horizontal da câmera (`,` e `.`).
      if (k === ',') { camYaw += 0.22; return; }
      if (k === '.') { camYaw -= 0.22; return; }
      // P: alterna espada/escudo ↔ picareta de debug.
      if (k === 'p') { pickaxeToggleRef.current(); return; }
      // V: alterna 3ª ↔ 1ª pessoa.
      if (k === 'v') { firstPerson = !firstPerson; if (firstPerson) buildFpWeapon(true); callbacks.current.setMsg(firstPerson ? '👁️ Visão em 1ª pessoa (V para voltar).' : '🎥 Visão em 3ª pessoa.'); return; }
      // Q: Pulo (no solo firme) ou Natação/Subir (dentro d'água)
      if (k === 'q') {
        doJumpOrSwim();
        return;
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      // ESPAÇO, F ou ENTER: Ataque com a arma equipada (desktop)
      if (k === ' ' || k === 'f' || k === 'enter') {
        doAttack();
        return;
      }
      // Tecla E: abre uma PORTA (pergunta) ou um baú próximos.
      if (k === 'e') {
        const gx = Math.round(playerPos.x), gz = Math.round(playerPos.z);
        const door = doors.find(d => d.mesh.visible && Math.abs(d.x - gx) + Math.abs(d.z - gz) <= 1);
        if (door) { handleDoor(door); return; }
        const chest = chests.find(c => c.mesh.visible && !c.opened && (
          Math.abs(c.x - gx) + Math.abs(c.z - gz) <= 1 ||
          Math.hypot(playerPos.x - c.x, playerPos.z - c.z) <= Math.max(1.5, (0.42 * (c.scale || 1)) + 1.1)
        )) || chests.find(c => c.mesh.visible && (
          Math.abs(c.x - gx) + Math.abs(c.z - gz) <= 1 ||
          Math.hypot(playerPos.x - c.x, playerPos.z - c.z) <= Math.max(1.5, (0.42 * (c.scale || 1)) + 1.1)
        ));
        if (chest) {
          openChest(chest);
          return;
        } else {
          callbacks.current.setMsg('Nenhum baú ou porta por perto. Chegue mais perto e pressione E.');
        }
      }
    };
    const onUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const onBlur = () => keys.clear();
    window.addEventListener('keydown', onDown); window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    cleanups.push(() => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    });

    // Girar a câmera HORIZONTALMENTE arrastando o mouse (sem giro vertical/livre).
    let dragging = false; let lastPX = 0; let lastPY = 0; let downX = 0; let downY = 0; let moved = false;
    const onPD = (ev: PointerEvent) => { dragging = true; lastPX = ev.clientX; lastPY = ev.clientY; downX = ev.clientX; downY = ev.clientY; moved = false; };
    const onPM = (ev: PointerEvent) => {
      if (!dragging) return;
      if (Math.abs(ev.clientX - downX) + Math.abs(ev.clientY - downY) > 8) moved = true;
      camYaw -= (ev.clientX - lastPX) * 0.006; lastPX = ev.clientX;
      if (firstPerson) camPitch = Math.max(-1.35, Math.min(1.35, camPitch - (ev.clientY - lastPY) * 0.006));
      lastPY = ev.clientY;
    };
    const clickRaycaster = new THREE.Raycaster();
    const clickNdc = new THREE.Vector2();
    const onPU = (ev: PointerEvent) => {
      if (dragging && !moved) {
        if (ev.button === 0) {
          // Raycast primeiro para coletar pedras, galhos, palha ou troncos clicando diretamente em cima
          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            clickNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
            clickNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
            clickRaycaster.setFromCamera(clickNdc, camera);
            const activeMeshes = groundMaterials.filter(g => !g.collected).map(g => g.mesh);
            if (activeMeshes.length > 0) {
              const hits = clickRaycaster.intersectObjects(activeMeshes, true);
              if (hits.length > 0) {
                let obj: THREE.Object3D | null = hits[0].object;
                while (obj && !obj.userData?.groundMaterialId) obj = obj.parent;
                const gmId = obj?.userData?.groundMaterialId;
                const gm = gmId ? groundMaterials.find(g => g.id === gmId && !g.collected) : undefined;
                if (gm) {
                  const dist = Math.hypot(playerPos.x - gm.x, playerPos.z - gm.z);
                  if (dist <= 4.2) {
                    collectGroundMaterial(gm);
                  } else {
                    callbacks.current.setMsg('🚶 Chegue um pouco mais perto para coletar este material!');
                  }
                  dragging = false;
                  return;
                }
              }
            }
          }
          const gx = Math.round(playerPos.x), gz = Math.round(playerPos.z);
          const hasInteractNear = doors.some(d => d.mesh.visible && Math.abs(d.x - gx) + Math.abs(d.z - gz) <= 1)
            || chests.some(c => c.mesh.visible && (Math.abs(c.x - gx) + Math.abs(c.z - gz) <= 1 || Math.hypot(playerPos.x - c.x, playerPos.z - c.z) <= 1.35));
          if (hasInteractNear) interactRef.current();
          else doAttack();
        }
      }
      dragging = false;
    };
    renderer.domElement.addEventListener('pointerdown', onPD);
    window.addEventListener('pointermove', onPM);
    window.addEventListener('pointerup', onPU);
    cleanups.push(() => { renderer.domElement.removeEventListener('pointerdown', onPD); window.removeEventListener('pointermove', onPM); window.removeEventListener('pointerup', onPU); });

    const isWall = (x: number, z: number) => x < 0 || x >= COLS || z < 0 || z >= ROWS || grid.wall[z][x] || treeCells.has(`${x},${z}`);
    // Os monstros andam em coordenadas de MUNDO; convertemos para GRADE (0..COLS/ROWS).
    const toGridX = (w: number) => Math.round(w + (COLS - 1) / 2);
    const toGridZ = (w: number) => Math.round(w + (ROWS - 1) / 2);
    // Colisão dos MONSTROS: não passam por paredes/pedras/baús, nem por outros monstros,
    // e não entram na célula do jogador (ficam só AO REDOR atacando).
    const mBlocked = (self: any, x: number, z: number) => {
      const cx = toGridX(x), cz = toGridZ(z);
      if (isWall(cx, cz)) return true;
      if (rocks.some(r => r.mesh.visible && r.hp > 0 && Math.hypot(x - wx(r.x), z - wz(r.z)) < (0.42 * (Number(r.sizeScale || (r as any).baseScale) || 1) + 0.35))) return true;
      if (chests.some(c => c.mesh.visible && Math.hypot(x - wx(c.x), z - wz(c.z)) < (0.42 * (Number(c.scale) || 1) + 0.35))) return true;
      if (doors.some(d => d.mesh.visible && !d.open && d.hp > 0 && d.x === cx && d.z === cz)) return true;
      if (hazards.some(h => h.mesh.visible && h.hp > 0 && Math.hypot(x - wx(h.x), z - wz(h.z)) < (0.38 * (Number((h as any).scale) || 1) + 0.35))) return true;
      if (slimes.some(o => o !== self && o.hp > 0 && o.root.visible && Math.hypot(x - o.root.position.x, z - o.root.position.z) < (0.38 * (o.root.scale.x || 1) + 0.35))) return true;
      if (Math.hypot(x - wx(playerPos.x), z - wz(playerPos.z)) < 0.65) return true;

      // ÁGUA: criaturas terrestres que não nadam e não sobrevivem dentro d'água não entram na água!
      if (self) {
        const wDepth = waterDepthAt(cx, cz);
        if (wDepth > 0) {
          const canSwim = canCreatureSwim(self);
          const canSurvive = canCreatureSurviveUnderwater(self);
          if (!canSwim && !canSurvive) {
            // Se já está na água (ex: jogada por knockback), só pode andar se estiver saindo em direção a terra firme ou água mais rasa
            const curCx = toGridX(self.root.position.x), curCz = toGridZ(self.root.position.z);
            const curWDepth = waterDepthAt(curCx, curCz);
            if (curWDepth > 0 && wDepth < curWDepth) {
              return false; // Permitido recuar para escapar da água
            }
            return true; // Bloqueado: criatura terrestre não entra na água!
          }
        }
      }

      return false;
    };
    const DIRS: ReadonlyArray<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    // BFS (grade) até a célula do jogador, contornando paredes/pedras/baús. Retorna o PRÓXIMO passo.
    const bfsStep = (sx: number, sz: number, tx: number, tz: number, self?: Slime): { x: number; z: number } | null => {
      if (sx === tx && sz === tz) return null;
      const canSwim = self ? canCreatureSwim(self) : true;
      const canSurvive = self ? canCreatureSurviveUnderwater(self) : true;
      const waterBlocks = !canSwim && !canSurvive;

      const prev = new Map<string, string>();
      const seen = new Set<string>([`${sx},${sz}`]);
      const q: Array<[number, number]> = [[sx, sz]];
      let found = false;
      while (q.length) {
        const [cx, cz] = q.shift()!;
        if (cx === tx && cz === tz) { found = true; break; }
        for (const [ddx, ddz] of DIRS) {
          const nx = cx + ddx, nz = cz + ddz; const kk = `${nx},${nz}`;
          if (seen.has(kk) || isWall(nx, nz)) continue;
          if (rocks.some(r => r.x === nx && r.z === nz && r.mesh.visible)) continue;
          if (chests.some(c => c.x === nx && c.z === nz && c.mesh.visible)) continue;
          if (waterBlocks && waterDepthAt(nx, nz) > 0) continue;
          seen.add(kk); prev.set(kk, `${cx},${cz}`); q.push([nx, nz]);
        }
      }
      if (!found) return null;
      let cur = `${tx},${tz}`;
      while (prev.get(cur) !== `${sx},${sz}`) { const p = prev.get(cur); if (!p) return null; cur = p; }
      const [cx, cz] = cur.split(',').map(Number);
      return { x: cx, z: cz };
    };
    // Linha de VISÃO na grade (Bresenham): `false` se parede/rocha/porta bloqueia a reta.
    // Trata também a "quina": em passo DIAGONAL, as duas células ortogonais precisam estar livres.
    const blockedSight = (x: number, z: number) => {
      if (isWall(x, z)) return true;
      if (rocks.some(r => r.x === x && r.z === z && r.mesh.visible)) return true;
      if (doors.some(d => d.mesh.visible && d.x === x && d.z === z)) return true;
      return false;
    };
    const losClear = (x0: number, z0: number, x1: number, z1: number): boolean => {
      let cx = x0, cz = z0;
      const dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0);
      const sx = x0 < x1 ? 1 : -1, sz = z0 < z1 ? 1 : -1;
      let err = dx - dz; let guard = 0;
      while (guard++ < 200) {
        if (cx === x1 && cz === z1) return true;
        const e2 = 2 * err;
        const nx = cx + (e2 > -dz ? sx : 0);
        const nz = cz + (e2 < dx ? sz : 0);
        if (e2 > -dz) err -= dz;
        if (e2 < dx) err += dx;
        if (nx !== cx && nz !== cz) { // passo diagonal → não deixa "atirar pela quina"
          if (blockedSight(cx + sx, cz)) return false;
          if (blockedSight(cx, cz + sz)) return false;
        }
        cx = nx; cz = nz;
        if (cx === x1 && cz === z1) return true;
        if (blockedSight(cx, cz)) return false;
      }
      return true;
    };
    const revealedKeys = new Set<string>();

    const clock = new THREE.Clock();
    // Começa com o MESMO HP do perfil (corações). O que sobrar entra na batalha do chefe.
    callbacks.current.setPlayerHearts(playerHeartsRun);
    // "Usar consumível" → cura CORAÇÕES (atualiza o HP do loop + HUD).
    useConsumableRef.current = (heal: number) => {
      playerHeartsRun = Math.min(statsRef.current.maxHearts, playerHeartsRun + heal);
      callbacks.current.setPlayerHearts(playerHeartsRun);
      callbacks.current.setMsg(`🧪 Você usou o item e recuperou +${heal} ❤️!`);
    };
    let raf = 0;
    const loop = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      // Enquanto a pergunta da porta está aberta, o cenário fica PAUSADO.
      if (gamePausedRef.current) { renderer.render(scene, camera); raf = requestAnimationFrame(loop); return; }
      // movimento (suave) com colisão
      // Movimento RELATIVO à CÂMERA: W anda para onde a câmera olha (girar não inverte o WASD).
      // O joystick virtual (mobile) soma no mesmo eixo.
      const joyV = joyRef.current;
      // Durante o duelo com o chefe, o jogador foca na batalha de perguntas e turnos
      const isFightingBoss = !!(bossFightRef.current && !bossFightRef.current.done);
      const fw = isFightingBoss ? 0 : (((keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0)) + (joyV.y || 0));
      const st = isFightingBoss ? 0 : (((keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0)) + (joyV.x || 0));
      const moving = fw !== 0 || st !== 0;

      if (isFightingBoss && bossSlime) {
        const dxB = bossSlime.root.position.x - wx(playerPos.x);
        const dzB = bossSlime.root.position.z - wz(playerPos.z);
        playerRoot.rotation.y = Math.atan2(dxB, dzB);
      }

      // Giro de câmera suave pelo Stick R (mobile):
      const joyCam = joyCamRef.current;
      if (joyCam.x !== 0 || joyCam.y !== 0) {
        camYaw -= joyCam.x * 2.6 * dt;
        if (firstPerson) {
          camPitch = Math.max(-1.35, Math.min(1.35, camPitch - joyCam.y * 2.0 * dt));
        }
      }

      let dx = 0, dz = 0;
      let isSprintingNow = false;
      if (moving) {
        const fX = -Math.sin(camYaw), fZ = -Math.cos(camYaw); // frente da câmera (no chão)
        const rX = Math.cos(camYaw), rZ = -Math.sin(camYaw);  // direita da câmera
        dx = fw * fX + st * rX; dz = fw * fZ + st * rZ;
        const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
        const joyDist = Math.hypot(joyV.x, joyV.y);

        // Histerese de exaustão: se esgotar o vigor, não corre até recuperar pelo menos 15%
        if (staminaRun <= 0) {
          sprintExhausted = true;
        } else if (staminaRun >= 15) {
          sprintExhausted = false;
        }

        // Corrida ativada ao segurar Shift (desktop) ou via botão/joystick virtual (mobile)
        const wantSprint = keys.has('shift') || sprintActiveRef.current || joyDist > 0.90;
        isSprintingNow = wantSprint && staminaRun > 0 && !sprintExhausted;

        // Velocidade da corrida = velocidade definida nos atributos do jogador + 25% enquanto corre
        const baseSpeed = statsRef.current.speed || 4.2;
        const speed = isSprintingNow ? baseSpeed * 1.25 : baseSpeed;

        if (playerAnim.current instanceof WalkingAnimation) {
          playerAnim.current.speed = isSprintingNow ? 2.5 : 1.8;
        }
        const isAirborne = jumpY > 0.35;
        const nx = playerPos.x + dx * speed * dt;
        const nz = playerPos.z + dz * speed * dt;
        // Raio físico do jogador para colisões contínuas (evita penetração)
        const PLAYER_RADIUS = 0.28;

        // Função universal de colisão contínua ponderada pela escala física real dos objetos
        const isPositionBlocked = (px: number, pz: number, isAir: boolean): boolean => {
          // 1. Paredes, limites e árvores sólidas (AABB das células com raio do jogador)
          const minGx = Math.floor(px - PLAYER_RADIUS);
          const maxGx = Math.ceil(px + PLAYER_RADIUS);
          const minGz = Math.floor(pz - PLAYER_RADIUS);
          const maxGz = Math.ceil(pz + PLAYER_RADIUS);
          for (let gx = minGx; gx <= maxGx; gx++) {
            for (let gz = minGz; gz <= maxGz; gz++) {
              if (isWall(gx, gz)) {
                const nearX = Math.max(gx - 0.5, Math.min(gx + 0.5, px));
                const nearZ = Math.max(gz - 0.5, Math.min(gz + 0.5, pz));
                const nextDistSq = (px - nearX) ** 2 + (pz - nearZ) ** 2;
                if (nextDistSq < PLAYER_RADIUS * PLAYER_RADIUS) {
                  const curNearX = Math.max(gx - 0.5, Math.min(gx + 0.5, playerPos.x));
                  const curNearZ = Math.max(gz - 0.5, Math.min(gz + 0.5, playerPos.z));
                  const curDistSq = (playerPos.x - curNearX) ** 2 + (playerPos.z - curNearZ) ** 2;
                  if (nextDistSq < curDistSq - 0.0001) return true;
                }
              }
            }
          }

          // 2. Portas fechadas (bloqueio sólido no plano se não estiver no ar)
          if (!isAir) {
            for (const d of doors) {
              if (!d.mesh.visible || d.open || d.hp <= 0) continue;
              const nearX = Math.max(d.x - 0.5, Math.min(d.x + 0.5, px));
              const nearZ = Math.max(d.z - 0.5, Math.min(d.z + 0.5, pz));
              const nextDistSq = (px - nearX) ** 2 + (pz - nearZ) ** 2;
              if (nextDistSq < PLAYER_RADIUS * PLAYER_RADIUS) {
                const curNearX = Math.max(d.x - 0.5, Math.min(d.x + 0.5, playerPos.x));
                const curNearZ = Math.max(d.z - 0.5, Math.min(d.z + 0.5, playerPos.z));
                const curDistSq = (playerPos.x - curNearX) ** 2 + (playerPos.z - curNearZ) ** 2;
                if (nextDistSq < curDistSq - 0.0001) return true;
              }
            }
          }

          // 3. Baús (física calculada conforme a escala do modelo)
          for (const c of chests) {
            if (!c.mesh.visible) continue;
            const cScale = Number(c.scale) || (Number(chestConfigRef.current?.chestScale) || 1);
            const chestRadius = 0.42 * cScale;
            const minD = chestRadius + PLAYER_RADIUS;
            const nextDist = Math.hypot(px - c.x, pz - c.z);
            if (nextDist < minD) {
              const curDist = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
              if (nextDist < curDist - 0.0001) return true;
            }
          }

          // 4. Rochas e Veios minerais (física proporcional ao tamanho/escala da pedra)
          for (const r of rocks) {
            if (!r.mesh.visible || r.hp <= 0) continue;
            const rScale = Number(r.sizeScale || (r as any).baseScale) || 1.0;
            if (isAir && rScale <= 0.6) continue; // Pula sobre pedras minúsculas
            const rockRadius = 0.42 * rScale;
            const minD = rockRadius + PLAYER_RADIUS;
            const nextDist = Math.hypot(px - r.x, pz - r.z);
            if (nextDist < minD) {
              const curDist = Math.hypot(playerPos.x - r.x, playerPos.z - r.z);
              if (nextDist < curDist - 0.0001) return true;
            }
          }

          // 5. Cactos e Perigos temáticos (física proporcional à escala)
          if (!isAir) {
            for (const h of hazards) {
              if (!h.mesh.visible || h.hp <= 0) continue;
              const hScale = Number((h as any).scale) || 1.0;
              const hazardRadius = 0.38 * hScale;
              const minD = hazardRadius + PLAYER_RADIUS;
              const nextDist = Math.hypot(px - h.x, pz - h.z);
              if (nextDist < minD) {
                const curDist = Math.hypot(playerPos.x - h.x, playerPos.z - h.z);
                if (nextDist < curDist - 0.0001) return true;
              }
            }
          }

          // 6. Criaturas: Animais, Monstros e Boss (física condizente com a escala)
          for (const s of slimes) {
            if (s.dead || s.hp <= 0 || !s.root.visible || s.following) continue;
            const sGx = s.root.position.x + (COLS - 1) / 2;
            const sGz = s.root.position.z + (ROWS - 1) / 2;
            const rootScale = Number(s.root.scale.x) || 1.0;
            const baseR = s.isBoss ? 0.95 : (s.isAnimal ? 0.42 : 0.38);
            const creatureRadius = baseR * rootScale;
            if (isAir && creatureRadius <= 0.35) continue; // Pula sobre pequenos animais
            const minD = creatureRadius + PLAYER_RADIUS;
            const nextDist = Math.hypot(px - sGx, pz - sGz);
            if (nextDist < minD) {
              const curDist = Math.hypot(playerPos.x - sGx, playerPos.z - sGz);
              if (nextDist < curDist - 0.0001) return true;
            }
          }

          // 7. Água profunda se estiver submerso
          const curDepthMove = waterDepthAt(playerPos.x, playerPos.z);
          if (!isAir && submergedNow && waterDepthAt(px, pz) < curDepthMove) return true;

          return false;
        };

        // Movimento do jogador com deslizamento independente por eixo (X e Z)
        if (!isPositionBlocked(nx, playerPos.z, isAirborne)) {
          playerPos.x = nx;
        }
        if (!isPositionBlocked(playerPos.x, nz, isAirborne)) {
          playerPos.z = nz;
        }
        // gira o CORPO para o sentido do movimento
        playerRoot.rotation.y = Math.atan2(dx, dz);
        // coleta / eventos de célula
        const gx = Math.round(playerPos.x), gz = Math.round(playerPos.z);
        const ck = `${gx},${gz}`;
        const coin = coinsList.find(c => c.x === gx && c.z === gz && c.mesh.visible);
        if (coin) {
          coin.mesh.visible = false;
          callbacks.current.setCoins(n => n + coin.value);
          playCoinCollect(coinConfigRef.current?.coinSoundUrl);
          spawnPop(new THREE.Vector3(wx(gx), 1.3, wz(gz)), `+${coin.value} 🪙`, false, 'coin');
          callbacks.current.setMsg(`🪙 +${coin.value} moeda(s)!`);
        }
        // Pickup de item do catálogo: passar por perto coleta (cura se for item de cura).
        for (const p of lootPickups) {
          if (p.taken) continue;
          if (Math.hypot(playerPos.x - p.x, playerPos.z - p.z) <= 0.95 || (p.x === gx && p.z === gz)) {
            p.taken = true; scene.remove(p.spr); collectPickup(p);
          }
        }
        // Coleta automática ao caminhar bem em cima de troncos derrubados/materiais
        for (const gm of groundMaterials) {
          if (gm.collected) continue;
          if (Math.hypot(playerPos.x - gm.x, playerPos.z - gm.z) <= 0.85) {
            collectGroundMaterial(gm);
          }
        }
        // (Baús NÃO abrem mais ao passar por cima — abrem com a tecla E.)
const hz = hazards.find(h => h.x === gx && h.z === gz);
        if (hz && explored.has(ck)) { callbacks.current.setMsg(`💥 Perigo: ${theme.hazardLabel}!`); if (theme.fatal) { callbacks.current.setDead(true); disposed = true; } }
      }
      // ---- Pulo do jogador (Física vertical) ----
      if (isJumping) {
        jumpVy -= GRAVITY * dt;
        jumpY += jumpVy * dt;
        if (jumpY <= 0) {
          jumpY = 0;
          jumpVy = 0;
          isJumping = false;
        }
      }
      // ---- Água: profundidade, natação (Q), afundamento gradual e oxigênio ----
      const wDepth = waterDepthAt(playerPos.x, playerPos.z);
      if (wDepth > 0) {
        if (!wasInWater) {
          wasInWater = true;
          // Se estava pulando/caindo, o impacto na água dissipa o salto
          if (isJumping) {
            isJumping = false;
            jumpVy = 0;
            jumpY = 0;
          }
          spawnWaterSplash(wx(playerPos.x), wz(playerPos.z), wDepth >= 2 ? 1.35 : 0.85);
          callbacks.current.setMsg(wDepth >= 2 ? '💦 Splaaash! Você caiu em águas profundas!' : '💧 Você entrou na água.');
        }
        const floorYw = waterFloorY(wDepth);
        swimRise = Math.max(0, swimRise - dt * 0.75); // natação decai de forma suave
        const targetSink = Math.min(0, Math.max(floorYw, floorYw + swimRise));

        // Afundamento suave (vai afundando lentamente, sem pular pro fundo)
        if (waterSinkY > targetSink) {
          waterSinkY = Math.max(targetSink, waterSinkY - dt * 1.15);
        } else if (waterSinkY < targetSink) {
          waterSinkY = Math.min(targetSink, waterSinkY + dt * 1.85);
        }
      } else {
        if (wasInWater) {
          wasInWater = false;
          swimRise = 0;
        }
        waterSinkY = THREE.MathUtils.lerp(waterSinkY, 0, Math.min(1, dt * 9));
      }
      const headY = waterSinkY + 1.7;
      submergedNow = wDepth > 0 && headY < W_SURFACE - 0.06;
      if (submergedNow) oxygenVal = Math.max(0, oxygenVal - dt * 6);
      else oxygenVal = Math.min(100, oxygenVal + dt * 45);
      const oRounded = Math.round(oxygenVal);
      if (oRounded !== lastOxygenSent) { lastOxygenSent = oRounded; setOxygen(oRounded); }
      if (oxygenVal <= 0) {
        oxygenHurtT -= dt;
        if (oxygenHurtT <= 0) { oxygenHurtT = 1.6; hurtPlayer(1, '🫁 Ficou sem oxigênio debaixo da água! -1 ❤️', true); }
      }

      // Animação: comemoração > ataque (espaço) > hurt > andar > parado
      const isCelebrating = performance.now() < playerCelebrateUntil;
      const hop = isCelebrating ? Math.abs(Math.sin((performance.now() / 150) * Math.PI)) * 0.35 : 0;
      if (isCelebrating) {
        const plObj = viewer.playerObject as any;
        if (plObj?.skin) {
          try {
            plObj.skin.rightArm.rotation.x = -Math.PI * 0.85;
            plObj.skin.leftArm.rotation.x = -Math.PI * 0.85;
            plObj.skin.rightArm.rotation.z = -0.3;
            plObj.skin.leftArm.rotation.z = 0.3;
          } catch { /* noop */ }
        }
      }
      else if (performance.now() < attackUntil) setPlayerAnim('attack');
      else if (performance.now() < playerHurtUntil) setPlayerAnim('hurt');
      else if (moving) setPlayerAnim('walk');
      else setPlayerAnim('idle');

      playerRoot.position.set(wx(playerPos.x), waterSinkY + hop + jumpY, wz(playerPos.z));

      // Atualiza o PET companheiro equipado: coleta drops/moedas próximos no chão ou segue o jogador.
      if (companionPet) {
        let nearestLoot: any = null;
        let nearestDist = 7.5;
        for (const lp of lootPickups) {
          if (lp.taken) continue;
          const ld = Math.hypot(wx(lp.x) - companionPet.root.position.x, wz(lp.z) - companionPet.root.position.z);
          if (ld < nearestDist) { nearestDist = ld; nearestLoot = lp; }
        }
        const py = playerRoot.rotation.y || 0;
        const tx = nearestLoot
          ? wx(nearestLoot.x)
          : (playerRoot.position.x - Math.sin(py) * 1.4 - Math.cos(py) * 0.9);
        const tz = nearestLoot
          ? wz(nearestLoot.z)
          : (playerRoot.position.z - Math.cos(py) * 1.4 + Math.sin(py) * 0.9);
        const dxC = tx - companionPet.root.position.x;
        const dzC = tz - companionPet.root.position.z;
        const distC = Math.hypot(dxC, dzC);
        const cMoving = distC > (nearestLoot ? 0.15 : 0.22);
        if (distC > 9 && !nearestLoot) {
          companionPet.root.position.x = tx;
          companionPet.root.position.z = tz;
        } else if (cMoving) {
          const speed = nearestLoot ? 6.5 : 4.2;
          const step = Math.min(1, dt * speed);
          companionPet.root.position.x += dxC * step;
          companionPet.root.position.z += dzC * step;
          companionPet.root.rotation.y = Math.atan2(dxC, dzC) + companionPet.faceOffset;
        } else {
          companionPet.root.rotation.y = py + companionPet.faceOffset;
        }
        if (nearestLoot && Math.hypot(wx(nearestLoot.x) - companionPet.root.position.x, wz(nearestLoot.z) - companionPet.root.position.z) <= 0.95) {
          nearestLoot.taken = true;
          scene.remove(nearestLoot.spr);
          collectPickup(nearestLoot);
        }
        const bob = cMoving
          ? Math.abs(Math.sin(performance.now() * 0.012)) * 0.09
          : Math.max(0, Math.sin(performance.now() * 0.004)) * 0.025;
        companionPet.root.position.y = Math.max(-0.35, waterSinkY * 0.6) + bob;
        if (companionPet.mixer && companionPet.clips) {
          const want = cMoving ? 'walk' : 'idle';
          if (want !== companionPet.currentAnim) {
            companionPet.currentAnim = want;
            try {
              companionPet.animAction?.stop();
              const clip = companionPet.clips[want];
              if (clip) {
                companionPet.animAction = companionPet.mixer.clipAction(clip);
                companionPet.animAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
              }
            } catch { /* noop */ }
          }
          try { companionPet.mixer.update(dt); } catch { /* noop */ }
        }
      }
      // Impede ACÚMULO de armas na mão (3ª pessoa): varre a CENA e esconde todo item de mão,
      // depois mostra só o ATIVO (sem arma ativa, mostra as do PERFIL, mantendo o escudo).
      {
        const playerObj: any = (viewer.playerObject as any);
        if (playerObj) {
          // esconde TODO item de mão; depois reexibe o que estiver ativo/perfil por GRUPO.
          playerObj.traverse((o: any) => { if (o.userData && o.userData.__handItem) o.visible = false; });
          const showChain = (m: any) => { let p = m; while (p && p !== playerObj) { p.visible = true; p = p.parent; } };
          if (activePickaxeModel) showChain(activePickaxeModel);
          if (activeShieldModel) showChain(activeShieldModel);
          const weaponActive = !!activePickaxeModel, shieldActive = !!activeShieldModel;
          playerObj.traverse((o: any) => {
            if (!o.userData || !o.userData.__handItem || o.userData.__handBag) return;
            if (o.userData.__handCat === 'pickaxe') return;
            const isShield = o.userData.__handCat === 'shield';
            if (!weaponActive && !isShield) o.visible = true; // arma padrão do perfil
            if (!shieldActive && isShield) o.visible = true;  // escudo padrão do perfil
          });
        }
      }
      // Balão de diálogo: esconde ao expirar. SEM fala ociosa aleatória (evita balões sem
      // nexo com o personagem parado). O estresse decai com o tempo fora de ação.
      if (bubble.visible && performance.now() > bubbleUntil) bubble.visible = false;
      stressRun = Math.max(0, stressRun - dt * 0.06);
      // VIGOR (barra de exaustão): corrida consome vigor continuamente; parado ou andando regenera.
      if (moving && isSprintingNow) {
        // Consumo contínuo de vigor na corrida (~18 pontos/s = ~5.5s de corrida contínua com 100%)
        staminaRun = Math.max(0, staminaRun - dt * 18);
        callbacks.current.setStamina(staminaRun);
      } else if (performance.now() >= attackUntil && staminaRun < 100) {
        // Regenera vigor gradualmente fora de ataque e quando não estiver correndo
        staminaRun = Math.min(100, staminaRun + dt * 22);
        callbacks.current.setStamina(staminaRun);
      }
      // As moedas giram (mostrando a arte da moeda padrão ativa).
      for (const c of coinsList) if (c.mesh.visible) c.mesh.rotation.y += dt * 2.4;
// Monstros: IA (visão → persegue por CAMINHO → bote) + barras de HP
      // Durante o TUTORIAL de 1ª visita, os monstros ficam PASSIVOS (só vagam, não atacam).
      const tutorialBlock = tutorialActiveRef.current;
      for (const s of slimes) {
        const pX = s.root.position.x, pZ = s.root.position.z;
        // Balão de fala do monstro (posiciona acima da cabeça e some ao expirar).
        if (s.bubble) {
          if (performance.now() < (s.bubbleUntil || 0)) { s.bubble.position.set(s.root.position.x, s.bubbleY || 1.95, s.root.position.z); s.bubble.visible = true; }
          else if (s.bubble.visible) s.bubble.visible = false;
        }
        if (s.dying) {
          if (s.bar) s.bar.visible = false;
          if (s.statusBar && s.statusBar.g) s.statusBar.g.visible = false;
          if (s.label) s.label.visible = false;
          if (s.bubble) s.bubble.visible = false;
          if (s.tameBalloon) s.tameBalloon.visible = false;
          const fogged = cellFogged(s);
          if (fogged) { s.root.visible = false; continue; }
          s.root.visible = true;

          const elapsed = performance.now() - s.dying.start;
          const p = Math.min(1, Math.max(0, elapsed / s.dying.duration));
          if (p >= 1) {
            s.root.visible = false;
            s.dying = undefined;
            s.dead = true;
            continue;
          }

          const easeOut = 1 - Math.pow(1 - p, 2);
          const easeInOut = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          const origS = s.dying.origScale || { x: 1, y: 1, z: 1 };
          const origY = s.dying.origY ?? 0;
          const origRotZ = s.dying.origRotZ ?? 0;
          const origRotX = s.dying.origRotX ?? 0;

          if (s.dying.type === 'splat') {
            // Geleia esparramada: achata no eixo Y, expande em X e Z como uma poça
            s.root.scale.y = Math.max(0.04, origS.y * (1 - easeOut * 0.95));
            s.root.scale.x = origS.x * (1 + easeOut * 1.6);
            s.root.scale.z = origS.z * (1 + easeOut * 1.6);
            // Mantém repousado sobre o chão (sem afundar abaixo do piso)
            s.root.position.y = origY + 0.02;
            if (p > 0.6) {
              const alpha = Math.max(0, (1 - p) / 0.4);
              setObjectOpacity(s.root, alpha);
            }
          } else if (s.dying.type === 'fall-side') {
            // Queda para o lado: tomba 85 graus e repousa no chão
            const fallAngle = THREE.MathUtils.degToRad(85);
            s.root.rotation.z = origRotZ + easeInOut * fallAngle;
            s.root.position.y = origY + easeInOut * 0.08;
            if (p > 0.65) {
              const alpha = Math.max(0, (1 - p) / 0.35);
              setObjectOpacity(s.root, alpha);
            }
          } else if (s.dying.type === 'fall-forward' || s.dying.type === 'death-fall') {
            // Queda para a frente
            const fallAngle = THREE.MathUtils.degToRad(85);
            s.root.rotation.x = origRotX + easeInOut * fallAngle;
            s.root.position.y = origY + easeInOut * 0.08;
            if (p > 0.65) {
              const alpha = Math.max(0, (1 - p) / 0.35);
              setObjectOpacity(s.root, alpha);
            }
          } else if (s.dying.type === 'evaporate' || s.dying.type === 'death-evaporate') {
            // Desintegração / evaporação: sobe suavemente, expande e dissolve
            s.root.position.y = origY + easeOut * 1.1;
            s.root.scale.setScalar(Math.max(0.1, origS.y * (1 + easeOut * 0.35)));
            const alpha = Math.max(0, 1 - easeOut);
            setObjectOpacity(s.root, alpha);
          } else if (s.dying.type === 'death-explode') {
            // Incha e explode
            const tExplode = Math.min(1, p * 1.6);
            s.root.scale.setScalar(origS.y * (1 + easeInOut * 0.8));
            s.root.position.y = origY + easeInOut * 0.25;
            const alpha = Math.max(0, 1 - tExplode);
            setObjectOpacity(s.root, alpha);
          } else if (s.dying.type === 'death-slice') {
            // Corte: tomba ligeiramente e desliza de lado
            s.root.rotation.z = origRotZ + easeInOut * 0.7;
            s.root.position.x += dt * 0.35;
            s.root.position.y = origY + easeInOut * 0.06;
            if (p > 0.6) {
              const alpha = Math.max(0, (1 - p) / 0.4);
              setObjectOpacity(s.root, alpha);
            }
          } else if (s.dying.type === 'spider-flip') {
            // Aranha: tomba de barriga para cima (180°), debate e estremece as patas, encolhe e para
            const flipPhase = Math.min(1, p * 2.2);
            const flipEase = flipPhase < 0.5 ? 2 * flipPhase * flipPhase : 1 - Math.pow(-2 * flipPhase + 2, 2) / 2;
            const flipAngle = Math.PI;

            // Espasmo/debater das patas enquanto agoniza de barriga para cima
            const twitchFactor = (p > 0.18 && p < 0.78)
              ? Math.sin(elapsed * 0.038) * (1 - p) * 0.14
              : 0;
            const twitchRoll = (p > 0.18 && p < 0.78)
              ? Math.cos(elapsed * 0.045) * (1 - p) * 0.10
              : 0;

            s.root.rotation.z = origRotZ + flipEase * flipAngle + twitchFactor;
            s.root.rotation.x = origRotX + twitchRoll;

            // Encolhimento gradual do corpo e pernas (curling)
            const curl = Math.min(0.35, easeInOut * 0.35);
            s.root.scale.x = Math.max(0.2, origS.x * (1 - curl));
            s.root.scale.z = Math.max(0.2, origS.z * (1 - curl));
            s.root.scale.y = Math.max(0.2, origS.y * (1 - curl * 0.5));

            // Eleva o pivô para que, ao inverter 180°, o corpo descanse no solo e as patas fiquem para cima (sem afundar no chão)
            s.root.position.y = origY + Math.sin(flipEase * Math.PI) * 0.35 + flipEase * 0.55;

            if (p > 0.72) {
              const alpha = Math.max(0, (1 - p) / 0.28);
              setObjectOpacity(s.root, alpha);
            }
          } else if (s.dying.type === 'clip') {
            if (s.mixer) {
              try { (s.mixer as any).update(dt); } catch { /* noop */ }
            }
            if (p > 0.7) {
              const alpha = Math.max(0, (1 - p) / 0.3);
              setObjectOpacity(s.root, alpha);
            }
          }
          continue;
        }

        if (s.dead) {
          s.root.visible = false;
          continue;
        }
        if (s.hp <= 0) {
          triggerMonsterDefeat(s);
          continue;
        }
        const fogged = cellFogged(s);
        // Sob a NÉVOA: a criatura inteira fica oculta (não vaza por nenhum ângulo da câmera).
        s.root.visible = !fogged;
        // Sob a NÉVOA: esconde rótulo/HP/balão (não revela onde a criatura está).
        if (s.label) { s.label.visible = !fogged; if (!fogged) s.label.position.set(s.root.position.x, s.labelY || 1.5, s.root.position.z); }
        if (s.bar) s.bar.visible = !fogged;
        if (s.bubble && fogged) s.bubble.visible = false;
        // Balão de pensamento (💭) em animais que podem ser domesticados com a ração que você tem.
        if (s.tameBalloon) s.tameBalloon.visible = !fogged && !s.following && s.hp > 0 && baitable(s);
        if (s.statusBar && s.statusBar.g) s.statusBar.g.visible = fogged ? false : s.statusBar.g.visible;
        // Visual da CHAVE (boss ou baú, girando e flutuando acima da cabeça do monstro portador)
        const keyChild = s.root.getObjectByName('boss_key_visual') || s.root.getObjectByName('chest_key_visual');
        if (keyChild) {
          keyChild.rotation.y += dt * 3.0;
          keyChild.position.y = (s.barY || 1.15) + 0.35 + Math.sin(performance.now() * 0.005) * 0.08;
        }
        // Animal pacífico NÃO ataca: vagueia e foge do perto; só fica hostil se for atacado.
        const isPeacefulAnimal = !!s.isAnimal && !s.hostile;
        const nowMs = performance.now();
        const frozenNow = s.status?.type === 'freeze' && nowMs < s.status.until;
        const sg0x = Math.round(s.root.position.x + (COLS - 1) / 2), sg0z = Math.round(s.root.position.z + (ROWS - 1) / 2);
        const distPlayer = Math.hypot(wx(playerPos.x) - s.root.position.x, wz(playerPos.z) - s.root.position.z);

        // ---- FÍSICA DA ÁGUA (Monstros e Animais: Natação vs. Afogamento) ----
        const wDepthM = waterDepthAt(sg0x, sg0z);
        const creatureCanSwim = canCreatureSwim(s);
        const creatureSurvives = canCreatureSurviveUnderwater(s);
        let waterSpeedMult = 1.0;

        if (wDepthM > 0) {
          if (creatureCanSwim) {
            // Criatura aquática/anfíbia: flutua e nada na superfície com ondulação suave
            const swimBob = Math.sin(nowMs * 0.003 + s.root.position.x) * 0.05;
            s.root.position.y = -0.05 + swimBob;
            s.drownTimer = 0;
            waterSpeedMult = 0.75;
          } else {
            // Criatura que não flutua: afunda no leito aquático
            const floorYw = waterFloorY(wDepthM);
            s.root.position.y = floorYw;
            waterSpeedMult = 0.35; // Anda muito devagar no leito aquático

            if (creatureSurvives) {
              // Sobrevive submerso (não afoga): caminha no fundo sem dano
              s.drownTimer = 0;
            } else if (wDepthM >= 1) {
              // Não sobrevive submerso: sofre afogamento contínuo
              s.drownTimer = (s.drownTimer || 0) + dt;
              if (s.drownTimer > 2.0) {
                s.drownHurtT = (s.drownHurtT || 0) - dt;
                if (s.drownHurtT <= 0) {
                  s.drownHurtT = 1.2;
                  s.hp = Math.max(0, s.hp - 15);
                  flashMonster(s);
                  playFx(battleSoundsRef.current.punch, 0.45, 1.4);
                  spawnPop(new THREE.Vector3(s.root.position.x, s.root.position.y + 1.2, s.root.position.z), '🫧 -15', false);
                  if (s.hp <= 0) {
                    callbacks.current.setMsg(`🫧 ${s.name || (s.isAnimal ? 'O animal' : 'O monstro')} se afogou na água!`);
                    triggerMonsterDefeat(s);
                    continue;
                  }
                }
              }
            } else {
              s.drownTimer = 0;
            }
          }
        } else {
          s.root.position.y = 0;
          s.drownTimer = 0;
        }

        // STAGGER (atordoamento momentâneo após receber dano):
        if (s.stagger && s.stagger > 0) s.stagger = Math.max(0, s.stagger - dt);
        const isStaggered = (s.stagger || 0) > 0;
        // Animal pacífico emite seu som normal (grunhido) e fala em balão periodicamente quando perto do jogador.
        if (s.isAnimal && !s.hostile && !fogged && distPlayer <= 11 && nowMs > (s.nextVoice || 0)) {
          s.nextVoice = nowMs + 7000 + Math.random() * 10000;
          if (s.gruntUrl) {
            const proxVol = Math.max(0.2, Math.min(0.72, 0.8 * (1 - distPlayer / 12.5)));
            playFx(s.gruntUrl, proxVol);
          }
          if (s.lines && s.lines.length && s.bubble && distPlayer > 3.5) {
            try {
              const txt = s.lines[Math.floor(Math.random() * s.lines.length)];
              const bt = makeBubbleTexture(txt);
              (s.bubble.material as any).map = bt.tex; (s.bubble.material as any).needsUpdate = true;
              s.bubble.scale.set(bt.w / 150, bt.h / 150, 1); s.bubble.visible = true; s.bubbleUntil = nowMs + 2200;
            } catch { /* noop */ }
          }
        }
        // BOSS EM COMBATE DIRETO (Duelo de Turnos):
        if (s.isBoss && bossFightRef.current && !bossFightRef.current.done) {
          const dxB = wx(playerPos.x) - s.root.position.x;
          const dzB = wz(playerPos.z) - s.root.position.z;
          const distB = Math.hypot(dxB, dzB) || 1;
          s.root.rotation.y = Math.atan2(dxB, dzB) + (s.faceOffset || 0);

          // Ajusta distância suave se necessário (mantém distância de combate ~2.0 a 2.5)
          if (distB > 2.6) {
            s.root.position.x += (dxB / distB) * 1.6 * dt;
            s.root.position.z += (dzB / distB) * 1.6 * dt;
          } else if (distB < 1.6) {
            s.root.position.x -= (dxB / distB) * 1.6 * dt;
            s.root.position.z -= (dzB / distB) * 1.6 * dt;
          }

          // Atualiza barra de HP do boss
          s.bar.position.set(s.root.position.x, s.barY || 1.15, s.root.position.z);
          s.bar.lookAt(camera.position);
          const frac = Math.max(0, s.hp / s.maxHp);
          s.fg.scale.x = frac;
          s.fg.position.x = -(1 - frac) * 0.5;

          // Atualiza animações do mixer se houver
          if (s.mixer) {
            try { (s.mixer as any).update(dt); } catch { /* noop */ }
          }

          // Atualiza o soco dos braços do modelo em blocos se houver
          if (s.block) {
            if (s.blockPunch && s.blockPunch > 0) {
              s.blockPunch = Math.max(0, s.blockPunch - dt * 2.8);
              const punchPhase = Math.sin((1 - s.blockPunch) * Math.PI);
              try {
                s.block.skin.rightArm.rotation.x = -Math.PI * 0.65 * punchPhase;
                s.block.skin.rightArm.rotation.z = -0.2 * punchPhase;
                s.block.skin.leftArm.rotation.x = Math.PI * 0.2 * punchPhase;
              } catch { /* noop */ }
            } else {
              try { s.block.skin.resetJoints(); } catch { /* noop */ }
            }
          }

          // Atualiza bote (lunge) visual ou esquiva
          let oX = 0, oY = 0, oZ = 0;
          if (s.lunge > 0) {
            s.lunge = Math.max(0, s.lunge - dt);
            const pr = 1 - s.lunge / 0.42;
            const hop = Math.sin(Math.min(1, pr) * Math.PI);
            oX += (dxB / distB) * hop * 0.6;
            oZ += (dzB / distB) * hop * 0.6;
            oY += hop * 0.5;
          }
          if (s.dodgeTimer && s.dodgeTimer > 0) {
            s.dodgeTimer = Math.max(0, s.dodgeTimer - dt);
            const pr = 1 - s.dodgeTimer / (s.dodgeTotal || 0.45);
            const curve = Math.sin(Math.min(1, pr) * Math.PI);
            oX += (s.dodgeDirX || 0) * curve * 0.85 + (s.dodgeBackX || 0) * curve * 0.4;
            oZ += (s.dodgeDirZ || 0) * curve * 0.85 + (s.dodgeBackZ || 0) * curve * 0.4;
            oY += curve * 0.38;
          }
          const visObj = s.visual || s.mesh;
          visObj.position.set(oX, (s.visualRestY ?? 0.4) + oY, oZ);
          if (s.dodgeTimer && s.dodgeTimer > 0) {
            const pr = 1 - s.dodgeTimer / (s.dodgeTotal || 0.45);
            const curve = Math.sin(Math.min(1, pr) * Math.PI);
            visObj.rotation.z = (s.dodgeSideSign || 1) * curve * 0.45;
          }

          continue; // Pula a IA comum para não perambular nem dar bote aleatório
        }

        // ---- Escolha de ALVO: jogador e/ou criaturas ADVERSÁRIAS (monstro ↔ animal) ----
        let tgt: { x: number; z: number; s?: Slime; player?: boolean; dist: number } | null = null;
        if (!tutorialBlock && !isPeacefulAnimal) {
          if (distPlayer < (s.vision + 3) && losClear(sg0x, sg0z, Math.round(playerPos.x), Math.round(playerPos.z))) {
            tgt = { x: wx(playerPos.x), z: wz(playerPos.z), player: true, dist: distPlayer };
          }
          for (const o of slimes) {
            if (o === s || o.hp <= 0 || o.dead || o.dying) continue;
let adversarial = (!s.isAnimal && !!o.isAnimal) || (!!s.isAnimal && !o.isAnimal);
            // AGRESSIVIDADE de QUEM ATACA define se ele INICIA confronto com a outra espécie:
            // pacífico → só reage se já foi atacado (provoked); neutro → se atacado OU se o ALVO
            // animal já está hostil; agressivo → inicia sempre. (Evolução por nível aplicada.)
            if (adversarial) {
              let agg = s.aggression || (s.isAnimal ? 'peaceful' : 'aggressive');
              for (const e of (s.aggressionByLevel || [])) if ((s.level || 1) >= (Number(e.level) || 1)) agg = String(e.aggression || agg);
              if (agg === 'peaceful') adversarial = !!s.provoked;
              else if (agg === 'neutral') adversarial = !!s.provoked || (!!o.isAnimal && !!o.hostile);
            }
              if (!adversarial) continue;
            const d = Math.hypot(o.root.position.x - s.root.position.x, o.root.position.z - s.root.position.z);
            if (d > s.vision + 2) continue;
            const ogx = Math.round(o.root.position.x + (COLS - 1) / 2), ogz = Math.round(o.root.position.z + (ROWS - 1) / 2);
            if (!losClear(sg0x, sg0z, ogx, ogz)) continue;
            if (!tgt || d < tgt.dist) tgt = { x: o.root.position.x, z: o.root.position.z, s: o, dist: d };
          }
        }
        // Animal HOSTIL: pode preferir FUGIR (principalmente com HP baixo) em vez de atacar.
        if (s.isAnimal && s.hostile) {
          s.fleeTimer = (s.fleeTimer || 0) - dt;
          if ((s.fleeTimer || 0) <= 0) {
            s.fleeTimer = 1.2;
            const hearts = Math.max(1, Math.ceil((s.hp / s.maxHp) * 5));
            let fc = 0;
            for (const row of (s.fleeTable || [])) if (hearts <= (Number(row.minHearts) || 0)) fc = Math.max(fc, (Number(row.chance) || 0) / 100);
            s.fleeMode = Math.random() < fc;
          }
        }
        const dxp = tgt ? (tgt.x - s.root.position.x) : (wx(playerPos.x) - s.root.position.x);
        const dzp = tgt ? (tgt.z - s.root.position.z) : (wz(playerPos.z) - s.root.position.z);
        const dist = Math.hypot(dxp, dzp);
        if (s.isAnimal && s.following && s.hp > 0) {
          // Animal domesticável SEGUINDO o jogador (conduzir com ração até o ponto amarelo).
          const nowF = performance.now();
          const lostInterest = nowF > (s.followFedAt || 0);
          const tooFar = dist > (s.giveUpDist || 2) + 6;
          const tm = s.tameTarget;
          const reachedDest = !!tm && Math.hypot(playerPos.x - tm.x, playerPos.z - tm.z) <= 1.6 && dist <= 3.5;
          if (reachedDest) {
            s.following = false; s.tameTarget = null;
            if (s.tameRing) { scene.remove(s.tameRing); s.tameRing = undefined; }
            domesticate(s).then(ok => { if (ok) removeAnimal(s); });
          } else if (lostInterest || tooFar) {
            s.following = false; s.followFedAt = 0; s.tameTarget = null;
            if (s.tameRing) { scene.remove(s.tameRing); s.tameRing = undefined; }
            callbacks.current.setMsg(`💭 ${s.name || 'O animal'} perdeu o interesse e voltou para onde estava.`);
          } else if (dist > 1.8) {
            const step = bfsStep(Math.round(s.root.position.x + (COLS - 1) / 2), Math.round(s.root.position.z + (ROWS - 1) / 2), Math.round(playerPos.x), Math.round(playerPos.z), s);
            if (step) {
              const tx = wx(step.x); const tz = wz(step.z);
              const ddx = tx - s.root.position.x, ddz = tz - s.root.position.z; const dd = Math.hypot(ddx, ddz) || 1;
              const sp = 3.2 * (frozenNow ? 0.25 : 1) * waterSpeedMult;
              const mx = s.root.position.x + (ddx / dd) * sp * dt; if (!mBlocked(s, mx, s.root.position.z)) s.root.position.x = mx;
              const mz = s.root.position.z + (ddz / dd) * sp * dt; if (!mBlocked(s, s.root.position.x, mz)) s.root.position.z = mz;
            }
          }
        } else if (s.isAnimal && s.hostile && s.fleeMode) {
          // Foge do JOGADOR (HP baixo / tabela de fuga).
          const ffx = s.root.position.x - wx(playerPos.x), ffz = s.root.position.z - wz(playerPos.z);
          const ff = Math.hypot(ffx, ffz) || 1;
          const sp = 3.0 * (s.moveSpeed || 1) * (frozenNow ? 0.25 : 1) * waterSpeedMult;
          const mx = s.root.position.x + (ffx / ff) * sp * dt;
          if (!mBlocked(s, mx, s.root.position.z)) s.root.position.x = mx;
          const mz = s.root.position.z + (ffz / ff) * sp * dt;
          if (!mBlocked(s, s.root.position.x, mz)) s.root.position.z = mz;
        } else if (tgt && !isStaggered) {
          if (!s.hasGruntted && s.gruntUrl && tgt.player && !fogged) { s.hasGruntted = true; playFx(s.gruntUrl, 0.8); }
          if (dist > 1.9) {
            s.pathT -= dt;
            if (s.pathT <= 0) {
              s.pathT = 0.35;
              const step = bfsStep(sg0x, sg0z, Math.round(tgt.x + (COLS - 1) / 2), Math.round(tgt.z + (ROWS - 1) / 2), s);
              s.pnx = step ? wx(step.x) : NaN;
              s.pnz = step ? wz(step.z) : NaN;
            }
            if (!isNaN(s.pnx) && !isNaN(s.pnz)) {
              const ncX = s.pnx;
              const ncZ = s.pnz;
              const ddx = ncX - s.root.position.x, ddz = ncZ - s.root.position.z;
              const dd = Math.hypot(ddx, ddz) || 1;
              const sp = 3.0 * (s.moveSpeed || 1) * (frozenNow ? 0.25 : 1) * waterSpeedMult; // congelado / água afetam velocidade
              const mx = s.root.position.x + (ddx / dd) * sp * dt;
              if (!mBlocked(s, mx, s.root.position.z)) s.root.position.x = mx;
              const mz = s.root.position.z + (ddz / dd) * sp * dt;
              if (!mBlocked(s, s.root.position.x, mz)) s.root.position.z = mz;
            }
          }
          // BOTE (pulo) em direção ao ALVO (jogador ou criatura adversária).
          s.attackCd -= dt;
          if (!frozenNow && !isStaggered && tgt && tgt.dist >= 0.6 && tgt.dist <= 2.6 && s.attackCd <= 0 && s.lunge <= 0) {
            if (losClear(sg0x, sg0z, Math.round(tgt.x + (COLS - 1) / 2), Math.round(tgt.z + (ROWS - 1) / 2))) {
              s.lunge = 0.42; s.lungeHit = false;
              // Modelo com animação de ATAQUE própria: o dano é infligido QUANDO a animação começa
              // (o visual não pula; a própria animação ataca).
              if (s.hasAnim && s.clips && s.clips.attack) {
                s.lungeHit = true;
                s.attackCd = s.attackInterval || 1.8;
                if (!fogged) { playFx(s.attackSound || battleSoundsRef.current.punch, 0.8); speakMonster(s, 'attack'); }
                resolveCreatureHit(s, tgt);
              }
            }
          }
        } else if (isPeacefulAnimal && distPlayer < 3.4) {
          // Animal pacífico FOGE quando o jogador chega perto (emite grunhido/sustinho com cooldown).
          if (!fogged && (s.damageSound || s.gruntUrl) && nowMs > (s.fleeSoundAt || 0)) {
            s.fleeSoundAt = nowMs + 4500;
            playFx(s.damageSound || s.gruntUrl || '', 0.6);
          }
          const dirX = -dxp / (dist || 1), dirZ = -dzp / (dist || 1);
          const sp = 2.4 * (s.moveSpeed || 1) * (frozenNow ? 0.25 : 1) * waterSpeedMult;
          const mx = s.root.position.x + dirX * sp * dt;
          if (!mBlocked(s, mx, s.root.position.z)) s.root.position.x = mx;
          const mz = s.root.position.z + dirZ * sp * dt;
          if (!mBlocked(s, s.root.position.x, mz)) s.root.position.z = mz;
        } else {
          s.t -= dt;
          if (s.t <= 0) { s.t = 1.5 + Math.random() * 2.5; s.tx = wx(s.x) + (Math.random() - 0.5) * 4; s.tz = wz(s.z) + (Math.random() - 0.5) * 4; }
          const mx = s.root.position.x + (s.tx - s.root.position.x) * Math.min(1, dt * 1.6);
          if (!mBlocked(s, mx, s.root.position.z)) s.root.position.x = mx; else s.t = 0;
          const mz = s.root.position.z + (s.tz - s.root.position.z) * Math.min(1, dt * 1.6);
          if (!mBlocked(s, s.root.position.x, mz)) s.root.position.z = mz; else s.t = 0;
        }
        // ---- FACE DO MOVIMENTO (frente/trás/esquerda/direita) + ANIMAÇÕES do modelo ----
        const mvx = s.root.position.x - pX, mvz = s.root.position.z - pZ;
        if (s.lunge > 0) { s.root.rotation.y = Math.atan2(dxp, dzp) + (s.faceOffset || 0); }
        else if (Math.abs(mvx) + Math.abs(mvz) > 0.001) { s.root.rotation.y = Math.atan2(mvx, mvz) + (s.faceOffset || 0); }
        if (s.hasMissingLeg && s.visual) {
          const isMoving = Math.abs(mvx) + Math.abs(mvz) > 0.015;
          s.visual.rotation.z = isMoving ? Math.sin(nowMs * 0.011) * 0.14 : 0;
        }
        if (s.mixer) {
          const moving = Math.abs(mvx) + Math.abs(mvz) > 0.02;
          const attacking = s.lunge > 0;
          const dodging = (s.dodgeTimer || 0) > 0;
          let want: string | null = null;
          if (dodging && s.clips && s.clips.dodge) want = 'dodge';
          else if (attacking && s.clips && s.clips.attack) want = 'attack';
          else if (moving && s.clips && s.clips.walk) want = 'walk';
          else if (s.clips && s.clips.idle) want = 'idle';
          if (want && want !== (s.anim && s.anim.current)) {
            s.anim = { current: want, t: 0 };
            try {
              if (s.animAction) (s.animAction as any).stop();
              const c = (s.clips as any)[want];
              s.animAction = (s.mixer as any).clipAction(c);
              (s.animAction as any).reset();
              if (want === 'attack' || want === 'dodge') { (s.animAction as any).setLoop(THREE.LoopOnce, 1); (s.animAction as any).clampWhenFinished = true; }
              else { (s.animAction as any).setLoop(THREE.LoopRepeat, 1); }
              (s.animAction as any).play();
            } catch { /* noop */ }
          }
          try { (s.mixer as any).update(dt); } catch { /* noop */ }
        }
        // Avatar BLOCO (skin): pernas/braços balançam ao ANDAR ou assumem pose acrobática de esquiva.
        if (s.block) {
          if (s.dodgeTimer && s.dodgeTimer > 0) {
            try {
              const pr = 1 - s.dodgeTimer / (s.dodgeTotal || 0.45);
              const curve = Math.sin(Math.min(1, pr) * Math.PI);
              const sgn = s.dodgeSideSign || 1;
              s.block.skin.leftLeg.rotation.z = sgn * curve * 0.4;
              s.block.skin.rightLeg.rotation.z = sgn * curve * 0.4;
              s.block.skin.leftArm.rotation.z = -sgn * curve * 0.55;
              s.block.skin.rightArm.rotation.z = -sgn * curve * 0.55;
              s.block.skin.leftLeg.rotation.x = -curve * 0.3;
              s.block.skin.rightLeg.rotation.x = curve * 0.3;
            } catch { /* noop */ }
          } else {
            const moving2 = Math.abs(mvx) + Math.abs(mvz) > 0.02;
            if (moving2) {
              s.legPhase = (s.legPhase || 0) + dt * 8 * (s.moveSpeed || 1);
              const a = Math.sin(s.legPhase) * 0.8;
              try {
                s.block.skin.leftLeg.rotation.x = a;
                s.block.skin.rightLeg.rotation.x = -a;
                s.block.skin.leftArm.rotation.x = -a * 0.85;
                s.block.skin.rightArm.rotation.x = a * 0.85;
                s.block.skin.leftLeg.rotation.z = 0;
                s.block.skin.rightLeg.rotation.z = 0;
                s.block.skin.leftArm.rotation.z = 0;
                s.block.skin.rightArm.rotation.z = 0;
              } catch { /* noop */ }
            } else if (s.legPhase) {
              s.legPhase = 0;
              try { s.block.skin.resetJoints(); } catch { /* noop */ }
            }
          }
        }
        // ---- GOLPES CONFIGURADOS (guia Golpes): à distância / especial / suporte (cura/fúria) ----
        {
          const atks = s.attacks;
          if (atks && tgt && !tgt.s && !s.isAnimal && s.hp > 0 && !isStaggered) {
            const lvl = Number(s.level) || 1;
            const nowP = performance.now();
            // SUPORTE / CURA (uma vez, abaixo do limiar de HP)
            const sup = atks.heal || atks.support;
            if (sup && sup.enabled !== false && lvl >= (Number(sup.minLevel) || 1) && !s.supportUsed && (s.hp / s.maxHp) < Number(sup.threshold ?? 0.4)) {
              s.supportUsed = true;
              if (String(sup.type || '').toLowerCase().includes('heal') || String(sup.type || '').includes('cura')) {
                s.hp = Math.min(s.maxHp, s.hp + Math.round(s.maxHp * (Number(sup.amount) || 0.3)));
                callbacks.current.setMsg(`💚 ${s.name || 'O monstro'} se regenerou!`);
              } else {
                s.buffUntil = nowP + 6000; s.buffMult = 1.5;
                callbacks.current.setMsg(`😡 ${s.name || 'O monstro'} entrou em FÚRIA!`);
              }
              spawnPop(new THREE.Vector3(s.root.position.x, (s.barY || 1.2) + 0.4, s.root.position.z), '✨', false);
            }
            // ESPECIAL (AoE curta distância)
            const sp = atks.special;
            if (sp && sp.enabled !== false && lvl >= (Number(sp.minLevel) || 1) && dist <= 3.2 && nowP >= (s.specialCd || 0)) {
              s.specialCd = nowP + 6000;
              s.lunge = 0.42; s.lungeHit = true; // Marca como golpeado para não disparar golpe físico duplicado no mesmo bote
              spawnPop(new THREE.Vector3(wx(playerPos.x), 1.7, wz(playerPos.z)), '💥 ESPECIAL!', true);
              const ef = String(sp.effect || 'none');
              if (ef === 'bleed' || ef === 'poison') { playerBleedUntil = nowP + 4000; playerBleedTick = 1.0; }
              hurtPlayer(1, `💥 ${s.name || 'O monstro'} usou um GOLPE ESPECIAL! -1 ❤️`);
              playFx(s.attackSound || battleSoundsRef.current.punch, 0.9);
            }
            // À DISTÂNCIA (projétil)
            const rg = atks.ranged;
            if (rg && rg.enabled !== false && lvl >= (Number(rg.minLevel) || 1) && dist >= 2.5 && nowP >= (s.rangedCd || 0)) {
              s.rangedCd = nowP + 4000;
              const pm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff7043, emissive: 0xff5722, emissiveIntensity: 0.7 }));
              pm.position.set(s.root.position.x, (s.barY || 1.2) * 0.7, s.root.position.z); scene.add(pm);
              const pdx = wx(playerPos.x) - s.root.position.x, pdz = wz(playerPos.z) - s.root.position.z; const pdd = Math.hypot(pdx, pdz) || 1;
              projectiles.push({ mesh: pm, vx: (pdx / pdd) * 7, vz: (pdz / pdd) * 7, life: 1.4, dmg: 1, effect: String(rg.effect || 'none') });
              playFx(s.attackSound || battleSoundsRef.current.punch, 0.7);
            }
          }
        }
        // BOTE (pulo) + RECUO de hurt: offset visual do corpo.
        let oX = 0, oY = 0, oZ = 0;
        if (s.hurtTimer && s.hurtTimer > 0) {
          s.hurtTimer = Math.max(0, s.hurtTimer - dt);
          const hurtFrac = s.hurtTimer / 0.35;
          oY += Math.sin(hurtFrac * Math.PI) * 0.28;
        }
        if (s.lunge > 0) {
          s.lunge = Math.max(0, s.lunge - dt);
          const pr = 1 - s.lunge / 0.42;
          const hop = Math.sin(Math.min(1, pr) * Math.PI);
          const dirX = dxp / (dist || 1), dirZ = dzp / (dist || 1);
          // Não avança o BOTE através de parede: só pula se a célula à frente estiver livre.
          const aheadX = Math.round(s.root.position.x + (COLS - 1) / 2) + Math.sign(dirX);
          const aheadZ = Math.round(s.root.position.z + (ROWS - 1) / 2) + Math.sign(dirZ);
          const aheadWater = waterDepthAt(aheadX, aheadZ) > 0;
          const canSwimL = canCreatureSwim(s);
          const canSurvL = canCreatureSurviveUnderwater(s);
          const canAdvance = !blockedSight(aheadX, aheadZ) && (!aheadWater || canSwimL || canSurvL);
          // Com animação de ATAQUE no modelo, o visual NÃO pula (a própria animação ataca).
          if (!(s.hasAnim && s.clips && s.clips.attack)) {
            if (canAdvance) { oX += dirX * hop * 1.0; oZ += dirZ * hop * 1.0; }
            oY += hop * 0.7;
          }
          if (!s.lungeHit && pr >= 0.5) {
            s.lungeHit = true;
            s.attackCd = s.attackInterval || 1.8;
            if (!fogged) { playFx(s.attackSound || battleSoundsRef.current.punch, 0.8); speakMonster(s, 'attack'); }
            resolveCreatureHit(s, tgt);
          }
        }
        if (s.kb > 0) { s.kb = Math.max(0, s.kb - dt); const kk = s.kb / 0.45; oX += s.kbx * kk * 0.75; oZ += s.kbz * kk * 0.75; }
        if (s.dodgeTimer && s.dodgeTimer > 0) {
          s.dodgeTimer = Math.max(0, s.dodgeTimer - dt);
          const pr = 1 - s.dodgeTimer / (s.dodgeTotal || 0.45);
          const curve = Math.sin(Math.min(1, pr) * Math.PI);
          // Evasão lateral rápida + recuo + salto acrobático
          oX += (s.dodgeDirX || 0) * curve * 0.85 + (s.dodgeBackX || 0) * curve * 0.4;
          oZ += (s.dodgeDirZ || 0) * curve * 0.85 + (s.dodgeBackZ || 0) * curve * 0.4;
          oY += curve * 0.38;
        }
        // Aplica o bote/recuo/esquiva no VISUAL (modelo GLB ou slime), respeitando a altura de repouso.
        const visObj = s.visual || s.mesh;
        visObj.position.set(oX, (s.visualRestY ?? 0.4) + oY, oZ);
        if (s.hurtTimer && s.hurtTimer > 0) {
          visObj.rotation.x = -Math.sin((s.hurtTimer / 0.35) * Math.PI) * 0.45;
        } else if (s.dodgeTimer && s.dodgeTimer > 0) {
          const pr = 1 - s.dodgeTimer / (s.dodgeTotal || 0.45);
          const curve = Math.sin(Math.min(1, pr) * Math.PI);
          visObj.rotation.z = (s.dodgeSideSign || 1) * curve * 0.45;
          visObj.rotation.x = -curve * 0.2;
        } else if (!s.mixer) {
          if (visObj.rotation.x !== 0) visObj.rotation.x = 0;
          if (visObj.rotation.z !== 0) visObj.rotation.z = 0;
        }
        // barra de HP (billboard, encolhe à esquerda)
        s.bar.position.set(s.root.position.x, s.barY || 1.15, s.root.position.z);
        s.bar.lookAt(camera.position);
        const frac = Math.max(0, s.hp / s.maxHp);
        s.fg.scale.x = frac; s.fg.position.x = -(1 - frac) * 0.5;
        // STATUS negativo: DoT (perde vida aos poucos), tint e barra de duração acima do HP.
        const st = s.status;
        if (st) {
          if (nowMs >= st.until) {
            // Expirou: limpa o status, o tint e a barra.
            s.status = undefined;
            if (s.tintedType) applyMonsterTint(s, null);
            if (s.statusBar) s.statusBar.g.visible = false;
          } else {
            // Dano contínuo do efeito (como na batalha).
            const dps = st.type === 'burn' ? 22 : st.type === 'bleed' ? 18 : st.type === 'electric' ? 16 : st.type === 'poison' ? 15 : 0;
            s.hp = Math.max(0, s.hp - dps * dt);
            if (s.hp <= 0) {
              callbacks.current.setMsg(s.isAnimal ? '💥 O animal sucumbiu ao efeito!' : '💥 O monstro sucumbiu ao efeito!');
              triggerMonsterDefeat(s);
            }
            // Barra de duração: cor pelo status, esvazia conforme o tempo.
            if (s.statusBar) {
              const sb = s.statusBar;
              const pct = Math.max(0, Math.min(1, (st.until - nowMs) / st.total));
              (sb.fg.material as THREE.MeshBasicMaterial).color.set(STATUS_COLORS[st.type] || '#ffffff');
              sb.fg.scale.x = pct; sb.fg.position.x = -(1 - pct) * 0.35;
              sb.g.position.set(s.root.position.x, (s.barY || 1.15) + 0.2, s.root.position.z);
              sb.g.lookAt(camera.position);
            }
          }
        }
      }
      // Sangramento no JOGADOR (DoT) causado pelos monstros
      if (performance.now() < playerBleedUntil) {
        playerBleedTick -= dt;
        if (playerBleedTick <= 0) {
          playerBleedTick = 1;
          playerHeartsRun = Math.max(0, playerHeartsRun - 0.5);
          callbacks.current.setPlayerHearts(playerHeartsRun);
          flashPlayer();
          if (playerHeartsRun <= 0) { awardPlayerKill(); callbacks.current.setDead(true); disposed = true; }
        }
      }
      // Estilhaços (quebra de blocos): física simples.
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i]; d.vy -= 9 * dt;
        d.mesh.position.x += d.vx * dt; d.mesh.position.y += d.vy * dt; d.mesh.position.z += d.vz * dt;
        d.mesh.rotation.x += d.spin; d.mesh.rotation.y += d.spin;
        d.life -= dt;
        if (d.life <= 0) { debrisGroup.remove(d.mesh); d.mesh.geometry.dispose(); (d.mesh.material as any).dispose(); debris.splice(i, 1); }
      }
      // Atualização dos mixers de baús animados
      for (let i = 0; i < chestMixers.length; i++) {
        try { chestMixers[i].update(dt); } catch { /* noop */ }
      }
      // Billboard das barras de HP de blocos danificados (rochas, paredes, minérios)
      for (const b of blockHpBars.values()) {
        b.bar.lookAt(camera.position);
      }
      // DICA contextual de interação (porta/baú → E; quebrável → P/slot).
      {
        const ago = 1.4;
        const nearby = (lx: number, lz: number) => Math.hypot(lx - playerPos.x, lz - playerPos.z) <= ago;
        const doorNear = doors.some(d => d.mesh.visible && nearby(d.x, d.z));
        const chestNear = chests.some(c => c.mesh.visible && (nearby(c.x, c.z) || Math.hypot(c.x - playerPos.x, c.z - playerPos.z) <= Math.max(1.5, (0.42 * (c.scale || 1)) + 1.1)));
        const breakNear = rocks.some(r => r.hp > 0 && r.mesh.visible && nearby(r.x, r.z))
          || hazards.some(h => h.hp > 0 && h.mesh.visible && nearby(h.x, h.z))
          || doors.some(d => d.hp > 0 && d.mesh.visible && nearby(d.x, d.z));
        let h = '';
        if (doorNear) h = IS_TOUCH ? '🚪 Toque para interagir.' : '🚪 Pressione E para interagir.';
        else if (chestNear) h = IS_TOUCH ? '🎁 Toque no baú para abrir.' : '🎁 Pressione E para abrir o baú.';
        else if (breakNear) h = IS_TOUCH ? '⛏️ Toque no slot para equipar a picareta.' : '⛏️ Pressione P para equipar a picareta.';
        callbacks.current.setHint(h);
      }
      // névoa: limpa a área VISITADA e deixa-a visível PERMANENTEMENTE (não "re-acende").
      const pgx = Math.round(playerPos.x), pgz = Math.round(playerPos.z);
      for (let z = pgz - REVEAL_RADIUS; z <= pgz + REVEAL_RADIUS; z++) for (let x = pgx - REVEAL_RADIUS; x <= pgx + REVEAL_RADIUS; x++) {
        if (x < 0 || x >= COLS || z < 0 || z >= ROWS) continue;
        if ((x - pgx) ** 2 + (z - pgz) ** 2 > REVEAL_RADIUS * REVEAL_RADIUS) continue;
        const k = `${x},${z}`;
        if (revealedKeys.has(k)) continue;
revealedKeys.add(k); explored.add(k);
      const fIdx = fogCells.get(k); if (fIdx !== undefined) { fogMesh.setMatrixAt(fIdx, hideM4); fogMesh.instanceMatrix.needsUpdate = true; }
      }
      // animação do boneco
      const player = (viewer.playerObject as any);
      if (player) {
        try { playerAnim.current.update(player, dt); } catch { /* noop */ }
        // Se estiver comemorando a vitória, mantém os braços erguidos e vibrando com a comemoração
        if (performance.now() < playerCelebrateUntil && player.skin) {
          try {
            const armWave = Math.sin(performance.now() * 0.014) * 0.14;
            player.skin.rightArm.rotation.x = -Math.PI * 0.82 + armWave;
            player.skin.leftArm.rotation.x = -Math.PI * 0.82 - armWave;
            player.skin.rightArm.rotation.z = -0.32;
            player.skin.leftArm.rotation.z = 0.32;
          } catch { /* noop */ }
        }
      }
      // Câmera: Cinemática lateral (perfil do duelo/fatality), 1ª pessoa (V) ou 3ª pessoa padrão (WASD)
      if (firstPerson && !cinematicCamActive.current) {
        if (player) player.visible = false;
        const hx = wx(playerPos.x), hz = wz(playerPos.z);
        const camBaseY = 1.55 + waterSinkY + jumpY;
        camera.position.set(hx, camBaseY, hz);
        const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
        camera.lookAt(hx - Math.sin(camYaw) * cp, camBaseY + sp, hz - Math.cos(camYaw) * cp);
        // Item na mão: SEMPRE visível na 1ª pessoa. Pose e ATAQUE por tipo.
        const attacking = performance.now() < attackUntil;
        viewModel.visible = true;
        const p = 1 - Math.max(0, (attackUntil - performance.now()) / fpAttackDur);
        // Golpe de CIMA para BAIXO: começa erguida (+1.0) e desce até o golpe (-1.4).
        const chop = p < 0.35 ? (1.0 - (p / 0.35) * 0.35) : (0.65 - ((p - 0.35) / 0.65) * 2.05);
        if (fpKind === 'spear') {
          // LANÇA/ADAGA (estocada em 3 fases): 1) ABAIXA a lâmina até o meio; 2) PUXA para trás; 3) ESTOCA.
          let rotX = -0.15, pz = -0.55;
          if (attacking) {
            if (p < 0.33) { rotX = -0.15 - (p / 0.33) * 0.95; }                                   // 1) abaixa
            else if (p < 0.5) { const t = (p - 0.33) / 0.17; rotX = -1.1; pz = -0.55 + t * 0.28; } // 2) puxa p/ trás
            else { const t = (p - 0.5) / 0.5; rotX = -1.1; pz = -0.27 - t * 1.05; }               // 3) estoca
          }
          viewModel.rotation.set(rotX, -0.5, 0.2);
          viewModel.position.set(0.42, -0.5, pz);
        } else if (fpKind === 'pickaxe') {
          // PICARETA: mais EM PÉ, meio de lado (virada à direita); golpe COMPLETO de cima para baixo.
          viewModel.rotation.set(attacking ? chop : -0.05, 0.95, 0.15);
          viewModel.position.set(0.4, -0.5, -0.5);
        } else {
          // ESPADA/MAÇA/MACHADO (golpe de cima para baixo): mais EM PÉ; desce da diagonal
          // superior-direita para a inferior-esquerda.
          const swing = attacking ? chop : -0.1;
          const zRoll = attacking ? (0.45 - Math.min(1, p) * 1.15) : 0.15;
          viewModel.rotation.set(swing, -0.5, zRoll);
          viewModel.position.set(0.44, -0.6, -0.5);
        }
      } else if (cinematicCamActive.current && cinematicCamTargetPos.current && cinematicCamLookAt.current) {
        if (bossFightRef.current && !bossFightRef.current.done && bossSlime) {
          setupSideCamera();
        }
        if (player) player.visible = true;
        viewModel.visible = false;
        camera.position.lerp(cinematicCamTargetPos.current, 0.08);
        currentCamLookAt.current.lerp(cinematicCamLookAt.current, 0.08);
        camera.lookAt(currentCamLookAt.current);
      } else {
        if (player) player.visible = true;
        viewModel.visible = false;
        const camOff = new THREE.Vector3(0, 7.2, 8.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), camYaw);
        camera.position.set(wx(playerPos.x) + camOff.x, camOff.y + waterSinkY + jumpY * 0.45, wz(playerPos.z) + camOff.z);
        currentCamLookAt.current.set(wx(playerPos.x), 1.2 + waterSinkY + jumpY * 0.45, wz(playerPos.z));
        camera.lookAt(currentCamLookAt.current);
      }
      camera.updateMatrixWorld();
      // Ancora a animação de uso: nos PÉS (aura) ou na BOCA (comida); na 1ª pessoa, na tela.
      let fx: number, fy: number;
      if (firstPerson) { fx = mount.clientWidth / 2; fy = mount.clientHeight * 0.82; }
      else {
        const anchorY = animAnchorRef.current === 'head' ? 1.5 : 0.0;
        const pr = new THREE.Vector3(wx(playerPos.x), anchorY, wz(playerPos.z)).project(camera);
        fx = (pr.x * 0.5 + 0.5) * mount.clientWidth; fy = (-pr.y * 0.5 + 0.5) * mount.clientHeight;
      }
      playerScreenRef.current = { x: fx, y: fy };
      if (animWrapRef.current) animWrapRef.current.style.transform = `translate(${fx}px, ${fy}px)`;
      // Destaque do loot: o sprite flutua/pulsa e o anel no chão expande e some.
      const nowMs = performance.now();
      for (const p of lootPickups) {
        if (p.taken || !p.highlight) continue;
        const age = nowMs - p.born;
        if (age < 6000) { const bob = Math.abs(Math.sin(age / 200)); p.spr.position.y = 0.75 + bob * 0.35; const sc = 0.65 + Math.abs(Math.sin(age / 150)) * 0.14; p.spr.scale.set(sc, sc, 1); }
      }
      for (let i = lootRings.length - 1; i >= 0; i--) {
        const r = lootRings[i]; const age = nowMs - r.born;
        if (age > 6000) { scene.remove(r.mesh); (r.mesh.material as any)?.dispose?.(); r.mesh.geometry.dispose?.(); lootRings.splice(i, 1); continue; }
        const ph = (age % 900) / 900;
        r.mesh.scale.setScalar(0.6 + ph * 1.7);
        (r.mesh.material as any).opacity = 0.9 * (1 - ph);
        r.mesh.position.y = 0.06 + ph * 0.12;
      }
      // Atualização de partículas de splash d'água e ondas concêntricas
      for (let i = waterDrops.length - 1; i >= 0; i--) {
        const d = waterDrops[i];
        d.life += dt;
        d.vy -= 9.8 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        const alpha = Math.max(0, 1 - d.life / d.maxLife);
        (d.mesh.material as THREE.MeshBasicMaterial).opacity = alpha * 0.85;
        if (d.life >= d.maxLife || d.mesh.position.y < W_SURFACE) {
          scene.remove(d.mesh);
          (d.mesh.material as any)?.dispose?.();
          waterDrops.splice(i, 1);
        }
      }
      for (let i = waterRipples.length - 1; i >= 0; i--) {
        const r = waterRipples[i];
        r.scale += dt * 2.2;
        r.mesh.scale.set(r.scale, 1, r.scale);
        const alpha = Math.max(0, 0.8 * (1 - r.scale / r.maxScale));
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
        if (r.scale >= r.maxScale) {
          scene.remove(r.mesh);
          (r.mesh.material as any)?.dispose?.();
          waterRipples.splice(i, 1);
        }
      }
      // Fauna: bichinhos vagam devagar (visual) + som/fala em balão.
      for (const cr of critters) {
        cr.t -= 0.016;
        if (cr.t <= 0) { cr.t = 1.5 + Math.random() * 2.5; cr.vx = (Math.random() - 0.5) * 1.2; cr.vz = (Math.random() - 0.5) * 1.2; }
        cr.root.position.x += cr.vx * 0.016; cr.root.position.z += cr.vz * 0.016;
        cr.root.position.y = Math.abs(Math.sin(nowMs / 250)) * 0.06;
        if (Math.abs(cr.vx) + Math.abs(cr.vz) > 0.05) cr.root.rotation.y = Math.atan2(cr.vx, cr.vz);
        if (nowMs > cr.nextVoice) {
          cr.nextVoice = nowMs + 6000 + Math.random() * 12000;
          if (cr.soundUrl) sfx.play(cr.soundUrl, 0.6);
          if (cr.lines && cr.lines.length && cr.bubble) {
            try {
              const { tex, w, h } = makeBubbleTexture(cr.lines[Math.floor(Math.random() * cr.lines.length)]);
              (cr.bubble.material as any).map = tex; (cr.bubble.material as any).needsUpdate = true;
              cr.bubble.scale.set(w / 150, h / 150, 1); cr.bubble.visible = true; cr.bubbleUntil = nowMs + 2200;
            } catch { /* noop */ }
          }
        }
        if (cr.bubble && cr.bubble.visible && nowMs > cr.bubbleUntil) cr.bubble.visible = false;
      }
      // Projéteis dos golpes À DISTÂNCIA: voam e acertam o jogador.
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        pr.life -= dt;
        if (pr.life <= 0) { try { scene.remove(pr.mesh); } catch { /* noop */ } projectiles.splice(i, 1); continue; }
        pr.mesh.position.x += pr.vx * dt; pr.mesh.position.z += pr.vz * dt;
        if (Math.hypot(pr.mesh.position.x - wx(playerPos.x), pr.mesh.position.z - wz(playerPos.z)) < 0.6) {
          if (pr.effect && pr.effect !== 'none' && (pr.effect === 'bleed' || pr.effect === 'poison')) {
            playerBleedUntil = performance.now() + 4000;
            playerBleedTick = 1.0;
          }
          hurtPlayer(pr.dmg || 1, `🏹 Um projétil te acertou! -${pr.dmg || 1} ❤️`);
          try { scene.remove(pr.mesh); } catch { /* noop */ }
          projectiles.splice(i, 1);
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onResize = () => { if (!mount) return; camera.aspect = mount.clientWidth / mount.clientHeight; camera.updateProjectionMatrix(); renderer.setSize(mount.clientWidth, mount.clientHeight); };
    window.addEventListener('resize', onResize);
    cleanups.push(() => {
      stopVictoryMusic();
      chestMixers.length = 0;
      for (const b of blockHpBars.values()) { try { scene.remove(b.bar); } catch { /* noop */ } }
      blockHpBars.clear();
      for (const d of waterDrops) { scene.remove(d.mesh); (d.mesh.material as any)?.dispose?.(); d.mesh.geometry?.dispose?.(); }
      for (const r of waterRipples) { scene.remove(r.mesh); (r.mesh.material as any)?.dispose?.(); r.mesh.geometry?.dispose?.(); }
      if (userData?.uid) invalidateEquippedItems(userData.uid);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      stopVictoryMusic();
      cleanups.forEach(c => c());
      if (musicEl) { try { musicEl.pause(); musicEl.src = ''; } catch { /* noop */ } musicEl = null; }
      try { renderer.dispose(); } catch { /* noop */ }
      try { viewer.dispose(); } catch { /* noop */ }
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey, seed, itemsReady]);

  const regenerate = useCallback(() => { setSeed(s => s + 1); setDead(false); setBossTouched(false); setCoins(0); setMsg('Mapa regenerado! Explore novamente.'); }, []);

  return (
<div style={{ position: 'relative', flex: 1, minHeight: 0, width: '100%', background: theme.sky, display: 'flex', flexDirection: 'column' }}>
      {/* TUTORIAL de 1ª visita: instruções de controles; monstros passivos até terminar. */}
      {tutorialStep >= 0 && tutorialStep < tutorialSteps.length && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto' }}>
          <div style={{ maxWidth: 440, width: 'calc(100% - 2rem)', background: 'rgba(15,23,42,0.96)', border: '1px solid var(--border-glass)', borderRadius: 16, padding: '1.5rem', textAlign: 'center', boxShadow: '0 12px 40px rgba(0,0,0,0.6)' }}>
            <div style={{ fontSize: '2.6rem', marginBottom: '0.4rem' }}>{tutorialSteps[tutorialStep].icon}</div>
            <h3 style={{ margin: '0 0 0.5rem', color: 'var(--gold-primary)', fontSize: '1.3rem' }}>{tutorialSteps[tutorialStep].title}</h3>
            <p style={{ color: '#e2e8f0', fontSize: '0.95rem', lineHeight: 1.5, margin: 0 }}>{tutorialSteps[tutorialStep].text}</p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.2rem', gap: '0.5rem' }}>
              {tutorialStep > 0
                ? <button onClick={() => setTutorialStep(s => s - 1)} style={{ padding: '0.5rem 1rem', borderRadius: 8, background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border-glass)', color: '#cbd5e1', cursor: 'pointer', fontSize: '0.8rem' }}>Voltar</button>
                : <span />}
              {tutorialStep < tutorialSteps.length - 1
                ? <button onClick={() => setTutorialStep(s => s + 1)} style={{ padding: '0.6rem 1.4rem', borderRadius: 8, background: 'var(--gold-primary)', border: 'none', color: '#0f172a', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 800 }}>Próximo →</button>
                : <button onClick={finishTutorial} style={{ padding: '0.6rem 1.4rem', borderRadius: 8, background: 'var(--accent-green, #10b981)', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 800 }}>Entendido, vou explorar! ⚔️</button>}
            </div>
            <div style={{ color: '#94a3b8', fontSize: '0.75rem', marginTop: '0.6rem' }}>{tutorialStep + 1} / {tutorialSteps.length}</div>
          </div>
        </div>
      )}
        {showPetTutorial && (() => {
          const ranchUnlocked = !!(userData?.ranchUnlocked || (userData as any)?.ranch_unlocked);
          const hasFoodTrough = ranchKindsRef.current.includes('food_trough');
          const hasWaterTrough = ranchKindsRef.current.includes('water_trough');
          const hasHay = ranchKindsRef.current.includes('hay');
          const hasRanchBasics = hasFoodTrough && hasWaterTrough && hasHay;
          const feedCount = feedItemsRef.current.size;
          return (
            <div
              onClick={() => setShowPetTutorial(false)}
              style={{ position: 'absolute', inset: 0, zIndex: 65, background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', pointerEvents: 'auto' }}
            >
              <div
                onClick={e => e.stopPropagation()}
                style={{ maxWidth: 520, width: '100%', maxHeight: '86vh', overflowY: 'auto', background: 'rgba(15,23,42,0.97)', border: '1px solid rgba(52,211,153,0.45)', borderRadius: 16, padding: '1.3rem', color: '#f8fafc', boxShadow: '0 16px 42px rgba(0,0,0,0.65)', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#34d399' }}>🐾 Tutorial: Como Domar & Ter um Pet</h3>
                  <button onClick={() => setShowPetTutorial(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '1.1rem', fontWeight: 700 }}>✕</button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.82rem', lineHeight: 1.45 }}>
                  <div style={{ padding: '0.6rem 0.75rem', borderRadius: 10, background: ranchUnlocked ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)', border: `1px solid ${ranchUnlocked ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'}` }}>
                    <strong>1. Licença do Rancho {ranchUnlocked ? '✅ Liberada' : '❌ Pendente'}</strong>
                    <div style={{ color: '#cbd5e1', marginTop: 2 }}>Compre e use o item <strong>Licença do Rancho</strong> na Loja Oficial para desbloquear seu Rancho e os itens de pets.</div>
                  </div>

                  <div style={{ padding: '0.6rem 0.75rem', borderRadius: 10, background: hasRanchBasics ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)', border: `1px solid ${hasRanchBasics ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}` }}>
                    <strong>2. Estrutura Básica do Rancho {hasRanchBasics ? '✅ Pronta' : '⚠️ Incompleta'}</strong>
                    <div style={{ color: '#cbd5e1', marginTop: 2 }}>
                      Em <strong>Meu Perfil → Meu Rancho</strong>, instale os 3 itens básicos:
                      {' '}{hasFoodTrough ? '✅' : '❌'} Cocho de Comida •
                      {' '}{hasWaterTrough ? '✅' : '❌'} Bebedouro •
                      {' '}{hasHay ? '✅' : '❌'} Palha.
                    </div>
                  </div>

                  <div style={{ padding: '0.6rem 0.75rem', borderRadius: 10, background: feedCount > 0 ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)', border: `1px solid ${feedCount > 0 ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}` }}>
                    <strong>3. Ração na Mochila {feedCount > 0 ? `✅ (${feedCount} tipo(s))` : '⚠️ Sem ração'}</strong>
                    <div style={{ color: '#cbd5e1', marginTop: 2 }}>Compre na <strong>Loja (guia Rancho)</strong> a ração favorita do animal que deseja domar.</div>
                  </div>

                  <div style={{ padding: '0.6rem 0.75rem', borderRadius: 10, background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.3)' }}>
                    <strong>4. Atrair o Animal no Mapa (balão 💭)</strong>
                    <div style={{ color: '#cbd5e1', marginTop: 2 }}>Quando você tem a ração favorita e o rancho montado, aparece um <strong>💭</strong> sobre o animal no cenário. Aproxime-se e interaja para oferecer a ração (45% de chance de aceitar e começar a seguir você).</div>
                  </div>

                  <div style={{ padding: '0.6rem 0.75rem', borderRadius: 10, background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.35)' }}>
                    <strong>5. Levar ao Anel Amarelo & Equipar</strong>
                    <div style={{ color: '#cbd5e1', marginTop: 2 }}>Quando ele estiver seguindo você, conduza-o até o <strong>círculo amarelo</strong> no chão do mapa sem se afastar demais. Ele irá para o seu <strong>Rancho</strong>, onde você o alimenta, cuida e equipa como <strong>Companheiro</strong>!</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPetTutorial(false)}
                  style={{ alignSelf: 'flex-end', padding: '0.5rem 1.2rem', borderRadius: 8, background: '#10b981', color: '#022c22', border: 'none', fontWeight: 800, cursor: 'pointer', fontSize: '0.82rem' }}
                >
                  Entendi!
                </button>
              </div>
            </div>
          );
        })()}
        <div style={{ padding: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', background: 'rgba(0,0,0,0.4)', zIndex: 5 }}>
          {playerMode ? (
            <strong style={{ color: '#fff', textShadow: '0 1px 2px #000' }}>🗺️ Explore o mapa até o chefe!</strong>
          ) : (
            <>
              <strong style={{ color: '#fff', textShadow: '0 1px 2px #000' }}>🗺️ Mapa Explorável (POC)</strong>
              {(Object.keys(THEMES) as ThemeKey[]).map((tk) => (
                <button key={tk} onClick={() => { setThemeKey(tk); regenerate(); }}
                  style={{ padding: '4px 10px', borderRadius: 6, border: tk === themeKey ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.4)', background: tk === themeKey ? 'rgba(251,191,36,0.3)' : 'rgba(0,0,0,0.45)', color: '#fff', cursor: 'pointer', fontSize: '0.75rem' }}>
                  {THEMES[tk].label}
                </button>
              ))}
              <button onClick={regenerate} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #4ade80', background: 'rgba(74,222,128,0.25)', color: '#fff', cursor: 'pointer', fontSize: '0.75rem' }}>🎲 Regenerar</button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowPetTutorial(true)}
            style={{ marginLeft: onExit ? 'auto' : 'auto', padding: '4px 10px', borderRadius: 6, border: '1px solid rgba(52,211,153,0.65)', background: 'rgba(16,185,129,0.22)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}
          >
            🐾 Como Domar Pets
          </button>
          {onExit && <button onClick={onExit} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #f87171', background: 'rgba(248,113,113,0.25)', color: '#fff', cursor: 'pointer', fontSize: '0.75rem' }}>✖ Sair</button>}
        </div>
      <div style={{ padding: '6px 10px', color: '#fff', background: 'rgba(0,0,0,0.5)', fontSize: '0.78rem', zIndex: 5, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {Array.from({ length: maxHearts }).map((_, i) => {
            const full = playerHearts >= i + 1;
            const half = !full && playerHearts >= i + 0.5;
            return <span key={i} style={{ fontSize: '1.15rem', lineHeight: 1, filter: (full || half) ? 'none' : 'grayscale(1) brightness(0.45)', opacity: (full || half) ? 1 : 0.6 }}>{half ? '💔' : '❤️'}</span>;
          })}
          <b style={{ marginLeft: 4 }}>{Math.round(playerHearts * 10) / 10}/{maxHearts} ❤️</b>
        </span>
        {/* Barra de EXAUSTÃO/VIGOR: drena ao correr e ao atacar, regenera parado ou andando. */}
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }} title="Vigor: drena ao correr (Shift) e atacar; regenera ao parar ou caminhar">
          <span style={{ width: 130, height: 12, background: '#1e293b', borderRadius: 7, overflow: 'hidden', display: 'inline-block', border: '1px solid rgba(255,255,255,0.2)' }}>
            <span style={{ display: 'block', width: `${Math.max(0, stamina)}%`, height: '100%', background: stamina > 40 ? '#38bdf8' : stamina > 15 ? '#fbbf24' : '#ef4444', transition: 'width 0.1s' }} />
          </span>
          <b style={{ color: stamina < 20 ? '#f87171' : '#e2e8f0' }}>⚡ {Math.round(stamina)}%</b>
        </span>
        {/* Barra de OXIGÊNIO: aparece quando submerso; esvazia com o tempo debaixo da água. */}
        {oxygen < 100 && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }} title="Oxigênio: esvazia submerso — aperte Q para bater os pés e subir">
            <span style={{ width: 130, height: 12, background: '#0b2036', borderRadius: 7, overflow: 'hidden', display: 'inline-block', border: '1px solid rgba(96,165,250,0.5)' }}>
              <span style={{ display: 'block', width: `${Math.max(0, oxygen)}%`, height: '100%', background: oxygen > 40 ? '#38bdf8' : oxygen > 15 ? '#fbbf24' : '#ef4444', transition: 'width 0.1s' }} />
            </span>
            <b style={{ color: oxygen < 25 ? '#f87171' : '#93c5fd' }}>🫁 {Math.round(oxygen)}%</b>
          </span>
        )}
<span>· 🪙 {coins}{heldKeysCount > 0 && <> · 🔑 {heldKeysCount}</>} · Perigo: {theme.hazardLabel}</span>
        {!playerMode && (
          <button onClick={() => { sfx.unlock(); sfx.beep(); sfx.play(battleSoundsRef.current.punch, 0.8); setSfxOn(true); window.setTimeout(() => setSfxOn(false), 400); const st = sfx.status(); setSfxDiag(`audio:${st.state}/buf${st.buffers}${st.error ? '/' + st.error : ''}`); }}
            title="Testa o áudio do navegador (se não tocar nem aqui, o som está bloqueado no dispositivo)"
            style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.3)', background: sfxOn ? 'rgba(74,222,128,0.45)' : 'rgba(0,0,0,0.35)', color: '#fff', cursor: 'pointer', fontSize: '0.72rem' }}>
            🔊 Testar som
          </button>
        )}
        {!playerMode && sfxDiag && <span style={{ fontSize: '0.68rem', color: '#fbbf24' }}>{sfxDiag}</span>}
        <button onClick={() => pickaxeToggleRef.current()}
          title={hasRealPickaxeAnywhere ? 'Picareta do inventário equipada — quebra rochas, cactos, paredes e portas' : (canDebugPickaxe ? 'Equipar picareta de DEBUG (fallback — sem item no inventário). Tecla P.' : 'Você não tem uma picareta no inventário para quebrar rochas.')}
          style={{ padding: '2px 10px', borderRadius: 6, border: '1px solid #fbbf24', background: 'rgba(251,191,36,0.25)', color: '#fff', cursor: (hasRealPickaxeAnywhere || canDebugPickaxe) ? 'pointer' : 'not-allowed', fontSize: '0.72rem', fontWeight: 700, opacity: (hasRealPickaxeAnywhere || canDebugPickaxe) ? 1 : 0.45 }}>
          ⛏️ {hasRealPickaxeAnywhere ? 'Picareta' : (canDebugPickaxe ? 'Picareta (P)' : 'Picareta')}
        </button>
        <button onClick={() => setMobileControlsVisible(v => !v)}
          title="Ligar ou desligar controles virtuais na tela"
          style={{ padding: '2px 8px', borderRadius: 6, border: mobileControlsVisible ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.3)', background: mobileControlsVisible ? 'rgba(56,189,248,0.25)' : 'rgba(0,0,0,0.35)', color: mobileControlsVisible ? '#38bdf8' : '#cbd5e1', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
          🎮 {mobileControlsVisible ? 'Controles: ON' : 'Controles: OFF'}
        </button>
      </div>
      <div style={{ padding: '6px 10px', color: '#fff', background: 'rgba(0,0,0,0.5)', fontSize: '0.78rem', zIndex: 5 }}>
        {msg}
      </div>
      {hint && (
        <div style={{ padding: '6px 10px', color: '#fde047', background: 'rgba(0,0,0,0.62)', fontSize: '0.82rem', fontWeight: 700, zIndex: 5 }}>
          {hint}
        </div>
      )}
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />
        {/* Números de dano flutuantes (como na batalha) */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 12 }}>
          {damagePops.map(p => (
            <span key={p.id} style={{
              position: 'absolute', left: `${p.left}%`, top: `${p.top}%`, transform: 'translate(-50%, -50%)',
              fontWeight: 800, fontSize: p.crit ? '2.1rem' : '1.5rem',
              color: p.kind === 'coin' ? '#fde047' : p.kind === 'miss' ? '#cbd5e1' : p.crit ? '#f59e0b' : '#fca5a5',
              textShadow: p.crit ? '0 0 12px rgba(245,158,11,0.95), 0 2px 2px #000' : '0 2px 3px #000',
              animation: 'dmgFloat 1.05s ease-out forwards', whiteSpace: 'nowrap'
            }}>
              {p.crit ? `💥 CRÍTICO ${p.text}` : p.text}
            </span>
          ))}
          {/* Overlay de GOLPE CRÍTICO (como a animação da batalha do boss) */}
          {critFx && (
            <div key={critFx.id} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 30, animation: 'critFlash 0.9s ease-out forwards' }}>
              <div style={{
                fontSize: '3.4rem', fontWeight: 900, whiteSpace: 'nowrap',
                color: critFx.side === 'in' ? '#ef4444' : '#fbbf24',
                textShadow: critFx.side === 'in'
                  ? '0 0 25px rgba(239,68,68,0.9), 0 0 70px rgba(239,68,68,0.45), 0 3px 3px #000'
                  : '0 0 25px rgba(251,191,36,0.9), 0 0 70px rgba(251,191,36,0.45), 0 3px 3px #000',
              }}>
                {critFx.msg || (critFx.side === 'in' ? '💥 CRÍTICO!' : '💥 CRÍTICO!')}
              </div>
            </div>
          )}
        </div>
        {/* SLOTS DE ARMAS: armas na horizontal (6 por página) + PICARETAS num slot VERTICAL por raridade. */}
        {handOptions.length > 0 && (() => {
          if (mobileControlsVisible && typeof window !== 'undefined' && (window.innerWidth < 680 || window.innerHeight > window.innerWidth)) {
            return null;
          }
          const rarityRank = (r: any) => ({ common: 0, comum: 0, uncommon: 1, incomum: 1, rare: 2, raro: 2, epic: 3, epico: 3, 'épico': 3, legendary: 4, lendario: 4, 'lendário': 4 } as any)[String(r || 'common').toLowerCase()] ?? 0;
          const weaponList = handOptions.filter((o: any) => !o.isPickaxe);
          const pickaxes = handOptions.filter((o: any) => o.isPickaxe).sort((a: any, b: any) => rarityRank(b.rarity) - rarityRank(a.rarity));
          const PER = 6;
          const maxPage = Math.max(0, Math.ceil(weaponList.length / PER) - 1);
          const page = Math.min(handPage, maxPage);
          const pageItems = weaponList.slice(page * PER, page * PER + PER);
          const go = (dir: number) => setHandPage(p => Math.max(0, Math.min(maxPage, p + dir)));
          const arrowBtn = (dir: number, enabled: boolean) => (
            <button disabled={!enabled} onClick={() => go(dir)}
              style={{ width: 26, height: 48, borderRadius: 8, border: '1px solid rgba(255,255,255,0.25)', background: enabled ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.03)', color: enabled ? '#fff' : 'rgba(255,255,255,0.3)', cursor: enabled ? 'pointer' : 'default', fontSize: '1.05rem', fontWeight: 'bold', flexShrink: 0 }}>
              {dir < 0 ? '‹' : '›'}
            </button>
          );
          const slotBtn = (o: any, size: number) => (
            <button key={o.id} title={`${o.title} — clique para equipar/guardar`} onClick={() => equipHandRef.current(o.id)}
              style={{ width: size, height: size, borderRadius: 8, border: (handActiveId === o.id || handActiveShieldId === o.id) ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.3)', background: (handActiveId === o.id || handActiveShieldId === o.id) ? 'rgba(251,191,36,0.25)' : 'rgba(255,255,255,0.08)', padding: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
              {o.imageUrl ? <img src={o.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : (o.isPickaxe ? '⛏️' : '⚔️')}
            </button>
          );
          return (
            <div
              onTouchStart={e => { (window as any).__handSwipeX = e.touches[0].clientX; }}
              onTouchEnd={e => { const sx = (window as any).__handSwipeX; if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }}
              style={{ position: 'absolute', left: '50%', bottom: mobileControlsVisible ? 82 : 70, transform: 'translateX(-50%)', zIndex: 10, display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(0,0,0,0.6)', padding: 8, borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)', maxWidth: mobileControlsVisible ? 'calc(100vw - 320px)' : '96vw', overflowX: 'auto' }}>
              <span style={{ color: '#fff', fontSize: '0.7rem', marginRight: 2, whiteSpace: 'nowrap' }}>⚔️ Armas:</span>
              {arrowBtn(-1, page > 0)}
              <div style={{ display: 'flex', gap: 8 }}>
                {pageItems.map((o: any) => slotBtn(o, 48))}
              </div>
              {arrowBtn(1, page < maxPage)}
              {maxPage > 0 && <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.62rem', marginLeft: 2 }}>{page + 1}/{maxPage + 1}</span>}
              {/* Slot VERTICAL de PICARETAS (uma acima da outra, por raridade) */}
              {pickaxes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginLeft: 6, paddingLeft: 6, borderLeft: '1px solid rgba(255,255,255,0.25)' }} title="Picaretas (por raridade)">
                  {pickaxes.map((o: any) => slotBtn(o, 40))}
                </div>
              )}
            </div>
          );
        })()}
        {/* Inventário de consumíveis ÚTEIS (cura HP / cura de efeitos) */}
        {consumables.length > 0 && (() => {
          if (mobileControlsVisible && typeof window !== 'undefined' && (window.innerWidth < 680 || window.innerHeight > window.innerWidth)) {
            return null;
          }
          return (
            <div style={{ position: 'absolute', left: '50%', bottom: mobileControlsVisible ? 20 : 10, transform: 'translateX(-50%)', zIndex: 10, display: 'flex', gap: 8, background: 'rgba(0,0,0,0.55)', padding: 8, borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)', maxWidth: mobileControlsVisible ? 'calc(100vw - 320px)' : '96vw', overflowX: 'auto' }}>
            <span style={{ color: '#fff', fontSize: '0.7rem', alignSelf: 'center', marginRight: 4 }}>Mochila:</span>
            {consumables.map((c, i) => (
              <button key={c.key} draggable
                onDragStart={() => { dragIdxRef.current = i; }}
                onDragOver={(e) => e.preventDefault()}
onDrop={() => {
                  const from = dragIdxRef.current;
                  if (from == null || from === i) return;
                  setConsumables(prev => {
                    const arr = [...prev];
                    const [m] = arr.splice(from, 1);
                    arr.splice(i, 0, m);
                    saveConsumableOrder(userData?.uid, arr);
                    return arr;
                  });
                  dragIdxRef.current = null;
                }}
                onClick={() => consumeAt(i)}
                title={`${c.title}${c.heal ? ` (+${c.heal} ❤️)` : ''} — x${c.qty} · tecla ${(i + 1) % 10}`}
                style={{ position: 'relative', width: 50, height: 50, borderRadius: 8, border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.08)', cursor: (c.heal || 0) > 0 ? 'pointer' : 'default', padding: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: (c.heal || 0) > 0 ? 1 : 0.55 }}>
                {c.imageUrl ? <img src={c.imageUrl} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : '🧪'}
                <span style={{ position: 'absolute', left: 2, top: 0, fontSize: '0.58rem', color: '#fde047', fontWeight: 800, textShadow: '0 1px 2px #000' }}>{(i + 1) % 10}</span>
                {c.qty > 1 && <span style={{ position: 'absolute', right: 1, bottom: 0, background: 'rgba(0,0,0,0.8)', color: '#fff', fontSize: '0.62rem', fontWeight: 700, padding: '0 4px', borderRadius: 6, lineHeight: '1.25' }}>{c.qty}</span>}
              </button>
            ))}
          </div>
          );
        })()}
        {/* "Puff" de fumaça na porta (resposta errada). */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 13 }}>
          {puffs.map(p => (
            <span key={p.id} style={{
              position: 'absolute', left: `${p.left}%`, top: `${p.top}%`, width: 90, height: 90, marginLeft: -45, marginTop: -45,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(230,230,240,0.95) 0%, rgba(170,170,185,0.65) 40%, rgba(200,200,215,0) 72%)',
              animation: 'puffPop 0.9s ease-out forwards',
            }} />
          ))}
        </div>
        {/* RECOMPENSA do baú: baú aberto + itens em círculos por RARIDADE + tooltip. */}
        {chestReward && (
          <div onClick={() => setChestReward(null)} style={{ position: 'absolute', inset: 0, zIndex: 32, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.72)', padding: 16, cursor: 'pointer' }}>
            <style>{'@keyframes chestPop{0%{transform:scale(.4) rotate(-8deg);opacity:0}60%{transform:scale(1.15) rotate(4deg);opacity:1}100%{transform:scale(1) rotate(0);opacity:1}}@keyframes lootIn{0%{transform:translateY(24px) scale(.4);opacity:0}100%{transform:translateY(0) scale(1);opacity:1}}'}</style>
            <div style={{ fontSize: 60, animation: 'chestPop 0.6s ease-out', filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.55))' }}>🧰</div>
            <div style={{ color: '#fff', fontWeight: 800, marginTop: 6, marginBottom: 16, textShadow: '0 2px 6px #000', letterSpacing: 0.5 }}>Baú aberto!</div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 560 }}>
              {chestReward.coins > 0 && (
                <div title={`${chestReward.coins} moedas`} style={{ width: 66, height: 66, borderRadius: '50%', border: '3px solid #fbbf24', background: 'rgba(251,191,36,0.18)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: 24, boxShadow: '0 0 12px #fbbf2466', animation: 'lootIn 0.5s ease-out' }}>
                  🪙<span style={{ fontSize: '0.72rem', fontWeight: 'bold', color: '#fde68a' }}>+{chestReward.coins}</span>
                </div>
              )}
              {chestReward.items.map((it, i) => {
                const col = ({ common: '#9ca3af', uncommon: '#4ade80', rare: '#60a5fa', epic: '#c084fc', mestre: '#ef4444', legendary: '#fbbf24' } as any)[it.rarity] || '#9ca3af';
                return (
                  <div key={i} title={`${it.title} — ${it.rarity}${it.quantity > 1 ? ` x${it.quantity}` : ''}`}
                    style={{ width: 66, height: 66, borderRadius: '50%', border: `3px solid ${col}`, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', boxShadow: `0 0 14px ${col}88`, animation: `lootIn 0.5s ease-out ${0.1 + i * 0.08}s both` }}>
                    {it.imageUrl ? <img src={it.imageUrl} alt="" style={{ width: '82%', height: '82%', objectFit: 'contain' }} /> : <span style={{ fontSize: 24 }}>🎁</span>}
                  </div>
                );
              })}
            </div>
            <div style={{ color: '#cbd5e1', fontSize: '0.75rem', marginTop: 16 }}>clique para fechar</div>
          </div>
        )}
        {(dead || bossTouched) && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.65)', color: '#fff', fontSize: '1.2rem', fontWeight: 'bold', textAlign: 'center', flexDirection: 'column', gap: 12 }}>
            {bossTouched ? (<>⚔️ BOSS ENCONTRADO!<br /><span style={{ fontSize: '0.85rem', fontWeight: 'normal', color: '#fbbf24' }}>(aqui entraria a batalha da missão)</span></>) : (<>💀 Derrotado pelos perigos do mapa!</>)}
            <button onClick={regenerate} style={{ padding: '8px 16px', borderRadius: 8, background: '#fbbf24', color: '#000', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>Jogar de novo</button>
          </div>
        )}
        {/* Pergunta da PORTA (mesmo critério da batalha). */}
        {(doorQuestion || doorBusy) && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.72)', padding: 16 }}>
            <div style={{ maxWidth: 560, width: '100%', background: '#0f172a', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 12, padding: 18, color: '#fff' }}>
              {doorBusy ? (
                <div style={{ textAlign: 'center', padding: 20 }}>⏳ Preparando a pergunta da porta…</div>
              ) : (
                <>
                  <div style={{ fontSize: '0.78rem', color: '#fbbf24', marginBottom: 8 }}>🚪 A porta está trancada — responda para passar:</div>
                  {doorQuestion.imageUrl && <img src={doorQuestion.imageUrl} alt="" style={{ maxHeight: 120, display: 'block', margin: '0 auto 10px' }} />}
                  <div style={{ fontWeight: 700, fontSize: '1.05rem', marginBottom: 12 }} dangerouslySetInnerHTML={{ __html: doorQuestion.title || '' }} />
                  <div style={{ display: 'grid', gap: 8 }}>
                    {doorQuestion.options.map((o: any, i: number) => (
                      <button key={i} onClick={() => answerDoor(i)}
                        style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer', fontWeight: 600 }}>
                        {o.imageUrl ? <img src={o.imageUrl} alt="" style={{ height: 26, verticalAlign: 'middle', marginRight: 8 }} /> : null}
                        <span dangerouslySetInnerHTML={{ __html: o.text || '' }} />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        {/* LUTA CONTRA O BOSS por PERGUNTAS (sem modal escuro durante o combate ou fatality) */}
        {bossFight && !bossFight.done && (
          bossFight.question ? (
            /* Batalha em Andamento: Pergunta no topo, Respostas no rodapé lado a lado, centro 3D 100% desobstruído */
            <div style={{ position: 'absolute', inset: 0, zIndex: 31, pointerEvents: 'none', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '12px 16px' }}>
              {/* Card de Pergunta no Topo */}
              <div style={{
                pointerEvents: 'auto',
                alignSelf: 'center',
                width: '100%',
                maxWidth: 620,
                background: 'rgba(15, 23, 42, 0.85)',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                borderRadius: 12,
                padding: '8px 16px',
                color: '#fff',
                boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: '0.78rem', color: '#fca5a5', fontWeight: 700, letterSpacing: '0.4px' }}>⚔️ LUTA CONTRA O CHEFE</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {bossTimeLeft !== null && (
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        color: bossTimeLeft <= 5 ? '#ef4444' : bossTimeLeft <= 10 ? '#f59e0b' : '#38bdf8',
                        background: 'rgba(0,0,0,0.3)',
                        padding: '2px 8px',
                        borderRadius: 999,
                        border: `1px solid ${bossTimeLeft <= 5 ? 'rgba(239,68,68,0.5)' : 'rgba(56,189,248,0.3)'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4
                      }}>
                        ⏱️ {Math.ceil(bossTimeLeft)}s
                      </span>
                    )}
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8', background: 'rgba(255,255,255,0.08)', padding: '2px 8px', borderRadius: 999 }}>
                      Pergunta {Math.min(bossFight.totalQuestions || 10, bossFight.qIndex + 1)}/{bossFight.totalQuestions || 10}
                    </span>
                  </div>
                </div>
                {bossTimeLeft !== null && (
                  <div style={{ width: '100%', height: 4, background: 'rgba(255,255,255,0.12)', borderRadius: 2, overflow: 'hidden', marginBottom: 6 }}>
                    <div style={{
                      height: '100%',
                      width: `${Math.max(0, Math.min(100, (bossTimeLeft / (bossFight.question.timeLimit || 30)) * 100))}%`,
                      background: bossTimeLeft <= 5 ? '#ef4444' : bossTimeLeft <= 10 ? '#f59e0b' : '#38bdf8',
                      transition: 'width 0.1s linear',
                    }} />
                  </div>
                )}
                {bossFight.question.imageUrl && (
                  <img
                    src={bossFight.question.imageUrl}
                    alt=""
                    style={{ maxHeight: 70, display: 'block', margin: '4px auto 6px', borderRadius: 6, objectFit: 'contain' }}
                  />
                )}
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: '0.94rem',
                    lineHeight: 1.35,
                    textAlign: 'center',
                    maxHeight: '4.2em',
                    overflowY: 'auto',
                  }}
                  dangerouslySetInnerHTML={{ __html: bossFight.question.title || '' }}
                />
                {bossFeedback && (
                  <div style={{
                    marginTop: 4,
                    textAlign: 'center',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    color: bossFeedback.startsWith('✅') ? '#10b981' : '#f87171',
                  }}>
                    {bossFeedback}
                  </div>
                )}
              </div>

              {/* Card de Respostas Embaixo, lado a lado (igual missões) */}
              <div style={{
                pointerEvents: 'auto',
                alignSelf: 'center',
                width: '100%',
                maxWidth: 820,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                justifyContent: 'center',
                alignItems: 'stretch',
                paddingBottom: 4,
              }}>
                {bossFight.question.options.map((o: any, i: number) => (
                  <button
                    key={i}
                    onClick={() => bossAnswerRef.current(i)}
                    style={{
                      flex: '1 1 calc(50% - 8px)',
                      minWidth: 160,
                      maxWidth: 400,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: 'rgba(15, 23, 42, 0.88)',
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      color: '#fff',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.18s ease',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.background = 'rgba(245, 158, 11, 0.2)';
                      e.currentTarget.style.borderColor = 'rgba(245, 158, 11, 0.6)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = 'rgba(15, 23, 42, 0.88)';
                      e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.2)';
                    }}
                  >
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      background: 'rgba(245, 158, 11, 0.25)',
                      border: '1px solid rgba(245, 158, 11, 0.6)',
                      color: '#fbbf24',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      flexShrink: 0,
                    }}>
                      {String.fromCharCode(65 + i)}
                    </span>
                    {o.imageUrl && <img src={o.imageUrl} alt="" style={{ height: 24, maxHeight: 24, objectFit: 'contain', borderRadius: 4 }} />}
                    <span style={{ fontSize: '0.88rem', fontWeight: 600, flex: 1 }} dangerouslySetInnerHTML={{ __html: o.text || '' }} />
                  </button>
                ))}
              </div>
            </div>
          ) : bossFeedback ? (
            /* Feedback do golpe em andamento no topo sem cobrir a ação */
            <div style={{ position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 31, pointerEvents: 'none' }}>
              <div style={{ background: 'rgba(15, 23, 42, 0.88)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 999, padding: '6px 18px', color: '#fff', fontSize: '0.88rem', fontWeight: 700, boxShadow: '0 4px 14px rgba(0,0,0,0.5)' }}>
                <span style={{ color: bossFeedback.startsWith('✅') ? '#34d399' : '#f87171' }}>{bossFeedback}</span>
              </div>
            </div>
          ) : null
        )}
        {/* TELA FINAL DE RESULTADO DO CENÁRIO (após a cinemática completa) */}
        {scenarioResult && (
          <div style={{
            position: 'absolute', inset: 0, zIndex: 40,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'radial-gradient(circle, rgba(15,23,42,0.88) 0%, rgba(2,6,23,0.96) 100%)',
            backdropFilter: 'blur(10px)', padding: 16,
            animation: 'fadeIn 0.4s ease-out'
          }}>
            <div style={{
              maxWidth: 500, width: '100%',
              background: '#0f172a',
              border: scenarioResult === 'victory' ? '2px solid #fbbf24' : '2px solid #ef4444',
              borderRadius: 20, padding: '28px 24px', color: '#fff',
              boxShadow: scenarioResult === 'victory' ? '0 16px 48px rgba(251,191,36,0.3)' : '0 16px 48px rgba(239,68,68,0.3)',
              textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16
            }}>
              {scenarioResult === 'victory' ? (
                <>
                  <div style={{ fontSize: '3.6rem', animation: 'chestPop 0.6s ease-out' }}>🎁</div>
                  <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.5px' }}>
                    🏆 VITÓRIA ÉPICA!
                  </div>
                  <div style={{ color: '#e2e8f0', fontSize: '0.98rem', lineHeight: 1.5, maxWidth: 420 }}>
                    Você superou todos os perigos e derrotou o grande Guardião do Cenário!
                  </div>
                  {/* Recompensas do Baú */}
                  <div style={{
                    display: 'flex', gap: 20, justifyContent: 'center', alignItems: 'center',
                    background: 'rgba(255,255,255,0.05)', padding: '12px 24px', borderRadius: 14,
                    border: '1px solid rgba(255,255,255,0.1)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.15rem', fontWeight: 800, color: '#fbbf24' }}>
                      <span style={{ fontSize: '1.5rem' }}>🪙</span> +100 Moedas
                    </div>
                    <div style={{ width: 1, height: 28, background: 'rgba(255,255,255,0.2)' }} />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1.15rem', fontWeight: 800, color: '#60a5fa' }}>
                      <span style={{ fontSize: '1.5rem' }}>✨</span> +120 XP
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      stopVictoryMusic();
                      if (onVictory) onVictory({ coins: coins + 100, xp: 120 });
                      else if (onExit) onExit();
                      else regenerate();
                    }}
                    style={{
                      marginTop: 8, padding: '12px 32px',
                      background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
                      color: '#000', border: 'none', borderRadius: 12,
                      fontWeight: 800, fontSize: '1.05rem', cursor: 'pointer',
                      boxShadow: '0 6px 20px rgba(245,158,11,0.4)',
                      transition: 'transform 0.15s ease'
                    }}
                    onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.04)')}
                    onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                  >
                    Receber Recompensas
                  </button>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '3.6rem' }}>💀</div>
                  <div style={{ fontSize: '1.8rem', fontWeight: 900, color: '#ef4444' }}>
                    VOCÊ FOI DERROTADO
                  </div>
                  <div style={{ color: '#cbd5e1', fontSize: '0.95rem', lineHeight: 1.4 }}>
                    O Guardião do Cenário foi implacável. Recupere suas forças para tentar de novo!
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                    <button
                      onClick={() => {
                        stopVictoryMusic();
                        regenerate();
                      }}
                      style={{
                        padding: '10px 24px', background: '#3b82f6', color: '#fff',
                        border: 'none', borderRadius: 10, fontWeight: 700, cursor: 'pointer'
                      }}
                    >
                      Tentar Novamente
                    </button>
                    {onExit && (
                      <button
                        onClick={() => {
                          stopVictoryMusic();
                          onExit();
                        }}
                        style={{
                          padding: '10px 24px', background: 'rgba(255,255,255,0.1)', color: '#fff',
                          border: '1px solid rgba(255,255,255,0.2)', borderRadius: 10, fontWeight: 700, cursor: 'pointer'
                        }}
                      >
                        Sair
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        {/* Flash do FATALITY (golpe final no boss) */}
        {bossFlash && (
          <div style={{
            position: 'absolute', inset: 0, zIndex: 32, pointerEvents: 'none',
            background: bossFlash === 'death-evaporate' ? 'radial-gradient(circle, rgba(200,200,200,0.65), rgba(0,0,0,0.85))'
              : bossFlash === 'death-slice' ? 'linear-gradient(45deg, rgba(239,68,68,0.75), rgba(0,0,0,0.6))'
                : bossFlash === 'death-fall' ? 'radial-gradient(circle, rgba(124,58,237,0.6), rgba(0,0,0,0.85))'
                  : 'radial-gradient(circle, rgba(255,140,0,0.75), rgba(0,0,0,0.85))',
            animation: 'critFlash 0.9s ease-out forwards',
          }} />
        )}
        {/* Animação de uso do consumível, seguindo o BONECO (transform atualizado no loop).
            Wrapper 0x0: a aura (ancorada no rodapé) fica exatamente sobre o personagem. */}
        <div ref={animWrapRef} style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, pointerEvents: 'none' }}>
          <ConsumableAnimationOverlay anim={activeConsumableAnim} onComplete={() => setActiveConsumableAnim(null)} />
        </div>
        {/* CONTROLES MOBILE VIRTUAIS (Dual Stick + D-Pad + Ações) */}
        <MapVirtualControls
          visible={mobileControlsVisible}
          onMove={(vec) => {
            joyRef.current = vec;
          }}
          onLook={(vec) => {
            joyCamRef.current = vec;
          }}
          onAttack={() => {
            attackActionRef.current();
          }}
          onJump={() => {
            jumpActionRef.current();
          }}
          onInteract={() => {
            interactRef.current();
          }}
          onTogglePickaxe={() => {
            pickaxeToggleRef.current();
          }}
          onToggleFp={() => {
            fpToggleRef.current();
          }}
          onCycleWeapon={cycleWeapon}
          onUseConsumable={useActiveConsumable}
          onToggleSprint={toggleSprint}
          isSprinting={isSprinting}
          activeWeapon={activeWeaponObj}
          activeConsumable={activeConsumableObj}
          hasPickaxe={hasRealPickaxeAnywhere}
        />
      </div>
    </div>
  );
}
