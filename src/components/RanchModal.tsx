import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Heart, Droplet, Smile, Dumbbell, Trophy, BookOpen, Utensils,
  Check, Edit2, Sparkles, Maximize2, Minimize2, Sprout, TrendingUp,
  Package, Tag, Skull, HeartHandshake, CloudRain, Sun, Newspaper, Send,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { resolveRanchPlaylist } from '../lib/ranchMusic';
import { fetchAnimalModels } from '../lib/model3d';
import { filterAvailableRows } from '../lib/inventorySlots';
import {
  fetchPets, savePet, fetchRanch, upsertRanch, fetchRanchItems, computePet, feedPet,
  addPetRelationshipPoints, withHistory, relationshipName, RELATIONSHIP_LEVELS,
  equipPet, releasePet, listPetOnBazar, unlistPetFromBazar, getPetRecruitBlockReason, type Pet,
} from '../lib/pets';
import { PET_COAT_PRESETS, PET_ACCESSORY_OPTIONS, resolvePetGender, type PetAppearance } from '../lib/petCustomization';
import {
  computePetLifeState, evaluateFosterMotherCandidate, formatPetAgeShort,
  getActiveMotherForBaby, getDependentBabiesForMother, lineageLabel, resolvePetVisualAppearance,
} from '../lib/petGenetics';
import { getAdvancedLiveExtra, getRanchSession, saveRanchSession } from '../lib/ranchSession';
import {
  computeCropProgress, computeLiveFoodLevel, computeLiveHayFreshness, consumeSeedFromInventory, convertCompostToFertilizer,
  createDefaultSlots, farmingSkillFromXp, harvestCropSlotToStock, listStockOnBazar, loadRanchFarmState,
  saveRanchFarmState, withdrawStockToInventory, type HarvestStockEntry, type PlantVisualType,
  type RanchFarmState, type SeedSourceType,
} from '../lib/ranchCrops';
import {
  getCurrentSeasonInfo, isCropAllowedInSeason, loadOrSyncTenantWeather, describeWeather,
  type SeasonId, type TenantWeatherState,
} from '../lib/ranchWeather';
import {
  formatMinutesHHMM, getBrasiliaAsLocalDate, getFarmerRoutineState,
  getRanchDayNightState, getRealUtcMs, syncServerTime,
} from '../lib/serverTime';
import {
  resolveSpeciesProduction, isPeriodicProductReady, collectAnimalProduct,
  butcherAnimalForDrops, breedPetsInRanch, attemptFosterAdoption,
} from '../lib/ranchProduction';
import {
  getAgroMarketSnapshot, loadBankAccount, investInFund, redeemFromFund,
  calculateInvestmentCurrentValue, type BankAccount, type MarketFundSnapshot,
} from '../lib/bank';
import { generateSeedDesignUrl } from '../lib/seedDesigner';
import { getSafeUrl } from '../lib/utils';
import {
  fetchOwnerActiveCaretaker, getCaretakerWorkStatus, markCaretakerIntroduced,
  reportCaretakerBiteAccident, resolveWorkingCaretakerNpc, syncPlayerActiveCaretaker,
  type RanchCaretakerNpc,
} from '../lib/ranchCaretakers';
import CaretakerClassifiedsModal from './CaretakerClassifiedsModal';
import Ranch3D, { type RanchCareCommand, type RanchLiveBridge, type RanchPetView } from './Ranch3D';

interface RanchModalProps {
  isOpen: boolean;
  onClose: () => void;
  userData: any;
  visitorMode?: boolean;
  visitorName?: string;
  visitorUser?: any;
}

function inferRanchKind(title: string): string {
  const t = (title || '').toLowerCase();
  if (t.includes('bomba') || t.includes('pump')) return 'water_pump';
  if (t.includes('palha') || t.includes('feno') || t.includes('hay') || t.includes('cama')) return 'hay';
  if (t.includes('água') || t.includes('agua') || t.includes('bebed') || t.includes('water')) return 'water_trough';
  if (t.includes('cerc') || t.includes('fence') || t.includes('curral')) return 'pen_fence';
  if (t.includes('banho') || t.includes('mangueira') || t.includes('bath')) return 'bath_station';
  if (t.includes('horta') || t.includes('plantio') || t.includes('canteiro') || t.includes('terreno')) return 'horta_plot';
  if (t.includes('estoque') || t.includes('silo') || t.includes('celeiro')) return 'harvest_stock';
  if (t.includes('compost')) return 'composter';
  if (t.includes('matern') || t.includes('ninho') || t.includes('reprod')) return 'breeding_nest';
  return 'food_trough';
}

const BARS = [
  { key: 'hunger', label: 'Fome', color: '#ef4444', Icon: Utensils },
  { key: 'thirst', label: 'Sede', color: '#3b82f6', Icon: Droplet },
  { key: 'interaction', label: 'Interação', color: '#eab308', Icon: Smile },
  { key: 'energy', label: 'Energia', color: '#a855f7', Icon: Heart },
  { key: 'hygiene', label: 'Higiene', color: '#06b6d4', Icon: Droplet },
  { key: 'bladder', label: 'Fisiológico', color: '#84cc16', Icon: Sparkles },
  { key: 'training', label: 'Treinamento', color: '#22c55e', Icon: Dumbbell },
] as const;

interface SeedCatalogOption {
  id: string;
  title: string;
  seedName: string;
  seedIconUrl: string;
  imageUrl: string;
  harvestTimeHours: number;
  plantVisualType: PlantVisualType;
  seedSource: SeedSourceType;
  feedHours: number;
  allowedSeasons?: SeasonId[];
}

export default function RanchModal({ isOpen, onClose, userData, visitorMode = false, visitorName = 'Visitante', visitorUser }: RanchModalProps) {
  const [pets, setPets] = useState<Pet[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [ranch, setRanch] = useState<{ water_level: number; water_updated_at: string } | null>(null);
  const [ranchItems, setRanchItems] = useState<{ id: string; kind: string; level: number }[]>([]);
  const [feedItems, setFeedItems] = useState<any[]>([]);
  const [seedCatalog, setSeedCatalog] = useState<SeedCatalogOption[]>([]);
  const [seedCounts, setSeedCounts] = useState<Record<string, number>>({});
  const [hasBazarLicense, setHasBazarLicense] = useState(false);
  const [bazarPriceDrafts, setBazarPriceDrafts] = useState<Record<string, string>>({});
  const [selectedSeedId, setSelectedSeedId] = useState<string>('');
  const [farmState, setFarmState] = useState<RanchFarmState>(() => ({
    foodLevel: 100,
    foodUpdatedAt: new Date().toISOString(),
    farmingXp: 0,
    slots: createDefaultSlots(),
    harvestStock: [],
    poopStored: 0,
    spoiledCount: 0,
    fertilizerCount: 0,
  }));
  const [quiz, setQuiz] = useState<any>(null);
  const [ranchEquipItems, setRanchEquipItems] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [workOutfit, setWorkOutfit] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cameraFocus, setCameraFocus] = useState<'ranch' | 'crops' | 'overview'>('ranch');
  const [showFarmDrawer, setShowFarmDrawer] = useState(false);
  const [careCommand, setCareCommand] = useState<RanchCareCommand | null>(null);
  const [taskQueue, setTaskQueue] = useState<RanchCareCommand[]>(() => getRanchSession(userData?.uid)?.taskQueue || []);
  const insistCountRef = useRef<Record<string, number>>({});
  const neglectAccRef = useRef<Record<string, number>>({});
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState('');
  const [backdropDown, setBackdropDown] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [tenantWeather, setTenantWeather] = useState<TenantWeatherState | null>(null);
  const [showAgroDrawer, setShowAgroDrawer] = useState(false);
  const [bankAcc, setBankAcc] = useState<BankAccount | null>(null);
  const [agroInvestInput, setAgroInvestInput] = useState<Record<string, string>>({ agro_graos: '100', coop_pecuaria: '100' });
  const [petBazarPrice, setPetBazarPrice] = useState('500');
  const [breedPartnerId, setBreedPartnerId] = useState('');
  const [fosterFemaleId, setFosterFemaleId] = useState('');
  const [timeSyncTick, setTimeSyncTick] = useState(0);
  const [activeCaretaker, setActiveCaretaker] = useState<RanchCaretakerNpc | null>(null);
  const [showCaretakerModal, setShowCaretakerModal] = useState(false);
  const [officialWaterPrice, setOfficialWaterPrice] = useState(35);

  // Presença e sincronização em tempo real (Dono + Visitantes + Chat balão direto)
  const [remotePeers, setRemotePeers] = useState<Array<{ uid: string; name: string; role: 'owner' | 'visitor'; avatarConfig?: any }>>([]);
  const [ownerOnline, setOwnerOnline] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [isLeavingRanch, setIsLeavingRanch] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);
  const anonVisitorUidRef = useRef(`guest_${Math.random().toString(36).slice(2, 10)}`);
  const ranchChannelRef = useRef<any>(null);
  const lastHostStateSyncRef = useRef(0);
  const liveBridgeRef = useRef<RanchLiveBridge>({
    ownerOnline: false,
    remotePeers: [],
    hostSnapshot: null,
    visitorStates: {},
    leavingUids: new Set<string>(),
    chatBubbles: [],
  });

  const uid = userData?.uid;
  const tenantId = userData?.tenantId || null;
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const targetAudioMoodRef = useRef<{ vol: number; rate: number }>({ vol: 0.35, rate: 1.0 });

  useEffect(() => {
    if (uid) saveRanchSession(uid, { taskQueue });
  }, [uid, taskQueue]);

  // Música de fundo do rancho (2 faixas em loop alternado + redução gradual de volume/ritmo à noite até iniciar o expediente + fade-out ao sair)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let tracks: string[] = [];
    let trackIdx = 0;
    let moodTimer = 0;

    const fadeOutAudio = (audio: HTMLAudioElement) => {
      const startVol = audio.volume;
      if (startVol <= 0.01 || audio.paused) {
        try { audio.pause(); audio.src = ''; } catch {}
        return;
      }
      const steps = 20;
      let step = 0;
      const timer = window.setInterval(() => {
        step += 1;
        const nextVol = Math.max(0, startVol * (1 - step / steps));
        try { audio.volume = nextVol; } catch {}
        if (step >= steps) {
          window.clearInterval(timer);
          try { audio.pause(); audio.src = ''; } catch {}
        }
      }, 40);
    };

    resolveRanchPlaylist(tenantId).then(list => {
      if (cancelled || list.length === 0) return;
      tracks = list;
      const audio = new Audio(tracks[0]);
      audio.volume = targetAudioMoodRef.current.vol;
      try {
        audio.playbackRate = targetAudioMoodRef.current.rate;
        (audio as any).preservesPitch = true;
      } catch {}
      audio.onended = () => {
        if (cancelled || tracks.length === 0) return;
        trackIdx = (trackIdx + 1) % tracks.length;
        audio.src = tracks[trackIdx];
        try {
          audio.volume = targetAudioMoodRef.current.vol;
          audio.playbackRate = targetAudioMoodRef.current.rate;
          (audio as any).preservesPitch = true;
        } catch {}
        audio.play().catch(() => {});
      };
      bgAudioRef.current = audio;
      audio.play().catch(() => {});

      // Interpolação gradual de volume e ritmo (playbackRate) conforme entrada em casa / início do expediente
      moodTimer = window.setInterval(() => {
        const a = bgAudioRef.current;
        if (!a || cancelled) return;
        const tgt = targetAudioMoodRef.current;
        const dv = tgt.vol - a.volume;
        if (Math.abs(dv) > 0.004) {
          a.volume = Math.max(0, Math.min(1, a.volume + Math.sign(dv) * Math.min(Math.abs(dv), 0.008)));
        } else {
          a.volume = tgt.vol;
        }
        const dr = tgt.rate - a.playbackRate;
        if (Math.abs(dr) > 0.004) {
          try { a.playbackRate = Math.max(0.5, Math.min(1.5, a.playbackRate + Math.sign(dr) * Math.min(Math.abs(dr), 0.006))); } catch {}
        } else {
          try { a.playbackRate = tgt.rate; } catch {}
        }
      }, 100);
    });

    return () => {
      cancelled = true;
      if (moodTimer) window.clearInterval(moodTimer);
      const active = bgAudioRef.current;
      bgAudioRef.current = null;
      if (active) fadeOutAudio(active);
    };
  }, [isOpen, tenantId]);

  const load = async () => {
    if (!uid) return;
    setLoading(true);
    try {
      const [p, m, r, ri, fState, catalogRes, weatherRes] = await Promise.all([
        fetchPets(uid),
        fetchAnimalModels(tenantId).catch(() => []),
        fetchRanch(uid),
        fetchRanchItems(uid),
        loadRanchFarmState(uid),
        tenantId
          ? supabase.from('store_items').select('*').eq('tenant_id', tenantId)
          : supabase.from('store_items').select('*'),
        syncServerTime(true).then(() => { setTimeSyncTick(x => x + 1); return loadOrSyncTenantWeather(tenantId); }).catch(() => null),
      ]);
      const realNow = getRealUtcMs();
      setNowTick(realNow);
      setTimeSyncTick(x => x + 1);
      if (weatherRes) setTenantWeather(weatherRes);
      const curSeason = getCurrentSeasonInfo(getBrasiliaAsLocalDate(realNow));
      const curWeatherDesc = weatherRes ? describeWeather(weatherRes, curSeason, realNow) : null;
      if (tenantId && !visitorMode) {
        loadBankAccount(uid, tenantId).then(setBankAcc).catch(() => {});
      }
      if (!visitorMode) {
        syncPlayerActiveCaretaker({ studentId: uid, tenantId, nowMs: realNow })
          .then(res => {
            setActiveCaretaker(res.caretaker);
            if (res.autoRenewMsg) setMsg(res.autoRenewMsg);
          })
          .catch(() => {});
      } else {
        fetchOwnerActiveCaretaker({ studentId: uid, tenantId, nowMs: realNow })
          .then(ct => setActiveCaretaker(ct))
          .catch(() => {});
      }
      const normIso = new Date(realNow).toISOString();
      const normTs = (iso?: string | null) => {
        if (!iso) return normIso;
        const ms = Date.parse(iso);
        return !Number.isFinite(ms) || ms > realNow + 60000 ? normIso : iso;
      };
      const fixedPets = p.map(pet => {
        const hu = normTs(pet.hunger_updated_at);
        const tu = normTs(pet.thirst_updated_at);
        const iu = normTs(pet.interaction_updated_at);
        if (hu !== pet.hunger_updated_at || tu !== pet.thirst_updated_at || iu !== pet.interaction_updated_at) {
          const np = { ...pet, hunger_updated_at: hu, thirst_updated_at: tu, interaction_updated_at: iu };
          if (!visitorMode) savePet(np).catch(() => {});
          return np;
        }
        return pet;
      });
      let fixedRanch = r;
      if (r && normTs(r.water_updated_at) !== r.water_updated_at) {
        fixedRanch = { ...r, water_updated_at: normIso };
        if (!visitorMode) upsertRanch(uid, tenantId, { water_updated_at: normIso }).catch(() => {});
      }
      const fixedFState: RanchFarmState = {
        ...fState,
        foodUpdatedAt: normTs(fState.foodUpdatedAt),
        hayUpdatedAt: normTs(fState.hayUpdatedAt),
      };
      setPets(fixedPets); setModels(m); setRanch(fixedRanch); setRanchItems(ri);
      // Limpa plantações que já apodreceram por completo e converte em restos para composteira
      const fSkill = farmingSkillFromXp(fixedFState.farmingXp);
      let spoiledNow = 0;
      const cleanedSlots = fixedFState.slots.map(s => {
        if (s.state === 'planted') {
          const effSlot = curWeatherDesc?.autoWaters ? { ...s, watered: true } : s;
          const prog = computeCropProgress(effSlot, fSkill.level, realNow, curSeason.growthMult, curWeatherDesc?.growthMult ?? 1);
          if (prog.isSpoiled) {
            spoiledNow += 1;
            return { index: s.index, state: 'tilled' as const, soilQuality: s.soilQuality, watered: false, fertilized: false };
          }
          if (curWeatherDesc?.autoWaters && !s.watered) return { ...s, watered: true };
        }
        return s;
      });
      const updatedFarmState: RanchFarmState = {
        ...fixedFState,
        slots: cleanedSlots,
        spoiledCount: (fixedFState.spoiledCount || 0) + spoiledNow,
      };
      setFarmState(updatedFarmState);
      if ((spoiledNow > 0 || fixedFState.foodUpdatedAt !== fState.foodUpdatedAt) && !visitorMode) {
        saveRanchFarmState(uid, tenantId, updatedFarmState).catch(() => {});
      }

      // Alimentos cultiváveis cadastrados na loja + preço de referência da água na Loja Oficial
      const allStoreRows = (catalogRes?.data as any[]) || [];
      const waterRefRow = allStoreRows.find(r => {
        const d = r.data || {};
        const nm = `${r.title || ''} ${d.title || ''}`;
        if (d.ranchKind === 'water_pump' || /bomba/i.test(nm)) return false;
        return d.ranchKind === 'water_refill' || (/\b(água|agua|balde d'água|galão)\b/i.test(nm) && (d.gameEffect === 'ranch_item' || d.gameEffect === 'pet_feed' || /ranch|bebedouro/i.test(nm)));
      });
      if (waterRefRow) {
        const wp = Number(waterRefRow.price ?? waterRefRow.cost ?? waterRefRow.data?.price ?? waterRefRow.data?.cost ?? 0);
        if (wp > 0) setOfficialWaterPrice(wp);
      }
      const seeds: SeedCatalogOption[] = [];
      const seenSeedTitles = new Set<string>();
      for (const row of allStoreRows) {
        const d = row.data || {};
        const isFood = d.gameEffect === 'pet_feed' || d.consumableAnimPreset === 'eat_food';
        if (!isFood) continue;
        const title = row.title || d.title || 'Alimento';
        const key = String(title).trim().toLowerCase();
        if (seenSeedTitles.has(key)) continue;
        seenSeedTitles.add(key);
        const vType = (d.plantVisualType as PlantVisualType) || 'plant';
        const imgUrl = row.image_url || d.imageUrl || d.image_url || '';
        seeds.push({
          id: row.id,
          title,
          seedName: d.seedName || `Semente de ${title}`,
          seedIconUrl: generateSeedDesignUrl(title, vType, imgUrl),
          imageUrl: imgUrl,
          harvestTimeHours: Number(d.harvestTimeHours) || 24,
          plantVisualType: vType,
          seedSource: (d.seedSource as SeedSourceType) || 'store',
          feedHours: Number(d.feedHours) || 1,
          allowedSeasons: Array.isArray(d.allowedSeasons) ? d.allowedSeasons : undefined,
        });
      }
      setSeedCatalog(seeds);
      if (!selectedSeedId && seeds.length > 0) setSelectedSeedId(seeds[0].id);

      let { data: inv } = await supabase.from('user_items').select('*').eq('student_id', uid);
      inv = filterAvailableRows(inv || [], userData, userData?.inventoryPreferences?.slotMap || {});
      const sCounts: Record<string, number> = {};
      let bazarPermit = false;
      for (const row of (inv || [])) {
        const d = row.data || {};
        if (d.gameEffect === 'ranch_seed') {
          const targetId = String(d.seedTargetFoodId || row.item_id || '');
          if (targetId) sCounts[targetId] = (sCounts[targetId] || 0) + (Number(d.quantity) || 1);
        } else if (d.gameEffect === 'bazar_sale_permit') {
          bazarPermit = true;
        }
      }
      setSeedCounts(sCounts);
      setHasBazarLicense(bazarPermit);
      const storeIds = Array.from(new Set((inv || []).map((i: any) => i.item_id).filter(Boolean)));
      let store: any[] = [];
      if (storeIds.length) {
        const { data: st } = await supabase.from('store_items').select('*').in('id', storeIds);
        store = st || [];
      }
      const feed = (inv || []).map((i: any) => {
        if (i.data?.gameEffect === 'ranch_seed') return null;
        const s = store.find((x: any) => x.id === i.item_id && (x.data?.gameEffect === 'pet_feed' || x.data?.consumableAnimPreset === 'eat_food'));
        if (!s) return null;
        return {
          userItemId: i.id,
          itemId: i.item_id,
          title: s.title || s.name || s.data?.title || i.item_id,
          feedHours: Number(s.data?.feedHours) || 1,
          imageUrl: s.image_url || s.data?.imageUrl || '',
        };
      }).filter(Boolean);
      setFeedItems(feed);
      const equip = (inv || []).map((i: any) => {
        const s = store.find((x: any) => x.id === i.item_id && x.data?.gameEffect === 'ranch_item');
        if (!s) return null;
        return { userItemId: i.id, itemId: i.item_id, title: s.title || s.name || s.data?.title || i.item_id, kind: s.data?.ranchKind || inferRanchKind(s.title || s.name || s.data?.title || ''), level: Math.max(1, Number(s.data?.ranchLevel) || 1), imageUrl: s.image_url || s.data?.imageUrl || '' };
      }).filter(Boolean);
      setRanchEquipItems(equip);
      if (!selectedId && p.length) setSelectedId(p[0].id);
    } finally { setLoading(false); }
  };

  useEffect(() => { if (isOpen) load(); /* eslint-disable-next-line */ }, [isOpen, uid]);

  const myPresenceUid = visitorMode ? String(visitorUser?.uid || anonVisitorUidRef.current) : String(uid || '');
  const myPresenceName = visitorMode
    ? String(visitorUser?.name || visitorUser?.displayName || visitorName || 'Visitante')
    : String(userData?.name || userData?.displayName || 'Dono do Rancho');
  const myPresenceAvatar = visitorMode
    ? (visitorUser?.avatarConfig || visitorUser?.avatar_config || null)
    : (userData?.avatarConfig || userData?.avatar_config || null);

  // Canal Realtime do Rancho: presença simultânea, movimentação gradual, cuidados ao vivo e chat em balão
  useEffect(() => {
    if (!isOpen || !uid) return;
    setIsLeavingRanch(false);
    const bridge = liveBridgeRef.current;
    bridge.leavingUids.clear();
    bridge.visitorStates = {};
    bridge.chatBubbles = [];
    bridge.hostSnapshot = null;

    const ch = supabase.channel(`ranch_live_${uid}`, {
      config: {
        presence: { key: myPresenceUid },
        broadcast: { self: false },
      },
    });
    ranchChannelRef.current = ch;

    bridge.onEmitHostState = (snapshot: any) => {
      if (visitorMode || !ch) return;
      ch.send({ type: 'broadcast', event: 'host_state', payload: snapshot }).catch(() => {});
    };
    bridge.onEmitVisitorState = (st: any) => {
      if (!visitorMode || !ch) return;
      ch.send({
        type: 'broadcast',
        event: 'visitor_state',
        payload: { ...st, uid: myPresenceUid, name: myPresenceName, ts: Date.now() },
      }).catch(() => {});
    };

    const syncPresenceState = () => {
      const state = ch.presenceState() as Record<string, any[]>;
      const list: Array<{ uid: string; name: string; role: 'owner' | 'visitor'; avatarConfig?: any }> = [];
      let hostHere = !visitorMode;
      Object.values(state).forEach(entries => {
        const p = entries?.[0];
        if (!p?.uid) return;
        if (p.role === 'owner' && String(p.uid) === String(uid)) hostHere = true;
        if (String(p.uid) !== String(myPresenceUid)) {
          list.push({
            uid: String(p.uid),
            name: String(p.name || 'Jogador'),
            role: p.role === 'owner' ? 'owner' : 'visitor',
            avatarConfig: p.avatarConfig || null,
          });
        }
      });
      bridge.ownerOnline = hostHere;
      bridge.remotePeers = list;
      setOwnerOnline(hostHere);
      setRemotePeers(list);
    };

    ch.on('presence', { event: 'sync' }, syncPresenceState)
      .on('presence', { event: 'join' }, ({ newPresences }: any) => {
        syncPresenceState();
        const p = newPresences?.[0];
        if (p && String(p.uid) !== String(myPresenceUid)) {
          bridge.leavingUids.delete(String(p.uid));
          setMsg(p.role === 'owner'
            ? `🟢 ${p.name || 'O dono'} entrou no rancho! Agora vocês podem conversar.`
            : `👋 ${p.name || 'Um jogador'} está entrando no seu rancho!`);
        }
      })
      .on('presence', { event: 'leave' }, ({ leftPresences }: any) => {
        (leftPresences || []).forEach((p: any) => {
          if (p?.uid && String(p.uid) !== String(myPresenceUid)) {
            bridge.leavingUids.add(String(p.uid));
            setMsg(`👋 ${p.name || 'Visitante'} está indo embora pelo caminho...`);
          }
        });
        syncPresenceState();
      })
      .on('broadcast', { event: 'visitor_leaving' }, ({ payload }: { payload: any }) => {
        if (payload?.uid && String(payload.uid) !== String(myPresenceUid)) {
          bridge.leavingUids.add(String(payload.uid));
          setMsg(`👋 ${payload.name || 'Visitante'} se despediu e está saindo pelo caminho!`);
        }
      })
      .on('broadcast', { event: 'visitor_state' }, ({ payload }: { payload: any }) => {
        if (!payload?.uid || String(payload.uid) === String(myPresenceUid)) return;
        bridge.visitorStates[String(payload.uid)] = payload;
      })
      .on('broadcast', { event: 'host_state' }, ({ payload }: { payload: any }) => {
        if (!visitorMode || !payload) return;
        bridge.hostSnapshot = payload;
        const now = Date.now();
        if (now - lastHostStateSyncRef.current > 1100) {
          lastHostStateSyncRef.current = now;
          if (typeof payload.waterLevel === 'number') {
            setRanch({ water_level: payload.waterLevel, water_updated_at: new Date().toISOString() });
          }
          if (payload.caretakerObj !== undefined) {
            setActiveCaretaker(payload.caretakerObj);
          }
          if (typeof payload.foodLevel === 'number' || typeof payload.hayFreshness === 'number' || Array.isArray(payload.slots)) {
            setFarmState(prev => ({
              ...prev,
              ...(typeof payload.foodLevel === 'number' ? { foodLevel: payload.foodLevel, foodUpdatedAt: new Date().toISOString() } : {}),
              ...(typeof payload.hayFreshness === 'number' ? { hayFreshness: payload.hayFreshness, hayUpdatedAt: new Date().toISOString() } : {}),
              ...(Array.isArray(payload.slots) ? { slots: payload.slots } : {}),
            }));
          }
          if (Array.isArray(payload.petStats)) {
            const byId = new Map<string, any>(payload.petStats.map((s: any) => [String(s.id), s]));
            const nowIso = new Date().toISOString();
            setPets(prev => prev.map(p => {
              const s = byId.get(String(p.id));
              if (!s) return p;
              return {
                ...p,
                hunger: s.hunger ?? p.hunger,
                thirst: s.thirst ?? p.thirst,
                interaction: s.interaction ?? p.interaction,
                hunger_updated_at: nowIso,
                thirst_updated_at: nowIso,
                interaction_updated_at: nowIso,
              };
            }));
          }
        }
      })
      .on('broadcast', { event: 'visitor_action' }, ({ payload }: { payload: any }) => {
        if (!payload || String(payload.visitorUid) === String(myPresenceUid)) return;
        const vName = payload.visitorName || 'Visitante';
        if (payload.actionKind === 'water_crop' && typeof payload.slotIndex === 'number') {
          setMsg(`💧 ${vName} regou o Lote #${payload.slotIndex + 1} da sua horta!`);
        } else if (payload.petName) {
          const verb = payload.actionKind === 'water'
            ? 'deu água para'
            : payload.actionKind === 'feed'
              ? 'alimentou'
              : payload.actionKind === 'bath'
                ? 'deu banho em'
                : 'fez carinho em';
          setMsg(`💚 ${vName} ${verb} ${payload.petName}!`);
        }
        load();
      })
      .on('broadcast', { event: 'ranch_chat' }, ({ payload }: { payload: any }) => {
        if (!payload?.text || String(payload.senderUid) === String(myPresenceUid)) return;
        bridge.chatBubbles.push({
          senderUid: String(payload.senderUid),
          role: payload.role === 'owner' ? 'owner' : 'visitor',
          text: String(payload.text),
          expiresAt: performance.now() + 6200,
        });
      });

    ch.subscribe(async (status: string) => {
      if (status === 'SUBSCRIBED') {
        await ch.track({
          uid: myPresenceUid,
          name: myPresenceName,
          role: visitorMode ? 'visitor' : 'owner',
          avatarConfig: myPresenceAvatar,
          joinedAt: Date.now(),
        });
      }
    });

    const emitLeaveNow = () => {
      if (visitorMode) {
        try {
          ch.send({ type: 'broadcast', event: 'visitor_leaving', payload: { uid: myPresenceUid, name: myPresenceName } });
        } catch {}
      }
      try { ch.untrack(); } catch {}
    };

    window.addEventListener('beforeunload', emitLeaveNow);
    window.addEventListener('pagehide', emitLeaveNow);

    return () => {
      window.removeEventListener('beforeunload', emitLeaveNow);
      window.removeEventListener('pagehide', emitLeaveNow);
      if (leaveTimerRef.current) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
      emitLeaveNow();
      try { supabase.removeChannel(ch); } catch {}
      if (ranchChannelRef.current === ch) ranchChannelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, uid, visitorMode, myPresenceUid]);

  const handleRequestLeave = () => {
    if (!visitorMode || isLeavingRanch) {
      if (leaveTimerRef.current) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
      onClose();
      return;
    }
    setIsLeavingRanch(true);
    setMsg('👋 Voltando pelo caminho até o horizonte...');
    try {
      ranchChannelRef.current?.send({
        type: 'broadcast',
        event: 'visitor_leaving',
        payload: { uid: myPresenceUid, name: myPresenceName },
      });
      ranchChannelRef.current?.untrack();
    } catch {}
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null;
      onClose();
    }, 1850);
  };

  const sendRanchChat = (presetText?: string) => {
    const raw = (presetText ?? chatInput).trim();
    if (!raw || !ranchChannelRef.current) return;
    const text = raw.slice(0, 90);
    if (!presetText) setChatInput('');
    liveBridgeRef.current.chatBubbles.push({
      senderUid: myPresenceUid,
      role: visitorMode ? 'visitor' : 'owner',
      text,
      expiresAt: performance.now() + 6200,
    });
    ranchChannelRef.current.send({
      type: 'broadcast',
      event: 'ranch_chat',
      payload: {
        senderUid: myPresenceUid,
        senderName: myPresenceName,
        role: visitorMode ? 'visitor' : 'owner',
        text,
        ts: Date.now(),
      },
    }).catch(() => {});
  };

  const broadcastVisitorAction = (payload: { actionKind: string; petId?: string; petName?: string; slotIndex?: number }) => {
    if (!visitorMode || !ranchChannelRef.current) return;
    ranchChannelRef.current.send({
      type: 'broadcast',
      event: 'visitor_action',
      payload: { ...payload, visitorUid: myPresenceUid, visitorName: myPresenceName },
    }).catch(() => {});
  };

  const [nowTick, setNowTick] = useState(() => getRealUtcMs());
  const [liveExtra, setLiveExtra] = useState<Record<string, { energy: number; hygiene: number; bladder: number; hungerDrop: number; thirstDrop: number; interDrop: number; stress?: number }>>(() => getAdvancedLiveExtra(uid));
  const petsRef = useRef(pets); petsRef.current = pets;
  const liveExtraRef = useRef(liveExtra); liveExtraRef.current = liveExtra;
  const farmStateRef = useRef(farmState); farmStateRef.current = farmState;

  useEffect(() => {
    if (!isOpen || !uid) return;
    setLiveExtra(prev => ({ ...getAdvancedLiveExtra(uid), ...prev }));
  }, [isOpen, uid]);

  useEffect(() => {
    if (uid && Object.keys(liveExtra).length > 0) {
      saveRanchSession(uid, { liveExtra });
    }
  }, [uid, liveExtra]);

  useEffect(() => {
    if (!isOpen) return;
    syncServerTime(false).then(() => { setNowTick(getRealUtcMs()); setTimeSyncTick(x => x + 1); }).catch(() => {});
    setNowTick(getRealUtcMs());
    const id = setInterval(() => {
      const realNow = getRealUtcMs();
      const curPets = petsRef.current;
      const curFarm = farmStateRef.current;
      const curExtra = liveExtraRef.current;
      const curHasHay = ranchItems.some(r => r.kind === 'hay' && (r.level || 1) > 0);
      setNowTick(realNow);
      const activePetsCount = curPets.filter(x => x.state !== 'ran_away' && x.state !== 'dead').length;
      const curDayNight = getRanchDayNightState(
        curPets.some(x => x.state !== 'ran_away' && x.state !== 'dead' && /galo|rooster/i.test(`${x.species_name || ''} ${x.name || ''}`)),
        realNow
      );
      const sleepSlow = curDayNight.isSleepingHours ? 0.35 : 1.0;
      const curHayPct = curHasHay ? computeLiveHayFreshness(curFarm.hayFreshness ?? 100, curFarm.hayUpdatedAt, activePetsCount, realNow) : 0;
      setLiveExtra(prev => {
        const next = { ...prev };
        for (const p of curPets) {
          if (p.state === 'dead' || p.state === 'ran_away') continue;
          const life = computePetLifeState(p, realNow);
          const cur = next[p.id] || {
            energy: (p.stats as any)?.energy ?? 92,
            hygiene: (p.stats as any)?.hygiene ?? 95,
            bladder: (p.stats as any)?.bladder ?? 88,
            hungerDrop: 0,
            thirstDrop: 0,
            interDrop: 0,
            stress: (p.stats as any)?.stress ?? 0,
          };
          const uncomfortable = (cur.energy < 45 && (!curHasHay || curHayPct < 35)) || cur.hygiene < 25;
          const prevStress = cur.stress ?? (p.stats as any)?.stress ?? 0;
          const nextStress = uncomfortable
            ? Math.min(100, prevStress + (curHayPct < 20 ? 1.5 : 0.8))
            : Math.max(0, prevStress - (curHayPct >= 50 ? 1.2 : 0.5));
          next[p.id] = {
            energy: curDayNight.isSleepingHours ? cur.energy : Math.max(5, cur.energy - 0.045 * life.energyDrainMult),
            hygiene: Math.max(5, cur.hygiene - 0.03 * sleepSlow),
            bladder: Math.max(5, cur.bladder - 0.055 * sleepSlow),
            hungerDrop: cur.hungerDrop + 0.012 * sleepSlow,
            thirstDrop: cur.thirstDrop + 0.015 * sleepSlow,
            interDrop: cur.interDrop + 0.010 * sleepSlow,
            stress: nextStress,
          };
        }
        return next;
      });

      // Morte natural por idade avançada (somente após cumprir toda a expectativa de vida no Rancho)
      if (!visitorMode) {
        for (const p of curPets) {
          if (p.equipped || p.state !== 'ranch') continue;
          const life = computePetLifeState(p, realNow);
          if (life.shouldDieOfOldAge) {
            const agedOut = withHistory(
              { ...p, state: 'dead', equipped: false },
              'achievement',
              `Faleceu pacificamente de velhice aos ${Math.floor(life.ageDays)} dias de vida no Rancho.`
            );
            setPets(prev => prev.map(x => x.id === p.id ? agedOut : x));
            savePet(agedOut).catch(() => {});
            setMsg(`🕯️ ${p.name || p.species_name} partiu em paz de velhice aos ${Math.floor(life.ageDays)} dias.`);
          }
        }
      }

      // Negligência prolongada (apenas quando há fome/sede/solidão reais ou estresse grave com energia baixa)
      if (!visitorMode) {
        for (const p of curPets) {
          if (p.equipped || p.state === 'dead' || p.state === 'ran_away') continue;
          const c = computePet(p, realNow);
          const ex = curExtra[p.id];
          const curH = Math.max(0, c.hunger - (ex?.hungerDrop || 0));
          const curT = Math.max(0, c.thirst - (ex?.thirstDrop || 0));
          const curI = Math.max(0, c.interaction - (ex?.interDrop || 0));
          const curE = ex?.energy ?? (p.stats as any)?.energy ?? 92;
          const curStress = ex?.stress ?? (p.stats as any)?.stress ?? 0;
          const seriousStress = curStress >= 75 && curE < 45;
          const neglectedCount = (curH <= 12 ? 1 : 0) + (curT <= 12 ? 1 : 0) + (curI <= 10 ? 1 : 0) + (seriousStress ? 1 : 0);
          if (neglectedCount > 0) {
            neglectAccRef.current[p.id] = (neglectAccRef.current[p.id] || 0) + neglectedCount;
            if (neglectAccRef.current[p.id] >= 20) {
              neglectAccRef.current[p.id] = 0;
              let nextP = addPetRelationshipPoints(p, -1);
              if (nextP.relationship <= -1 || (c.suggested === 'flee' && (curH <= 12 || curT <= 12 || curI <= 10))) {
                nextP = withHistory({ ...nextP, state: 'ran_away', equipped: false }, 'achievement', 'Fugiu do rancho por falta de cuidados/comida/água e relacionamento muito baixo.');
                setMsg(`🏃 ${p.name || p.species_name} fugiu do rancho por falta de cuidados!`);
              } else {
                nextP = withHistory(nextP, 'record', seriousStress ? 'Perdeu relacionamento devido ao estresse (energia baixa e palha velha/desconforto).' : 'Perdeu pontos de relacionamento por ficar sem comida, água ou atenção.');
              }
              setPets(prev => prev.map(x => x.id === p.id ? nextP : x));
              savePet(nextP).catch(() => {});
            }
          }
        }
      }
    }, 3000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pets.length, ranchItems.length]);

  const computed = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computePet> & { energy: number; hygiene: number; bladder: number; stress: number }>();
    for (const p of pets) {
      const base = computePet(p, nowTick);
      const ex = liveExtra[p.id];
      const hunger = Math.max(0, Math.min(100, base.hunger - (ex?.hungerDrop || 0)));
      const thirst = Math.max(0, Math.min(100, base.thirst - (ex?.thirstDrop || 0)));
      const interaction = Math.max(0, Math.min(100, base.interaction - (ex?.interDrop || 0)));
      map.set(p.id, {
        ...base,
        hunger,
        thirst,
        interaction,
        energy: ex?.energy ?? (p.stats as any)?.energy ?? 92,
        hygiene: ex?.hygiene ?? (p.stats as any)?.hygiene ?? 95,
        bladder: ex?.bladder ?? (p.stats as any)?.bladder ?? 88,
        stress: ex?.stress ?? (p.stats as any)?.stress ?? 0,
      });
    }
    return map;
  }, [pets, nowTick, liveExtra]);

  const waterLevel = (() => {
    if (!ranch) return 100;
    const hrs = Math.max(0, (nowTick - new Date(ranch.water_updated_at).getTime()) / 3600000);
    const lvl = Number(ranch.water_level) || 0;
    const cap = 100 + ranchItems.filter(r => r.kind === 'water_trough').reduce((s, r) => s + (r.level - 1) * 20, 0);
    return Math.max(0, Math.min(cap, lvl - (100 / 24) * hrs));
  })();

  const foodLevel = useMemo(
    () => computeLiveFoodLevel(
      farmState.foodLevel,
      farmState.foodUpdatedAt,
      pets.filter(p => !p.equipped && p.state === 'ranch' && !computePetLifeState(p, nowTick).isDependentBaby).length,
      nowTick
    ),
    [farmState.foodLevel, farmState.foodUpdatedAt, pets, nowTick]
  );

  const hasHayInstalled = useMemo(() => ranchItems.some(r => r.kind === 'hay' && (r.level || 1) > 0), [ranchItems]);
  const hayFreshness = useMemo(
    () => hasHayInstalled
      ? computeLiveHayFreshness(
          farmState.hayFreshness ?? 100,
          farmState.hayUpdatedAt,
          pets.filter(p => !p.equipped && p.state === 'ranch').length,
          nowTick
        )
      : 0,
    [hasHayInstalled, farmState.hayFreshness, farmState.hayUpdatedAt, pets, nowTick]
  );

  const handleHayTidied = () => {
    if (visitorMode || !uid) return;
    const nextFresh = Math.max(0, Number((hayFreshness - 1.8).toFixed(1)));
    const nextState: RanchFarmState = { ...farmState, hayFreshness: nextFresh, hayUpdatedAt: new Date(getRealUtcMs()).toISOString() };
    setFarmState(nextState);
    saveRanchFarmState(uid, tenantId, nextState).catch(() => {});
  };

  const replaceHayBedding = async () => {
    if (visitorMode || !uid || !hasHay) return;
    const hayInv = ranchEquipItems.find((r: any) => r.kind === 'hay')
      || feedItems.find((f: any) => /palha|feno|hay/i.test(f.title));
    if (hayInv) {
      await consumeOne(hayInv.userItemId);
    } else {
      const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
      const curCoins = Number(uRow?.coins || 0);
      if (curCoins < 40) {
        setMsg('🌾 Sem fardo de palha/feno na mochila e menos de 40 moedas para comprar um novo!');
        return;
      }
      await supabase.from('users').update({ coins: curCoins - 40 }).eq('id', uid);
    }
    const nextState: RanchFarmState = {
      ...farmState,
      hayFreshness: 100,
      hayUpdatedAt: new Date(getRealUtcMs()).toISOString(),
    };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    setMsg(`🌾 Palha trocada por fardo novo e macio (100%)${hayInv ? ` usando 1x ${hayInv.title}` : ' (-40 moedas)'}!`);
    load();
  };

  const handleCaretakerAction = (action: {
    kind: 'feed_pet' | 'water_pet' | 'interact_pet' | 'bath_pet' | 'bottle_orphan' | 'refill_food' | 'refill_water' | 'clean_poop' | 'tidy_hay' | 'water_crop';
    petId?: string;
    slotIndex?: number;
    bonusMult: number;
    bittenByAnimal?: string;
  }) => {
    if (visitorMode || !uid) return;
    if (action.bittenByAnimal) {
      reportCaretakerBiteAccident({
        tenantId,
        studentId: uid,
        animalName: action.bittenByAnimal,
        nowMs: getRealUtcMs(),
      })
        .then(res => {
          if (res.caretaker) setActiveCaretaker(res.caretaker);
          if (res.message) setMsg(res.message);
        })
        .catch(() => {});
    }
    const nowIso = new Date(getRealUtcMs()).toISOString();
    const mult = action.bonusMult || 1;
    if (action.kind === 'clean_poop' && hasCompost) {
      handleCompostDeposit('poop', 1);
      return;
    }
    if (action.kind === 'tidy_hay') {
      handleHayTidied();
      return;
    }
    if (action.kind === 'refill_food') {
      const workerName = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
      const stock = farmState.harvestStock || [];
      if (stock.length > 0) {
        const usedItem = stock[0];
        const nextStock = stock
          .map((e, i) => (i === 0 ? { ...e, quantity: e.quantity - 1 } : e))
          .filter(e => e.quantity > 0);
        const nextFood = Math.min(100, foodLevel + Math.max(30, 32 * mult));
        const ns = { ...farmState, foodLevel: nextFood, foodUpdatedAt: nowIso, harvestStock: nextStock };
        setFarmState(ns);
        saveRanchFarmState(uid, tenantId, ns).catch(() => {});
        setMsg(`🍽️ ${workerName} pegou 1x ${usedItem.itemTitle} do Estoque e encheu o cocho de comida!`);
      } else if (feedItems.length > 0) {
        const usedFeed = feedItems[0];
        const nextFood = Math.min(100, foodLevel + Math.max(30, 32 * mult));
        const ns = { ...farmState, foodLevel: nextFood, foodUpdatedAt: nowIso };
        setFarmState(ns);
        saveRanchFarmState(uid, tenantId, ns).catch(() => {});
        consumeOne(usedFeed.userItemId).then(() => load()).catch(() => {});
        setMsg(`🍽️ ${workerName} usou 1x ${usedFeed.title} para abastecer o cocho de comida!`);
      } else {
        setMsg(`⚠️ ${workerName} foi abastecer o cocho, mas seu Estoque de colheita e mochila estão sem alimentos!`);
      }
      return;
    }
    if (action.kind === 'refill_water' && ranch) {
      const workerName = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
      if (hasWaterPump) {
        const nextW = 100;
        setRanch({ water_level: nextW, water_updated_at: nowIso });
        upsertRanch(uid, tenantId, { water_level: nextW, water_updated_at: nowIso }).catch(() => {});
        setMsg(`🚰 ${workerName} encheu baldes na Bomba d'Água do rancho e completou o bebedouro (sem custo)!`);
      } else {
        const deliveryFee = 15;
        const totalCost = Math.max(10, officialWaterPrice) + deliveryFee;
        (async () => {
          try {
            const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
            const curCoins = Number(uRow?.coins || 0);
            if (curCoins < totalCost) {
              setMsg(`⚠️ Bebedouro vazio! ${workerName} precisa de ${totalCost} moedas (${officialWaterPrice}m água da Loja + ${deliveryFee}m entrega) para trazer água!`);
              return;
            }
            const nextCoins = curCoins - totalCost;
            await supabase.from('users').update({ coins: nextCoins }).eq('id', uid);
            setRanch({ water_level: 100, water_updated_at: nowIso });
            await upsertRanch(uid, tenantId, { water_level: 100, water_updated_at: nowIso });
            setMsg(`💧 ${workerName} trouxe água da Loja Oficial (-${totalCost}m: ${officialWaterPrice}m água + ${deliveryFee}m entrega) e encheu o bebedouro!`);
          } catch { /* noop */ }
        })();
      }
      return;
    }
    if (action.kind === 'water_crop' && action.slotIndex !== undefined) {
      const slot = farmState.slots[action.slotIndex];
      if (slot && slot.state === 'planted' && !slot.watered) {
        const nextSlots = farmState.slots.map(s => s.index === action.slotIndex ? { ...s, watered: true, wateredAt: nowIso } : s);
        const ns = { ...farmState, slots: nextSlots };
        setFarmState(ns);
        saveRanchFarmState(uid, tenantId, ns).catch(() => {});
      }
      return;
    }
    if (!action.petId) return;
    const pet = pets.find(p => p.id === action.petId);
    if (!pet) return;

    if (action.kind === 'bath_pet') {
      setLiveExtra(prev => {
        const cur = prev[pet.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0, stress: 0 };
        return { ...prev, [pet.id]: { ...cur, hygiene: Math.min(100, cur.hygiene + 42 * mult), stress: Math.max(0, (cur.stress || 0) - 12 * mult) } };
      });
      return;
    }
    if (action.kind === 'bottle_orphan') {
      const updated = {
        ...pet,
        hunger: Math.min(100, (computed.get(pet.id)?.hunger ?? pet.hunger) + 45 * mult),
        thirst: Math.min(100, (computed.get(pet.id)?.thirst ?? pet.thirst) + 45 * mult),
        interaction: Math.min(100, (computed.get(pet.id)?.interaction ?? pet.interaction) + 30 * mult),
        hunger_updated_at: nowIso,
        thirst_updated_at: nowIso,
        interaction_updated_at: nowIso,
      };
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
      return;
    }
    if (action.kind === 'feed_pet') {
      const updated = { ...pet, hunger: Math.min(100, (computed.get(pet.id)?.hunger ?? pet.hunger) + 38 * mult), hunger_updated_at: nowIso };
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
    } else if (action.kind === 'water_pet') {
      const updated = { ...pet, thirst: Math.min(100, (computed.get(pet.id)?.thirst ?? pet.thirst) + 38 * mult), thirst_updated_at: nowIso };
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
    } else if (action.kind === 'interact_pet') {
      const updated = { ...pet, interaction: Math.min(100, (computed.get(pet.id)?.interaction ?? pet.interaction) + 34 * mult), interaction_updated_at: nowIso };
      setLiveExtra(prev => {
        const cur = prev[pet.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0, stress: 0 };
        return { ...prev, [pet.id]: { ...cur, interDrop: 0, stress: Math.max(0, (cur.stress || 0) - 18 * mult) } };
      });
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
    }
  };

  const farmingSkill = useMemo(() => farmingSkillFromXp(farmState.farmingXp), [farmState.farmingXp]);

  const persistExtraToStats = (pet: Pet, ex: { energy?: number; hygiene?: number; bladder?: number }) => ({
    ...pet,
    stats: {
      ...(pet.stats || {}),
      ...(ex.energy !== undefined ? { energy: Math.round(ex.energy) } : {}),
      ...(ex.hygiene !== undefined ? { hygiene: Math.round(ex.hygiene) } : {}),
      ...(ex.bladder !== undefined ? { bladder: Math.round(ex.bladder) } : {}),
    },
  });

  const handleAutonomousDrink = async (petId?: string) => {
    if (waterLevel <= 1) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();
    if (petId) {
      const targetCheck = pets.find(p => p.id === petId);
      if (targetCheck && computePetLifeState(targetCheck, nowTick).isDependentBaby) return;
      setLiveExtra(prev => {
        const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [petId]: { ...cur, thirstDrop: 0, bladder: Math.max(5, cur.bladder - 10) } };
      });
      if (!visitorMode) {
        const target = pets.find(p => p.id === petId);
        if (target) {
          const curThirst = computed.get(petId)?.thirst ?? target.thirst;
          const nextThirst = Math.min(100, curThirst + 35);
          const updated = { ...target, thirst: nextThirst, thirst_updated_at: nowIso };
          setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
          savePet(updated).catch(() => {});
        }
      }
    }
    if (visitorMode || !uid || !ranch) return;
    const cur = Math.max(0, waterLevel - 1.0);
    setRanch({ water_level: cur, water_updated_at: nowIso });
    await upsertRanch(uid, tenantId, { water_level: cur, water_updated_at: nowIso }).catch(() => {});
  };

  const handleAutonomousEat = (petId: string) => {
    if (foodLevel <= 1) return;
    const targetCheck = pets.find(p => p.id === petId);
    if (targetCheck && computePetLifeState(targetCheck, nowTick).isDependentBaby) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, hungerDrop: 0, bladder: Math.max(5, cur.bladder - 3) } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const curHunger = computed.get(petId)?.hunger ?? target.hunger;
        const nextHunger = Math.min(100, curHunger + 35);
        const updated = { ...target, hunger: nextHunger, hunger_updated_at: nowIso };
        setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
        savePet(updated).catch(() => {});
      }
      const nextFood = Math.max(0, foodLevel - 1.2);
      const nextFarm = { ...farmState, foodLevel: nextFood, foodUpdatedAt: nowIso };
      setFarmState(nextFarm);
      saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
    }
  };

  const handleAutonomousSleep = (petId: string) => {
    const curE = computed.get(petId)?.energy ?? 92;
    const nextE = Math.min(100, curE + 12);
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, energy: nextE } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const updated = persistExtraToStats(target, { energy: nextE });
        setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
        savePet(updated).catch(() => {});
      }
    }
  };

  const handlePetNurseTick = (babyId: string, motherId: string) => {
    const nowIso = new Date().toISOString();
    setLiveExtra(prev => {
      const next = { ...prev };
      const bc = next[babyId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      next[babyId] = { ...bc, hungerDrop: 0, thirstDrop: 0 };
      const mc = next[motherId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      next[motherId] = { ...mc, energy: Math.max(12, mc.energy - 1.2), hungerDrop: mc.hungerDrop + 0.45, thirstDrop: mc.thirstDrop + 0.5 };
      return next;
    });
    if (!visitorMode) {
      const baby = pets.find(p => p.id === babyId);
      if (baby) {
        const curH = computed.get(babyId)?.hunger ?? baby.hunger;
        const curT = computed.get(babyId)?.thirst ?? baby.thirst;
        if (curH < 98 || curT < 98) {
          const updated = {
            ...baby,
            hunger: Math.min(100, curH + 14),
            thirst: Math.min(100, curT + 14),
            hunger_updated_at: nowIso,
            thirst_updated_at: nowIso,
          };
          setPets(prev => prev.map(p => p.id === babyId ? updated : p));
          savePet(updated).catch(() => {});
        }
      }
    }
  };

  const handlePetSleepTick = (petId: string, delta: number) => {
    let finalEnergy = 100;
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      finalEnergy = Math.min(100, cur.energy + delta);
      return { ...prev, [petId]: { ...cur, energy: finalEnergy } };
    });
    if (!visitorMode && finalEnergy >= 98) {
      const target = pets.find(p => p.id === petId);
      if (target && ((target.stats as any)?.energy ?? 0) < 98) {
        const updated = persistExtraToStats(target, { energy: 100 });
        setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
        savePet(updated).catch(() => {});
      }
    }
  };

  const handlePetSocialTick = (petId: string, delta: number) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, interDrop: Math.max(0, cur.interDrop - delta) } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const nowIso = new Date(getRealUtcMs()).toISOString();
        const curI = computed.get(petId)?.interaction ?? target.interaction;
        if (curI < 99) {
          const nextI = Math.min(100, curI + delta);
          const updated = { ...target, interaction: nextI, interaction_updated_at: nowIso };
          setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
          savePet(updated).catch(() => {});
        }
      }
    }
  };

  const handleAutonomousPoop = (petId: string) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, bladder: 100, hygiene: Math.max(5, cur.hygiene - 5) } };
    });
  };

  const handleAutonomousClean = () => {
    setLiveExtra(prev => {
      const next = { ...prev };
      for (const k of Object.keys(next)) next[k] = { ...next[k], hygiene: Math.min(100, next[k].hygiene + 8) };
      return next;
    });
  };

  const handleCompostDeposit = (kind: 'poop' | 'spoiled', qty: number) => {
    if (visitorMode || !uid) return;
    setFarmState(prev => {
      const next: RanchFarmState = {
        ...prev,
        poopStored: kind === 'poop' ? (prev.poopStored || 0) + qty : prev.poopStored,
        spoiledCount: kind === 'spoiled' ? (prev.spoiledCount || 0) + qty : prev.spoiledCount,
      };
      saveRanchFarmState(uid, tenantId, next).catch(() => {});
      return next;
    });
  };

  // Passos graduais em tempo real durante as animações interativas do avatar + pet
  const handleCareStep = (petId: string, stat: 'hunger' | 'thirst' | 'interaction' | 'hygiene', delta: number) => {
    const nowIso = new Date(getRealUtcMs()).toISOString();
    if (stat === 'hygiene') {
      setLiveExtra(prev => {
        const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [petId]: { ...cur, hygiene: Math.min(100, cur.hygiene + delta) } };
      });
      return;
    }
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      if (stat === 'hunger') return { ...prev, [petId]: { ...cur, hungerDrop: 0 } };
      if (stat === 'thirst') return { ...prev, [petId]: { ...cur, thirstDrop: 0 } };
      return { ...prev, [petId]: { ...cur, interDrop: 0 } };
    });
    setPets(prev => prev.map(p => {
      if (p.id !== petId) return p;
      const curVal = stat === 'hunger'
        ? (computed.get(petId)?.hunger ?? p.hunger)
        : stat === 'thirst'
          ? (computed.get(petId)?.thirst ?? p.thirst)
          : (computed.get(petId)?.interaction ?? p.interaction);
      const nextVal = Math.min(100, curVal + delta);
      if (stat === 'hunger') return { ...p, hunger: nextVal, hunger_updated_at: nowIso };
      if (stat === 'thirst') return { ...p, thirst: nextVal, thirst_updated_at: nowIso };
      return { ...p, interaction: nextVal, interaction_updated_at: nowIso };
    }));
  };

  // Conclusão das ações interativas após a cena 3D terminar
  const handleCareComplete = async (cmd: RanchCareCommand) => {
    setCareCommand(null);
    if (cmd.kind === 'farm') {
      if (visitorMode && cmd.farmAction === 'water') {
        const curSlot = farmState.slots[cmd.slotIndex];
        if (curSlot && curSlot.state === 'planted' && !curSlot.watered) {
          const nextSlots = farmState.slots.map(s =>
            s.index === cmd.slotIndex ? { ...s, watered: true, wateredAt: new Date().toISOString() } : s
          );
          const nextFarm: RanchFarmState = { ...farmState, slots: nextSlots };
          setFarmState(nextFarm);
          await saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
          broadcastVisitorAction({ actionKind: 'water_crop', slotIndex: cmd.slotIndex });
          setMsg(`💧 Você ajudou regando o Lote #${cmd.slotIndex + 1} de ${userData?.name || 'Rancho'}!`);
        }
        return;
      }
      await finishFarmSlotAction(cmd.slotIndex, cmd.farmAction);
      return;
    }
    const target = pets.find(p => p.id === cmd.petId);
    if (!target) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();

    if (visitorMode) {
      if (cmd.kind === 'feed') {
        const fed = feedPet(target, cmd.feedHours || 2, getRealUtcMs(), false);
        const withH = withHistory(fed, 'record', `${myPresenceName} visitou o rancho e deu comida!`);
        setPets(prev => prev.map(p => (p.id === target.id ? withH : p)));
        await savePet(withH).catch(() => {});
        const nextFood = Math.max(0, foodLevel - 2);
        const nextFarm = { ...farmState, foodLevel: nextFood, foodUpdatedAt: nowIso };
        setFarmState(nextFarm);
        await saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
        broadcastVisitorAction({ actionKind: 'feed', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`🍖 Você alimentou ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'water') {
        const p = addPetRelationshipPoints({ ...target, thirst: 100, thirst_updated_at: nowIso }, 1);
        const withH = withHistory(p, 'record', `${myPresenceName} visitou o rancho e deu água!`);
        setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
        await savePet(withH).catch(() => {});
        await upsertRanch(uid, tenantId, { water_level: Math.max(0, waterLevel - 8), water_updated_at: nowIso }).catch(() => {});
        broadcastVisitorAction({ actionKind: 'water', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`💧 Você deu água para ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'interact') {
        const p = addPetRelationshipPoints({ ...target, interaction: 100, interaction_updated_at: nowIso }, 1);
        const withH = withHistory(p, 'record', `${myPresenceName} visitou o rancho e fez carinho!`);
        setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
        await savePet(withH).catch(() => {});
        broadcastVisitorAction({ actionKind: 'interact', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`💚 Você conversou e fez carinho em ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'bath') {
        setLiveExtra(prev => {
          const cur = prev[target.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
          return { ...prev, [target.id]: { ...cur, hygiene: 100 } };
        });
        const p = persistExtraToStats(addPetRelationshipPoints(target, 1), { hygiene: 100 });
        const withH = withHistory(p, 'record', `${myPresenceName} visitou o rancho e deu banho!`);
        setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
        await savePet(withH).catch(() => {});
        broadcastVisitorAction({ actionKind: 'bath', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`🛁 Você deu banho em ${target.name || target.species_name}!`);
      }
      return;
    }

    if (cmd.kind === 'refuse') {
      if (cmd.dropsRel) {
        let penalized = addPetRelationshipPoints(target, -2);
        penalized = withHistory(penalized, 'record', `Recusou ação desnecessária após insistência (${cmd.reason}) — perdeu relacionamento.`);
        if (penalized.relationship <= -1) {
          penalized = withHistory({ ...penalized, state: 'ran_away', equipped: false }, 'achievement', 'Fugiu do rancho após muita insistência e relacionamento negativo!');
          setMsg(`🏃 ${target.name || 'Pet'} ficou magoado com tanta insistência e fugiu!`);
        } else {
          setMsg(`😠 ${target.name || 'Pet'} perdeu relacionamento por você insistir quando não precisava!`);
        }
        setPets(prev => prev.map(p => (p.id === target.id ? penalized : p)));
        await savePet(penalized).catch(() => {});
      } else {
        setMsg(`😤 ${target.name || 'Pet'} recusou: ${cmd.reason} (insistir pode reduzir o relacionamento!)`);
      }
      return;
    }

    if (cmd.kind === 'feed') {
      const fed = feedPet(target, cmd.feedHours, getRealUtcMs(), cmd.isFavorite);
      const withH = withHistory(
        fed,
        'record',
        `Alimentado na mão com ${cmd.foodTitle}${cmd.isFavorite ? ' ⭐ (predileto!)' : ''} (+${cmd.feedHours}h saciedade).`
      );
      setPets(prev => prev.map(p => (p.id === target.id ? withH : p)));
      await savePet(withH).catch(() => {});
      if (cmd.fromStock) {
        const nextStock = (farmState.harvestStock || [])
          .map(e => e.key === cmd.userItemId ? { ...e, quantity: e.quantity - 1 } : e)
          .filter(e => e.quantity > 0);
        const ns = { ...farmState, harvestStock: nextStock };
        setFarmState(ns);
        await saveRanchFarmState(uid, tenantId, ns).catch(() => {});
      } else {
        await consumeOne(cmd.userItemId);
      }
      setMsg(`🍖 ${target.name || 'Pet'} cheirou e comeu ${cmd.foodTitle} da sua mão!`);
      load();
    } else if (cmd.kind === 'bottle_feed') {
      const p = addPetRelationshipPoints({
        ...target,
        hunger: 100,
        thirst: 100,
        interaction: 100,
        hunger_updated_at: nowIso,
        thirst_updated_at: nowIso,
        interaction_updated_at: nowIso,
      }, 1);
      const withH = withHistory(p, 'record', 'Recebeu mamadeira e cuidados diretos do jogador (filhote órfão).');
      setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
      await savePet(withH).catch(() => {});
      setMsg(`🍼 ${target.name || 'Filhote'} foi alimentado e cuidado com carinho!`);
      load();
    } else if (cmd.kind === 'water') {
      const p = addPetRelationshipPoints({ ...target, thirst: 100, thirst_updated_at: nowIso }, 1);
      const withH = withHistory(p, 'record', 'Foi levado ao bebedouro e saciou a sede.');
      setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
      await savePet(withH).catch(() => {});
      await upsertRanch(uid, tenantId, { water_level: Math.max(0, waterLevel - 10), water_updated_at: nowIso }).catch(() => {});
      setMsg(`💧 ${target.name || 'Pet'} bebeu água no bebedouro!`);
      load();
    } else if (cmd.kind === 'interact') {
      const p = addPetRelationshipPoints({ ...target, interaction: 100, interaction_updated_at: nowIso }, 1);
      const withH = withHistory(p, 'record', 'Conversou, brincou e recebeu carinho do dono.');
      setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
      await savePet(withH).catch(() => {});
      setMsg(`😊 ${target.name || 'Pet'} adorou a conversa e o carinho!`);
      load();
    } else if (cmd.kind === 'bath') {
      setLiveExtra(prev => {
        const cur = prev[target.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [target.id]: { ...cur, hygiene: 100 } };
      });
      const p = persistExtraToStats(addPetRelationshipPoints(target, 1), { hygiene: 100 });
      const withH = withHistory(p, 'record', 'Tomou banho completo com mangueira e espuma.');
      setPets(prev => prev.map(x => (x.id === target.id ? withH : x)));
      await savePet(withH).catch(() => {});
      setMsg(`🛁 ${target.name || 'Pet'} ficou cheiroso e com 100% de higiene!`);
    }
  };

  // Ações disparadas pelos botões de cuidado (com recusa por necessidade cheia OU por estresse/desobediência!)
  const checkStressDisobedience = (): boolean => {
    if (!selected) return false;
    const st = computed.get(selected.id)?.stress ?? 0;
    if (st < 48) return false;
    const chance = Math.min(0.65, (st - 25) / 100);
    if (Math.random() < chance) {
      setMsg(`😫 ${selected.name || 'O pet'} está estressado (${Math.round(st)}%) sem conforto para descansar e desobedeceu!`);
      setCareCommand({ id: `str_${Date.now()}`, kind: 'refuse', petId: selected.id, reason: 'Estou estressado demais sem palha boa para descansar! 😫', dropsRel: false });
      return true;
    }
    return false;
  };

  const handleRefuseIfFull = (actionKey: string, currentVal: number, reason: string): boolean => {
    if (!selected) return false;
    if (checkStressDisobedience()) return true;
    if (currentVal < 85) {
      insistCountRef.current[`${selected.id}_${actionKey}`] = 0;
      return false;
    }
    const key = `${selected.id}_${actionKey}`;
    const count = (insistCountRef.current[key] || 0) + 1;
    insistCountRef.current[key] = count;
    const dropsRel = count >= 2;
    setMsg(dropsRel ? `😠 Insistência irritou ${selected.name || 'o pet'}!` : `😤 ${selected.name || 'O pet'} não quer isso agora!`);
    setCareCommand({ id: `ref_${Date.now()}`, kind: 'refuse', petId: selected.id, reason, dropsRel });
    return true;
  };

  const enqueueOrRunCommand = (cmd: RanchCareCommand, immediateMsg: string) => {
    if (farmerRoutine.isWorkingHours) {
      setMsg(immediateMsg);
      setCareCommand(cmd);
      return;
    }
    setTaskQueue(prev => {
      const exists = prev.some(q =>
        q.kind === cmd.kind &&
        (cmd.kind === 'farm'
          ? (q.kind === 'farm' && q.slotIndex === cmd.slotIndex && q.farmAction === cmd.farmAction)
          : ('petId' in q && 'petId' in cmd && q.petId === cmd.petId))
      );
      if (exists) {
        setMsg(`📋 Essa tarefa já está na fila para quando o expediente começar (${prev.length} na fila).`);
        return prev;
      }
      const next = [...prev, cmd];
      const reasonTxt = farmerRoutine.offDutyReason === 'lunch'
        ? `🍽️ Horário de almoço (retorna às ${formatMinutesHHMM(farmerRoutine.lunchEndMinute)})`
        : farmerRoutine.offDutyReason === 'morning_chill'
          ? `☕ Café/descanso matinal (expediente às ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`
          : `😴 Fazendeiro dormindo (expediente às ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`;
      setMsg(`${reasonTxt}. Ação adicionada na fila (${next.length})!`);
      return next;
    });
  };

  const doFeed = (feed: any, fromStock = false) => {
    if (!selected || (farmerRoutine.isWorkingHours && careCommand)) return;
    const curHunger = computed.get(selected.id)?.hunger ?? selected.hunger;
    if (farmerRoutine.isWorkingHours && handleRefuseIfFull('feed', curHunger, 'Estou sem fome agora! 🍽️')) return;
    const animalCfg = models.find((m: any) => String(m.id) === String(selected.animal_model_id))?.config || {};
    const favIds: string[] = animalCfg?.stats?.favoriteFoodIds || [];
    const isFavorite = favIds.includes(String(feed.itemId));
    enqueueOrRunCommand({
      id: `cmd_${Date.now()}`,
      kind: 'feed',
      petId: selected.id,
      foodTitle: feed.title,
      foodImageUrl: feed.imageUrl,
      feedHours: feed.feedHours,
      isFavorite,
      userItemId: feed.userItemId,
      fromStock,
    }, `🚶 Levando ${feed.title} até ${selected.name || selected.species_name}...`);
  };

  const seasonMinute = Math.floor(nowTick / 60000);
  const seasonInfo = useMemo(() => getCurrentSeasonInfo(getBrasiliaAsLocalDate(nowTick)), [seasonMinute, timeSyncTick]);
  const weatherDesc = useMemo(
    () => (tenantWeather ? describeWeather(tenantWeather, seasonInfo, nowTick) : null),
    [tenantWeather, seasonInfo, nowTick]
  );
  const hasRooster = useMemo(
    () => pets.some(p => p.state !== 'ran_away' && p.state !== 'dead' && /galo|rooster/i.test(`${p.species_name || ''} ${p.name || ''}`)),
    [pets]
  );
  const dayNight = useMemo(
    () => getRanchDayNightState(hasRooster, nowTick),
    [hasRooster, seasonMinute, timeSyncTick]
  );
  const farmerRoutine = useMemo(
    () => getFarmerRoutineState(hasRooster, uid, dayNight.roosterCrowing ? 3 : 0, nowTick),
    [hasRooster, uid, dayNight.roosterCrowing, seasonMinute, timeSyncTick]
  );

  // Ajusta o alvo da música de fundo gradualmente: baixa & mais lenta ao dormir, volta ao normal ao iniciar expediente
  useEffect(() => {
    const quietNightMusic = farmerRoutine.shouldBeInHouse || farmerRoutine.isMorningChill;
    targetAudioMoodRef.current = quietNightMusic
      ? { vol: 0.1, rate: 0.78 }
      : { vol: 0.35, rate: 1.0 };
  }, [farmerRoutine.shouldBeInHouse, farmerRoutine.isMorningChill]);

  // Executa automaticamente a fila de tarefas assim que entrar em horário de expediente
  useEffect(() => {
    if (!isOpen || visitorMode || !farmerRoutine.isWorkingHours || careCommand || taskQueue.length === 0) return;
    const timer = window.setTimeout(() => {
      const [head, ...rest] = taskQueue;
      setTaskQueue(rest);
      setMsg(`👨‍🌾 Iniciando tarefa da fila (${rest.length} restante${rest.length === 1 ? '' : 's'})...`);
      setCareCommand({ ...head, id: `qexec_${Date.now()}` });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isOpen, visitorMode, farmerRoutine.isWorkingHours, careCommand, taskQueue]);
  const agroMarket = useMemo<MarketFundSnapshot[]>(
    () => getAgroMarketSnapshot(seasonInfo.id, tenantWeather?.condition || 'clear', nowTick),
    [seasonInfo.id, tenantWeather?.condition, nowTick]
  );

  const equipLevel = (kind: string) => ranchItems.filter(r => r.kind === kind).reduce((m, r) => Math.max(m, r.level), 0);
  const penLevel = equipLevel('pen_fence');
  const hasFood = equipLevel('food_trough') > 0;
  const hasWater = equipLevel('water_trough') > 0;
  const hasWaterPump = equipLevel('water_pump') > 0;
  const hasHay = equipLevel('hay') > 0;
  const hasBath = equipLevel('bath_station') > 0;
  const hortaLevel = equipLevel('horta_plot');
  const hasHorta = hortaLevel > 0;
  const hortaSlotsCount = hortaLevel >= 3 ? 12 : hortaLevel === 2 ? 8 : hortaLevel === 1 ? 4 : 0;
  const hasStock = equipLevel('harvest_stock') > 0;
  const hasCompost = equipLevel('composter') > 0;
  const hasBreeding = equipLevel('breeding_nest') > 0;

  const doWater = () => {
    if (!selected || (farmerRoutine.isWorkingHours && careCommand)) return;
    if (!hasWater) {
      setMsg('⚠️ Instale primeiro um Bebedouro no Rancho (Loja > Rancho).');
      return;
    }
    if (waterLevel <= 2) {
      setMsg('⚠️ O bebedouro está vazio! Reabasteça com uma Bomba d\'água.');
      return;
    }
    const curThirst = computed.get(selected.id)?.thirst ?? selected.thirst;
    if (farmerRoutine.isWorkingHours && handleRefuseIfFull('water', curThirst, 'Já estou sem sede! 💧')) return;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'water', petId: selected.id },
      `💧 Guiando ${selected.name || selected.species_name} até o bebedouro...`
    );
  };

  const doInteract = () => {
    if (!selected || (farmerRoutine.isWorkingHours && careCommand)) return;
    insistCountRef.current[`${selected.id}_interact`] = 0;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'interact', petId: selected.id },
      `💬 Indo conversar e brincar com ${selected.name || selected.species_name}...`
    );
  };

  const doBath = () => {
    if (!selected || (farmerRoutine.isWorkingHours && careCommand)) return;
    if (!hasBath) {
      setMsg('⚠️ Instale uma Estação de Banho (Loja > Rancho) para dar banho nos pets.');
      return;
    }
    const curHyg = computed.get(selected.id)?.hygiene ?? 95;
    if (farmerRoutine.isWorkingHours && handleRefuseIfFull('bath', curHyg, 'Já estou limpinho! 🛁')) return;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'bath', petId: selected.id },
      `🛁 Levando ${selected.name || selected.species_name} para a área de banho...`
    );
  };

  // Abastecer o Cocho de Comida usando 1 ração/alimento da mochila ou do estoque
  const refillFoodTrough = async (feed: any, fromStock = false) => {
    if (visitorMode || !uid) return;
    if (!hasFood) {
      setMsg('⚠️ Instale um Cocho de Comida (Loja > Rancho) antes de abastecer.');
      return;
    }
    const gain = Math.min(100, Math.max(20, (feed.feedHours || 1) * 18));
    const nextFood = Math.min(100, foodLevel + gain);
    let nextStock = farmState.harvestStock || [];
    if (fromStock) {
      nextStock = nextStock.map(e => e.key === feed.userItemId ? { ...e, quantity: e.quantity - 1 } : e).filter(e => e.quantity > 0);
    }
    const nextState: RanchFarmState = { ...farmState, harvestStock: nextStock, foodLevel: nextFood, foodUpdatedAt: new Date(getRealUtcMs()).toISOString() };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    if (!fromStock) await consumeOne(feed.userItemId);
    setMsg(`🍽️ Cocho abastecido com ${feed.title}! (${Math.round(nextFood)}%)`);
    load();
  };

  // HORTA EXTERNA (lógica RimWorld individual por lote, sementes reais, estação do ano, composteira e estoque!)
  const triggerFarmSlotAction = (slotIndex: number, action: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest') => {
    if (visitorMode || (farmerRoutine.isWorkingHours && careCommand)) return;
    if (!hasHorta || slotIndex >= hortaSlotsCount) {
      setMsg('⚠️ Adquira e instale uma Horta / Canteiro (Loja > Rancho) para desbloquear este lote!');
      return;
    }
    const seed = seedCatalog.find(s => s.id === selectedSeedId) || seedCatalog[0];
    if (action === 'plant') {
      if (!seed) {
        setMsg('⚠️ Nenhum alimento cultivável cadastrado na loja ainda.');
        return;
      }
      if (!isCropAllowedInSeason(seed.allowedSeasons, seasonInfo.id, seed.title, seed.harvestTimeHours)) {
        setMsg(`❄️ ${seed.title} não germina no ${seasonInfo.name}! Escolha outra cultura ou invista na pecuária/bolsa.`);
        return;
      }
      const owned = seedCounts[seed.id] || 0;
      if (owned <= 0) {
        setMsg(
          seed.seedSource === 'drop_maze'
            ? `🗝️ Você precisa de "${seed.seedName}"! Ela só é obtida em drops de monstros ou cantos dos labirintos.`
            : `🛒 Você não possui "${seed.seedName}". Compre na Loja Oficial (guia Rancho)!`
        );
        return;
      }
    }
    if (action === 'fertilize') {
      if (!hasCompost) {
        setMsg('⚠️ Instale a Composteira (Loja > Rancho) para produzir e aplicar adubo orgânico.');
        return;
      }
      if ((farmState.fertilizerCount || 0) <= 0) {
        setMsg('♻️ Sem Adubo pronto! Colete fezes dos animais / alimentos estragados e transforme na Composteira.');
        return;
      }
    }
    setCameraFocus('crops');
    setShowFarmDrawer(true);
    enqueueOrRunCommand({
      id: `farm_${Date.now()}`,
      kind: 'farm',
      slotIndex,
      farmAction: action,
      seedTitle: seed?.seedName || seed?.title,
      seedImageUrl: action === 'harvest' ? farmState.slots[slotIndex]?.imageUrl : seed?.imageUrl,
      plantVisualType: seed?.plantVisualType,
    }, `🌱 Executando tarefa na Horta (Lote #${slotIndex + 1})...`);
  };

  const finishFarmSlotAction = async (slotIndex: number, action: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest') => {
    const slot = farmState.slots[slotIndex];
    if (!slot) return;
    const nextSlots = [...farmState.slots];
    let xpGain = 0;
    let nextStock = farmState.harvestStock || [];
    let nextFert = farmState.fertilizerCount || 0;

    if (action === 'till') {
      const qual = Math.min(1.45, 0.92 + (farmingSkill.level - 1) * 0.04 + Math.random() * 0.14);
      nextSlots[slotIndex] = { index: slotIndex, state: 'tilled', soilQuality: Number(qual.toFixed(2)), watered: false, fertilized: false };
      xpGain = 10;
      setMsg(`⛏️ Lote #${slotIndex + 1} arado! (Fertilidade ${Math.round(qual * 100)}%)`);
    } else if (action === 'plant') {
      const seed = seedCatalog.find(s => s.id === selectedSeedId) || seedCatalog[0];
      if (!seed) return;
      const consumed = await consumeSeedFromInventory(uid, seed.id);
      if (!consumed) {
        setMsg(`⚠️ Semente "${seed.seedName}" não encontrada na mochila.`);
        return;
      }
      setSeedCounts(prev => ({ ...prev, [seed.id]: Math.max(0, (prev[seed.id] || 1) - 1) }));
      nextSlots[slotIndex] = {
        ...slot,
        state: 'planted',
        watered: weatherDesc?.autoWaters ? true : false,
        fertilized: false,
        itemId: seed.id,
        itemTitle: seed.title,
        imageUrl: seed.imageUrl,
        plantVisualType: seed.plantVisualType,
        seedName: seed.seedName,
        harvestTimeHours: seed.harvestTimeHours,
        allowedSeasons: seed.allowedSeasons,
        plantedAt: new Date().toISOString(),
      };
      xpGain = 14;
      setMsg(`🌱 ${seed.seedName} plantada no Lote #${slotIndex + 1}! Regue/adube para acelerar.`);
    } else if (action === 'water') {
      nextSlots[slotIndex] = { ...slot, watered: true, wateredAt: new Date().toISOString() };
      xpGain = 8;
      setMsg(`💧 Lote #${slotIndex + 1} regado! Crescimento acelerado.`);
    } else if (action === 'fertilize') {
      if (nextFert <= 0) { setMsg('♻️ Sem Adubo disponível na composteira.'); return; }
      nextFert -= 1;
      nextSlots[slotIndex] = {
        ...slot,
        fertilized: true,
        soilQuality: Number(Math.min(1.75, (slot.soilQuality || 1) + 0.3).toFixed(2)),
      };
      xpGain = 12;
      setMsg(`♻️ Lote #${slotIndex + 1} adubado! Solo muito mais produtivo!`);
    } else if (action === 'harvest') {
      const prog = computeCropProgress(slot, farmingSkill.level, Date.now(), seasonInfo.growthMult, weatherDesc?.growthMult ?? 1);
      if (!prog.canHarvest) {
        setMsg(`⏳ Ainda em ${Math.round(prog.maturityPct)}% (colha a partir de 80%).`);
        return;
      }
      const res = await harvestCropSlotToStock({
        state: farmState,
        slot,
        farmingLevel: farmingSkill.level,
        progress: prog,
      });
      if (res.error) {
        setMsg(`❌ ${res.error}`);
        return;
      }
      if (!hasStock) {
        const harvested = res.nextStock.find(e => e.itemId === slot.itemId || e.itemTitle === res.itemTitle) || res.nextStock[res.nextStock.length - 1];
        if (harvested) {
          await withdrawStockToInventory({ studentId: uid, tenantId, entry: harvested, qty: res.quantity });
        }
        nextSlots[slotIndex] = { index: slotIndex, state: 'tilled', soilQuality: slot.soilQuality, watered: false, fertilized: false };
        xpGain = 24;
        setMsg(`🎒 Colheu ${res.quantity}x ${res.itemTitle} direto para sua Mochila (instale o Silo/Estoque para armazenar no Rancho)!`);
      } else {
        nextStock = res.nextStock;
        nextSlots[slotIndex] = { index: slotIndex, state: 'tilled', soilQuality: slot.soilQuality, watered: false, fertilized: false };
        xpGain = 24;
        setMsg(`📦 Colheu e guardou ${res.quantity}x ${res.itemTitle} (Qualidade ${res.health}%) no Estoque do Rancho!`);
      }
    }

    const nextState: RanchFarmState = {
      ...farmState,
      foodLevel,
      foodUpdatedAt: new Date().toISOString(),
      farmingXp: (farmState.farmingXp || 0) + xpGain,
      slots: nextSlots,
      harvestStock: nextStock,
      fertilizerCount: nextFert,
    };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
  };

  const handleConvertCompost = async () => {
    if (visitorMode || !uid) return;
    const { nextState, produced } = convertCompostToFertilizer(farmState);
    if (produced <= 0) {
      setMsg('♻️ Nenhum dejeto ou alimento estragado na Composteira para transformar.');
      return;
    }
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    setMsg(`♻️ Composteira produziu +${produced} Adubo(s) Orgânico(s)!`);
  };

  const handleStockToBackpack = async (entry: HarvestStockEntry) => {
    if (visitorMode || !uid) return;
    const res = await withdrawStockToInventory({ studentId: uid, tenantId, entry, qty: 1 });
    if (!res.ok) { setMsg(`❌ ${res.error}`); return; }
    const nextStock = (farmState.harvestStock || []).map(e => e.key === entry.key ? { ...e, quantity: e.quantity - 1 } : e).filter(e => e.quantity > 0);
    const ns = { ...farmState, harvestStock: nextStock };
    setFarmState(ns);
    await saveRanchFarmState(uid, tenantId, ns);
    setMsg(`🎒 1x ${entry.itemTitle} enviado para sua Mochila!`);
    load();
  };

  const handleStockSellGeneral = async (entry: HarvestStockEntry) => {
    if (visitorMode || !uid) return;
    const unitCoins = Math.max(5, Math.round((entry.storeCost || 40) * 0.55 * (entry.avgHealth / 100)));
    const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
    const curCoins = Number(uRow?.coins ?? userData?.coins ?? 0);
    const nextCoins = curCoins + unitCoins;
    await supabase.from('users').update({ coins: nextCoins }).eq('id', uid);
    if (userData) userData.coins = nextCoins;
    const nextStock = (farmState.harvestStock || []).map(e => e.key === entry.key ? { ...e, quantity: e.quantity - 1 } : e).filter(e => e.quantity > 0);
    const ns = { ...farmState, harvestStock: nextStock };
    setFarmState(ns);
    await saveRanchFarmState(uid, tenantId, ns);
    setMsg(`🪙 Vendeu 1x ${entry.itemTitle} (Saúde ${entry.avgHealth}%) na Loja Geral por +${unitCoins} moedas!`);
  };

  const handleStockSellBazar = async (entry: HarvestStockEntry) => {
    if (visitorMode || !uid) return;
    const raw = bazarPriceDrafts[entry.key] || String(Math.max(15, Math.round((entry.storeCost || 40) * 0.9)));
    const price = parseInt(raw, 10);
    if (!price || price <= 0) { setMsg('⚠️ Informe um preço válido para o Bazar.'); return; }
    const res = await listStockOnBazar({ studentId: uid, tenantId, userData, entry, qty: 1, price });
    if (!res.ok) { setMsg(`⚠️ ${res.error}`); return; }
    const nextStock = (farmState.harvestStock || []).map(e => e.key === entry.key ? { ...e, quantity: e.quantity - 1 } : e).filter(e => e.quantity > 0);
    const ns = { ...farmState, harvestStock: nextStock };
    setFarmState(ns);
    await saveRanchFarmState(uid, tenantId, ns);
    setMsg(`🏷️ 1x ${entry.itemTitle} anunciado no Bazar por ${price} moedas!`);
    load();
  };

  const triggerVisitorCropWater = (slotIndex: number) => {
    if (!visitorMode || careCommand || !hasHorta || slotIndex >= hortaSlotsCount) return;
    const slot = farmState.slots[slotIndex];
    if (!slot || slot.state !== 'planted' || slot.watered) return;
    setCameraFocus('crops');
    setShowFarmDrawer(true);
    setMsg(`💧 Regando o Lote #${slotIndex + 1} da horta de ${userData?.name || 'Rancho'}...`);
    setCareCommand({
      id: `vfarm_${Date.now()}`,
      kind: 'farm',
      slotIndex,
      farmAction: 'water',
      seedTitle: slot.itemTitle,
      seedImageUrl: slot.imageUrl,
      plantVisualType: slot.plantVisualType,
    });
  };

  const handleCropSlotClick = (slotIndex: number) => {
    if (visitorMode) {
      setCameraFocus('crops');
      setShowFarmDrawer(true);
      const slot = farmState.slots[slotIndex];
      if (!slot) return;
      if (slot.state === 'planted' && !slot.watered) {
        triggerVisitorCropWater(slotIndex);
      } else if (slot.state === 'planted') {
        const prog = computeCropProgress(slot, farmingSkill.level);
        setMsg(`🌱 ${slot.itemTitle}: ${Math.round(prog.maturityPct)}% maturado • Já está regado!`);
      }
      return;
    }
    setCameraFocus('crops');
    setShowFarmDrawer(true);
    const slot = farmState.slots[slotIndex];
    if (!slot) return;
    if (slot.state === 'raw') triggerFarmSlotAction(slotIndex, 'till');
    else if (slot.state === 'tilled') triggerFarmSlotAction(slotIndex, 'plant');
    else if (slot.state === 'planted') {
      const prog = computeCropProgress(slot, farmingSkill.level);
      if (prog.canHarvest) triggerFarmSlotAction(slotIndex, 'harvest');
      else if (!slot.watered) triggerFarmSlotAction(slotIndex, 'water');
      else if (!slot.fertilized && (farmState.fertilizerCount || 0) > 0) triggerFarmSlotAction(slotIndex, 'fertilize');
      else setMsg(`🌱 ${slot.itemTitle}: ${Math.round(prog.maturityPct)}% maturado • Vida ${Math.round(prog.healthPct)}%`);
    }
  };

  const handlePetMentored = async (mentorId: string, pupilId: string) => {
    if (visitorMode) return;
    const mentor = pets.find(p => p.id === mentorId);
    const pupil = pets.find(p => p.id === pupilId);
    if (!mentor || !pupil || pupil.training >= 100) return;
    const nextTrain = Math.min(100, (pupil.training || 0) + 4);
    const updated = withHistory(
      { ...pupil, training: nextTrain },
      'record',
      `Aprendeu técnicas com ${mentor.name || mentor.species_name || 'companheiro'}! (+4% treino)`
    );
    setPets(prev => prev.map(p => p.id === pupil.id ? updated : p));
    await savePet(updated).catch(() => {});
    setMsg(`🎓 ${pupil.name || pupil.species_name} aprendeu com ${mentor.name || mentor.species_name} (+4% treino)!`);
  };

  const doVisitorPet = () => {
    if (!selected || careCommand) return;
    setMsg(`💬 Indo fazer carinho em ${selected.name || selected.species_name}...`);
    setCareCommand({ id: `vcmd_${Date.now()}`, kind: 'interact', petId: selected.id });
  };

  const doVisitorFeed = () => {
    if (!selected || careCommand) return;
    if (!hasFood || foodLevel <= 5) {
      setMsg('⚠️ O cocho de comida está vazio no momento.');
      return;
    }
    setMsg(`🍖 Pegando ração do rancho para alimentar ${selected.name || selected.species_name}...`);
    setCareCommand({
      id: `vfeed_${Date.now()}`,
      kind: 'feed',
      petId: selected.id,
      foodTitle: 'Ração do Rancho',
      feedHours: 2,
      userItemId: '__visitor_trough__',
      fromStock: true,
    });
  };

  const doVisitorWater = () => {
    if (!selected || careCommand) return;
    if (!hasWater || waterLevel <= 2) {
      setMsg('⚠️ O bebedouro está vazio no momento.');
      return;
    }
    setMsg(`💧 Levando ${selected.name || selected.species_name} ao bebedouro...`);
    setCareCommand({ id: `vwater_${Date.now()}`, kind: 'water', petId: selected.id });
  };

  const doVisitorBath = () => {
    if (!selected || careCommand) return;
    if (!hasBath) {
      setMsg('⚠️ Este rancho não tem Estação de Banho instalada.');
      return;
    }
    setMsg(`🛁 Levando ${selected.name || selected.species_name} para tomar banho...`);
    setCareCommand({ id: `vbath_${Date.now()}`, kind: 'bath', petId: selected.id });
  };

  const { modelById, modelByName } = useMemo(() => {
    const byId = new Map<string, any>();
    const byName = new Map<string, any>();
    for (const m of models) {
      if (m.id) byId.set(String(m.id), m);
      if (m.name) byName.set(String(m.name).toLowerCase(), m);
    }
    return { modelById: byId, modelByName: byName };
  }, [models]);

  const selected = pets.find(p => p.id === selectedId) || null;
  const sc = selected ? computed.get(selected.id) : null;
  const selectedAnimalCfg: any = selected?.animal_model_id ? (modelById.get(String(selected.animal_model_id))?.config || {}) : {};
  const trainingHabilities: any[] = selectedAnimalCfg?.stats?.trainingHabilities || [];
  const trainLevel = Math.min(5, Math.floor((selected?.training || 0) / 20) + 1);

  const basicRanch = ranchItems.some(r => r.kind === 'food_trough') && ranchItems.some(r => r.kind === 'water_trough') && ranchItems.some(r => r.kind === 'hay');

  const doCollectProduction = async () => {
    if (!selected || visitorMode || !uid) return;
    const prodCfg = resolveSpeciesProduction(selected.species_name || '', selectedAnimalCfg);
    if (!prodCfg.periodic) return;
    const status = isPeriodicProductReady(selected, prodCfg.periodic, nowTick);
    if (!status.ready) {
      setMsg(`⏳ ${selected.name || selected.species_name} ainda está produzindo ${prodCfg.periodic.itemTitle} (${status.progressPct}%).`);
      return;
    }
    const res = await collectAnimalProduct({ pet: selected, studentId: uid, tenantId, product: prodCfg.periodic });
    setPets(prev => prev.map(p => p.id === selected.id ? res.pet : p));
    if (res.manureAdded > 0) {
      const nextFarm = { ...farmState, poopStored: (farmState.poopStored || 0) + res.manureAdded };
      setFarmState(nextFarm);
      await saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
    }
    setMsg(res.message);
  };

  const doButcherPet = async () => {
    if (!selected || visitorMode || !uid) return;
    const prodCfg = resolveSpeciesProduction(selected.species_name || '', selectedAnimalCfg);
    const drops = prodCfg.butcherDrops || [];
    if (drops.length === 0) {
      setMsg('⚠️ Esta espécie não gera materiais de abate.');
      return;
    }
    const names = drops.map(d => `${d.maxQty}x ${d.itemTitle}`).join(', ');
    if (!window.confirm(`Tem certeza que deseja abater ${selected.name || selected.species_name} para obter ${names}? Ele sairá permanentemente do rancho.`)) return;
    const res = await butcherAnimalForDrops({ pet: selected, studentId: uid, tenantId, drops });
    setPets(prev => prev.filter(p => p.id !== selected.id));
    setSelectedId(null);
    setMsg(`🥩 Abate concluído! ${res.summary}`);
  };

  const doBreedPet = async (partnerOverrideId?: string) => {
    if (!selected || visitorMode || !uid) return;
    if (!hasBreeding) {
      setMsg('⚠️ Instale uma Maternidade / Ninho de Reprodução (Loja > Rancho) primeiro!');
      return;
    }
    const partner = pets.find(p => p.id === (partnerOverrideId || breedPartnerId));
    if (!partner) {
      setMsg('⚠️ Selecione o par compatível (mesma espécie e sexo oposto).');
      return;
    }
    const res = await breedPetsInRanch({ parentA: selected, parentB: partner, studentId: uid, tenantId });
    if (res.error || !res.baby) {
      setMsg(`⚠️ ${res.error || 'Reprodução não concluída.'}`);
      return;
    }
    setPets(prev => [...prev, res.baby!]);
    setMsg(`🐣 Nasceu um filhote de ${res.baby.species_name}!`);
    load();
  };

  const doBottleFeedOrphan = () => {
    if (!selected || (farmerRoutine.isWorkingHours && careCommand)) return;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'bottle_feed', petId: selected.id },
      `🍼 Indo amamentar e cuidar de ${selected.name || selected.species_name}...`
    );
  };

  const doFosterAdopt = async (femaleId: string) => {
    if (!selected || visitorMode || !uid) return;
    const female = pets.find(p => p.id === femaleId);
    if (!female) {
      setMsg('⚠️ Selecione uma fêmea da mesma espécie.');
      return;
    }
    const fComp = computed.get(female.id);
    const res = await attemptFosterAdoption({
      baby: selected,
      candidateFemale: female,
      candidateNeeds: fComp ? { hunger: fComp.hunger, thirst: fComp.thirst, interaction: fComp.interaction } : undefined,
      nowMs: nowTick,
    });
    setPets(prev => prev.map(p => (p.id === res.baby.id ? res.baby : p.id === res.female.id ? res.female : p)));
    setMsg(res.message);
    try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
  };

  const doToggleBazarPet = async () => {
    if (!selected || visitorMode || !uid) return;
    if (selected.stats?.bazarListing?.forSale) {
      const updated = await unlistPetFromBazar(selected);
      setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
      setMsg(`🏷️ ${selected.name || selected.species_name} retirado do Bazar.`);
      return;
    }
    if (!hasBazarLicense) {
      setMsg('⚠️ Você precisa de uma Licença de Venda para anunciar pets no Bazar!');
      return;
    }
    const depBabies = getDependentBabiesForMother(selected, pets, nowTick);
    if (depBabies.length > 0) {
      const ok = window.confirm(
        `⚠️ ${selected.name || selected.species_name} está cuidando de ${depBabies.map(b => b.name || b.species_name).join(', ')}!\n\nSe for vendida, seu(s) filhote(s) ficarão órfãos de mãe e precisarão dos seus cuidados ou de outra fêmea para amamentar.\n\nDeseja anunciar no Bazar mesmo assim?`
      );
      if (!ok) return;
    }
    const price = parseInt(petBazarPrice, 10);
    if (!price || price <= 0) {
      setMsg('⚠️ Informe um preço válido em moedas.');
      return;
    }
    const updated = await listPetOnBazar(selected, price, userData?.name || 'Jogador', tenantId);
    setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
    setMsg(`🏷️ ${selected.name || selected.species_name} anunciado no Bazar por ${price} moedas!`);
  };

  const handleAgroInvest = async (fund: MarketFundSnapshot) => {
    if (!uid || !tenantId || visitorMode) return;
    const raw = parseInt(agroInvestInput[fund.id] || '0', 10);
    const res = await investInFund(uid, tenantId, fund, raw);
    setMsg(res.ok ? `📈 ${res.message}` : `⚠️ ${res.message}`);
    if (res.account) setBankAcc(res.account);
  };

  const handleAgroRedeem = async (invId: string) => {
    if (!uid || !tenantId || visitorMode) return;
    const res = await redeemFromFund(uid, tenantId, invId, agroMarket);
    setMsg(res.ok ? `💰 ${res.message}` : `⚠️ ${res.message}`);
    if (res.account) setBankAcc(res.account);
  };
  const installEquip = async (it: any) => {
    try {
      const cur = ranchItems.find(r => r.kind === it.kind);
      const newLevel = Math.max(cur?.level || 0, it.level || 1);
      if (cur) {
        const { error } = await supabase.from('ranch_items').update({ level: newLevel }).eq('id', cur.id);
        if (error) throw error;
        setRanchItems(prev => prev.map(r => r.id === cur.id ? { ...r, level: newLevel } : r));
      } else {
        const { data: ins, error } = await supabase.from('ranch_items')
          .insert({ student_id: uid, tenant_id: tenantId, kind: it.kind, level: newLevel })
          .select().single();
        if (error) throw error;
        setRanchItems(prev => [...prev, { id: ins.id, kind: ins.kind, level: ins.level }]);
      }
      if (it.kind === 'water_pump') {
        const nowIso = new Date().toISOString();
        await upsertRanch(uid, tenantId, { water_level: 100, water_updated_at: nowIso });
        setRanch({ water_level: 100, water_updated_at: nowIso });
        setMsg('🚰 Bomba d\'água instalada no rancho! Agora ela fica disponível para pegar água com baldes sem custo.');
      } else {
        setMsg(`🏠 Equipamento instalado/melhorado: ${it.title} (nível ${newLevel}).`);
      }
      await consumeOne(it.userItemId);
      setRanchEquipItems(prev => prev.filter(x => x.userItemId !== it.userItemId));
      load();
    } catch (e: any) {
      setMsg(`❌ Não foi possível instalar "${it.title}": ${e?.message || e}.`);
    }
  };

  const consumeOne = async (userItemId: string) => {
    try {
      const { data: row } = await supabase.from('user_items').select('data').eq('id', userItemId).maybeSingle();
      const cur = Number((row as any)?.data?.quantity) || 1;
      const q = Math.max(0, cur - 1);
      if (q <= 0) await supabase.from('user_items').delete().eq('id', userItemId);
      else await supabase.from('user_items').update({ data: { ...((row as any)?.data || {}), quantity: q } }).eq('id', userItemId);
    } catch { /* noop */ }
  };

  const applyTrain = async (trainFood: any) => {
    if (!selected) return;
    const animalCfg = models.find((m: any) => String(m.id) === String(selected.animal_model_id))?.config || {};
    const habilities: any[] = animalCfg?.stats?.trainingHabilities || [];
    const tierOf = (v: number) => Math.min(5, Math.floor(v / 20) + 1);
    const before = tierOf(selected.training || 0);
    const training = Math.min(100, (selected.training || 0) + 12);
    const after = tierOf(training);
    let p: Pet = { ...selected, training };
    p = withHistory(p, 'record', 'Treinou com o dono (venceu o desafio).');
    if (after > before) {
      for (const h of habilities.filter((h: any) => h.level === after)) p = withHistory(p, 'achievement', `Desbloqueou a habilidade "${h.name}" (treino nível ${after}).`);
      setMsg(`🎓 ${selected.name || 'Pet'} subiu o TREINAMENTO para o nível ${after}!`);
    } else setMsg(`🎓 ${selected.name || 'Pet'} treinou (+12%).`);
    setPets(prev => prev.map(x => x.id === selected.id ? p : x));
    await savePet(p);
    await consumeOne(trainFood.userItemId);
    load();
  };

  const startTrain = () => {
    if (!selected) return;
    const st = computed.get(selected.id)?.stress ?? 0;
    if (st >= 52 && Math.random() < Math.min(0.65, (st - 25) / 100)) {
      setMsg(`😫 ${selected.name || 'O pet'} está muito estressado (${Math.round(st)}%) e recusou treinar! Troque a palha ou deixe-o descansar.`);
      return;
    }
    const animalCfg = models.find((m: any) => String(m.id) === String(selected.animal_model_id))?.config || {};
    const favFoodIds: string[] = animalCfg?.stats?.favoriteFoodIds || [];
    const trainFood = favFoodIds.length ? feedItems.find((f: any) => favFoodIds.includes(String(f.itemId))) : feedItems[0];
    if (!trainFood) { setMsg('🎓 Você precisa da comida predileta do pet para treinar.'); return; }
    const lvl = Math.max(1, Math.min(10, selected.level || 1));
    const rnd = (n: number) => Math.floor(Math.random() * n);
    const makeQ = () => {
      const mode = lvl <= 2 ? 'add' : lvl <= 4 ? (rnd(2) ? 'add' : 'sub') : lvl <= 6 ? (rnd(3) === 0 ? 'add' : 'mul') : 'mul';
      const cap = lvl <= 2 ? 10 : lvl <= 4 ? 20 : lvl <= 6 ? 12 : 20;
      let a = 1 + rnd(cap), b = 1 + rnd(cap), text = '', ans = 0;
      if (mode === 'add') { text = `${a} + ${b}`; ans = a + b; }
      else if (mode === 'sub') { if (b > a) { const t = a; a = b; b = t; } text = `${a} − ${b}`; ans = a - b; }
      else { text = `${a} × ${b}`; ans = a * b; }
      const opts = new Set<number>([ans]);
      while (opts.size < 4) { const d = ans + (rnd(2) ? 1 : -1) * (1 + rnd(9)); if (d >= 0) opts.add(d); }
      return { text, ans, options: Array.from(opts).sort(() => Math.random() - 0.5) };
    };
    setQuiz({ questions: [makeQ(), makeQ(), makeQ()], idx: 0, correct: 0, food: trainFood });
    setMsg('');
  };

  const answerTrainQuiz = (val: number) => {
    if (!quiz || !selected) return;
    const q = quiz.questions[quiz.idx];
    const nextCorrect = quiz.correct + (val === q.ans ? 1 : 0);
    if (quiz.idx + 1 < quiz.questions.length) {
      setQuiz({ ...quiz, idx: quiz.idx + 1, correct: nextCorrect });
    } else {
      const passed = nextCorrect === quiz.questions.length;
      const food = quiz.food;
      setQuiz(null);
      if (passed) applyTrain(food);
      else setMsg('❌ Não foi dessa vez — acerte TODAS as perguntas para treinar (a comida não foi consumida).');
    }
  };

  const doRenamePet = async () => {
    if (!selected) return;
    const nextName = renameVal.trim();
    if (!nextName) return;
    const updated = withHistory({ ...selected, name: nextName }, 'record', `Batizado como "${nextName}".`);
    await savePet(updated);
    setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
    setRenaming(false);
    setMsg(`🐾 Pet renomeado para "${nextName}"!`);
    try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
  };

  const doReleasePet = async () => {
    if (!selected) return;
    if (!window.confirm(`Tem certeza que deseja soltar ${selected.name || selected.species_name} de volta na natureza?`)) return;
    await releasePet(selected);
    setPets(prev => prev.filter(p => p.id !== selected.id));
    setSelectedId(null);
    setMsg('🌿 O animal voltou livre para a natureza.');
    try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
  };

  const updateAppearance = async (patch: Partial<PetAppearance>) => {
    if (!selected) return;
    const prevApp: PetAppearance = selected.stats?.appearance || {};
    const nextApp: PetAppearance = { ...prevApp, ...patch };
    const updated: Pet = { ...selected, stats: { ...(selected.stats || {}), appearance: nextApp } };
    setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
    await savePet(updated);
    try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
  };

  const doEquipToggle = async () => {
    if (!selected) return;
    if (selected.equipped) {
      await supabase.from('pets').update({ equipped: false, state: 'ranch' }).eq('id', selected.id);
      setMsg('🔓 Pet desequipado.');
      load();
    } else {
      const block = getPetRecruitBlockReason(selected, pets, nowTick);
      if (block) {
        setMsg(block);
        return;
      }
      try {
        await equipPet(uid, selected.id);
        setMsg('⚔️ Pet equipado para batalha! Ele ganhará XP nas batalhas.');
        load();
      } catch (e: any) {
        setMsg(e?.message || '❌ Não foi possível recrutar este pet agora.');
      }
    }
  };

  const petViews: RanchPetView[] = pets.filter(p => p.state !== 'ran_away').map(p => {
    const m = (p.animal_model_id && modelById.get(String(p.animal_model_id))) || (p.species_name && modelByName.get(String(p.species_name).toLowerCase()));
    const cfg = (m?.config as any) || {};
    const modelUrl = m?.url && /\.(glb|gltf)/i.test(m.url) ? getSafeUrl(m.url) : undefined;
    const skinUrl = !modelUrl ? (getSafeUrl(cfg.customSkinUrl) || getSafeUrl(m?.url)) : undefined;
    const fwd = cfg?.modelForward || 'z';
    const faceOffset = cfg?.customRotY != null
      ? (Number(cfg.customRotY) * Math.PI) / 180
      : (fwd === '-z' ? Math.PI : fwd === 'x' ? -Math.PI / 2 : fwd === '-x' ? Math.PI / 2 : 0);
    const renderScale = Math.max(0.25, Math.min(2.8, Number(m?.renderScale ?? m?.render_scale ?? cfg?.renderScale ?? 1)));
    const petSounds = {
      grunt: cfg?.gruntSound || m?.soundUrl || '',
      attack: cfg?.attackSound || cfg?.gruntSound || m?.soundUrl || '',
      hurt: cfg?.damageSound || cfg?.gruntSound || m?.soundUrl || '',
    };
    const c = computed.get(p.id);
    const life = computePetLifeState(p, nowTick);
    const activeMom = life.isDependentBaby ? getActiveMotherForBaby(p, pets, nowTick) : null;
    const isOrphan = life.isDependentBaby && !activeMom;
    const nursingBabies = getDependentBabiesForMother(p, pets, nowTick);
    return {
      id: p.id, name: p.name || p.species_name || 'Pet',
      speciesName: p.species_name || '',
      modelUrl, skinUrl, slim: cfg.gender === 'female', faceOffset, renderScale,
      visualScale: life.visualScale,
      paceMult: life.paceMult,
      isElder: life.stage === 'elder',
      hasMissingLeg: life.hasMissingLeg,
      isDependentBaby: life.isDependentBaby,
      isOrphan,
      motherPetId: activeMom?.id || null,
      isNursingMother: nursingBabies.length > 0,
      sounds: petSounds,
      state: p.state, angry: c?.suggested === 'angry', sad: c?.suggested === 'sad', selected: p.id === selectedId,
      hunger: c?.hunger, thirst: c?.thirst, interaction: c?.interaction, training: p.training,
      energy: c?.energy, hygiene: c?.hygiene, bladder: c?.bladder,
      appearance: resolvePetVisualAppearance(p),
    };
  });

  if (!isOpen) return null;

  const heartBar = (value: number, color: string, Icon: any, label: string, compact = false) => (
    <div style={{ marginBottom: compact ? 4 : 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: compact ? '0.7rem' : '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
        <Icon size={compact ? 11 : 13} color={color} /> {label} <span style={{ marginLeft: 'auto', color: 'var(--text-primary)', fontWeight: 600 }}>{Math.round(value)}%</span>
      </div>
      <div style={{ height: compact ? 6 : 10, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: '100%', background: color, transition: 'width .25s' }} />
      </div>
    </div>
  );

  const renderActionButtons = (compact = false) => {
    if (visitorMode) {
      const selLife = selected ? computePetLifeState(selected, nowTick) : null;
      const isDepBaby = Boolean(selLife?.isDependentBaby);
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: compact ? 4 : 10 }}>
          {!isDepBaby && hasFood && foodLevel > 5 && (
            <button disabled={!!careCommand} onClick={doVisitorFeed} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.34rem 0.62rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.75rem', fontWeight: 600, opacity: careCommand ? 0.55 : 1 }}>
              <Utensils size={12} /> Alimentar
            </button>
          )}
          {!isDepBaby && hasWater && waterLevel > 2 && (
            <button disabled={!!careCommand} onClick={doVisitorWater} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.34rem 0.62rem', borderRadius: 8, background: 'rgba(59,130,246,0.16)', border: '1px solid rgba(59,130,246,0.45)', color: '#93c5fd', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.75rem', fontWeight: 600, opacity: careCommand ? 0.55 : 1 }}>
              <Droplet size={12} /> Dar água
            </button>
          )}
          <button disabled={!!careCommand} onClick={doVisitorPet} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.34rem 0.62rem', borderRadius: 8, background: 'rgba(16,185,129,0.18)', border: '1px solid rgba(16,185,129,0.45)', color: '#6ee7b7', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.75rem', fontWeight: 600, opacity: careCommand ? 0.55 : 1 }}>
            <Smile size={12} /> Carinho / Brincar
          </button>
          {hasBath && (
            <button disabled={!!careCommand} onClick={doVisitorBath} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.34rem 0.62rem', borderRadius: 8, background: 'rgba(6,182,212,0.16)', border: '1px solid rgba(6,182,212,0.45)', color: '#67e8f9', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.75rem', fontWeight: 600, opacity: careCommand ? 0.55 : 1 }}>
              🛁 Dar banho
            </button>
          )}
        </div>
      );
    }
    const selLife = selected ? computePetLifeState(selected, nowTick) : null;
    const isDepBaby = Boolean(selLife?.isDependentBaby);
    const activeMom = selected && isDepBaby ? getActiveMotherForBaby(selected, pets, nowTick) : null;
    const isOrphanBaby = Boolean(isDepBaby && !activeMom);
    const recruitBlock = selected ? getPetRecruitBlockReason(selected, pets, nowTick) : null;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: compact ? 4 : 10 }}>
        {isDepBaby ? (
          isOrphanBaby ? (
            <button disabled={!!careCommand} onClick={doBottleFeedOrphan} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.62rem', borderRadius: 8, background: 'rgba(244,63,94,0.22)', border: '1px solid rgba(244,63,94,0.55)', color: '#fecdd3', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', fontWeight: 700, opacity: careCommand ? 0.55 : 1 }}>
              🍼 Amamentar / Cuidar (Órfão)
            </button>
          ) : (
            <span style={{ fontSize: '0.72rem', padding: '0.26rem 0.55rem', borderRadius: 8, background: 'rgba(236,72,153,0.12)', border: '1px solid rgba(236,72,153,0.35)', color: '#fbcfe8' }}>
              🤱 Mamando com {activeMom?.name || activeMom?.species_name} (não come no cocho)
            </span>
          )
        ) : (
          <>
            {feedItems.length > 0 ? feedItems.slice(0, compact ? 3 : 6).map((f: any) => (
              <button key={f.userItemId} disabled={!!careCommand} onClick={() => doFeed(f)} title={`${f.title} (+${f.feedHours}h)`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}>
                <Utensils size={12} /> Alimentar ({f.title})
              </button>
            )) : <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Sem ração na mochila.</span>}
            <button disabled={!!careCommand} onClick={doWater} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(59,130,246,0.16)', border: '1px solid rgba(59,130,246,0.4)', color: '#93c5fd', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}><Droplet size={12} /> Dar água</button>
          </>
        )}
        <button disabled={!!careCommand} onClick={doInteract} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(234,179,8,0.16)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}><Smile size={12} /> Interagir</button>
        <button disabled={!!careCommand} onClick={doBath} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(6,182,212,0.16)', border: '1px solid rgba(6,182,212,0.4)', color: '#67e8f9', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}>🛁 Dar banho</button>
        {selected && (
          <>
            <button onClick={startTrain} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: 'pointer', fontSize: '0.73rem' }}><Dumbbell size={12} /> Treinar</button>
            <button
              onClick={doEquipToggle}
              title={recruitBlock || undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8,
                background: selected.equipped ? 'rgba(16,185,129,0.2)' : recruitBlock ? 'rgba(148,163,184,0.12)' : 'rgba(239,68,68,0.15)',
                border: selected.equipped ? '1px solid rgba(16,185,129,0.5)' : recruitBlock ? '1px solid rgba(148,163,184,0.35)' : '1px solid rgba(239,68,68,0.4)',
                color: selected.equipped ? '#6ee7b7' : recruitBlock ? '#94a3b8' : '#fca5a5',
                cursor: recruitBlock && !selected.equipped ? 'not-allowed' : 'pointer',
                fontSize: '0.73rem',
              }}
            >
              {selected.equipped ? '🔓 Desequipar' : recruitBlock ? '🔒 Bloqueado' : '⚔️ Equipar'}
            </button>
            {!compact && <button onClick={doReleasePet} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.72rem' }} title="Devolver para a natureza">🌿 Soltar</button>}
          </>
        )}
      </div>
    );
  };

  const renderFarmPanel = () => {
    const totalStockUnits = (farmState.harvestStock || []).reduce((s, e) => s + e.quantity, 0);
    return (
      <div style={{ padding: 10, borderRadius: 10, background: 'rgba(22, 163, 74, 0.08)', border: '1px solid rgba(34, 197, 94, 0.3)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 700, color: '#86efac' }}>
            <Sprout size={16} /> {visitorMode ? `Horta de ${userData?.name || 'Rancho'} (clique para regar!)` : 'Horta Externa & Colheita (Estilo RimWorld)'}
          </div>
          {!visitorMode && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(132,204,22,0.16)', border: '1px solid rgba(132,204,22,0.4)', color: '#bef264', fontWeight: 700 }}>
              ♻️ Adubo: {farmState.fertilizerCount || 0} (Fezes: {farmState.poopStored || 0} · Estragados: {farmState.spoiledCount || 0})
            </span>
            {((farmState.poopStored || 0) + (farmState.spoiledCount || 0)) > 0 && (
              <button onClick={handleConvertCompost} style={{ padding: '0.18rem 0.52rem', borderRadius: 999, background: 'rgba(132,204,22,0.28)', border: '1px solid #84cc16', color: '#ecfccb', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
                ♻️ Produzir Adubo
              </button>
            )}
            <span style={{ fontSize: '0.72rem', padding: '0.16rem 0.55rem', borderRadius: 999, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontWeight: 700 }}>
              🧑‍🌾 Habilidade Agrícola: Nv.{farmingSkill.level} ({farmingSkill.progressPct}%)
            </span>
          </div>
          )}
        </div>

        {/* Seletor de semente (apenas dono!) */}
        {!visitorMode && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>Suas Sementes:</span>
          {seedCatalog.length === 0 ? (
            <span style={{ fontSize: '0.72rem', color: '#fca5a5' }}>Cadastre alimentos (pet_feed) no Catálogo de Itens.</span>
          ) : seedCatalog.map(sd => {
            const on = (selectedSeedId || seedCatalog[0]?.id) === sd.id;
            const qty = seedCounts[sd.id] || 0;
            return (
              <button
                key={sd.id}
                type="button"
                onClick={() => setSelectedSeedId(sd.id)}
                title={`${sd.seedName} • Origem: ${sd.seedSource === 'drop_maze' ? 'Drops / Cantos do Labirinto' : 'Loja Oficial (guia Rancho)'}`}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.26rem 0.55rem', borderRadius: 8,
                  background: on ? 'rgba(34,197,94,0.22)' : 'rgba(255,255,255,0.04)',
                  border: on ? '1px solid #22c55e' : '1px solid var(--border-glass)',
                  color: 'var(--text-primary)', fontSize: '0.74rem', cursor: 'pointer', fontWeight: on ? 700 : 500,
                  opacity: qty > 0 ? 1 : 0.65,
                }}
              >
                <img src={sd.seedIconUrl} alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
                <span>{sd.title}</span>
                <span style={{ fontSize: '0.68rem', padding: '0 4px', borderRadius: 6, background: qty > 0 ? 'rgba(34,197,94,0.28)' : 'rgba(239,68,68,0.22)', color: qty > 0 ? '#86efac' : '#fca5a5', fontWeight: 700 }}>
                  x{qty}
                </span>
                <span style={{ fontSize: '0.64rem', opacity: 0.72 }}>
                  ({sd.seedSource === 'drop_maze' ? '🗝️ Drop/Labirinto' : '🛒 Loja'})
                </span>
              </button>
            );
          })}
        </div>
        )}

          {!hasHorta ? (
            <div style={{ padding: '0.65rem', borderRadius: 8, background: 'rgba(0,0,0,0.32)', border: '1px dashed rgba(34,197,94,0.4)', color: '#cbd5e1', fontSize: '0.78rem' }}>
              🔒 <b>Horta ainda não construída.</b> Compre <b>Terreno / Horta de Plantio (Nv.1/2/3)</b> na <b>Loja Oficial → Rancho</b> e instale no seu rancho para desbloquear até 12 canteiros individuais!
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))', gap: 6 }}>
              {farmState.slots.slice(0, hortaSlotsCount).map(slot => {
                const effSlot = weatherDesc?.autoWaters ? { ...slot, watered: true } : slot;
                const prog = slot.state === 'planted' ? computeCropProgress(effSlot, farmingSkill.level, nowTick, seasonInfo.growthMult, weatherDesc?.growthMult ?? 1) : null;
            return (
              <div key={slot.index} style={{ padding: '0.48rem', borderRadius: 8, background: 'rgba(0,0,0,0.28)', border: prog?.isSpoiling ? '1px solid rgba(239,68,68,0.55)' : prog?.canHarvest ? '1px solid rgba(250,204,21,0.55)' : slot.fertilized ? '1px solid rgba(132,204,22,0.45)' : '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.72rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ color: 'var(--text-primary)' }}>Lote #{slot.index + 1} {slot.fertilized ? '♻️' : ''}</b>
                  <span style={{ fontSize: '0.66rem', color: slot.state === 'raw' ? '#94a3b8' : slot.state === 'tilled' ? '#fbbf24' : '#86efac' }}>
                    {slot.state === 'raw' ? 'Grama' : slot.state === 'tilled' ? `Arado (${Math.round(slot.soilQuality * 100)}%)` : (slot.itemTitle || 'Planta')}
                  </span>
                </div>
                {prog && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: prog.isSpoiling ? '#fca5a5' : '#cbd5e1' }}>
                      <span>{prog.isSpoiling ? '⚠️ Estragando' : prog.canHarvest ? '✨ Pronto!' : 'Crescimento'}</span>
                      <span>{Math.round(prog.maturityPct)}% · ❤️{Math.round(prog.healthPct)}%</span>
                    </div>
                    <div style={{ height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.round(prog.isSpoiling ? prog.healthPct : prog.maturityPct)}%`, height: '100%', background: prog.isSpoiling ? '#ef4444' : prog.canHarvest ? '#facc15' : '#4ade80' }} />
                    </div>
                  </>
                )}
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                  {visitorMode ? (
                    slot.state === 'planted' && prog && !slot.watered && !prog.isSpoiling ? (
                      <button disabled={!!careCommand} onClick={() => triggerVisitorCropWater(slot.index)} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(59,130,246,0.2)', border: '1px solid rgba(59,130,246,0.48)', color: '#93c5fd', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}>💧 Regar (Ajudar)</button>
                    ) : slot.state === 'planted' && slot.watered ? (
                      <span style={{ fontSize: '0.65rem', color: '#86efac' }}>💧 Regado</span>
                    ) : null
                  ) : (
                    <>
                  {slot.state === 'raw' && (
                    <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'till')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}>⛏️ Arar</button>
                  )}
                  {slot.state === 'tilled' && (
                    <>
                      <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'plant')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontSize: '0.68rem', cursor: 'pointer' }}>🌱 Plantar</button>
                      {!slot.fertilized && (farmState.fertilizerCount || 0) > 0 && (
                        <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'fertilize')} style={{ padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(132,204,22,0.18)', border: '1px solid rgba(132,204,22,0.45)', color: '#bef264', fontSize: '0.68rem', cursor: 'pointer' }}>♻️ Adubar</button>
                      )}
                    </>
                  )}
                  {slot.state === 'planted' && prog && (
                    <>
                      {!slot.watered && !prog.isSpoiling && (
                        <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'water')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(59,130,246,0.18)', border: '1px solid rgba(59,130,246,0.45)', color: '#93c5fd', fontSize: '0.68rem', cursor: 'pointer' }}>💧 Regar</button>
                      )}
                      {!slot.fertilized && !prog.isSpoiling && (farmState.fertilizerCount || 0) > 0 && (
                        <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'fertilize')} style={{ padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(132,204,22,0.18)', border: '1px solid rgba(132,204,22,0.45)', color: '#bef264', fontSize: '0.68rem', cursor: 'pointer' }}>♻️ Adubar</button>
                      )}
                      {prog.canHarvest && (
                        <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'harvest')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(250,204,21,0.22)', border: '1px solid rgba(250,204,21,0.55)', color: '#fde047', fontWeight: 700, fontSize: '0.68rem', cursor: 'pointer' }}>🧺 Colher</button>
                      )}
                    </>
                  )}
                    </>
                  )}
                </div>
              </div>
            );
              })}
            </div>
          )}

        {/* ESTOQUE DE COLHEITA (alimentar pets, abastecer cocho, enviar p/ mochila, vender na Loja ou Bazar) */}
        {!visitorMode && (
        <div style={{ borderTop: '1px solid rgba(34,197,94,0.25)', paddingTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong style={{ fontSize: '0.8rem', color: '#fde68a' }}>
              📦 Estoque de Alimentos Colhidos ({totalStockUnits} unid.) {!hasStock && <span style={{ color: '#94a3b8', fontWeight: 500 }}>· Instale o Silo/Estoque para guardar safras aqui</span>}
            </strong>
            {!hasBazarLicense && <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>💡 Para anunciar no Bazar, tenha uma Licença de Venda na mochila</span>}
          </div>
          {(!farmState.harvestStock || farmState.harvestStock.length === 0) ? (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Nenhuma safra estocada ainda. Quando colher na horta, o avatar levará a caixa até o Estoque!</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 6 }}>
              {farmState.harvestStock.map(entry => (
                <div key={entry.key} style={{ padding: '0.45rem 0.6rem', borderRadius: 8, background: 'rgba(0,0,0,0.32)', border: '1px solid rgba(251,191,36,0.28)', display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.72rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {entry.imageUrl ? <img src={getSafeUrl(entry.imageUrl)} alt="" style={{ width: 22, height: 22, objectFit: 'contain' }} /> : <span>🍎</span>}
                    <b style={{ color: 'var(--text-primary)', flex: 1 }}>{entry.itemTitle} <span style={{ color: '#fde047' }}>x{entry.quantity}</span></b>
                    <span style={{ fontSize: '0.68rem', color: '#86efac' }}>❤️ {entry.avgHealth}%</span>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                    {selected && (
                      <button
                        disabled={!!careCommand}
                        onClick={() => doFeed({ itemId: entry.itemId, title: entry.itemTitle, imageUrl: entry.imageUrl, feedHours: entry.feedHours, userItemId: entry.key }, true)}
                        style={{ padding: '0.2rem 0.45rem', borderRadius: 6, background: 'rgba(34,197,94,0.2)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontSize: '0.68rem', cursor: 'pointer' }}
                      >
                        🍖 Dar p/ Pet
                      </button>
                    )}
                    <button
                      onClick={() => refillFoodTrough({ itemId: entry.itemId, title: entry.itemTitle, feedHours: entry.feedHours, userItemId: entry.key }, true)}
                      style={{ padding: '0.2rem 0.45rem', borderRadius: 6, background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(245,158,11,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}
                    >
                      🍽️ Cocho
                    </button>
                    <button onClick={() => handleStockToBackpack(entry)} style={{ padding: '0.2rem 0.45rem', borderRadius: 6, background: 'rgba(255,255,255,0.07)', border: '1px solid var(--border-glass)', color: '#e2e8f0', fontSize: '0.68rem', cursor: 'pointer' }}>
                      🎒 Mochila
                    </button>
                    <button onClick={() => handleStockSellGeneral(entry)} style={{ padding: '0.2rem 0.45rem', borderRadius: 6, background: 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.45)', color: '#facc15', fontSize: '0.68rem', cursor: 'pointer' }}>
                      🪙 Vender Loja
                    </button>
                    {hasBazarLicense && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <input
                          type="number"
                          min={1}
                          value={bazarPriceDrafts[entry.key] ?? String(Math.max(15, Math.round((entry.storeCost || 40) * 0.9)))}
                          onChange={e => setBazarPriceDrafts(prev => ({ ...prev, [entry.key]: e.target.value }))}
                          style={{ width: 52, padding: '0.16rem 0.3rem', borderRadius: 5, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.68rem' }}
                          title="Preço no Bazar (moedas)"
                        />
                        <button onClick={() => handleStockSellBazar(entry)} style={{ padding: '0.2rem 0.42rem', borderRadius: 6, background: 'rgba(168,85,247,0.2)', border: '1px solid rgba(168,85,247,0.45)', color: '#e9d5ff', fontSize: '0.68rem', cursor: 'pointer' }}>
                          🏷️ Bazar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1200,
        background: 'rgba(2,6,23,0.85)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: isFullscreen ? 0 : 14,
      }}
      onMouseDown={e => setBackdropDown(e.target === e.currentTarget)}
      onClick={e => { if (backdropDown && e.target === e.currentTarget) handleRequestLeave(); setBackdropDown(false); }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: isFullscreen ? '100vw' : 'min(1160px, 100%)',
          height: isFullscreen ? '100vh' : '93vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: '#0f172a',
          border: isFullscreen ? 'none' : '1px solid rgba(148,163,184,0.22)',
          borderRadius: isFullscreen ? 0 : 16,
          padding: isFullscreen ? 10 : 14,
          boxShadow: '0 24px 60px rgba(0,0,0,0.75)',
          position: 'relative',
        }}
      >
        {/* Cabeçalho */}
        <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8, fontSize: isFullscreen ? '1rem' : '1.15rem' }}>
            🐴 {visitorMode ? `Rancho de ${userData?.name || 'Jogador'}` : 'Rancho / Fazenda'}{' '}
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>({petViews.length} animais)</span>
            {remotePeers.length > 0 && (
              <span style={{ fontSize: '0.7rem', padding: '0.14rem 0.5rem', borderRadius: 999, background: 'rgba(16,185,129,0.2)', border: '1px solid rgba(16,185,129,0.5)', color: '#6ee7b7', fontWeight: 700 }}>
                🟢 {visitorMode ? (ownerOnline ? `${userData?.name || 'Dono'} aqui agora` : `${remotePeers.length} online`) : `${remotePeers.length} visitante(s) aqui`}
              </span>
            )}
            {careCommand && (
              <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.5rem', borderRadius: 999, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)', color: '#fde047' }}>
                🎬 Ação em andamento...
              </span>
            )}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {/* Foco da câmera */}
            <div style={{ display: 'flex', gap: 4, background: 'rgba(255,255,255,0.04)', padding: 2, borderRadius: 8, border: '1px solid var(--border-glass)' }}>
              {([
                { id: 'ranch', label: '🏠 Cercado' },
                { id: 'crops', label: '🌱 Horta' },
                { id: 'overview', label: '🗺️ Geral' },
              ] as const).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setCameraFocus(f.id);
                    setShowFarmDrawer(f.id === 'crops');
                  }}
                  style={{ padding: '0.24rem 0.52rem', borderRadius: 6, border: 'none', background: cameraFocus === f.id ? 'var(--gold-primary)' : 'transparent', color: cameraFocus === f.id ? '#000' : 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {!visitorMode && (
              <>
                <button
                  onClick={() => setShowCaretakerModal(true)}
                  title="Diário Rural — Contratar cuidador(a) para o Rancho"
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(16,185,129,0.48)', background: activeCaretaker ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.1)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Newspaper size={14} /> {activeCaretaker ? `🧑‍🌾 ${(resolveWorkingCaretakerNpc(activeCaretaker) || activeCaretaker).name}${activeCaretaker.medicalLeave ? ' (Subst.)' : ''}` : 'Classificados'}
                </button>
                <button
                  onClick={() => setShowAgroDrawer(v => !v)}
                  title="Bolsa Agrícola & Ações da Fazenda"
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(251,191,36,0.45)', background: showAgroDrawer ? 'rgba(251,191,36,0.24)' : 'rgba(251,191,36,0.1)', color: '#fde68a', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <TrendingUp size={14} /> Bolsa Agro
                </button>
                <button
                  onClick={() => {
                    setShowFarmDrawer(v => {
                      const next = !v;
                      setCameraFocus(next ? 'crops' : 'ranch');
                      return next;
                    });
                  }}
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(34,197,94,0.45)', background: showFarmDrawer ? 'rgba(34,197,94,0.25)' : 'rgba(34,197,94,0.12)', color: '#86efac', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Sprout size={14} /> Horta ({hasHorta ? `${farmState.slots.slice(0, hortaSlotsCount).filter(s => s.state === 'planted').length}/${hortaSlotsCount}` : '🔒'})
                </button>
                <button
                  onClick={() => setWorkOutfit(v => !v)}
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid var(--border-glass)', background: workOutfit ? 'rgba(234,179,8,0.18)' : 'rgba(255,255,255,0.06)', color: workOutfit ? '#fde68a' : 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 600 }}
                >
                  {workOutfit ? '🧑‍🌾 Roça' : '👕 Comum'}
                </button>
              </>
            )}
            {visitorMode && hasHorta && (
              <button
                onClick={() => {
                  setShowFarmDrawer(v => {
                    const next = !v;
                    setCameraFocus(next ? 'crops' : 'ranch');
                    return next;
                  });
                }}
                style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(34,197,94,0.45)', background: showFarmDrawer ? 'rgba(34,197,94,0.25)' : 'rgba(34,197,94,0.12)', color: '#86efac', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Sprout size={14} /> Horta (Regar)
              </button>
            )}
            <button
              onClick={() => setIsFullscreen(v => !v)}
              title={isFullscreen ? 'Sair da tela cheia' : 'Expandir para tela cheia'}
              style={{ padding: '0.3rem 0.6rem', borderRadius: 8, border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>{isFullscreen ? 'Normal' : 'Tela Cheia'}</span>
            </button>
            {visitorMode && (
              <button
                onClick={handleRequestLeave}
                title="Voltar pelo caminho e sair do rancho"
                style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(248,113,113,0.45)', background: isLeavingRanch ? 'rgba(239,68,68,0.28)' : 'rgba(239,68,68,0.14)', color: '#fca5a5', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}
              >
                {isLeavingRanch ? '👋 Saindo...' : '🚪 Ir embora'}
              </button>
            )}
            <button onClick={handleRequestLeave} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
          </div>
        </div>

        {/* Área 3D do Rancho */}
        <div style={{ flex: isFullscreen ? 1 : '0 0 auto', minHeight: 0, position: 'relative' }}>
          <Ranch3D
            pets={petViews}
            waterLevel={waterLevel}
            foodLevel={foodLevel}
            hayFreshness={hayFreshness}
            activeCaretaker={activeCaretaker}
            hasFood={hasFood}
            hasWater={hasWater}
            hasWaterPump={hasWaterPump}
            hasHay={hasHay}
            penLevel={penLevel}
            hasBath={hasBath}
            hasHorta={hasHorta}
            hortaSlotsCount={hortaSlotsCount}
            hasStock={hasStock}
            hasCompost={hasCompost}
            hasBreeding={hasBreeding}
            seasonId={seasonInfo.id}
            weatherCondition={tenantWeather?.condition || 'clear'}
            dayNight={dayNight}
            playerAvatarConfig={userData?.avatarConfig}
            workOutfit={workOutfit}
            visitorMode={visitorMode}
            visitorSelf={visitorMode ? { uid: myPresenceUid, name: myPresenceName, avatarConfig: myPresenceAvatar } : null}
            leavingSelf={isLeavingRanch}
            liveBridgeRef={liveBridgeRef}
            visitorName={visitorMode ? visitorName : null}
            sessionOwnerId={uid}
            cropSlots={farmState.slots}
            farmingLevel={farmingSkill.level}
            harvestStockCount={(farmState.harvestStock || []).reduce((s, e) => s + e.quantity, 0)}
            compostCount={(farmState.poopStored || 0) + (farmState.spoiledCount || 0)}
            fertilizerCount={farmState.fertilizerCount || 0}
            cameraFocus={cameraFocus}
            careCommand={careCommand}
            onSelectPet={setSelectedId}
            onPetDrink={handleAutonomousDrink}
            onPetEat={handleAutonomousEat}
            onPetSleep={handleAutonomousSleep}
            onPetSleepTick={handlePetSleepTick}
            onPetSocialTick={handlePetSocialTick}
            onPetNurseTick={handlePetNurseTick}
            onHayTidied={handleHayTidied}
            onCaretakerAction={handleCaretakerAction}
            onCaretakerIntroduced={() => {
              if (visitorMode || !uid) return;
              const nm = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
              markCaretakerIntroduced({ tenantId, studentId: uid, nowMs: getRealUtcMs() })
                .then(updated => { if (updated) setActiveCaretaker(updated); })
                .catch(() => {});
              setMsg(`🤝 ${nm} conheceu você e os animais e começou os cuidados no rancho!`);
            }}
            onAutoOutfitChange={(isWork: boolean) => setWorkOutfit(isWork)}
            onPetPoop={handleAutonomousPoop}
            onPetClean={handleAutonomousClean}
            onCompostDeposit={handleCompostDeposit}
            onPetMentored={handlePetMentored}
            onCareStep={handleCareStep}
            onCareComplete={handleCareComplete}
            onCropSlotClick={handleCropSlotClick}
            height={isFullscreen ? '100%' : 275}
          />

          {/* Chat direto e discreto em balão de diálogo (somente quando há outro jogador junto no rancho!) */}
          {remotePeers.length > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 12,
                bottom: isFullscreen ? 128 : 10,
                zIndex: 25,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                maxWidth: 340,
                background: 'rgba(15, 23, 42, 0.78)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                borderRadius: 12,
                padding: '6px 8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.66rem', color: '#7dd3fc', fontWeight: 700, marginRight: 2 }}>💬 Balão ao vivo:</span>
                {['👋', '❤️', '😂', '🐾', '🌱', '👍', '👏'].map(em => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => sendRanchChat(em)}
                    style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 6, padding: '1px 5px', cursor: 'pointer', fontSize: '0.78rem', lineHeight: 1.3 }}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <form
                onSubmit={e => { e.preventDefault(); sendRanchChat(); }}
                style={{ display: 'flex', gap: 4, alignItems: 'center' }}
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  maxLength={90}
                  placeholder="Falar no balão (aceita emojis)..."
                  style={{
                    flex: 1,
                    minWidth: 160,
                    padding: '0.28rem 0.5rem',
                    borderRadius: 8,
                    background: 'rgba(2, 6, 23, 0.65)',
                    border: '1px solid rgba(148, 163, 184, 0.3)',
                    color: '#f8fafc',
                    fontSize: '0.74rem',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  title="Enviar fala no balão"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '0.28rem 0.55rem', borderRadius: 8, border: 'none',
                    background: '#38bdf8', color: '#0f172a', fontWeight: 700,
                    fontSize: '0.72rem', cursor: 'pointer',
                  }}
                >
                  <Send size={12} /> Enviar
                </button>
              </form>
            </div>
          )}

          {/* Controles flutuantes no modo TELA CHEIA (sempre visíveis!) */}
          {isFullscreen && (
            <div style={{ position: 'absolute', left: 12, right: 12, bottom: 12, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none' }}>
              {showFarmDrawer && (
                <div style={{ pointerEvents: 'auto', maxHeight: '34vh', overflowY: 'auto', background: 'rgba(15,23,42,0.92)', backdropFilter: 'blur(10px)', borderRadius: 12, border: '1px solid rgba(34,197,94,0.4)' }}>
                  {renderFarmPanel()}
                </div>
              )}
              <div style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.88)', backdropFilter: 'blur(10px)', border: '1px solid rgba(148,163,184,0.28)', borderRadius: 12, padding: '8px 12px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                {/* Pets & status dos cochos */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {pets.filter(p => p.state !== 'ran_away').map(p => (
                      <button key={p.id} onClick={() => setSelectedId(p.id)} style={{ padding: '0.24rem 0.6rem', borderRadius: 8, border: p.id === selectedId ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)', background: p.id === selectedId ? 'rgba(251,191,36,0.2)' : 'rgba(255,255,255,0.05)', color: '#fff', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
                        {p.name || p.species_name} ({Math.round(computed.get(p.id)?.hunger ?? 100)}%)
                      </button>
                    ))}
                    <span style={{ fontSize: '0.72rem', color: dayNight.isNight ? '#c7d2fe' : '#fde68a', fontWeight: 700 }}>{dayNight.emoji} {dayNight.brasiliaTimeStr}</span>
                    {!farmerRoutine.isWorkingHours && (
                      <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem', borderRadius: 999, background: 'rgba(129,140,248,0.2)', border: '1px solid rgba(129,140,248,0.45)', color: '#c7d2fe', fontWeight: 700 }}>
                        {farmerRoutine.offDutyReason === 'lunch'
                          ? `🍽️ Almoço até ${formatMinutesHHMM(farmerRoutine.lunchEndMinute)}`
                          : farmerRoutine.offDutyReason === 'morning_chill'
                            ? `☕ Descanso até ${formatMinutesHHMM(farmerRoutine.workStartMinute)}`
                            : `😴 Dormindo até ${formatMinutesHHMM(farmerRoutine.wakeMinute)}`}
                      </span>
                    )}
                    {taskQueue.length > 0 && (
                      <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem', borderRadius: 999, background: 'rgba(250,204,21,0.2)', border: '1px solid rgba(250,204,21,0.45)', color: '#fde047', fontWeight: 700 }}>
                        📋 Fila: {taskQueue.length}
                      </span>
                    )}
                    <span style={{ fontSize: '0.72rem', color: '#fbbf24' }}>🍽️ Cocho: {Math.round(foodLevel)}%</span>
                    <span style={{ fontSize: '0.72rem', color: '#38bdf8' }}>💧 Água: {Math.round(waterLevel)}%</span>
                    {!visitorMode && feedItems[0] && (
                      <button onClick={() => refillFoodTrough(feedItems[0])} style={{ padding: '0.2rem 0.5rem', borderRadius: 6, background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(245,158,11,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}>
                        + Encher Cocho ({feedItems[0].title})
                      </button>
                    )}
                  </div>
                  {msg && <div style={{ color: '#86efac', fontSize: '0.74rem' }}>{msg}</div>}
                </div>

                {/* Barras compactas do pet selecionado */}
                {selected && sc && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(84px, 1fr))', gap: '4px 10px', flex: '1 1 360px', maxWidth: 460 }}>
                    {BARS.slice(0, 6).map(b => (
                      <div key={b.key}>{heartBar((sc as any)[b.key] ?? 0, b.color, b.Icon, b.label, true)}</div>
                    ))}
                  </div>
                )}

                {/* Botões de ação em tela cheia */}
                <div>{renderActionButtons(true)}</div>
              </div>
            </div>
          )}
        </div>

        {/* Painel normal (quando NÃO está em Tela Cheia) */}
        {!isFullscreen && (
          <>
            {!basicRanch && (
              <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 8, padding: '0.5rem 0.7rem', marginTop: 6, color: '#fca5a5', fontSize: '0.8rem' }}>
                ⚠️ Rancho sem condições básicas (cocho de comida, bebedouro e palha). Sem isso você <b>não consegue domesticar</b> novos animais.
              </div>
            )}

            {msg && <div style={{ marginTop: 6, color: '#86efac', fontSize: '0.8rem' }}>{msg}</div>}

            {/* Faixa de Estação Real & Clima Sincronizado do Tenant + Estruturas Desbloqueadas */}
            <div style={{ marginTop: 8, background: 'rgba(0,0,0,0.22)', borderRadius: 10, padding: '6px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.75rem', color: 'var(--text-secondary)', alignItems: 'center' }}>
                <span
                  title={dayNight.syncedFromInternet ? 'Relógio oficial de Brasília sincronizado via internet (anti-fraude)' : 'Sincronizando horário oficial de Brasília...'}
                  style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: dayNight.isNight ? 'rgba(30,41,59,0.9)' : 'rgba(251,191,36,0.16)', border: dayNight.isNight ? '1px solid rgba(129,140,248,0.45)' : '1px solid rgba(251,191,36,0.45)', color: dayNight.isNight ? '#c7d2fe' : '#fde68a', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  {dayNight.emoji} {dayNight.brasiliaTimeStr} BRT · {dayNight.label}
                </span>
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: farmerRoutine.isWorkingHours ? 'rgba(34,197,94,0.14)' : 'rgba(168,85,247,0.18)', border: farmerRoutine.isWorkingHours ? '1px solid rgba(34,197,94,0.4)' : '1px solid rgba(168,85,247,0.45)', color: farmerRoutine.isWorkingHours ? '#86efac' : '#e9d5ff', fontWeight: 700 }}>
                  {farmerRoutine.isWorkingHours
                    ? '👨‍🌾 Em expediente'
                    : farmerRoutine.offDutyReason === 'lunch'
                      ? `🍽️ Almoço (volta ${formatMinutesHHMM(farmerRoutine.lunchEndMinute)})`
                      : farmerRoutine.offDutyReason === 'morning_chill'
                        ? `☕ Café/Descanso (expediente ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`
                        : `😴 Dormindo (expediente ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`}
                </span>
                {taskQueue.length > 0 && (
                  <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)', color: '#fde047', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    📋 Fila do expediente ({taskQueue.length})
                    <button onClick={() => setTaskQueue([])} style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '0.68rem', fontWeight: 700, padding: 0 }}>Limpar</button>
                  </span>
                )}
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.35)', color: '#e0f2fe', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Sun size={12} /> {seasonInfo.emoji} {seasonInfo.name} (x{seasonInfo.growthMult})
                </span>
                {weatherDesc && tenantWeather && (
                  <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(99,102,241,0.14)', border: '1px solid rgba(99,102,241,0.35)', color: '#c7d2fe', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }} title={weatherDesc.waterGainNote}>
                    <CloudRain size={12} /> {weatherDesc.emoji} {weatherDesc.label} ({Math.max(1, Math.round((new Date(tenantWeather.endsAt).getTime() - nowTick) / 3600000))}h)
                  </span>
                )}
                <span>🍽️ Cocho: <b style={{ color: 'var(--text-primary)' }}>{hasFood ? equipLevel('food_trough') : '🔒'}</b> <span style={{ color: foodLevel < 20 ? '#fca5a5' : '#fbbf24' }}>({Math.round(foodLevel)}%)</span></span>
                <span>💧 Bebedouro: <b style={{ color: 'var(--text-primary)' }}>{hasWater ? equipLevel('water_trough') : '🔒'}</b> <span style={{ color: waterLevel < 20 ? '#fca5a5' : '#93c5fd' }}>({Math.round(waterLevel)}%)</span></span>
                <span>🌾 Palha: <b style={{ color: 'var(--text-primary)' }}>{hasHay ? equipLevel('hay') : '🔒'}</b> {hasHay && <span style={{ color: hayFreshness < 25 ? '#fca5a5' : hayFreshness < 55 ? '#fde047' : '#86efac' }}>({Math.round(hayFreshness)}%{hayFreshness < 25 ? ' · Trocar!' : ''})</span>}</span>
                {activeCaretaker && (
                  <span style={{ padding: '0.14rem 0.48rem', borderRadius: 999, background: activeCaretaker.medicalLeave ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.16)', border: activeCaretaker.medicalLeave ? '1px solid rgba(245,158,11,0.45)' : '1px solid rgba(16,185,129,0.45)', color: activeCaretaker.medicalLeave ? '#fde68a' : '#6ee7b7', fontWeight: 700 }}>
                    {activeCaretaker.medicalLeave ? '🚑' : '🧑‍🌾'} {getCaretakerWorkStatus(activeCaretaker, nowTick).statusNote}
                  </span>
                )}
                <span title="Estruturas instaladas no Rancho">
                  🏗️ Cercado: {penLevel ? `Nv.${penLevel}` : '🔒'} · Banho: {hasBath ? '✅' : '🔒'} · Bomba: {hasWaterPump ? '✅' : '🔒'} · Horta: {hasHorta ? `Nv.${hortaLevel}` : '🔒'} · Silo: {hasStock ? '✅' : '🔒'} · Composteira: {hasCompost ? '✅' : '🔒'} · Ninho: {hasBreeding ? '✅' : '🔒'}
                </span>
              </div>
              {!visitorMode && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {hasHay && hayFreshness < 85 && (
                    <button onClick={replaceHayBedding} title="Substituir palha velha por palha fresca (usa item da mochila ou 40 moedas)" style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.24rem 0.55rem', borderRadius: 6, background: hayFreshness < 30 ? 'rgba(239,68,68,0.22)' : 'rgba(234,179,8,0.16)', border: hayFreshness < 30 ? '1px solid #ef4444' : '1px solid rgba(234,179,8,0.4)', color: hayFreshness < 30 ? '#fecaca' : '#fde68a', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                      🌾 Trocar Palha ({Math.round(hayFreshness)}%)
                    </button>
                  )}
                  {feedItems[0] && (
                    <button onClick={() => refillFoodTrough(feedItems[0])} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.24rem 0.55rem', borderRadius: 6, background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.72rem' }}>
                      🍽️ Encher Cocho ({feedItems[0].title})
                    </button>
                  )}
                  {ranchEquipItems.map((it: any) => (
                    <button key={it.userItemId} onClick={() => installEquip(it)} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.24rem 0.55rem', borderRadius: 6, background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.72rem' }}>
                      🏠 {it.title} (nv.{it.level})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div style={{ flex: 1, overflowY: 'auto', marginTop: 10, paddingRight: 4, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {showAgroDrawer && !visitorMode && (
                <div style={{ padding: 10, borderRadius: 10, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.35)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <strong style={{ fontSize: '0.84rem', color: '#fde68a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <TrendingUp size={15} /> Bolsa Agrícola & Participações da Fazenda
                    </strong>
                    <span style={{ fontSize: '0.74rem', color: '#cbd5e1' }}>
                      Saldo no Banco: <b style={{ color: '#fbbf24' }}>{bankAcc ? `${bankAcc.balance} moedas` : 'Abra conta no Banco'}</b>
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
                    {agroMarket.map(f => (
                      <div key={f.id} style={{ padding: 8, borderRadius: 8, background: 'rgba(0,0,0,0.32)', border: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <b style={{ fontSize: '0.78rem', color: 'var(--text-primary)' }}>{f.name}</b>
                          <span style={{ fontSize: '0.74rem', fontWeight: 700, color: f.changePct >= 0 ? '#86efac' : '#fca5a5' }}>
                            {f.currentIndex.toFixed(1)} pts ({f.changePct >= 0 ? '+' : ''}{f.changePct}%)
                          </span>
                        </div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>{f.description}</div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2 }}>
                          <input
                            type="number"
                            min={10}
                            value={agroInvestInput[f.id] || '100'}
                            onChange={e => setAgroInvestInput(prev => ({ ...prev, [f.id]: e.target.value }))}
                            style={{ width: 76, padding: '0.24rem 0.4rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.74rem' }}
                          />
                          <button onClick={() => handleAgroInvest(f)} style={{ padding: '0.26rem 0.6rem', borderRadius: 6, background: 'rgba(34,197,94,0.22)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                            Aplicar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {(bankAcc?.investments || []).filter(i => i.fundId === 'agro_graos' || i.fundId === 'coop_pecuaria').length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 4, borderTop: '1px solid rgba(251,191,36,0.2)' }}>
                      {(bankAcc?.investments || []).filter(i => i.fundId === 'agro_graos' || i.fundId === 'coop_pecuaria').map(inv => {
                        const curVal = calculateInvestmentCurrentValue(inv, agroMarket);
                        const diff = curVal - inv.principal;
                        return (
                          <div key={inv.id} style={{ padding: '0.3rem 0.55rem', borderRadius: 8, background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)', display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.72rem' }}>
                            <span><b>{inv.fundName}</b>: {inv.principal} → <b style={{ color: diff >= 0 ? '#86efac' : '#fca5a5' }}>{curVal}m</b></span>
                            <button onClick={() => handleAgroRedeem(inv.id)} style={{ padding: '0.16rem 0.45rem', borderRadius: 6, background: 'rgba(251,191,36,0.2)', border: '1px solid rgba(251,191,36,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}>
                              Resgatar
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {showFarmDrawer && renderFarmPanel()}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 12 }}>
                {/* Lista de pets */}
                <div style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: 10, maxHeight: 360, overflowY: 'auto' }}>
                  {loading ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Carregando…</div>
                    : pets.filter(p => p.state !== 'ran_away').length === 0 ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nenhum animal ativo no rancho.</div>
                    : pets.filter(p => p.state !== 'ran_away').map(p => {
                      const c = computed.get(p.id);
                      const life = computePetLifeState(p, nowTick);
                      const isOrphan = life.isDependentBaby && !getActiveMotherForBaby(p, pets, nowTick);
                      const nursing = getDependentBabiesForMother(p, pets, nowTick).length > 0;
                      const on = p.id === selectedId;
                      return (
                        <button key={p.id} onClick={() => setSelectedId(p.id)} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 6, padding: '0.5rem', borderRadius: 8, marginBottom: 6, cursor: 'pointer', border: on ? '1px solid var(--accent-primary)' : '1px solid var(--border-glass)', background: on ? 'rgba(59,130,246,0.15)' : 'transparent', color: 'var(--text-primary)' }}>
                          <span style={{ fontSize: '0.86rem', fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{life.stageEmoji} {p.name || p.species_name || 'Pet'}</span>
                          <span style={{ fontSize: '0.64rem', color: 'var(--text-secondary)' }}>Nv.{p.level} · {formatPetAgeShort(life.ageDays)}</span>
                          {isOrphan && <span title="Filhote órfão de mãe">😢</span>}
                          {nursing && <span title="Fêmea com crias dependentes">🤱</span>}
                          {life.injuries.length > 0 && <span title={`${life.injuries.length} cicatriz(es)`}>🩹</span>}
                          {p.state === 'dead' && <span title="Morto">💀</span>}
                          {c?.suggested === 'angry' && <span title="Irritado">😠</span>}
                          {c?.suggested === 'sad' && <span title="Triste">😢</span>}
                          {c?.suggested === 'flee' && <span title="Pode fugir">🏃</span>}
                        </button>
                      );
                    })}
                </div>

                {/* Detalhes do pet selecionado */}
                <div>
                  {!selected ? <div style={{ color: 'var(--text-secondary)' }}>Selecione um animal.</div> : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                          {renaming ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                              <input type="text" value={renameVal} onChange={e => setRenameVal(e.target.value)} maxLength={24} placeholder="Novo nome do pet" style={{ flex: 1, padding: '0.3rem 0.5rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.82rem' }} />
                              <button onClick={doRenamePet} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: '#22c55e', color: '#000', fontWeight: 700, border: 'none', cursor: 'pointer', fontSize: '0.75rem' }}>Salvar</button>
                              <button onClick={() => setRenaming(false)} style={{ padding: '0.3rem 0.5rem', borderRadius: 6, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-glass)', cursor: 'pointer', fontSize: '0.75rem' }}>Cancelar</button>
                            </div>
                          ) : (
                            <>
                              <h4 style={{ margin: 0, color: 'var(--text-primary)' }}>
                                {selected.name || selected.species_name} <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>({selected.species_name})</span>
                              </h4>
                              <span
                                style={{
                                  fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: 999,
                                  background: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? 'rgba(236,72,153,0.16)' : 'rgba(56,189,248,0.16)',
                                  border: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '1px solid rgba(236,72,153,0.45)' : '1px solid rgba(56,189,248,0.45)',
                                  color: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '#f472b6' : '#7dd3fc',
                                }}
                              >
                                {resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '♀️ Fêmea' : '♂️ Macho'}
                              </span>
                              {!visitorMode && (
                                <button onClick={() => { setRenameVal(selected.name || selected.species_name || ''); setRenaming(true); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '0.18rem 0.45rem', borderRadius: 6, background: 'rgba(255,255,255,0.07)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.7rem' }}>
                                  <Edit2 size={11} /> Renomear
                                </button>
                              )}
                            </>
                          )}
                        </div>

                        {(() => {
                          const relInfo = RELATIONSHIP_LEVELS[selected.relationship];
                          return (
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
                                <Heart size={13} color="#ec4899" /> Relacionamento <span style={{ marginLeft: 'auto', color: '#ec4899', fontWeight: 700 }}>Nv.{selected.relationship} · {relationshipName(selected.relationship)}</span>
                              </div>
                              <div style={{ height: 10, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
                                <div style={{ width: `${Math.max(0, Math.min(100, (selected.relationship / 5) * 100))}%`, height: '100%', background: selected.relationship <= 0 ? '#ef4444' : '#ec4899' }} />
                              </div>
                              {relInfo && <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>Barras duram {relInfo.barHours}h · Espera: {relInfo.waitHours}h</div>}
                            </div>
                          );
                        })()}

                        {BARS.map(bar => {
                          if (bar.key === 'training') return <div key={bar.key}>{heartBar(selected.training || 0, bar.color, bar.Icon, bar.label)}</div>;
                          return sc ? <div key={bar.key}>{heartBar((sc as any)[bar.key] ?? 0, bar.color, bar.Icon, bar.label)}</div> : null;
                        })}
                        {sc && (
                          <div style={{ marginBottom: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
                              <span>{sc.stress >= 50 ? '😫' : '😌'}</span> Estresse / Desconforto
                              <span style={{ marginLeft: 'auto', color: sc.stress >= 50 ? '#fca5a5' : sc.stress >= 25 ? '#fde047' : '#86efac', fontWeight: 600 }}>{Math.round(sc.stress)}%</span>
                            </div>
                            <div style={{ height: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
                              <div style={{ width: `${Math.max(0, Math.min(100, sc.stress))}%`, height: '100%', background: sc.stress >= 50 ? '#ef4444' : sc.stress >= 25 ? '#f59e0b' : '#22c55e', transition: 'width .25s' }} />
                            </div>
                            {sc.stress >= 48 && (
                              <div style={{ fontSize: '0.68rem', color: '#fca5a5', marginTop: 2 }}>
                                ⚠️ Estressado! Pode desobedecer comandos. Garanta palha fresca ({Math.round(hayFreshness)}%) e descanso.
                              </div>
                            )}
                          </div>
                        )}

                        <div style={{ marginTop: 8 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: 4 }}>Habilidades de treino (nível {trainLevel})</div>
                          {trainingHabilities.length === 0 ? (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Este animal ainda não tem habilidades configuradas.</div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              {[...trainingHabilities].sort((a, b) => a.level - b.level).map((h, i) => {
                                const unlocked = trainLevel >= h.level;
                                return (
                                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: unlocked ? '#86efac' : 'var(--text-secondary)', opacity: unlocked ? 1 : 0.6 }}>
                                    <span>{unlocked ? '✅' : '🔒'}</span><b>Nv.{h.level}</b><span>{h.name}</span>
                                    {h.description && <span style={{ opacity: 0.7 }}>— {h.description}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 10, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          <div>❤️ HP: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.hp ?? '-'}</b></div>
                          <div>⚔️ Ataque: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.attack ?? '-'}</b></div>
                          <div>🛡️ Defesa: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.defense ?? '-'}</b></div>
                          <div>💨 Evasão: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.evasion ?? '-'}</b></div>
                          <div>💥 Crítico: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.critChance ?? '-'}%</b></div>
                          <div>⚡ Vel. ataque: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.attackSpeed ?? '-'}</b></div>
                          <div>🏃 Vel. corrida: <b style={{ color: 'var(--text-primary)' }}>{selected.stats?.speed ?? '-'}</b></div>
                          <div>⭐ Nível: <b style={{ color: 'var(--text-primary)' }}>{selected.level}</b></div>
                        </div>

                        {(() => {
                          const life = computePetLifeState(selected, nowTick);
                          const tier = lineageLabel(life.genetics.lineageTier);
                          return (
                            <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(15,23,42,0.55)', border: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.73rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                                <span style={{ fontWeight: 700, color: '#e2e8f0' }}>
                                  {life.stageEmoji} Idade: {formatPetAgeShort(life.ageDays)} ({life.stageLabel})
                                </span>
                                <span style={{ fontWeight: 700, color: life.vigorPct >= 85 ? '#86efac' : life.vigorPct >= 65 ? '#fde047' : '#fca5a5' }}>
                                  ⚡ Vigor {life.vigorPct}%
                                </span>
                              </div>
                              {life.growthFactor < 0.999 && (
                                <div style={{ color: '#93c5fd', fontSize: '0.7rem' }}>
                                  📈 Crescimento diário: <b>{Math.round(life.growthFactor * 100)}%</b> da estatura adulta ({Math.round(life.visualScale * 100)}% atual · adulto em {Math.max(0.1, life.genetics.maturityDays - life.ageDays).toFixed(1).replace('.', ',')}d)
                                </div>
                              )}
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                                <span style={{ padding: '0.1rem 0.45rem', borderRadius: 999, background: `${tier.color}22`, border: `1px solid ${tier.color}66`, color: tier.color, fontWeight: 700, fontSize: '0.67rem' }}>
                                  🧬 {tier.label} ({life.genetics.qualityPct}%)
                                </span>
                                <span style={{ padding: '0.1rem 0.45rem', borderRadius: 999, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-glass)', color: '#cbd5e1', fontSize: '0.67rem' }}>
                                  📏 Porte {Math.round(life.sizeScale * 100)}% · G{life.genetics.generation || 1}
                                </span>
                                <span style={{ padding: '0.1rem 0.45rem', borderRadius: 999, background: life.canBreed ? 'rgba(236,72,153,0.14)' : 'rgba(148,163,184,0.15)', border: life.canBreed ? '1px solid rgba(236,72,153,0.4)' : '1px solid rgba(148,163,184,0.35)', color: life.canBreed ? '#f9a8d4' : '#cbd5e1', fontSize: '0.67rem' }}>
                                  {life.canBreed ? '❤️ Fértil' : `🚫 ${life.stage === 'elder' || life.genetics.infertile ? 'Infértil' : 'Imaturo'}`}
                                </span>
                              </div>
                              {life.genetics.traitTags.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                  {life.genetics.traitTags.map((tag, ti) => (
                                    <span key={ti} style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: 6, background: 'rgba(56,189,248,0.12)', color: '#7dd3fc' }}>✦ {tag}</span>
                                  ))}
                                  {life.genetics.parents && (
                                    <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>
                                      · Pais: {life.genetics.parents.fatherName} × {life.genetics.parents.motherName}
                                    </span>
                                  )}
                                </div>
                              )}
                              {life.nearEndOfLife && selected.state !== 'dead' && (
                                <div style={{ fontSize: '0.69rem', color: '#fca5a5' }}>
                                  🕯️ Idade muito avançada ({Math.floor(life.ageDays)}/{life.genetics.lifespanDays} dias) — vigor reduzido.
                                </div>
                              )}
                              {(() => {
                                const depBabies = getDependentBabiesForMother(selected, pets, nowTick);
                                if (depBabies.length > 0) {
                                  return (
                                    <div style={{ padding: '5px 7px', borderRadius: 7, background: 'rgba(236,72,153,0.12)', border: '1px solid rgba(236,72,153,0.35)', color: '#fbcfe8', fontSize: '0.7rem' }}>
                                      🤱 <b>Com crias ({depBabies.map(b => b.name || b.species_name).join(', ')})</b> — amamentando até ficarem independentes; recrutamento bloqueado até lá.
                                    </div>
                                  );
                                }
                                if (!life.isDependentBaby) return null;
                                const activeMom = getActiveMotherForBaby(selected, pets, nowTick);
                                if (activeMom) {
                                  return (
                                    <div style={{ padding: '5px 7px', borderRadius: 7, background: 'rgba(236,72,153,0.12)', border: '1px solid rgba(236,72,153,0.35)', color: '#fbcfe8', fontSize: '0.7rem' }}>
                                      🤱 <b>Sendo amamentado por {activeMom.name || activeMom.species_name}</b> · Filhotes não comem no cocho e ficam independentes aos {life.dependencyDays} dias.
                                    </div>
                                  );
                                }
                                const candidates = pets.filter(m => m.id !== selected.id && evaluateFosterMotherCandidate(m, selected, computed.get(m.id), nowTick).eligible);
                                return (
                                  <div style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(244,63,94,0.14)', border: '1px solid rgba(244,63,94,0.45)', color: '#fecdd3', fontSize: '0.71rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    <div>
                                      😢 <b>Filhote Órfão de Mãe!</b> Não come em cocho — cuide com mamadeira ou tente uma fêmea da mesma espécie para amamentar.
                                    </div>
                                    {!visitorMode && (
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                        <button onClick={doBottleFeedOrphan} disabled={!!careCommand} style={{ padding: '0.24rem 0.55rem', borderRadius: 7, background: 'rgba(244,63,94,0.32)', border: '1px solid rgba(251,113,133,0.7)', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}>
                                          🍼 Cuidar do Órfão
                                        </button>
                                        {candidates.length > 0 ? (
                                          <>
                                            <select value={fosterFemaleId || candidates[0].id} onChange={e => setFosterFemaleId(e.target.value)} style={{ padding: '0.22rem 0.45rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.7rem', maxWidth: 240 }}>
                                              {candidates.map(m => {
                                                const ev = evaluateFosterMotherCandidate(m, selected, computed.get(m.id), nowTick);
                                                return <option key={m.id} value={m.id}>{m.name || m.species_name} ({ev.chancePct}% · {ev.label})</option>;
                                              })}
                                            </select>
                                            <button onClick={() => doFosterAdopt(fosterFemaleId || candidates[0].id)} style={{ padding: '0.24rem 0.55rem', borderRadius: 7, background: 'rgba(236,72,153,0.28)', border: '1px solid rgba(236,72,153,0.65)', color: '#fbcfe8', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}>
                                              🤱 Tentar Amamentação
                                            </button>
                                          </>
                                        ) : (
                                          <span style={{ fontSize: '0.68rem', color: '#fde68a' }}>Sem fêmea adulta da mesma espécie disponível para adotar.</span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {life.injuries.length > 0 && (
                                <div style={{ marginTop: 3, display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 5 }}>
                                  <div style={{ fontSize: '0.69rem', fontWeight: 700, color: '#fda4af' }}>🩹 Cicatrizes & Marcas de Vida Selvagem:</div>
                                  {life.injuries.map(inj => (
                                    <div key={inj.id} style={{ padding: '4px 6px', borderRadius: 6, background: inj.outcome === 'hardened' ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)', border: inj.outcome === 'hardened' ? '1px solid rgba(34,197,94,0.3)' : '1px solid rgba(239,68,68,0.3)' }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: '0.69rem', color: inj.outcome === 'hardened' ? '#86efac' : '#fca5a5' }}>
                                        <span>{inj.label}</span>
                                        <span>{inj.outcome === 'hardened' ? `💪 Superação (+${inj.levelBonus || 1} Nv)` : '🩹 Debilitado'}</span>
                                      </div>
                                      <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)' }}>{inj.cause}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {quiz && (
                          <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.35)' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#86efac', marginBottom: 6 }}>🎯 Desafio de treino — {quiz.idx + 1}/{quiz.questions.length}: {quiz.questions[quiz.idx].text} = ?</div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                              {quiz.questions[quiz.idx].options.map((o: number) => (
                                <button key={o} onClick={() => answerTrainQuiz(o)} style={{ padding: '0.4rem 0.9rem', borderRadius: 8, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.5)', color: '#dcfce7', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>{o}</button>
                              ))}
                            </div>
                            <button onClick={() => setQuiz(null)} style={{ marginTop: 8, background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.72rem' }}>Cancelar desafio</button>
                          </div>
                        )}

                        {renderActionButtons(false)}
                      </div>

                      {/* Coluna Direita: Personalização + Produção / Reprodução / Bazar + Histórico */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {!visitorMode && (() => {
                          const prodCfg = resolveSpeciesProduction(selected.species_name || '', selectedAnimalCfg);
                          const status = prodCfg.periodic ? isPeriodicProductReady(selected, prodCfg.periodic, nowTick) : null;
                          const ready = Boolean(status?.ready);
                          const drops = prodCfg.butcherDrops || [];
                          const isListedBazar = Boolean(selected.stats?.bazarListing?.forSale);
                          const myGender = resolvePetGender(selected.id, selected.stats?.appearance);
                          const compatibleMates = pets.filter(p =>
                            p.id !== selected.id &&
                            p.state !== 'ran_away' &&
                            p.state !== 'dead' &&
                            !p.stats?.bazarListing?.forSale &&
                            (p.species_name || '').toLowerCase() === (selected.species_name || '').toLowerCase() &&
                            resolvePetGender(p.id, p.stats?.appearance) !== myGender
                          );
                          return (
                            <div style={{ padding: 10, borderRadius: 10, background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: 5 }}>
                                <Package size={13} /> Produção, Reprodução & Bazar
                              </div>

                              {/* Produção periódica (lã, leite, esterco...) & Abate */}
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                {prodCfg.periodic && (
                                  <button
                                    onClick={doCollectProduction}
                                    style={{ padding: '0.28rem 0.6rem', borderRadius: 8, background: ready ? 'rgba(34,197,94,0.22)' : 'rgba(255,255,255,0.05)', border: ready ? '1px solid #22c55e' : '1px solid var(--border-glass)', color: ready ? '#86efac' : 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                  >
                                    🧶 {ready ? `Coletar ${prodCfg.periodic.qty}x ${prodCfg.periodic.itemTitle}` : `${prodCfg.periodic.itemTitle} (${status?.progressPct || 0}%)`}
                                  </button>
                                )}
                                {drops.length > 0 && (
                                  <button
                                    onClick={doButcherPet}
                                    title={`Abater para obter: ${drops.map(d => `${d.maxQty}x ${d.itemTitle}`).join(', ')}`}
                                    style={{ padding: '0.28rem 0.55rem', borderRadius: 8, background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.38)', color: '#fca5a5', fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                  >
                                    <Skull size={12} /> Abater (Refinos)
                                  </button>
                                )}
                              </div>

                              {/* Reprodução */}
                              {(() => {
                                const selLife = computePetLifeState(selected, nowTick);
                                const fertileMates = compatibleMates.filter(m => computePetLifeState(m, nowTick).canBreed);
                                return (
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.72rem' }}>
                                    {!hasBreeding ? (
                                      <span style={{ color: 'var(--text-secondary)' }}>🔒 Reprodução: instale um <b>Ninho / Maternidade</b> (Loja → Rancho).</span>
                                    ) : !selLife.canBreed ? (
                                      <span style={{ color: '#fca5a5' }}>🚫 {selected.name || selected.species_name} não pode cruzar: {selLife.infertileReason}.</span>
                                    ) : compatibleMates.length === 0 ? (
                                      <span style={{ color: 'var(--text-secondary)' }}>🐣 Sem par compatível ({selected.species_name} {myGender === 'male' ? 'Fêmea' : 'Macho'}) no rancho.</span>
                                    ) : fertileMates.length === 0 ? (
                                      <span style={{ color: '#fde68a' }}>🐣 Há par da espécie, mas ainda está imaturo ou infértil pela idade.</span>
                                    ) : (
                                      <>
                                        <select value={breedPartnerId || fertileMates[0].id} onChange={e => setBreedPartnerId(e.target.value)} style={{ padding: '0.24rem 0.45rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.72rem' }}>
                                          {fertileMates.map(m => {
                                            const ml = computePetLifeState(m, nowTick);
                                            return <option key={m.id} value={m.id}>{m.name || m.species_name} ({resolvePetGender(m.id, m.stats?.appearance) === 'female' ? '♀️' : '♂️'} · {ml.genetics.qualityPct}% · Porte {Math.round(ml.sizeScale * 100)}%)</option>;
                                          })}
                                        </select>
                                        <button onClick={() => doBreedPet(breedPartnerId || fertileMates[0]?.id)} style={{ padding: '0.26rem 0.58rem', borderRadius: 8, background: 'rgba(236,72,153,0.2)', border: '1px solid rgba(236,72,153,0.45)', color: '#f9a8d4', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                          <HeartHandshake size={12} /> Cruzar Pets
                                        </button>
                                      </>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Vender Pet vivo no Bazar */}
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.72rem' }}>
                                {isListedBazar ? (
                                  <button onClick={doToggleBazarPet} style={{ padding: '0.26rem 0.6rem', borderRadius: 8, background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <Tag size={12} /> Retirar do Bazar ({selected.stats?.bazarListing?.price || 0}m)
                                  </button>
                                ) : hasBazarLicense ? (
                                  <>
                                    <input type="number" min={1} value={petBazarPrice} onChange={e => setPetBazarPrice(e.target.value)} style={{ width: 72, padding: '0.22rem 0.4rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: '#fff', fontSize: '0.72rem' }} title="Preço de venda no Bazar" />
                                    <button onClick={doToggleBazarPet} style={{ padding: '0.26rem 0.6rem', borderRadius: 8, background: 'rgba(168,85,247,0.2)', border: '1px solid rgba(168,85,247,0.45)', color: '#e9d5ff', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      <Tag size={12} /> Anunciar Pet no Bazar
                                    </button>
                                  </>
                                ) : (
                                  <span style={{ color: 'var(--text-secondary)' }}>🏷️ Tenha uma Licença de Venda para anunciar este pet no Bazar.</span>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {!visitorMode && (
                          <div style={{ padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-glass)' }}>
                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fde68a', display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
                              <Sparkles size={13} /> Personalizar Pet (3D & Skin)
                            </div>
                            <div style={{ marginBottom: 8 }}>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: 4 }}>Cor da Pelagem / Skin:</div>
                              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                                {PET_COAT_PRESETS.map(pr => {
                                  const active = (selected.stats?.appearance?.coatColor ?? null) === pr.color;
                                  return (
                                    <button key={pr.label} onClick={() => updateAppearance({ coatColor: pr.color })} title={pr.label} style={{ padding: pr.color ? 0 : '0.15rem 0.45rem', width: pr.color ? 20 : 'auto', height: 20, borderRadius: 999, background: pr.color || 'rgba(255,255,255,0.08)', border: active ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.25)', color: 'var(--text-primary)', fontSize: '0.68rem', cursor: 'pointer' }}>
                                      {pr.color ? '' : 'Original'}
                                    </button>
                                  );
                                })}
                                <input type="color" value={selected.stats?.appearance?.coatColor || '#ffffff'} onChange={e => updateAppearance({ coatColor: e.target.value })} title="Cor personalizada da pelagem" style={{ width: 22, height: 20, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }} />
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Acessório:</span>
                              <select value={selected.stats?.appearance?.accessory || 'none'} onChange={e => updateAppearance({ accessory: e.target.value as PetAppearance['accessory'] })} style={{ padding: '0.25rem 0.45rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.74rem' }}>
                                {PET_ACCESSORY_OPTIONS.map(opt => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                              </select>
                              {(selected.stats?.appearance?.accessory || 'none') !== 'none' && (
                                <input type="color" value={selected.stats?.appearance?.accessoryColor || (selected.stats?.appearance?.gender === 'female' ? '#ec4899' : '#3b82f6')} onChange={e => updateAppearance({ accessoryColor: e.target.value })} title="Cor do acessório" style={{ width: 24, height: 22, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }} />
                              )}
                            </div>
                          </div>
                        )}

                        <div style={{ borderRadius: 10, background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-glass)', padding: '6px 10px' }}>
                          <button onClick={() => setShowHistory(v => !v)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', padding: '2px 0', fontSize: '0.82rem', fontWeight: 700 }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><BookOpen size={14} /> Histórico ({(selected.history || []).length})</span>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{showHistory ? '▲ Ocultar' : '▼ Abrir'}</span>
                          </button>
                          {showHistory && (
                            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                              {(selected.history || []).slice().reverse().map((h, i) => (
                                <div key={i} style={{ display: 'flex', gap: 6, fontSize: '0.76rem', color: 'var(--text-secondary)', background: h.type === 'achievement' ? 'rgba(251,191,36,0.10)' : 'rgba(255,255,255,0.04)', border: h.type === 'achievement' ? '1px solid rgba(251,191,36,0.35)' : '1px solid var(--border-glass)', borderRadius: 8, padding: '0.4rem 0.6rem' }}>
                                  {h.type === 'achievement' ? <Trophy size={14} color="#fbbf24" style={{ flexShrink: 0, marginTop: 1 }} /> : <Check size={14} color="#86efac" style={{ flexShrink: 0, marginTop: 1 }} />}
                                  <div>
                                    <div style={{ color: h.type === 'achievement' ? '#fbbf24' : 'var(--text-primary)' }}>{h.text}</div>
                                    <div style={{ fontSize: '0.66rem', opacity: 0.7 }}>{new Date(h.at).toLocaleString('pt-BR')}</div>
                                  </div>
                                </div>
                              ))}
                              {(!selected.history || selected.history.length === 0) && <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Sem registros ainda.</div>}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {!visitorMode && uid && (
        <CaretakerClassifiedsModal
          isOpen={showCaretakerModal}
          onClose={() => setShowCaretakerModal(false)}
          studentId={uid}
          studentName={userData?.name || 'Jogador'}
          tenantId={tenantId}
          onContractChanged={(ct, message) => {
            setActiveCaretaker(ct);
            if (message) setMsg(message);
          }}
        />
      )}
    </div>
  );
}
