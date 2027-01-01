import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Heart, Droplet, Smile, Dumbbell, Trophy, BookOpen, Utensils,
  Edit2, Sparkles, Maximize2, Minimize2, Sprout,
  Package, Tag, Skull, HeartHandshake, CloudRain, Sun, Newspaper, Send, HelpCircle,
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
  appendRanchHistory, applyWeatherWearToStructureHp, checkAndSendCropMailboxNotifications,
  computeAwakeHoursBetween, computeCropProgress, computeLiveHayFreshness, consumeSeedFromInventory, convertCompostToFertilizer,
  createDefaultSlots, farmingSkillFromXp, getStructureCatalogMeta, getStructureMaxHp, getStructureRepairCost,
  harvestCropSlotToStock, listStockOnBazar, loadRanchFarmState,
  saveRanchFarmState, withdrawStockToInventory, type CropPlotSlot, type HarvestStockEntry, type PlantVisualType,
  type RanchFarmState, type RanchHistoryCategory, type RanchHistoryEntry, type SeedSourceType,
} from '../lib/ranchCrops';
import {
  computeFeedFillWithSurplus, createEmptyMaterialsDoc, formatWeightGrams,
  getDefaultStructureUpgradeCost, getWaterRefillPctPerBucket,
  inferFoodWeightGrams, loadRanchMaterials, saveRanchMaterials,
  type RanchDroppedMaterialNode, type RanchMaterialsDoc, type RanchStagingItem,
} from '../lib/ranchMaterials';
import {
  BUILD_TOOLS, RANCH_LAND_TIERS, createEmptyLayoutDoc, dissolveLegacyPenToFenceTiles,
  getRanchLandTier, getRankRequirementForLandTier, loadRanchLayout, saveRanchLayout,
  type BuildToolKind, type PlacedRanchStructure, type RanchLayoutDoc,
} from '../lib/ranchBuilder';
import { RANKS, getRankForXp } from '../lib/ranks';
import {
  computePlayerMoodProfile, loadPlayerMoodDoc, markSleepDisruptedStart,
  markSleepResumed, recordMoodEvent,
} from '../lib/playerMood';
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
import { generateSeedDesignUrl } from '../lib/seedDesigner';
import { getSafeUrl } from '../lib/utils';
import {
  fetchOwnerActiveCaretaker, getCaretakerWorkStatus, isCaretakerIntroduced, markCaretakerIntroduced,
  reportCaretakerBiteAccident, resolveWorkingCaretakerNpc, syncPlayerActiveCaretaker,
  type RanchCaretakerNpc,
} from '../lib/ranchCaretakers';
import {
  adoptNeighborStrayPet, payRansomAndRecoverStrayPet, processUnsupervisedGateOffline,
  requestStrayRansomFromHost, returnStrayDirectlyToOwner, syncAndFetchNeighborStrays,
  type NeighborStrayEntry,
} from '../lib/ranchStrays';
import CaretakerClassifiedsModal from './CaretakerClassifiedsModal';
import RanchTutorialOverlay from './RanchTutorialOverlay';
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
  harvestWindowHours: number;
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
  const [waterItems, setWaterItems] = useState<any[]>([]);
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
  const [workOutfit, setWorkOutfit] = useState<boolean>(() => {
    const saved = getRanchSession(userData?.uid)?.workOutfit;
    return typeof saved === 'boolean' ? saved : true;
  });
  const fsStorageKey = `math_mastery_ranch_fullscreen_${visitorMode ? (visitorUser?.uid || 'vis') : (userData?.uid || 'anon')}`;
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    try { return localStorage.getItem(fsStorageKey) === 'true'; } catch { return false; }
  });
  const toggleFullscreen = (force?: boolean) => {
    setIsFullscreen(prev => {
      const next = typeof force === 'boolean' ? force : !prev;
      try { localStorage.setItem(fsStorageKey, next ? 'true' : 'false'); } catch { /* noop */ }
      return next;
    });
  };
  const [materialsDoc, setMaterialsDoc] = useState<RanchMaterialsDoc>(() => createEmptyMaterialsDoc());
  const [layoutDoc, setLayoutDoc] = useState<RanchLayoutDoc>(() => createEmptyLayoutDoc(false));
  const [buildMode, setBuildMode] = useState(false);
  const [buildTool, setBuildTool] = useState<BuildToolKind>('select_move');
  const [movingStructureId, setMovingStructureId] = useState<string | null>(null);
  const [movingStructureLabel, setMovingStructureLabel] = useState<string>('');
  const [rotateGhostNonce, setRotateGhostNonce] = useState(0);
  const isStaffAccount = Boolean(userData && userData.role && userData.role !== 'student' && !userData.studentViewActive);
  const [staffSimulateStudent, setStaffSimulateStudent] = useState(false);
  const staffFreeMode = isStaffAccount && !staffSimulateStudent;
  const [shooTriggerId, setShooTriggerId] = useState(0);
  const [knockTriggerId, setKnockTriggerId] = useState(0);
  const [farmerInsideHouse, setFarmerInsideHouse] = useState(false);
  const [moodBump, setMoodBump] = useState(0);
  const [ranchRefineRules, setRanchRefineRules] = useState<Record<string, Array<{ levelTarget: number; itemId: string; itemTitle?: string; qty: number }>>>({});
  const [backpackQtyByItemId, setBackpackQtyByItemId] = useState<Record<string, { qty: number; rowIds: string[] }>>({});
  const latestCamTargetRef = useRef<{ x: number; y: number; z: number } | null>(null);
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
  const [showLandPanel, setShowLandPanel] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pet'>('all');
  const [fullscreenPanelTab, setFullscreenPanelTab] = useState<'none' | 'pet' | 'equip' | 'strays' | 'history' | 'queue' | 'land'>('none');
  const [contextEntity, setContextEntity] = useState<
    | { kind: 'pet'; petId: string }
    | { kind: 'structure'; structId: string; label: string }
    | { kind: 'farmer' }
    | { kind: 'caretaker' }
    | null
  >(null);
  const lastDamageToastRef = useRef<Record<string, number>>({});
  const structureHpFlushRef = useRef<number>(0);

  useEffect(() => {
    if (contextEntity?.kind !== 'pet') return;
    const exists = pets.some(p => p.id === contextEntity.petId && p.state !== 'dead' && p.state !== 'ran_away');
    if (!exists) setContextEntity(null);
  }, [pets, contextEntity]);
  const [showQueuePanel, setShowQueuePanel] = useState(true);
  const [tenantWeather, setTenantWeather] = useState<TenantWeatherState | null>(null);
  const [petBazarPrice, setPetBazarPrice] = useState('500');
  const [breedPartnerId, setBreedPartnerId] = useState('');
  const [fosterFemaleId, setFosterFemaleId] = useState('');
  const [timeSyncTick, setTimeSyncTick] = useState(0);
  const [activeCaretaker, setActiveCaretaker] = useState<RanchCaretakerNpc | null>(null);
  const [showCaretakerModal, setShowCaretakerModal] = useState(false);
  const [officialWaterPrice, setOfficialWaterPrice] = useState(35);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [straysAtMyRanch, setStraysAtMyRanch] = useState<NeighborStrayEntry[]>([]);
  const [myLostStrays, setMyLostStrays] = useState<NeighborStrayEntry[]>([]);
  const [ransomDrafts, setRansomDrafts] = useState<Record<string, string>>({});
  const [herdTriggerId, setHerdTriggerId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    try {
      (window as any).__MM_ASSISTANT_SECTION__ = 'ranch';
      window.dispatchEvent(new CustomEvent('mm-assistant-context', { detail: { section: 'ranch' } }));
    } catch {}
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || visitorMode) return;
    const onRanchAction = (ev: Event) => {
      const actionId = (ev as CustomEvent)?.detail?.actionId as string | undefined;
      if (!actionId) return;
      if (actionId === 'ranch_build') {
        setBuildMode(true);
        setMsg('🏗️ Modo Construtor ativado pela Assistente IA!');
      } else if (actionId === 'ranch_horta') {
        setShowFarmDrawer(true);
        setCameraFocus('crops');
      } else if (actionId === 'ranch_land') {
        if (isFullscreen) setFullscreenPanelTab('land');
        else setShowLandPanel(true);
      } else if (actionId === 'ranch_caretaker') {
        setShowCaretakerModal(true);
      } else if (actionId === 'ranch_tutorial') {
        toggleFullscreen(false);
        setTutorialStep(0);
        setTutorialOpen(true);
      } else if (actionId === 'ranch_shoo') {
        setShooTriggerId(x => x + 1);
        setMsg('📣 Afastando os bichos das estruturas!');
      } else if (actionId === 'ranch_pet_manage') {
        if (isFullscreen) setFullscreenPanelTab('pet');
        else {
          const el = document.querySelector('[data-tour-id="tour-pet-list"]');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };
    window.addEventListener('mm-assistant-action', onRanchAction);
    return () => window.removeEventListener('mm-assistant-action', onRanchAction);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, visitorMode, isFullscreen]);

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
    if (uid) saveRanchSession(uid, { taskQueue, workOutfit });
  }, [uid, taskQueue, workOutfit]);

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
      // Sincroniza relógio real e cuidador recorrente (+ cuidados offline) ANTES de carregar animais/cochos/horta
      await syncServerTime(true).catch(() => null);
      const realNow = getRealUtcMs();
      let syncedCaretaker: RanchCaretakerNpc | null = null;
      if (!visitorMode) {
        const res = await syncPlayerActiveCaretaker({ studentId: uid, tenantId, nowMs: realNow }).catch(() => null);
        if (res) {
          syncedCaretaker = res.caretaker;
          setActiveCaretaker(res.caretaker);
          if (res.autoRenewMsg) setMsg(res.autoRenewMsg);
          const sessNow = getRanchSession(uid);
          const ctStatus = res.caretaker ? getCaretakerWorkStatus(res.caretaker, realNow) : null;
          const rRoutine = getFarmerRoutineState(false, uid, 0, realNow);
          if (
            res.caretaker &&
            isCaretakerIntroduced(res.caretaker) &&
            ctStatus?.onDuty &&
            rRoutine.isWorkingHours &&
            !rRoutine.isMorningChill &&
            typeof sessNow?.workOutfit !== 'boolean'
          ) {
            setWorkOutfit(false);
            saveRanchSession(uid, { workOutfit: false, autoSwappedCasual: true });
          }
        }
      }
      const [p, m, r, ri, fState, catalogRes, weatherRes, matDoc, layDoc] = await Promise.all([
        fetchPets(uid),
        fetchAnimalModels(tenantId).catch(() => []),
        fetchRanch(uid),
        fetchRanchItems(uid),
        loadRanchFarmState(uid),
        tenantId
          ? supabase.from('store_items').select('*').eq('tenant_id', tenantId)
          : supabase.from('store_items').select('*'),
        loadOrSyncTenantWeather(tenantId).catch(() => null),
        loadRanchMaterials(uid),
        loadRanchLayout(uid),
      ]);
      loadPlayerMoodDoc(uid).then(() => setMoodBump(x => x + 1)).catch(() => {});
      setMaterialsDoc(matDoc);
      setLayoutDoc(layDoc);
      if (matDoc.lastCameraTarget) latestCamTargetRef.current = matDoc.lastCameraTarget;
      setNowTick(realNow);
      setTimeSyncTick(x => x + 1);
      if (weatherRes) setTenantWeather(weatherRes);
      const curSeason = getCurrentSeasonInfo(getBrasiliaAsLocalDate(realNow));
      const curWeatherDesc = weatherRes ? describeWeather(weatherRes, curSeason, realNow) : null;
      if (visitorMode) {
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
      const activeFeedersCount = fixedPets.filter(
        pet => pet.state !== 'dead' && pet.state !== 'ran_away' && !computePetLifeState(pet, realNow).isDependentBaby
      ).length;
      const caretakerBusyOffline = Boolean(syncedCaretaker && !syncedCaretaker.medicalLeave);
      let fixedRanch = r;
      if (r) {
        const wLast = normTs(r.water_updated_at);
        const awakeWaterHrs = activeFeedersCount > 0 && !caretakerBusyOffline ? computeAwakeHoursBetween(wLast, realNow) : 0;
        const wLoss = awakeWaterHrs > 0.05 ? (100 / 28) * Math.max(0.5, Math.min(2.5, activeFeedersCount * 0.65)) * awakeWaterHrs : 0;
        const nextWVal = Math.max(0, Number(r.water_level ?? 100) - wLoss);
        if (wLast !== r.water_updated_at || wLoss > 0.05) {
          fixedRanch = { ...r, water_level: Number(nextWVal.toFixed(2)), water_updated_at: normIso };
          if (!visitorMode) upsertRanch(uid, tenantId, { water_level: fixedRanch.water_level, water_updated_at: normIso }).catch(() => {});
        }
      }
      const fLast = normTs(fState.foodUpdatedAt);
      const awakeFoodHrs = activeFeedersCount > 0 && !caretakerBusyOffline ? computeAwakeHoursBetween(fLast, realNow) : 0;
      const fLoss = awakeFoodHrs > 0.05 ? (100 / 32) * Math.max(0.5, Math.min(2.5, activeFeedersCount * 0.65)) * awakeFoodHrs : 0;
      const nextFVal = Math.max(0, Math.min(100, Number(fState.foodLevel ?? 100) - fLoss));
      const fixedFState: RanchFarmState = {
        ...fState,
        foodLevel: Number(nextFVal.toFixed(2)),
        foodUpdatedAt: fLoss > 0.05 || fLast !== fState.foodUpdatedAt ? normIso : fLast,
        hayUpdatedAt: normTs(fState.hayUpdatedAt),
      };
      setPets(fixedPets); setModels(m); setRanch(fixedRanch); setRanchItems(ri);
      const hortaLvlNow = ri.filter(r => r.kind === 'horta_plot').reduce((mx, x) => Math.max(mx, x.level), 0);
      const hortaSlotsNow = hortaLvlNow >= 3 ? 12 : hortaLvlNow === 2 ? 8 : hortaLvlNow === 1 ? 4 : 0;
      let updatedFarmState: RanchFarmState;
      if (!visitorMode && tenantId && hortaSlotsNow > 0) {
        updatedFarmState = await checkAndSendCropMailboxNotifications({
          studentId: uid,
          tenantId,
          farmState: fixedFState,
          hortaSlotsCount: hortaSlotsNow,
          hasActiveCaretaker: Boolean(syncedCaretaker),
          seasonGrowthMult: curSeason.growthMult,
          weatherGrowthMult: curWeatherDesc?.growthMult ?? 1,
          autoWaters: Boolean(curWeatherDesc?.autoWaters),
          nowMs: realNow,
        });
        if (curWeatherDesc?.autoWaters) {
          const wSlots = updatedFarmState.slots.map(s => (s.state === 'planted' && !s.watered ? { ...s, watered: true } : s));
          updatedFarmState = { ...updatedFarmState, slots: wSlots };
        }
        setFarmState(updatedFarmState);
        if (fixedFState.foodUpdatedAt !== fState.foodUpdatedAt) {
          saveRanchFarmState(uid, tenantId, updatedFarmState).catch(() => {});
        }
      } else {
        // Sem cuidador ativo (ou em modo visitante), plantas apodrecidas permanecem visíveis no canteiro até intervenção humana!
        const cleanedSlots = fixedFState.slots.map(s => {
          if (s.state === 'planted' && curWeatherDesc?.autoWaters && !s.watered) {
            return { ...s, watered: true };
          }
          return s;
        });
        updatedFarmState = {
          ...fixedFState,
          slots: cleanedSlots,
        };
        setFarmState(updatedFarmState);
        if (fixedFState.foodUpdatedAt !== fState.foodUpdatedAt && !visitorMode) {
          saveRanchFarmState(uid, tenantId, updatedFarmState).catch(() => {});
        }
      }

      // Verifica porteira aberta sem supervisão offline (animais comem colheitas maduras / se perdem para vizinhos) + rotaciona perdidos no tenant
      if (!visitorMode) {
        const penLvlNow = ri.filter(x => x.kind === 'pen_fence').reduce((mx, x) => Math.max(mx, x.level), 0);
        if (penLvlNow > 0 && updatedFarmState.gateOpen && !syncedCaretaker) {
          const gateSim = await processUnsupervisedGateOffline({
            studentId: uid,
            studentName: userData?.name || 'Jogador',
            tenantId,
            farmState: updatedFarmState,
            hasPen: true,
            hortaSlotsCount: hortaSlotsNow,
            hasActiveCaretaker: false,
            nowMs: realNow,
          }).catch(() => null);
          if (gateSim) {
            updatedFarmState = gateSim.farmState;
            setFarmState(gateSim.farmState);
            if (gateSim.notices.length > 0) {
              setMsg(gateSim.notices[0]);
              const reloadedPets = await fetchPets(uid).catch(() => fixedPets);
              setPets(reloadedPets);
            }
          }
        }
      }
      // Desgaste natural do tempo (chuva/tempestade/seca) nas estruturas expostas ao relento
      const activeWearIds: Array<{ id: string; level: number }> = [
        { id: 'primary_house', level: Math.max(1, (layDoc.houseTiles || []).length > 0 ? 2 : 1) },
      ];
      const pushKindWear = (id: string, kind: string) => {
        const lv = ri.filter(x => x.kind === kind).reduce((mx, x) => Math.max(mx, x.level || 1), 0);
        if (lv > 0) activeWearIds.push({ id, level: lv });
      };
      pushKindWear('primary_pen', 'pen_fence');
      pushKindWear('primary_food_trough', 'food_trough');
      pushKindWear('primary_water_trough', 'water_trough');
      pushKindWear('primary_hay', 'hay');
      pushKindWear('primary_pump', 'water_pump');
      pushKindWear('primary_bath', 'bath_station');
      pushKindWear('primary_breeding', 'breeding_nest');
      pushKindWear('primary_stock', 'harvest_stock');
      pushKindWear('primary_compost', 'composter');
      pushKindWear('primary_horta', 'horta_plot');
      for (const cf of (layDoc.fenceTiles || [])) {
        activeWearIds.push({ id: `fence_${cf.key}`, level: cf.level || 1 });
      }
      for (const pl of (layDoc.structures || [])) {
        if (pl.id.startsWith('extra_') || pl.id.startsWith('custom_')) {
          activeWearIds.push({ id: pl.id, level: pl.level || 1 });
        }
      }
      const wearRes = applyWeatherWearToStructureHp({
        farmState: updatedFarmState,
        activeIds: activeWearIds,
        weatherCondition: weatherRes?.condition || 'clear',
        nowMs: realNow,
      });
      if (wearRes.changed) {
        updatedFarmState = wearRes.nextFarm;
        setFarmState(updatedFarmState);
        if (!visitorMode && tenantId) {
          saveRanchFarmState(uid, tenantId, updatedFarmState).catch(() => {});
        }
        if (!visitorMode && wearRes.brokenIds.length > 0) {
          setTimeout(() => {
            for (const bid of wearRes.brokenIds) {
              handleBreakStructure(bid, getStructureCatalogMeta(bid).title);
            }
          }, 300);
        }
      }

      const straySync = await syncAndFetchNeighborStrays(tenantId, uid, realNow).catch(() => ({ straysAtMyRanch: [], myLostStrays: [] }));
      setStraysAtMyRanch(straySync.straysAtMyRanch);
      setMyLostStrays(straySync.myLostStrays);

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
          harvestWindowHours: Number(d.harvestWindowHours) > 0 ? Number(d.harvestWindowHours) : 72,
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
      const bQty: Record<string, { qty: number; rowIds: string[] }> = {};
      for (const row of (inv || [])) {
        const d = row.data || {};
        if (row.item_id) {
          const eid = String(row.item_id);
          if (!bQty[eid]) bQty[eid] = { qty: 0, rowIds: [] };
          bQty[eid].qty += Number(d.quantity) || 1;
          bQty[eid].rowIds.push(row.id);
        }
        if (d.gameEffect === 'ranch_seed') {
          const targetId = String(d.seedTargetFoodId || row.item_id || '');
          if (targetId) sCounts[targetId] = (sCounts[targetId] || 0) + (Number(d.quantity) || 1);
        } else if (d.gameEffect === 'bazar_sale_permit') {
          bazarPermit = true;
        }
      }
      setBackpackQtyByItemId(bQty);
      const refRules: Record<string, Array<{ levelTarget: number; itemId: string; itemTitle?: string; qty: number }>> = {};
      for (const sr of allStoreRows) {
        const d = sr.data || {};
        if (d.gameEffect === 'ranch_item' && d.ranchKind && Array.isArray(d.ranchUpgradeRefines)) {
          refRules[d.ranchKind] = d.ranchUpgradeRefines.map((rx: any) => {
            const mRow = allStoreRows.find(x => String(x.id) === String(rx.itemId));
            return { levelTarget: Number(rx.levelTarget), itemId: String(rx.itemId), itemTitle: mRow?.title || rx.itemId, qty: Math.max(1, Number(rx.qty) || 1) };
          });
        }
      }
      setRanchRefineRules(refRules);
      setSeedCounts(sCounts);
      setHasBazarLicense(bazarPermit);
      const storeIds = Array.from(new Set((inv || []).map((i: any) => i.item_id).filter(Boolean)));
      let store: any[] = [];
      if (storeIds.length) {
        const { data: st } = await supabase.from('store_items').select('*').in('id', storeIds);
        store = st || [];
      }
      const isWaterRefillStore = (s: any) => {
        if (!s) return false;
        const d = s.data || {};
        const nm = `${s.title || s.name || ''} ${d.title || ''}`;
        if (d.ranchKind === 'water_pump' || /bomba|bebed/i.test(nm)) return false;
        if (d.ranchKind === 'water_refill') return true;
        return !d.ranchKind && (d.gameEffect === 'ranch_item' || d.gameEffect === 'pet_feed') && /\b(água|agua|balde d'água|galão)\b/i.test(nm);
      };
      const feed = (inv || []).map((i: any) => {
        if (i.data?.gameEffect === 'ranch_seed') return null;
        const s = store.find((x: any) => x.id === i.item_id && (x.data?.gameEffect === 'pet_feed' || x.data?.consumableAnimPreset === 'eat_food') && !isWaterRefillStore(x));
        if (!s) return null;
        return {
          userItemId: i.id,
          itemId: i.item_id,
          title: s.title || s.name || s.data?.title || i.item_id,
          feedHours: Number(s.data?.feedHours) || 1,
          weightGrams: Number(s.data?.weightGrams) || 0,
          imageUrl: s.image_url || s.data?.imageUrl || '',
        };
      }).filter(Boolean);
      setFeedItems(feed);
      const wItems = (inv || []).map((i: any) => {
        const s = store.find((x: any) => x.id === i.item_id && isWaterRefillStore(x));
        if (!s) return null;
        return {
          userItemId: i.id,
          itemId: i.item_id,
          title: s.title || s.name || s.data?.title || 'Balde de Água',
          imageUrl: s.image_url || s.data?.imageUrl || '',
        };
      }).filter(Boolean);
      setWaterItems(wItems);
      const equip = (inv || []).map((i: any) => {
        const s = store.find((x: any) => x.id === i.item_id && x.data?.gameEffect === 'ranch_item' && !isWaterRefillStore(x));
        if (!s) return null;
        return { userItemId: i.id, itemId: i.item_id, title: s.title || s.name || s.data?.title || i.item_id, kind: s.data?.ranchKind || inferRanchKind(s.title || s.name || s.data?.title || ''), level: Math.max(1, Number(s.data?.ranchLevel) || 1), imageUrl: s.image_url || s.data?.imageUrl || '' };
      }).filter(Boolean);
      setRanchEquipItems(equip);
      if (!selectedId && p.length) setSelectedId(p[0].id);
    } finally { setLoading(false); }
  };

  useEffect(() => { if (isOpen) load(); /* eslint-disable-next-line */ }, [isOpen, uid]);

  // Exibe automaticamente o tutorial interativo no primeiro acesso ao Rancho após ativar a licença
  useEffect(() => {
    if (!isOpen || visitorMode || !uid) return;
    const localDone = (() => {
      try { return localStorage.getItem(`ranch_tutorial_done_${uid}`) === 'true'; } catch { return false; }
    })();
    const dbDone = Boolean(userData?.inventoryPreferences?.onboarding?.ranchTutorialDone);
    if (!localDone && !dbDone) {
      setTutorialStep(0);
      setTutorialOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, visitorMode, uid]);

  const dismissTutorialForever = () => {
    setTutorialOpen(false);
    if (!uid) return;
    try { localStorage.setItem(`ranch_tutorial_done_${uid}`, 'true'); } catch { /* noop */ }
    const nextOnboarding = { ...(userData?.inventoryPreferences?.onboarding || {}), ranchTutorialDone: true };
    const nextPrefs = { ...(userData?.inventoryPreferences || {}), onboarding: nextOnboarding };
    if (userData) userData.inventoryPreferences = nextPrefs;
    supabase.from('users').update({ inventory_preferences: nextPrefs }).eq('id', uid).then(() => {}, () => {});
  };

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
  const buildModeRef = useRef(buildMode); buildModeRef.current = buildMode;
  const liveStatsTickCountRef = useRef(0);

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
      if (buildModeRef.current) return;
      const activePetsCount = curPets.filter(x => x.state !== 'ran_away' && x.state !== 'dead').length;
      const curDayNight = getRanchDayNightState(
        curPets.some(x => x.state !== 'ran_away' && x.state !== 'dead' && /galo|rooster/i.test(`${x.species_name || ''} ${x.name || ''}`)),
        realNow
      );
      const sleepSlow = curDayNight.isSleepingHours ? 0.35 : 1.0;
      const curHayPct = curHasHay ? computeLiveHayFreshness(curFarm.hayFreshness ?? 100, curFarm.hayUpdatedAt, activePetsCount, realNow) : 0;
      liveStatsTickCountRef.current += 1;
      const shouldFlushDb = !visitorMode && Boolean(uid) && liveStatsTickCountRef.current % 10 === 0;
      const dbUpdates: Pet[] = [];
      const flushZeroIds = new Set<string>();
      const normIsoNow = new Date(realNow).toISOString();

      if (shouldFlushDb) {
        for (const p of curPets) {
          if (p.state === 'dead' || p.state === 'ran_away') continue;
          const life = computePetLifeState(p, realNow);
          const cur = curExtra[p.id] || {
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
          const nextEnergy = curDayNight.isSleepingHours ? cur.energy : Math.max(5, cur.energy - 0.045 * life.energyDrainMult);
          const nextHyg = Math.max(5, cur.hygiene - 0.03 * sleepSlow);
          const nextBlad = Math.max(5, cur.bladder - 0.055 * sleepSlow);
          const nextHDrop = cur.hungerDrop + 0.012 * sleepSlow;
          const nextTDrop = cur.thirstDrop + 0.015 * sleepSlow;
          const nextIDrop = cur.interDrop + 0.010 * sleepSlow;
          const c = computePet(p, realNow);
          dbUpdates.push({
            ...p,
            hunger: Math.max(0, Math.min(100, c.hunger - nextHDrop)),
            thirst: Math.max(0, Math.min(100, c.thirst - nextTDrop)),
            interaction: Math.max(0, Math.min(100, c.interaction - nextIDrop)),
            hunger_updated_at: normIsoNow,
            thirst_updated_at: normIsoNow,
            interaction_updated_at: normIsoNow,
            stats: {
              ...(p.stats || {}),
              energy: Math.round(nextEnergy),
              hygiene: Math.round(nextHyg),
              bladder: Math.round(nextBlad),
              stress: Math.round(nextStress),
            },
          });
          flushZeroIds.add(p.id);
        }
      }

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
            hungerDrop: flushZeroIds.has(p.id) ? 0 : cur.hungerDrop + 0.012 * sleepSlow,
            thirstDrop: flushZeroIds.has(p.id) ? 0 : cur.thirstDrop + 0.015 * sleepSlow,
            interDrop: flushZeroIds.has(p.id) ? 0 : cur.interDrop + 0.010 * sleepSlow,
            stress: nextStress,
          };
        }
        return next;
      });
      if (dbUpdates.length > 0) {
        setPets(prev => prev.map(p => dbUpdates.find(u => u.id === p.id) || p));
        dbUpdates.forEach(u => { savePet(u).catch(() => {}); });
      }

      // Morte natural por idade avançada (somente após cumprir toda a expectativa de vida no Rancho)
      if (!visitorMode) {
        for (const p of curPets) {
          if (p.state === 'dead' || p.state === 'ran_away') continue;
          const life = computePetLifeState(p, realNow);
          if (life.shouldDieOfOldAge) {
            const agedOut = withHistory(
              { ...p, state: 'dead', equipped: false },
              'achievement',
              `Faleceu pacificamente de velhice aos ${Math.floor(life.ageDays)} dias de vida no Rancho.`
            );
            setPets(prev => prev.map(x => x.id === p.id ? agedOut : x));
            savePet(agedOut).catch(() => {});
            setFarmState(prev => {
              const nf = appendRanchHistory(prev, {
                category: 'pet',
                severity: 'critical',
                petId: p.id,
                petName: p.name || p.species_name,
                text: `🕯️ ${p.name || p.species_name} faleceu pacificamente de velhice aos ${Math.floor(life.ageDays)} dias no Rancho.`,
              });
              if (uid) saveRanchFarmState(uid, tenantId, nf).catch(() => {});
              return nf;
            });
            setMsg(`🕯️ ${p.name || p.species_name} partiu em paz de velhice aos ${Math.floor(life.ageDays)} dias.`);
          }
        }
      }

      // Negligência prolongada (nunca remove animais dormindo à noite; solidão isolada apenas avisa e só há fuga com fome/sede críticas ou múltiplas barras zeradas juntas!)
      if (!visitorMode && !curDayNight.isSleepingHours) {
        for (const p of curPets) {
          if (p.state === 'dead' || p.state === 'ran_away') continue;
          const c = computePet(p, realNow);
          const ex = curExtra[p.id];
          const curH = Math.max(0, c.hunger - (ex?.hungerDrop || 0));
          const curT = Math.max(0, c.thirst - (ex?.thirstDrop || 0));
          const curI = Math.max(0, c.interaction - (ex?.interDrop || 0));
          const curE = ex?.energy ?? (p.stats as any)?.energy ?? 92;
          const curHyg = ex?.hygiene ?? (p.stats as any)?.hygiene ?? 95;
          const curStress = ex?.stress ?? (p.stats as any)?.stress ?? 0;
          const seriousStress = curStress >= 75 && curE < 45;
          const criticalHungerOrThirst = curH <= 12 || curT <= 12;
          const neglectedCount =
            (curH <= 12 ? 1 : 0) +
            (curT <= 12 ? 1 : 0) +
            (curI <= 8 ? 1 : 0) +
            (curHyg <= 15 ? 1 : 0) +
            (seriousStress ? 1 : 0);

          if (criticalHungerOrThirst || neglectedCount >= 2) {
            const weight = criticalHungerOrThirst ? Math.max(2, neglectedCount) : neglectedCount;
            neglectAccRef.current[p.id] = (neglectAccRef.current[p.id] || 0) + weight;
            if (neglectAccRef.current[p.id] >= 80) {
              neglectAccRef.current[p.id] = 0;
              let nextP = addPetRelationshipPoints(p, -1);
              const canFleeNow =
                nextP.relationship <= -1 ||
                (c.suggested === 'flee' && (criticalHungerOrThirst || neglectedCount >= 3));
              if (canFleeNow) {
                nextP = withHistory({ ...nextP, state: 'ran_away', equipped: false }, 'achievement', 'Fugiu do rancho por falta crítica de cuidados/comida/água e relacionamento muito baixo.');
                setFarmState(prev => {
                  const nf = appendRanchHistory(prev, {
                    category: 'pet',
                    severity: 'critical',
                    petId: p.id,
                    petName: p.name || p.species_name,
                    text: `🏃 ${p.name || p.species_name} fugiu do rancho por falta crítica de cuidados e relacionamento muito baixo.`,
                  });
                  if (uid) saveRanchFarmState(uid, tenantId, nf).catch(() => {});
                  return nf;
                });
                setMsg(`🏃 ${p.name || p.species_name} fugiu do rancho por falta crítica de cuidados!`);
              } else {
                nextP = withHistory(nextP, 'record', seriousStress ? 'Perdeu relacionamento devido ao estresse (energia baixa e palha velha/desconforto).' : 'Perdeu pontos de relacionamento por múltiplas necessidades negligenciadas.');
                setMsg(`⚠️ ${p.name || p.species_name} perdeu relacionamento por falta de cuidados — cuide dele(a) antes que fuja!`);
              }
              setPets(prev => prev.map(x => x.id === p.id ? nextP : x));
              savePet(nextP).catch(() => {});
            }
          } else {
            neglectAccRef.current[p.id] = Math.max(0, (neglectAccRef.current[p.id] || 0) - 1);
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

  const needTrendMapRef = useRef<Record<string, {
    lastVal: number;
    dir: 'up' | 'down' | 'none';
    chevrons: 1 | 2 | 3;
    untilMs: number;
    lastChangeMs: number;
    forcedUpUntilMs?: number;
  }>>({});

  const pulseNeedUp = (petId: string, barKey: string, chevrons: 1 | 2 | 3, holdMs = 3400) => {
    const k = `${petId}:${barKey}`;
    const nowMs = Date.now();
    const prev = needTrendMapRef.current[k];
    const keepForced = Boolean(prev?.forcedUpUntilMs && prev.forcedUpUntilMs > nowMs);
    needTrendMapRef.current[k] = {
      lastVal: prev?.lastVal ?? 100,
      dir: 'up',
      chevrons: keepForced && prev ? (Math.max(prev.chevrons, chevrons) as 1 | 2 | 3) : chevrons,
      untilMs: Math.max(prev?.untilMs ?? 0, nowMs + holdMs),
      lastChangeMs: nowMs,
      forcedUpUntilMs: Math.max(prev?.forcedUpUntilMs ?? 0, nowMs + holdMs),
    };
  };

  useEffect(() => {
    const nowMs = Date.now();
    for (const p of pets) {
      if (p.state === 'dead' || p.state === 'ran_away') continue;
      const scRow = computed.get(p.id);
      if (!scRow) continue;
      const pairs: Array<[string, number]> = [
        ['hunger', scRow.hunger],
        ['thirst', scRow.thirst],
        ['interaction', scRow.interaction],
        ['energy', scRow.energy],
        ['hygiene', scRow.hygiene],
        ['bladder', scRow.bladder],
        ['training', Number(p.training || 0)],
      ];
      for (const [bKey, val] of pairs) {
        const k = `${p.id}:${bKey}`;
        const prev = needTrendMapRef.current[k];
        if (!prev) {
          needTrendMapRef.current[k] = { lastVal: val, dir: 'none', chevrons: 1, untilMs: 0, lastChangeMs: nowMs };
          continue;
        }
        const forcedActive = Boolean(prev.forcedUpUntilMs && nowMs <= prev.forcedUpUntilMs);
        const delta = val - prev.lastVal;
        if (Math.abs(delta) >= 0.002) {
          if (delta < 0 && forcedActive) {
            needTrendMapRef.current[k] = { ...prev, lastVal: val };
            continue;
          }
          if (delta < 0 && val <= 0.05) {
            needTrendMapRef.current[k] = { ...prev, lastVal: val, dir: 'none', chevrons: 1, lastChangeMs: nowMs };
            continue;
          }
          const dtSec = Math.max(0.25, (nowMs - prev.lastChangeMs) / 1000);
          const ratePerSec = Math.abs(delta) / dtSec;
          const absD = Math.abs(delta);
          const chevrons: 1 | 2 | 3 =
            (absD >= 12 || ratePerSec >= 10)
              ? 3
              : (absD >= 1.5 || ratePerSec >= 1.2)
                ? 2
                : 1;
          needTrendMapRef.current[k] = {
            ...prev,
            lastVal: val,
            dir: delta > 0 ? 'up' : 'down',
            chevrons,
            untilMs: nowMs + 4200,
            lastChangeMs: nowMs,
          };
        } else if (prev.dir === 'down' && val <= 0.05) {
          needTrendMapRef.current[k] = { ...prev, lastVal: val, dir: 'none', chevrons: 1 };
        } else if (prev.dir !== 'none' && !forcedActive && nowMs > prev.untilMs) {
          needTrendMapRef.current[k] = { ...prev, dir: 'none', chevrons: 1 };
        }
      }
    }
  }, [computed, pets, nowTick]);

  const getNeedTrend = (barKey?: string, currentVal?: number): { dir: 'up' | 'down' | 'none'; chevrons: 1 | 2 | 3 } => {
    if (!selected || !barKey) return { dir: 'none', chevrons: 1 };
    const entry = needTrendMapRef.current[`${selected.id}:${barKey}`];
    if (!entry) return { dir: 'none', chevrons: 1 };
    const nowMs = Date.now();
    if (entry.forcedUpUntilMs && nowMs <= entry.forcedUpUntilMs) {
      return { dir: 'up', chevrons: entry.chevrons };
    }
    if (nowMs > entry.untilMs) return { dir: 'none', chevrons: 1 };
    if (entry.dir === 'down' && currentVal !== undefined && currentVal <= 0.05) {
      return { dir: 'none', chevrons: 1 };
    }
    return { dir: entry.dir, chevrons: entry.chevrons };
  };

  const waterLevel = (() => {
    if (!ranch) return 100;
    const lvl = Number(ranch.water_level ?? 100);
    const cap = 100 + ranchItems.filter(r => r.kind === 'water_trough').reduce((s, r) => s + (r.level - 1) * 20, 0);
    return Math.max(0, Math.min(cap, lvl));
  })();

  const foodLevel = Math.max(0, Math.min(100, Number(farmState.foodLevel ?? 100)));

  const hasHayInstalled = useMemo(() => ranchItems.some(r => r.kind === 'hay' && (r.level || 1) > 0), [ranchItems]);
  const hayFreshness = useMemo(
    () => hasHayInstalled
      ? computeLiveHayFreshness(
          farmState.hayFreshness ?? 100,
          farmState.hayUpdatedAt,
          pets.filter(p => p.state !== 'dead' && p.state !== 'ran_away').length,
          nowTick
        )
      : 0,
    [hasHayInstalled, farmState.hayFreshness, farmState.hayUpdatedAt, pets, nowTick]
  );

  const lastHayWearAtRef = useRef<number>(0);
  const handleHayTidied = () => {
    if (visitorMode || !uid) return;
    const realNow = getRealUtcMs();
    // O desgaste natural da palha acontece ao longo dos dias (computeLiveHayFreshness).
    // Arrumar com o forcado apenas espalha a palha, aplicando no máximo 0.1% de desgaste físico a cada 20 minutos reais.
    if (realNow - lastHayWearAtRef.current < 20 * 60000) return;
    lastHayWearAtRef.current = realNow;
    const nextFresh = Math.max(0, Number((hayFreshness - 0.1).toFixed(1)));
    const nextState: RanchFarmState = { ...farmState, hayFreshness: nextFresh, hayUpdatedAt: new Date(realNow).toISOString() };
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
    const nextState: RanchFarmState = appendRanchHistory(
      {
        ...farmState,
        hayFreshness: 100,
        hayUpdatedAt: new Date(getRealUtcMs()).toISOString(),
      },
      {
        category: 'structure',
        severity: 'info',
        text: `🌾 Palha substituída por fardo novo e macio (100%${hayInv ? ` · ${hayInv.title}` : ' · -40 moedas'}).`,
      }
    );
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    setMsg(`🌾 Palha trocada por fardo novo e macio (100%)${hayInv ? ` usando 1x ${hayInv.title}` : ' (-40 moedas)'}!`);
    load();
  };

  const handleCaretakerAction = (action: {
    kind: 'feed_pet' | 'water_pet' | 'interact_pet' | 'bath_pet' | 'bottle_orphan' | 'refill_food' | 'refill_water' | 'clean_poop' | 'tidy_hay' | 'water_crop' | 'harvest_crop' | 'clear_spoiled';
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
    if (action.kind === 'refill_water') {
      const workerName = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
      if (hasWaterPump) {
        const nextW = 100;
        setRanch({ water_level: nextW, water_updated_at: nowIso });
        upsertRanch(uid, tenantId, { water_level: nextW, water_updated_at: nowIso }).catch(() => {});
        setMsg(`🚰 ${workerName} encheu baldes na Bomba d'Água do rancho e completou o bebedouro!`);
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
    if (action.kind === 'harvest_crop' && action.slotIndex !== undefined) {
      const workerName = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
      const slot = farmState.slots[action.slotIndex];
      if (!slot || slot.state !== 'planted') return;
      const realNow = getRealUtcMs();
      const effSlot = weatherDesc?.autoWaters ? { ...slot, watered: true } : slot;
      const prog = computeCropProgress(effSlot, farmingSkill.level, realNow, seasonInfo.growthMult, weatherDesc?.growthMult ?? 1);
      if (!prog.canHarvest) return;
      (async () => {
        const harv = await harvestCropSlotToStock({
          state: farmState,
          slot: effSlot,
          farmingLevel: farmingSkill.level,
          progress: prog,
        });
        if (harv.error || harv.quantity <= 0) return;
        let nextStock = farmState.harvestStock || [];
        if (hasStock) {
          nextStock = harv.nextStock;
        } else {
          const entry = harv.nextStock.find(e => e.itemId === slot.itemId || e.itemTitle === harv.itemTitle) || harv.nextStock[harv.nextStock.length - 1];
          if (entry) await withdrawStockToInventory({ studentId: uid, tenantId, entry, qty: harv.quantity });
        }
        const isTree = slot.plantVisualType === 'tree';
        const postSlot: CropPlotSlot = isTree
          ? {
              ...slot,
              state: 'planted',
              treeEstablished: true,
              plantedAt: new Date(realNow).toISOString(),
              watered: Boolean(weatherDesc?.autoWaters),
              wateredAt: undefined,
              fertilized: false,
              soilQuality: Number(Math.max(0.75, Math.min(0.85, (slot.soilQuality || 1) - 0.3)).toFixed(2)),
            }
          : {
              index: slot.index,
              state: 'raw',
              soilQuality: 0.9,
              watered: false,
              fertilized: false,
            };
        const nextSlots = farmState.slots.map(s => s.index === slot.index ? postSlot : s);
        const ns: RanchFarmState = {
          ...farmState,
          slots: nextSlots,
          harvestStock: nextStock,
          farmingXp: (farmState.farmingXp || 0) + 18,
        };
        setFarmState(ns);
        await saveRanchFarmState(uid, tenantId, ns).catch(() => {});
        setMsg(`🧺 ${workerName} colheu ${harv.quantity}x ${harv.itemTitle} no Lote #${slot.index + 1} e guardou no ${hasStock ? 'Armazém (Estoque)' : 'sua Mochila'}!`);
      })();
      return;
    }
    if (action.kind === 'clear_spoiled' && action.slotIndex !== undefined) {
      const workerName = resolveWorkingCaretakerNpc(activeCaretaker)?.name || 'Cuidador(a)';
      const slot = farmState.slots[action.slotIndex];
      if (!slot || slot.state !== 'planted') return;
      const nextSlots = farmState.slots.map(s =>
        s.index === slot.index
          ? { index: s.index, state: 'tilled' as const, soilQuality: Number(Math.max(0.75, slot.soilQuality || 1).toFixed(2)), watered: false, fertilized: false }
          : s
      );
      const ns: RanchFarmState = {
        ...farmState,
        slots: nextSlots,
        spoiledCount: (farmState.spoiledCount || 0) + (hasCompost ? 1 : 0),
      };
      setFarmState(ns);
      saveRanchFarmState(uid, tenantId, ns).catch(() => {});
      setMsg(`🧹 ${workerName} limpou os restos apodrecidos do Lote #${slot.index + 1}${hasCompost ? ' e levou para a Composteira!' : '!'}`);
      return;
    }
    if (!action.petId) return;
    const pet = pets.find(p => p.id === action.petId);
    if (!pet) return;

    if (action.kind === 'bath_pet') {
      pulseNeedUp(pet.id, 'hygiene', 3, 4200);
      setLiveExtra(prev => {
        const cur = prev[pet.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0, stress: 0 };
        return { ...prev, [pet.id]: { ...cur, hygiene: Math.min(100, cur.hygiene + 42 * mult), stress: Math.max(0, (cur.stress || 0) - 12 * mult) } };
      });
      return;
    }
    if (action.kind === 'bottle_orphan') {
      pulseNeedUp(pet.id, 'hunger', 3, 4200);
      pulseNeedUp(pet.id, 'thirst', 3, 4200);
      pulseNeedUp(pet.id, 'interaction', 2, 4200);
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
      pulseNeedUp(pet.id, 'hunger', 3, 4200);
      const updated = { ...pet, hunger: Math.min(100, (computed.get(pet.id)?.hunger ?? pet.hunger) + 38 * mult), hunger_updated_at: nowIso };
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
    } else if (action.kind === 'water_pet') {
      pulseNeedUp(pet.id, 'thirst', 3, 4200);
      const updated = { ...pet, thirst: Math.min(100, (computed.get(pet.id)?.thirst ?? pet.thirst) + 38 * mult), thirst_updated_at: nowIso };
      setPets(prev => prev.map(p => p.id === pet.id ? updated : p));
      savePet(updated).catch(() => {});
    } else if (action.kind === 'interact_pet') {
      pulseNeedUp(pet.id, 'interaction', 3, 4200);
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
      pulseNeedUp(petId, 'thirst', 3, 3500);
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
    pulseNeedUp(petId, 'hunger', 3, 3500);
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
    pulseNeedUp(petId, 'energy', 2, 3000);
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
    pulseNeedUp(babyId, 'hunger', 3, 2400);
    pulseNeedUp(babyId, 'thirst', 3, 2400);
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
    const sleepChev: 1 | 2 | 3 = delta >= 8 ? 3 : delta >= 4.5 ? 2 : 1;
    pulseNeedUp(petId, 'energy', sleepChev, 2200);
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
    pulseNeedUp(petId, 'interaction', delta >= 3 ? 2 : 1, 2400);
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
    pulseNeedUp(petId, 'bladder', 3, 3000);
    let nextHyg = 90;
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      nextHyg = Math.max(5, cur.hygiene - 5);
      return { ...prev, [petId]: { ...cur, bladder: 100, hygiene: nextHyg } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const updated = persistExtraToStats(target, { bladder: 100, hygiene: nextHyg });
        setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
        savePet(updated).catch(() => {});
      }
    }
  };

  const handleAutonomousClean = () => {
    setLiveExtra(prev => {
      const next = { ...prev };
      for (const k of Object.keys(next)) {
        pulseNeedUp(k, 'hygiene', 2, 3000);
        next[k] = { ...next[k], hygiene: Math.min(100, next[k].hygiene + 8) };
      }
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
    const chev: 1 | 2 | 3 = delta >= 10 ? 3 : delta >= 2 ? 2 : 1;
    pulseNeedUp(petId, stat, chev, 2400);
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
    if (cmd.kind === 'deliver_staging') {
      if (visitorMode || !uid) return;
      const nowIso = new Date(getRealUtcMs()).toISOString();
      const nextQueue = (materialsDoc.stagingQueue || []).filter(s => s.id !== cmd.stagingId);
      const nextMatDoc = { ...materialsDoc, stagingQueue: nextQueue };
      setMaterialsDoc(nextMatDoc);
      saveRanchMaterials(uid, tenantId, nextMatDoc).catch(() => {});

      if (cmd.stagingKind === 'water_bucket') {
        const wLv = equipLevel('water_trough') || 1;
        const cap = 100 + Math.max(0, wLv - 1) * 20;
        const gain = getWaterRefillPctPerBucket(wLv);
        const nextWL = Math.min(cap, Math.round(waterLevel + gain));
        setRanch({ water_level: nextWL, water_updated_at: nowIso });
        await upsertRanch(uid, tenantId, { water_level: nextWL, water_updated_at: nowIso }).catch(() => {});
        setMsg(`💧 Balde da borda entregue no Bebedouro Nv.${wLv} (+${gain}% → ${nextWL}%)!`);
      } else if (cmd.stagingKind === 'hay_bale') {
        const ns: RanchFarmState = appendRanchHistory(
          { ...farmState, hayFreshness: 100, hayUpdatedAt: nowIso },
          { category: 'structure', severity: 'info', text: `🌾 Fardo de palha (${cmd.title}) levado da borda e espalhado (100%).` }
        );
        setFarmState(ns);
        await saveRanchFarmState(uid, tenantId, ns);
        setMsg('🌾 Fardo da borda espalhado na cama do curral (100%)!');
      } else if (cmd.stagingKind === 'ration_bag' || cmd.stagingKind === 'fruit_crate') {
        if (cmd.destMode === 'stock' && hasStock) {
          const qty = Math.max(1, cmd.quantity || 1);
          const itemKey = String(cmd.itemId || cmd.title || cmd.stagingId);
          const nextStock = [...(farmState.harvestStock || [])];
          const existingIdx = nextStock.findIndex(e => String(e.itemId) === itemKey && !e.surplusGrams);
          if (existingIdx >= 0) {
            nextStock[existingIdx] = { ...nextStock[existingIdx], quantity: nextStock[existingIdx].quantity + qty };
          } else {
            nextStock.push({
              key: `crate_${itemKey}_${Date.now()}`,
              itemId: itemKey,
              itemTitle: cmd.title,
              imageUrl: cmd.imageUrl,
              feedHours: Math.max(1, Math.round(((cmd.weightGrams || 100) / 500) || 1)),
              weightGrams: cmd.weightGrams || 100,
              quantity: qty,
              avgHealth: 100,
              harvestedAt: nowIso,
            });
          }
          const ns: RanchFarmState = { ...farmState, harvestStock: nextStock };
          setFarmState(ns);
          await saveRanchFarmState(uid, tenantId, ns);
          setMsg(`📦 ${qty}x ${cmd.title} levado da borda e guardado no Armazém!`);
        } else {
          const fLv = equipLevel('food_trough') || 1;
          const qty = Math.max(1, cmd.quantity || 1);
          const totalGrams = cmd.stagingKind === 'fruit_crate'
            ? (cmd.weightGrams || 100) * qty
            : (cmd.weightGrams || 500);
          const fill = computeFeedFillWithSurplus({ currentFoodPct: foodLevel, foodTroughLevel: fLv, portionGrams: totalGrams });
          let nextStock = [...(farmState.harvestStock || [])];
          if (fill.surplusGrams > 0 && hasStock) {
            const surplusKg = formatWeightGrams(fill.surplusGrams);
            nextStock.push({
              key: `surplus_${Date.now()}`,
              itemId: cmd.stagingId,
              itemTitle: `Sobra: ${cmd.title} (${surplusKg})`,
              feedHours: Math.max(1, Math.round(fill.surplusGrams / 500)),
              weightGrams: fill.surplusGrams,
              surplusGrams: fill.surplusGrams,
              quantity: 1,
              avgHealth: 100,
              harvestedAt: nowIso,
            });
          }
          const ns: RanchFarmState = { ...farmState, harvestStock: nextStock, foodLevel: fill.nextFoodPct, foodUpdatedAt: nowIso };
          setFarmState(ns);
          await saveRanchFarmState(uid, tenantId, ns);
          setMsg(
            `🍽️ Cocho Nv.${fLv} abastecido com ${formatWeightGrams(fill.usedGrams)} de ${cmd.title} (${Math.round(fill.nextFoodPct)}%)` +
            (fill.surplusGrams > 0 ? ` · 📦 Sobra de ${formatWeightGrams(fill.surplusGrams)} guardada no Armazém!` : '!')
          );
        }
      }
      load();
      return;
    }
    if (cmd.kind === 'refill_water') {
      if (visitorMode || !uid) return;
      const nowIso = new Date(getRealUtcMs()).toISOString();
      const wLv = equipLevel('water_trough') || 1;
      const cap = 100 + Math.max(0, wLv - 1) * 20;
      const nextWL = cmd.via === 'pump'
        ? cap
        : Math.min(cap, Math.round(waterLevel + getWaterRefillPctPerBucket(wLv)));
      setRanch({ water_level: nextWL, water_updated_at: nowIso });
      await upsertRanch(uid, tenantId, { water_level: nextWL, water_updated_at: nowIso }).catch(() => {});
      if (cmd.via === 'item' && cmd.userItemId) {
        await consumeOne(cmd.userItemId);
        const bIdx = (materialsDoc.stagingQueue || []).findIndex(s => s.kind === 'water_bucket');
        if (bIdx >= 0) {
          const nq = [...materialsDoc.stagingQueue];
          nq.splice(bIdx, 1);
          const nm = { ...materialsDoc, stagingQueue: nq };
          setMaterialsDoc(nm);
          saveRanchMaterials(uid, tenantId, nm).catch(() => {});
        }
        load();
      }
      setMsg(
        cmd.via === 'pump'
          ? `🚰 Bebedouro Nv.${wLv} reabastecido com água da Bomba d'Água (${nextWL}%)!`
          : `💧 Bebedouro Nv.${wLv} recebeu +${getWaterRefillPctPerBucket(wLv)}% de ${cmd.waterTitle || 'água'} (agora ${nextWL}%)!`
      );
      return;
    }
    const target = pets.find(p => p.id === cmd.petId);
    if (!target) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();

    if (visitorMode) {
      if (cmd.kind === 'feed') {
        pulseNeedUp(target.id, 'hunger', 3, 4000);
        const fed = feedPet(target, cmd.feedHours || 2, getRealUtcMs(), false);
        setPets(prev => prev.map(p => (p.id === target.id ? fed : p)));
        await savePet(fed).catch(() => {});
        const nextFood = Math.max(0, foodLevel - 2);
        const nextFarm = { ...farmState, foodLevel: nextFood, foodUpdatedAt: nowIso };
        setFarmState(nextFarm);
        await saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
        broadcastVisitorAction({ actionKind: 'feed', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`🍖 Você alimentou ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'water') {
        pulseNeedUp(target.id, 'thirst', 3, 4000);
        const p = addPetRelationshipPoints({ ...target, thirst: 100, thirst_updated_at: nowIso }, 1);
        setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
        await savePet(p).catch(() => {});
        await upsertRanch(uid, tenantId, { water_level: Math.max(0, waterLevel - 8), water_updated_at: nowIso }).catch(() => {});
        broadcastVisitorAction({ actionKind: 'water', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`💧 Você deu água para ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'interact') {
        pulseNeedUp(target.id, 'interaction', 3, 4000);
        const p = addPetRelationshipPoints({ ...target, interaction: 100, interaction_updated_at: nowIso }, 1);
        setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
        await savePet(p).catch(() => {});
        broadcastVisitorAction({ actionKind: 'interact', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`💚 Você conversou e fez carinho em ${target.name || target.species_name}!`);
      } else if (cmd.kind === 'bath') {
        pulseNeedUp(target.id, 'hygiene', 3, 4000);
        setLiveExtra(prev => {
          const cur = prev[target.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
          return { ...prev, [target.id]: { ...cur, hygiene: 100 } };
        });
        const p = persistExtraToStats(addPetRelationshipPoints(target, 1), { hygiene: 100 });
        setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
        await savePet(p).catch(() => {});
        broadcastVisitorAction({ actionKind: 'bath', petId: target.id, petName: target.name || target.species_name || 'Pet' });
        setMsg(`🛁 Você deu banho em ${target.name || target.species_name}!`);
      }
      return;
    }

    if (cmd.kind === 'refuse') {
      if (cmd.dropsRel) {
        let penalized = addPetRelationshipPoints(target, -2);
        if (penalized.relationship <= -1) {
          penalized = withHistory({ ...penalized, state: 'ran_away', equipped: false }, 'achievement', 'Fugiu do rancho após muita insistência e relacionamento negativo!');
          const nf = appendRanchHistory(farmState, {
            category: 'pet',
            severity: 'critical',
            petId: target.id,
            petName: target.name || target.species_name,
            text: `🏃 ${target.name || target.species_name} fugiu do rancho após muita insistência e relacionamento negativo!`,
          });
          setFarmState(nf);
          await saveRanchFarmState(uid, tenantId, nf).catch(() => {});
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
      pulseNeedUp(target.id, 'hunger', 3, 4000);
      const fed = feedPet(target, cmd.feedHours, getRealUtcMs(), cmd.isFavorite);
      setPets(prev => prev.map(p => (p.id === target.id ? fed : p)));
      await savePet(fed).catch(() => {});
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
      pulseNeedUp(target.id, 'hunger', 3, 4000);
      pulseNeedUp(target.id, 'thirst', 3, 4000);
      pulseNeedUp(target.id, 'interaction', 3, 4000);
      const p = addPetRelationshipPoints({
        ...target,
        hunger: 100,
        thirst: 100,
        interaction: 100,
        hunger_updated_at: nowIso,
        thirst_updated_at: nowIso,
        interaction_updated_at: nowIso,
      }, 1);
      setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
      await savePet(p).catch(() => {});
      setMsg(`🍼 ${target.name || 'Filhote'} foi alimentado e cuidado com carinho!`);
      load();
    } else if (cmd.kind === 'water') {
      pulseNeedUp(target.id, 'thirst', 3, 4000);
      const p = addPetRelationshipPoints({ ...target, thirst: 100, thirst_updated_at: nowIso }, 1);
      setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
      await savePet(p).catch(() => {});
      await upsertRanch(uid, tenantId, { water_level: Math.max(0, waterLevel - 10), water_updated_at: nowIso }).catch(() => {});
      setMsg(`💧 ${target.name || 'Pet'} bebeu água no bebedouro!`);
      load();
    } else if (cmd.kind === 'interact') {
      pulseNeedUp(target.id, 'interaction', 3, 4000);
      const p = addPetRelationshipPoints({ ...target, interaction: 100, interaction_updated_at: nowIso }, 1);
      setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
      await savePet(p).catch(() => {});
      setMsg(`😊 ${target.name || 'Pet'} adorou a conversa e o carinho!`);
      load();
    } else if (cmd.kind === 'bath') {
      pulseNeedUp(target.id, 'hygiene', 3, 4000);
      setLiveExtra(prev => {
        const cur = prev[target.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [target.id]: { ...cur, hygiene: 100 } };
      });
      const p = persistExtraToStats(addPetRelationshipPoints(target, 1), { hygiene: 100 });
      setPets(prev => prev.map(x => (x.id === target.id ? p : x)));
      await savePet(p).catch(() => {});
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
    if (farmerRoutine.isWorkingHours && !careCommand) {
      setMsg(immediateMsg);
      setCareCommand(cmd);
      return;
    }
    setShowQueuePanel(true);
    setTaskQueue(prev => {
      const exists = prev.some(q => {
        if (q.kind !== cmd.kind) return false;
        if (cmd.kind === 'farm' && q.kind === 'farm') {
          return q.slotIndex === cmd.slotIndex && q.farmAction === cmd.farmAction;
        }
        if (cmd.kind === 'refill_water' && q.kind === 'refill_water') {
          return true;
        }
        return 'petId' in q && 'petId' in cmd && q.petId === cmd.petId;
      });
      if (exists) {
        setMsg(`📋 Essa ação já está na fila (${prev.length} na fila).`);
        return prev;
      }
      const next = [...prev, cmd];
      if (farmerRoutine.isWorkingHours) {
        setMsg(`📋 Fazendeiro ocupado no momento — ação #${next.length} adicionada na fila na ordem solicitada!`);
      } else {
        const reasonTxt = farmerRoutine.offDutyReason === 'lunch'
          ? `🍽️ Horário de almoço (retorna às ${formatMinutesHHMM(farmerRoutine.lunchEndMinute)})`
          : farmerRoutine.offDutyReason === 'morning_chill'
            ? `☕ Café/descanso matinal (expediente às ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`
            : `😴 Fazendeiro dormindo (expediente às ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`;
        setMsg(`${reasonTxt}. Ação #${next.length} adicionada na fila!`);
      }
      return next;
    });
  };

  const doFeed = (feed: any, fromStock = false) => {
    if (!selected) return;
    const curHunger = computed.get(selected.id)?.hunger ?? selected.hunger;
    if (farmerRoutine.isWorkingHours && !careCommand && handleRefuseIfFull('feed', curHunger, 'Estou sem fome agora! 🍽️')) return;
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
    if (!selected) return;
    if (!hasWater) {
      setMsg('⚠️ Instale primeiro um Bebedouro no Rancho (Loja > Rancho).');
      return;
    }
    if (waterLevel <= 2) {
      setMsg('⚠️ O bebedouro está vazio! Reabasteça com uma Bomba d\'água.');
      return;
    }
    const curThirst = computed.get(selected.id)?.thirst ?? selected.thirst;
    if (farmerRoutine.isWorkingHours && !careCommand && handleRefuseIfFull('water', curThirst, 'Já estou sem sede! 💧')) return;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'water', petId: selected.id },
      `💧 Guiando ${selected.name || selected.species_name} até o bebedouro...`
    );
  };

  const doInteract = () => {
    if (!selected) return;
    insistCountRef.current[`${selected.id}_interact`] = 0;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'interact', petId: selected.id },
      `💬 Indo conversar e brincar com ${selected.name || selected.species_name}...`
    );
  };

  const doBath = () => {
    if (!selected) return;
    if (!hasBath) {
      setMsg('⚠️ Instale uma Estação de Banho (Loja > Rancho) para dar banho nos pets.');
      return;
    }
    const curHyg = computed.get(selected.id)?.hygiene ?? 95;
    if (farmerRoutine.isWorkingHours && !careCommand && handleRefuseIfFull('bath', curHyg, 'Já estou limpinho! 🛁')) return;
    enqueueOrRunCommand(
      { id: `cmd_${Date.now()}`, kind: 'bath', petId: selected.id },
      `🛁 Levando ${selected.name || selected.species_name} para a área de banho...`
    );
  };

  // Reabastecer o Bebedouro usando Bomba d'Água instalada ou balde de água da mochila
  const doRefillWaterTrough = (via: 'pump' | 'item', waterItem?: any) => {
    if (visitorMode || !uid) return;
    if (!hasWater) {
      setMsg('⚠️ Instale primeiro um Bebedouro no Rancho (Loja > Rancho).');
      return;
    }
    if (waterLevel >= 99) {
      setMsg('💧 O Bebedouro já está 100% cheio!');
      return;
    }
    if (via === 'pump') {
      if (!hasWaterPump) {
        setMsg('⚠️ Você precisa instalar uma Bomba d\'Água (Loja > Rancho) para bombear água.');
        return;
      }
      enqueueOrRunCommand(
        { id: `wref_${Date.now()}`, kind: 'refill_water', via: 'pump' },
        `🚰 Indo bombear água na Bomba d'Água para encher o bebedouro...`
      );
    } else if (waterItem) {
      enqueueOrRunCommand(
        { id: `wref_${Date.now()}`, kind: 'refill_water', via: 'item', waterTitle: waterItem.title, userItemId: waterItem.userItemId },
        `💧 Levando ${waterItem.title} até o bebedouro...`
      );
    }
  };

  const handleWaterActionClick = (kind: 'water_pump' | 'water_trough') => {
    if (visitorMode) return;
    if (kind === 'water_pump') {
      doRefillWaterTrough('pump');
      return;
    }
    if (waterLevel >= 99) {
      setMsg('💧 Bebedouro em 100%!');
      return;
    }
    if (hasWaterPump) {
      doRefillWaterTrough('pump');
    } else if (waterItems[0]) {
      doRefillWaterTrough('item', waterItems[0]);
    } else {
      setMsg(`💧 Bebedouro em ${Math.round(waterLevel)}%. Instale uma Bomba d'Água (Loja > Rancho) para abastecer direto no rancho ou use água da mochila!`);
    }
  };

  // Abastecer o Cocho de Comida usando 1 ração/alimento (peso real em g/kg; sobra vai ao Armazém)
  const refillFoodTrough = async (feed: any, fromStock = false) => {
    if (visitorMode || !uid) return;
    if (!hasFood) {
      setMsg('⚠️ Instale um Cocho de Comida (Loja > Rancho) antes de abastecer.');
      return;
    }
    const fLv = equipLevel('food_trough') || 1;
    const portionGrams = inferFoodWeightGrams({ weightGrams: feed.weightGrams, feedHours: feed.feedHours, title: feed.title });
    const fill = computeFeedFillWithSurplus({ currentFoodPct: foodLevel, foodTroughLevel: fLv, portionGrams });
    let nextStock = [...(farmState.harvestStock || [])];
    if (fromStock) {
      nextStock = nextStock.map(e => e.key === feed.userItemId ? { ...e, quantity: e.quantity - 1 } : e).filter(e => e.quantity > 0);
    }
    if (fill.surplusGrams > 0 && hasStock) {
      const surplusLabel = formatWeightGrams(fill.surplusGrams);
      nextStock.push({
        key: `surplus_${Date.now()}`,
        itemId: feed.itemId || 'surplus',
        itemTitle: `Sobra: ${feed.title} (${surplusLabel})`,
        imageUrl: feed.imageUrl,
        feedHours: Math.max(1, Math.round(fill.surplusGrams / 500)),
        weightGrams: fill.surplusGrams,
        surplusGrams: fill.surplusGrams,
        quantity: 1,
        avgHealth: 100,
        harvestedAt: new Date(getRealUtcMs()).toISOString(),
      });
    }
    const nextState: RanchFarmState = { ...farmState, harvestStock: nextStock, foodLevel: fill.nextFoodPct, foodUpdatedAt: new Date(getRealUtcMs()).toISOString() };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    if (!fromStock) await consumeOne(feed.userItemId);
    setMsg(
      `🍽️ Cocho Nv.${fLv} (${formatWeightGrams(fill.capacityGrams)}) recebeu ${formatWeightGrams(fill.usedGrams)} de ${feed.title} → ${Math.round(fill.nextFoodPct)}%` +
      (fill.surplusGrams > 0 ? ` · Sobra (${formatWeightGrams(fill.surplusGrams)}) guardada no Armazém!` : '!')
    );
    load();
  };

  // Interação com entregas na borda do rancho (cerca espalha troncos no chão; comida/água/palha/caixotes vão andando com o avatar!)
  const handleClickStagingItem = async (item: RanchStagingItem, destMode?: 'trough' | 'stock') => {
    if (visitorMode || !uid) return;
    if (item.kind === 'fence_kit') {
      const halfNow = penLevel === 0 ? 5.2 : penLevel === 1 ? 3.9 : penLevel === 2 ? 5.3 : 6.7;
      const penLim = halfNow - 0.46;
      const bx = (penLevel > 0 ? -halfNow - 2.4 : -3.2);
      const bz = penLim + 4.4;
      const logsCount = Math.max(1, item.quantity || 10);
      const spawned: RanchDroppedMaterialNode[] = Array.from({ length: logsCount }, (_, idx) => ({
        id: `kitlog_${Date.now()}_${idx}`,
        kind: 'woodLogs',
        amount: 1,
        x: bx + ((idx % 5) - 2) * 0.65 + (Math.random() - 0.5) * 0.25,
        z: bz + Math.floor(idx / 5) * 0.65 + (Math.random() - 0.5) * 0.25,
      }));
      const nextDoc: RanchMaterialsDoc = {
        ...materialsDoc,
        stagingQueue: (materialsDoc.stagingQueue || []).filter(s => s.id !== item.id),
        scatteredCollectibles: [...(materialsDoc.scatteredCollectibles || []), ...spawned],
      };
      setMaterialsDoc(nextDoc);
      await saveRanchMaterials(uid, tenantId, nextDoc);
      setMsg(`🪵 Kit de cercado aberto na borda! Clique nos ${logsCount} troncos espalhados no chão para coletá-los.`);
      return;
    }
    if (item.kind === 'structure_crate') {
      const eq = ranchEquipItems.find(x => x.kind === item.ranchKind || x.itemId === item.itemId);
      if (eq) {
        await installEquip(eq);
      } else {
        setMsg(`📦 Caixa "${item.title}" conferida na borda.`);
      }
      const nextDoc = { ...materialsDoc, stagingQueue: (materialsDoc.stagingQueue || []).filter(s => s.id !== item.id) };
      setMaterialsDoc(nextDoc);
      saveRanchMaterials(uid, tenantId, nextDoc).catch(() => {});
      return;
    }
    const chosenDest = destMode || ((item.kind === 'fruit_crate' && hasStock && foodLevel >= 85) ? 'stock' : 'trough');
    if (chosenDest === 'stock' && !hasStock) {
      setMsg('⚠️ Instale um Armazém / Silo (Loja → Rancho) para guardar caixotes no estoque!');
      return;
    }
    const fLv = equipLevel('food_trough') || 1;
    const portionGrams = item.kind === 'fruit_crate' ? (item.weightGrams || 100) * (item.quantity || 1) : (item.weightGrams || 500);
    const hasSurplus = chosenDest !== 'stock' && (item.kind === 'ration_bag' || item.kind === 'fruit_crate')
      && computeFeedFillWithSurplus({ currentFoodPct: foodLevel, foodTroughLevel: fLv, portionGrams }).surplusGrams > 0;
    enqueueOrRunCommand(
      {
        id: `stg_${Date.now()}`,
        kind: 'deliver_staging',
        stagingId: item.id,
        stagingKind: item.kind,
        title: item.title,
        weightGrams: item.weightGrams,
        quantity: item.quantity,
        hasSurplus,
        destMode: chosenDest,
        itemId: item.itemId,
        imageUrl: item.imageUrl,
      },
      chosenDest === 'stock'
        ? `📦 Indo à borda levar ${item.title} para o Armazém...`
        : `🚶 Indo à borda buscar ${item.title}...`
    );
  };

  // ---- MODO CONSTRUÇÃO / EDIÇÃO NO GRID (Fase 2) ----
  const handleToggleCustomGate = async (gateKey: string) => {
    if (visitorMode || !uid) return;
    const nextFences = (layoutDoc.fenceTiles || []).map(f =>
      f.key === gateKey && f.kind === 'gate' ? { ...f, open: !f.open } : f
    );
    const nextLay: RanchLayoutDoc = { ...layoutDoc, customized: true, fenceTiles: nextFences, updatedAt: new Date().toISOString() };
    const savedLay = await saveRanchLayout(uid, tenantId, nextLay);
    setLayoutDoc(savedLay);
  };

  const currentLandTierIdx = Math.max(0, Math.min(RANCH_LAND_TIERS.length - 1, Number(layoutDoc.landTier || 0)));
  const currentLandSpec = getRanchLandTier(currentLandTierIdx);
  const moodProfile = useMemo(
    () => computePlayerMoodProfile(uid, userData, nowTick),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, userData?.coins, nowTick, moodBump]
  );

  const handleExpandLandTier = async () => {
    if (visitorMode || !uid) return;
    const nextIdx = currentLandTierIdx + 1;
    if (nextIdx >= RANCH_LAND_TIERS.length) {
      setMsg('🏆 Seu rancho já atingiu a extensão máxima (100 ha)!');
      return;
    }
    const nextSpec = getRanchLandTier(nextIdx);
    if (!staffFreeMode) {
      const userXp = Number(userData?.xp || 0);
      const curRank = getRankForXp(userXp, userData?.classId);
      const curRankIdx = Math.max(0, RANKS.findIndex(r => r.name === curRank.name));
      const req = getRankRequirementForLandTier(nextIdx, RANKS);
      if (curRankIdx < req.rankIndex && userXp < req.minXp) {
        setMsg(`🔒 Patente insuficiente! Alcance "${req.rankName}" para liberar a compra do lote ${nextSpec.name} (${nextSpec.hectares} ha).`);
        return;
      }
      const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
      const curCoins = Number(uRow?.coins ?? userData?.coins ?? 0);
      if (curCoins < nextSpec.coinsCost) {
        setMsg(`🪙 Moedas insuficientes! O lote ${nextSpec.name} (${nextSpec.hectares} ha) custa ${nextSpec.coinsCost} moedas.`);
        return;
      }
      const nextCoins = curCoins - nextSpec.coinsCost;
      await supabase.from('users').update({ coins: nextCoins }).eq('id', uid);
      if (userData) userData.coins = nextCoins;
    }

    const nextLay: RanchLayoutDoc = {
      ...layoutDoc,
      customized: true,
      landTier: nextIdx,
      updatedAt: new Date().toISOString(),
    };
    const savedLay = await saveRanchLayout(uid, tenantId, nextLay);
    setLayoutDoc(savedLay);

    const histEntry = appendRanchHistory(farmState, {
      category: 'ranch',
      severity: 'achievement',
      text: `🗺️ ${staffFreeMode ? '[Staff] Testou' : 'Comprou'} o lote "${nextSpec.name}", expandindo o rancho para ${nextSpec.hectares} ha (${nextSpec.squareMeters.toLocaleString('pt-BR')} m²)${staffFreeMode ? '' : ` por ${nextSpec.coinsCost} moedas`}!`,
    });
    setFarmState(histEntry);
    saveRanchFarmState(uid, tenantId, histEntry).catch(() => {});
    setMsg(`🗺️ Parabéns! Rancho expandido para ${nextSpec.hectares} hectares (${nextSpec.squareMeters.toLocaleString('pt-BR')} m²)! Use WASD ou Setas para percorrer toda a terra.`);
  };

  const inferKindFromSid = (sid: string): PlacedRanchStructure['kind'] => {
    if (sid.includes('horta')) return 'horta_tile';
    if (sid.includes('pen')) return 'pen_fence';
    if (sid.includes('house')) return 'house';
    if (sid.includes('food')) return 'food_trough';
    if (sid.includes('water_trough')) return 'water_trough';
    if (sid.includes('pump')) return 'water_pump';
    if (sid.includes('bath')) return 'bath_station';
    if (sid.includes('stock')) return 'harvest_stock';
    if (sid.includes('compost')) return 'composter';
    if (sid.includes('breed')) return 'breeding_nest';
    return 'hay';
  };

  const handleSelectStructureMove = (structureId: string, label: string) => {
    if (visitorMode) return;
    setMovingStructureId(structureId);
    setMovingStructureLabel(label);
    setMsg(`✋ "${label}" selecionado: mova o mouse para ver a sombra e a grade verde/vermelha. Clique no verde para soltar, R/↻ para girar ou Esc/Dir para cancelar.`);
  };

  const handleRotateSelectedStructure = () => {
    if (visitorMode || !uid || !movingStructureId) return;
    setRotateGhostNonce(n => n + 1);
    setMsg(`↻ "${movingStructureLabel || 'Estrutura'}" girada em 90° — escolha um local com grade verde e clique para fixar!`);
  };

  useEffect(() => {
    const canRotateTool = Boolean(movingStructureId || (buildTool !== 'select_move' && buildTool !== 'erase_tile'));
    if (!isOpen || !buildMode || !canRotateTool) return;
    const onKeyRotate = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setRotateGhostNonce(n => n + 1);
      } else if (e.key === 'Escape' && movingStructureId) {
        e.preventDefault();
        setMovingStructureId(null);
        setMovingStructureLabel('');
        setMsg('✋ Movimentação cancelada.');
      }
    };
    window.addEventListener('keydown', onKeyRotate);
    return () => window.removeEventListener('keydown', onKeyRotate);
  }, [isOpen, buildMode, movingStructureId, buildTool]);

  const handleDissolveLegacyPen = async () => {
    if (visitorMode || !uid) return;
    const penLv = equipLevel('pen_fence');
    if (penLv <= 0) {
      setMsg('⚠️ Você ainda não possui cercado instalado para desagrupar.');
      return;
    }
    const penOv = (layoutDoc.structures || []).find(s => s.id === 'primary_pen');
    const fences = dissolveLegacyPenToFenceTiles(
      penLv,
      penOv?.x ?? 0,
      penOv?.z ?? 0,
      currentLandSpec.gridRadius,
      layoutDoc.fenceTiles || []
    );
    const nextLay: RanchLayoutDoc = {
      ...layoutDoc,
      customized: true,
      legacyPenDissolved: true,
      fenceTiles: fences,
      structures: (layoutDoc.structures || []).filter(s => s.id !== 'primary_pen'),
      updatedAt: new Date().toISOString(),
    };
    const savedLay = await saveRanchLayout(uid, tenantId, nextLay);
    setLayoutDoc(savedLay);
    setMovingStructureId(null);
    setMovingStructureLabel('');
    setMsg('✂️ Cercado desagrupado em peças individuais! Agora você pode mover, remover ou desenhar em formato L, retangular ou maior.');
  };

  const handleGridCellClick = async (cell: { gx: number; gz: number; key: string; worldX: number; worldZ: number; rotation?: number }) => {
    if (visitorMode || !uid) return;
    // 1) Se está movendo uma estrutura, campo ou trecho de cerca individual existente: atualiza posição + rotação no grid!
    if (movingStructureId) {
      if (movingStructureId === 'primary_horta' && farmState.slots.some(s => s.state === 'planted')) {
        setMsg('🌱 Há plantações em crescimento no campo! Colha antes de mover a horta.');
        setMovingStructureId(null);
        setMovingStructureLabel('');
        return;
      }
      if (movingStructureId.startsWith('fence_')) {
        const oldKey = movingStructureId.slice('fence_'.length);
        const origTile = (layoutDoc.fenceTiles || []).find(f => f.key === oldKey);
        setMovingStructureId(null);
        setMovingStructureLabel('');
        if (origTile) {
          const filtered = (layoutDoc.fenceTiles || []).filter(f => f.key !== oldKey && f.key !== cell.key);
          filtered.push({
            ...origTile,
            key: cell.key,
            gx: cell.gx,
            gz: cell.gz,
            rotation: cell.rotation !== undefined ? cell.rotation : origTile.rotation,
          });
          const nextLay: RanchLayoutDoc = { ...layoutDoc, customized: true, fenceTiles: filtered, updatedAt: new Date().toISOString() };
          setLayoutDoc(nextLay);
          setMsg(`✅ "${movingStructureLabel || 'Cerca'}" movida para a nova célula!`);
          await saveRanchLayout(uid, tenantId, nextLay);
        }
        return;
      }
      const movedLabel = movingStructureLabel || 'Estrutura';
      const existing = (layoutDoc.structures || []).find(s => s.id === movingStructureId);
      const updatedList = existing
        ? (layoutDoc.structures || []).map(s => s.id === movingStructureId ? { ...s, x: cell.worldX, z: cell.worldZ, ...(cell.rotation !== undefined ? { rotation: cell.rotation } : {}) } : s)
        : [
            ...(layoutDoc.structures || []),
            { id: movingStructureId, kind: inferKindFromSid(movingStructureId), x: cell.worldX, z: cell.worldZ, level: 1, ...(cell.rotation !== undefined ? { rotation: cell.rotation } : {}) },
          ];
      const nextLay: RanchLayoutDoc = { ...layoutDoc, customized: true, structures: updatedList, updatedAt: new Date().toISOString() };
      setMovingStructureId(null);
      setMovingStructureLabel('');
      setLayoutDoc(nextLay);
      setMsg(`✅ "${movedLabel}" movida para nova posição no rancho!`);
      await saveRanchLayout(uid, tenantId, nextLay);
      return;
    }

    const spec = BUILD_TOOLS.find(b => b.id === buildTool);
    if (!spec || buildTool === 'select_move') return;

    if (buildTool === 'erase_tile') {
      const nextHouse = (layoutDoc.houseTiles || []).filter(t => t.key !== cell.key);
      const nextFence = (layoutDoc.fenceTiles || []).filter(t => t.key !== cell.key);
      const nextStructs = (layoutDoc.structures || []).filter(s => !(s.id.startsWith('extra_') && Math.hypot(s.x - cell.worldX, s.z - cell.worldZ) < 1.0));
      const changed = nextHouse.length !== (layoutDoc.houseTiles || []).length || nextFence.length !== (layoutDoc.fenceTiles || []).length || nextStructs.length !== (layoutDoc.structures || []).length;
      if (!changed) {
        setMsg('ℹ️ Nada removível nesta célula.');
        return;
      }
      const nextLay: RanchLayoutDoc = { ...layoutDoc, customized: true, houseTiles: nextHouse, fenceTiles: nextFence, structures: nextStructs, updatedAt: new Date().toISOString() };
      const savedLay = await saveRanchLayout(uid, tenantId, nextLay);
      setLayoutDoc(savedLay);
      if (!staffFreeMode) {
        const nextMat: RanchMaterialsDoc = { ...materialsDoc, woodLogs: (materialsDoc.woodLogs || 0) + 1 };
        setMaterialsDoc(nextMat);
        saveRanchMaterials(uid, tenantId, nextMat).catch(() => {});
      }
      setMsg('🗑️ Peça removida!');
      return;
    }

    // Verifica materiais e moedas necessários (Staff em modo livre testa sem exigir materiais!)
    const needW = spec.cost.woodLogs || 0;
    const needS = spec.cost.stones || 0;
    const needB = spec.cost.branches || 0;
    const needH = spec.cost.strawHandfuls || 0;
    const needC = spec.coins || 0;
    if (!staffFreeMode) {
      if ((materialsDoc.woodLogs || 0) < needW || (materialsDoc.stones || 0) < needS || (materialsDoc.branches || 0) < needB || (materialsDoc.strawHandfuls || 0) < needH) {
        setMsg(`🧱 Materiais insuficientes para ${spec.label}! Precisa de: ${needW ? `${needW}🪵 ` : ''}${needS ? `${needS}🪨 ` : ''}${needB ? `${needB}🌿 ` : ''}${needH ? `${needH}🌾` : ''}`);
        return;
      }
      if (needC > 0) {
        const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
        const curCoins = Number(uRow?.coins || 0);
        if (curCoins < needC) {
          setMsg(`🪙 Precisa de ${needC} moedas para ${spec.label}.`);
          return;
        }
        await supabase.from('users').update({ coins: curCoins - needC }).eq('id', uid);
      }
    }

    const nextMat: RanchMaterialsDoc = staffFreeMode
      ? materialsDoc
      : {
          ...materialsDoc,
          woodLogs: (materialsDoc.woodLogs || 0) - needW,
          stones: (materialsDoc.stones || 0) - needS,
          branches: (materialsDoc.branches || 0) - needB,
          strawHandfuls: (materialsDoc.strawHandfuls || 0) - needH,
        };

    const nextHouse = [...(layoutDoc.houseTiles || [])];
    const nextFence = [...(layoutDoc.fenceTiles || [])];
    const nextStructs = [...(layoutDoc.structures || [])];
    let updatedFarmState: RanchFarmState | null = null;

    if (buildTool.startsWith('house_')) {
      const idx = nextHouse.findIndex(t => t.key === cell.key);
      const cur = idx >= 0 ? { ...nextHouse[idx] } : { key: cell.key, gx: cell.gx, gz: cell.gz, floor: 'wood' as const, wall: 'none' as const, roof: 'none' as const };
      if (buildTool === 'house_floor_wood') cur.floor = 'wood';
      else if (buildTool === 'house_floor_stone') cur.floor = 'stone';
      else if (buildTool === 'house_wall_wood') cur.wall = 'wood';
      else if (buildTool === 'house_wall_stone') cur.wall = 'stone';
      else if (buildTool === 'house_door') cur.wall = 'door';
      else if (buildTool === 'house_roof_straw') cur.roof = 'straw';
      else if (buildTool === 'house_roof_wood') cur.roof = 'wood';
      else if (buildTool === 'house_roof_clay') cur.roof = 'clay';
      if (idx >= 0) nextHouse[idx] = cur; else nextHouse.push(cur);
    } else if (buildTool === 'draw_fence' || buildTool === 'draw_gate') {
      const idx = nextFence.findIndex(f => f.key === cell.key);
      const nextTile = {
        key: cell.key,
        gx: cell.gx,
        gz: cell.gz,
        kind: (buildTool === 'draw_gate' ? 'gate' : 'fence') as 'fence' | 'gate',
        level: Math.max(1, penLevel),
        open: false,
        rotation: cell.rotation || 0,
      };
      if (idx >= 0) nextFence[idx] = nextTile; else nextFence.push(nextTile);
    } else if (buildTool === 'draw_crop_tile') {
      const newSlotIdx = Math.max(hortaSlotsCount, ...(farmState.slots || []).map(s => s.index + 1));
      nextStructs.push({ id: `extra_crop_${newSlotIdx}_${Date.now()}`, kind: 'horta_tile', x: cell.worldX, z: cell.worldZ, level: 1, slotIndex: newSlotIdx, rotation: cell.rotation || 0 });
      const nextSlots = [...(farmState.slots || [])];
      while (nextSlots.length <= newSlotIdx) {
        nextSlots.push({ index: nextSlots.length, state: 'raw', soilQuality: 1, watered: false, fertilized: false });
      }
      updatedFarmState = { ...farmState, slots: nextSlots };
    } else {
      const kindMap: Record<string, PlacedRanchStructure['kind']> = {
        place_food_trough: 'food_trough',
        place_water_trough: 'water_trough',
        place_bath_station: 'bath_station',
        place_hay: 'hay',
        place_breeding_nest: 'breeding_nest',
      };
      const k = kindMap[buildTool];
      if (k) {
        nextStructs.push({ id: `extra_${k}_${Date.now()}`, kind: k, x: cell.worldX, z: cell.worldZ, level: Math.max(1, equipLevel(k)), rotation: cell.rotation || 0 });
      }
    }

    const nextLay: RanchLayoutDoc = { ...layoutDoc, customized: true, houseTiles: nextHouse, fenceTiles: nextFence, structures: nextStructs, updatedAt: new Date().toISOString() };
    setMaterialsDoc(nextMat);
    await saveRanchMaterials(uid, tenantId, nextMat);
    const savedLay = await saveRanchLayout(uid, tenantId, nextLay);
    setLayoutDoc(savedLay);
    if (updatedFarmState) {
      setFarmState(updatedFarmState);
      await saveRanchFarmState(uid, tenantId, updatedFarmState);
    }
    setMsg(`🏗️ ${spec.label} aplicado no grid!`);
  };

  const handleClickScatteredMaterial = async (node: RanchDroppedMaterialNode) => {
    if (visitorMode || !uid) return;
    const nextDoc: RanchMaterialsDoc = {
      ...materialsDoc,
      woodLogs: (materialsDoc.woodLogs || 0) + (node.kind === 'woodLogs' ? node.amount : 0),
      stones: (materialsDoc.stones || 0) + (node.kind === 'stones' ? node.amount : 0),
      branches: (materialsDoc.branches || 0) + (node.kind === 'branches' ? node.amount : 0),
      strawHandfuls: (materialsDoc.strawHandfuls || 0) + (node.kind === 'strawHandfuls' ? node.amount : 0),
      scatteredCollectibles: (materialsDoc.scatteredCollectibles || []).filter(s => s.id !== node.id),
    };
    setMaterialsDoc(nextDoc);
    await saveRanchMaterials(uid, tenantId, nextDoc);
    setMsg(`🪵 +${node.amount} tronco adicionado aos materiais de construção!`);
  };

  // Evolução de estruturas (Nv.1 → Nv.2 → Nv.3) usando Refines de Monstros ou Materiais coletados
  const handleUpgradeStructure = async (kind: string, label: string) => {
    if (visitorMode || !uid) return;
    const curRow = ranchItems.find(r => r.kind === kind);
    if (!curRow) return;
    const nextLv = (curRow.level || 1) + 1;
    if (nextLv > 3) {
      setMsg(`⭐ ${label} já está no nível máximo (Nv.3)!`);
      return;
    }
    const customRule = (ranchRefineRules[kind] || []).find(r => r.levelTarget === nextLv);
    if (!staffFreeMode) {
      if (customRule && customRule.itemId) {
        const owned = backpackQtyByItemId[customRule.itemId]?.qty || 0;
        if (owned < customRule.qty) {
          setMsg(`⚒️ Para evoluir ${label} para Nv.${nextLv}, precisa de ${customRule.qty}x ${customRule.itemTitle || 'Refine'} (você tem ${owned}).`);
          return;
        }
        let rem = customRule.qty;
        for (const rId of (backpackQtyByItemId[customRule.itemId]?.rowIds || [])) {
          if (rem <= 0) break;
          const { data: row } = await supabase.from('user_items').select('data').eq('id', rId).maybeSingle();
          const q = Number((row as any)?.data?.quantity) || 1;
          if (q <= rem) {
            await supabase.from('user_items').delete().eq('id', rId);
            rem -= q;
          } else {
            await supabase.from('user_items').update({ data: { ...((row as any)?.data || {}), quantity: q - rem } }).eq('id', rId);
            rem = 0;
          }
        }
      } else {
        const req = getDefaultStructureUpgradeCost(kind, curRow.level || 1);
        const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
        const curCoins = Number(uRow?.coins || 0);
        if ((materialsDoc.woodLogs || 0) < req.wood || (materialsDoc.stones || 0) < req.stone || (materialsDoc.strawHandfuls || 0) < req.straw || curCoins < req.coins) {
          setMsg(`⚒️ Para evoluir ${label} → Nv.${nextLv}: precisa de ${req.wood} 🪵 Troncos, ${req.stone} 🪨 Pedras, ${req.straw} 🌾 Palha e ${req.coins} moedas.`);
          return;
        }
        const nextMat: RanchMaterialsDoc = {
          ...materialsDoc,
          woodLogs: materialsDoc.woodLogs - req.wood,
          stones: materialsDoc.stones - req.stone,
          strawHandfuls: materialsDoc.strawHandfuls - req.straw,
        };
        setMaterialsDoc(nextMat);
        await saveRanchMaterials(uid, tenantId, nextMat);
        await supabase.from('users').update({ coins: curCoins - req.coins }).eq('id', uid);
      }
    }
    await supabase.from('ranch_items').update({ level: nextLv }).eq('id', curRow.id);
    setRanchItems(prev => prev.map(r => r.id === curRow.id ? { ...r, level: nextLv } : r));
    const ns = appendRanchHistory(farmState, {
      category: 'structure',
      severity: 'achievement',
      text: `⬆️ Evoluiu ${label} para o Nível ${nextLv}!`,
    });
    setFarmState(ns);
    await saveRanchFarmState(uid, tenantId, ns);
    setMsg(`🎉 ${label} evoluído para o Nível ${nextLv}!`);
    load();
  };

  // Quebra completa de estrutura (0 HP por desgaste ou surto de animal)
  const handleBreakStructure = async (structId: string, label: string, petId?: string, petName?: string) => {
    if (visitorMode || !uid) return;
    const meta = getStructureCatalogMeta(structId);
    const nextHpMap = { ...(farmState.structureHp || {}) };
    delete nextHpMap[structId];

    const isPenOrFence = structId === 'primary_pen' || structId.startsWith('fence_');
    let nextFarm: RanchFarmState = { ...farmState, structureHp: nextHpMap };
    if (isPenOrFence && petId) {
      nextFarm.gateOpen = true;
    }
    const reasonTxt = petName
      ? `💥 ${petName} entrou em fúria e destruiu "${label || meta.title}" (0 HP)!`
      : `🌪️ "${label || meta.title}" colapsou por desgaste climático sem reparo (0 HP)!`;
    nextFarm = appendRanchHistory(nextFarm, {
      category: 'structure',
      severity: 'critical',
      petId,
      petName,
      text: reasonTxt,
    });
    setFarmState(nextFarm);
    await saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});

    // Remove peça customizada ou desinstala estrutura da tabela ranch_items (exceto Casa principal, que fica danificada em emergência)
    if (structId.startsWith('fence_')) {
      const nextLay: RanchLayoutDoc = {
        ...layoutDoc,
        fenceTiles: (layoutDoc.fenceTiles || []).filter(f => `fence_${f.key}` !== structId),
        updatedAt: new Date().toISOString(),
      };
      setLayoutDoc(nextLay);
      await saveRanchLayout(uid, tenantId, nextLay).catch(() => {});
    } else if (structId.startsWith('extra_') || structId.startsWith('custom_')) {
      const nextLay: RanchLayoutDoc = {
        ...layoutDoc,
        structures: (layoutDoc.structures || []).filter(p => p.id !== structId),
        updatedAt: new Date().toISOString(),
      };
      setLayoutDoc(nextLay);
      await saveRanchLayout(uid, tenantId, nextLay).catch(() => {});
    } else if (structId !== 'primary_house' && meta.upgradeKind) {
      const targetRow = ranchItems.find(r => r.kind === meta.upgradeKind);
      if (targetRow) {
        await supabase.from('ranch_items').delete().eq('id', targetRow.id);
        setRanchItems(prev => prev.filter(r => r.id !== targetRow.id));
      }
    }

    // Se animal quebrou o cercado por estresse/fúria, foge pelo buraco sem teleporte mágico
    if (isPenOrFence && petId) {
      const culprit = pets.find(p => p.id === petId && p.state !== 'ran_away' && p.state !== 'dead');
      if (culprit) {
        const escaped = withHistory(
          { ...culprit, state: 'ran_away' as const, equipped: false },
          'achievement',
          `Quebrou "${label || meta.title}" em fúria e fugiu do rancho por falta de cuidados/conforto.`
        );
        setPets(prev => prev.map(p => (p.id === culprit.id ? escaped : p)));
        await savePet(escaped).catch(() => {});
      }
    }

    if (contextEntity?.kind === 'structure' && contextEntity.structId === structId) {
      setContextEntity(null);
    }
    setMsg(reasonTxt);
  };

  // Animal em surto (RimWorld) golpeia uma estrutura/cerca próxima
  const handleStructureDamaged = (structId: string, label: string, dmg: number, petId: string, petName: string) => {
    if (visitorMode || !uid || dmg <= 0) return;
    const meta = getStructureCatalogMeta(structId);
    const lvl = meta.upgradeKind ? Math.max(1, equipLevel(meta.upgradeKind)) : 1;
    const maxHp = getStructureMaxHp(structId, lvl);
    const prevRec = farmState.structureHp?.[structId];
    const curHp = prevRec ? Math.min(maxHp, Math.max(0, prevRec.hp)) : maxHp;
    const nextHp = Math.max(0, Number((curHp - dmg).toFixed(1)));
    const nowMs = getRealUtcMs();
    const nowIso = new Date(nowMs).toISOString();

    if (nextHp <= 0) {
      handleBreakStructure(structId, label || meta.title, petId, petName);
      return;
    }

    const nextHpMap = {
      ...(farmState.structureHp || {}),
      [structId]: { hp: nextHp, maxHp, updatedAt: nowIso },
    };
    const nextFarm: RanchFarmState = { ...farmState, structureHp: nextHpMap };
    setFarmState(nextFarm);
    if (nowMs - structureHpFlushRef.current > 4000) {
      structureHpFlushRef.current = nowMs;
      saveRanchFarmState(uid, tenantId, nextFarm).catch(() => {});
    }
    const toastKey = `${petId}_${structId}`;
    if (nowMs - (lastDamageToastRef.current[toastKey] || 0) > 6500) {
      lastDamageToastRef.current[toastKey] = nowMs;
      setMsg(`💢 ${petName} está em fúria e golpeou ${label || meta.title} (-${Math.round(dmg)} HP · ${Math.round(nextHp)}/${maxHp})!`);
    }
  };

  // Reparar estrutura desgastada ou danificada por animais
  const handleRepairStructure = async (structId: string, level: number) => {
    if (visitorMode || !uid) return;
    const meta = getStructureCatalogMeta(structId);
    const maxHp = getStructureMaxHp(structId, level);
    const prevRec = farmState.structureHp?.[structId];
    const curHp = prevRec ? Math.min(maxHp, prevRec.hp) : maxHp;
    if (curHp >= maxHp * 0.99) {
      setMsg(`✅ ${meta.title} já está em perfeito estado (100% HP)!`);
      return;
    }
    const cost = getStructureRepairCost(structId, curHp, maxHp);
    if (!staffFreeMode) {
      const { data: uRow } = await supabase.from('users').select('coins').eq('id', uid).maybeSingle();
      const curCoins = Number(uRow?.coins ?? userData?.coins ?? 0);
      if (
        (materialsDoc.woodLogs || 0) < cost.woodLogs ||
        (materialsDoc.stones || 0) < cost.stones ||
        (materialsDoc.strawHandfuls || 0) < cost.strawHandfuls ||
        curCoins < cost.coins
      ) {
        const parts = [
          cost.woodLogs ? `${cost.woodLogs}🪵` : '',
          cost.stones ? `${cost.stones}🪨` : '',
          cost.strawHandfuls ? `${cost.strawHandfuls}🌾` : '',
          cost.coins ? `${cost.coins}🪙` : '',
        ].filter(Boolean).join(', ');
        setMsg(`🔧 Para reparar ${meta.title}: precisa de ${parts}.`);
        return;
      }
      const nextMat: RanchMaterialsDoc = {
        ...materialsDoc,
        woodLogs: (materialsDoc.woodLogs || 0) - cost.woodLogs,
        stones: (materialsDoc.stones || 0) - cost.stones,
        strawHandfuls: (materialsDoc.strawHandfuls || 0) - cost.strawHandfuls,
      };
      setMaterialsDoc(nextMat);
      await saveRanchMaterials(uid, tenantId, nextMat);
      if (cost.coins > 0) {
        await supabase.from('users').update({ coins: curCoins - cost.coins }).eq('id', uid);
        if (userData) userData.coins = curCoins - cost.coins;
      }
    }

    const nowIso = new Date(getRealUtcMs()).toISOString();
    const nextHpMap = {
      ...(farmState.structureHp || {}),
      [structId]: { hp: maxHp, maxHp, updatedAt: nowIso },
    };
    const nextFarm = appendRanchHistory({ ...farmState, structureHp: nextHpMap }, {
      category: 'structure',
      severity: 'info',
      text: `🔧 Reparou ${meta.title} para 100% de integridade (${maxHp} HP).`,
    });
    setFarmState(nextFarm);
    await saveRanchFarmState(uid, tenantId, nextFarm);
    setMsg(`🔧 ${meta.title} reparado para 100% (${maxHp}/${maxHp} HP)!`);
  };

  // HORTA EXTERNA (lógica RimWorld individual por lote, sementes reais, estação do ano, composteira e estoque!)
  const triggerFarmSlotAction = (slotIndex: number, action: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest' | 'clear_spoiled') => {
    if (visitorMode) return;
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

  const finishFarmSlotAction = async (slotIndex: number, action: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest' | 'clear_spoiled') => {
    const slot = farmState.slots[slotIndex];
    if (!slot) return;
    const nextSlots = [...farmState.slots];
    let xpGain = 0;
    let nextStock = farmState.harvestStock || [];
    let nextFert = farmState.fertilizerCount || 0;
    let nextSpoiledCount = farmState.spoiledCount || 0;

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
        treeEstablished: false,
        itemId: seed.id,
        itemTitle: seed.title,
        imageUrl: seed.imageUrl,
        plantVisualType: seed.plantVisualType,
        seedName: seed.seedName,
        harvestTimeHours: seed.harvestTimeHours,
        harvestWindowHours: seed.harvestWindowHours,
        allowedSeasons: seed.allowedSeasons,
        plantedAt: new Date(getRealUtcMs()).toISOString(),
      };
      xpGain = 14;
      setMsg(`🌱 ${seed.seedName} plantada no Lote #${slotIndex + 1}! Regue/adube para acelerar.`);
    } else if (action === 'water') {
      nextSlots[slotIndex] = { ...slot, watered: true, wateredAt: new Date(getRealUtcMs()).toISOString() };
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
      const realNow = getRealUtcMs();
      const prog = computeCropProgress(slot, farmingSkill.level, realNow, seasonInfo.growthMult, weatherDesc?.growthMult ?? 1);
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
      const isTree = slot.plantVisualType === 'tree';
      const postHarvestSlot: CropPlotSlot = isTree
        ? {
            ...slot,
            state: 'planted',
            treeEstablished: true,
            plantedAt: new Date(realNow).toISOString(),
            watered: weatherDesc?.autoWaters ? true : false,
            wateredAt: undefined,
            fertilized: false,
            // Ao colher de uma árvore, a árvore continua lá no solo arado, mas o solo perde a fertilidade anterior
            soilQuality: Number(Math.max(0.75, Math.min(0.85, (slot.soilQuality || 1) - 0.3)).toFixed(2)),
          }
        : {
            index: slotIndex,
            state: 'raw',
            soilQuality: 0.9,
            watered: false,
            fertilized: false,
          };

      if (!hasStock) {
        const harvested = res.nextStock.find(e => e.itemId === slot.itemId || e.itemTitle === res.itemTitle) || res.nextStock[res.nextStock.length - 1];
        if (harvested) {
          await withdrawStockToInventory({ studentId: uid, tenantId, entry: harvested, qty: res.quantity });
        }
        nextSlots[slotIndex] = postHarvestSlot;
        xpGain = 24;
        setMsg(
          isTree
            ? `🌳 Colheu ${res.quantity}x ${res.itemTitle} p/ Mochila! A árvore segue no solo arado p/ próxima safra, mas o solo perdeu fertilidade (adube se desejar).`
            : `🎒 Colheu ${res.quantity}x ${res.itemTitle} p/ Mochila! Colheita de chão: o solo voltou a precisar ser arado e adubado.`
        );
      } else {
        nextStock = res.nextStock;
        nextSlots[slotIndex] = postHarvestSlot;
        xpGain = 24;
        setMsg(
          isTree
            ? `🌳 Colheu ${res.quantity}x ${res.itemTitle} (${res.health}%) no Estoque! A árvore continua lá p/ próxima safra (solo perdeu fertilidade).`
            : `📦 Colheu ${res.quantity}x ${res.itemTitle} (${res.health}%) no Estoque! O solo voltou ao estado bruto e precisa ser arado/adubado novamente.`
        );
      }
    } else if (action === 'clear_spoiled') {
      nextSlots[slotIndex] = {
        index: slotIndex,
        state: 'tilled',
        soilQuality: Number(Math.max(0.75, slot.soilQuality || 1).toFixed(2)),
        watered: false,
        fertilized: false,
      };
      if (hasCompost) nextSpoiledCount += 1;
      xpGain = 6;
      setMsg(
        hasCompost
          ? `♻️ Restos apodrecidos de ${slot.itemTitle || 'planta'} (Lote #${slotIndex + 1}) limpos e levados para a Composteira!`
          : `🧹 Restos apodrecidos do Lote #${slotIndex + 1} limpos do canteiro!`
      );
    }

    const nextState: RanchFarmState = {
      ...farmState,
      foodLevel,
      foodUpdatedAt: new Date(getRealUtcMs()).toISOString(),
      farmingXp: (farmState.farmingXp || 0) + xpGain,
      slots: nextSlots,
      harvestStock: nextStock,
      fertilizerCount: nextFert,
      spoiledCount: nextSpoiledCount,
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
      if (prog.isSpoiled) triggerFarmSlotAction(slotIndex, 'clear_spoiled');
      else if (prog.canHarvest) triggerFarmSlotAction(slotIndex, 'harvest');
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
    const updated = { ...pupil, training: nextTrain };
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

  const selected = pets.find(p => p.id === selectedId && p.state !== 'dead' && p.state !== 'ran_away')
    || pets.find(p => p.state !== 'dead' && p.state !== 'ran_away')
    || null;
  const ranAwayPets = useMemo(() => pets.filter(p => p.state === 'ran_away'), [pets]);

  const handleStaffRestorePet = async (petToRestore: Pet) => {
    if (!isStaffAccount || !uid) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();
    const nextStats: any = {
      ...(petToRestore.stats || {}),
      appearance: petToRestore.stats?.appearance ? { ...petToRestore.stats.appearance } : undefined,
      energy: 100,
      hygiene: 95,
      bladder: 88,
      stress: 0,
    };
    delete nextStats.strayState;
    const restored = withHistory({
      ...petToRestore,
      state: 'ranch' as const,
      hunger: 100,
      thirst: 100,
      interaction: 100,
      relationship: Math.max(1, petToRestore.relationship),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: nextStats,
    }, 'record', '🛠️ [Staff] Animal restaurado ao Rancho.');
    await savePet(restored).catch(() => {});
    setPets(prev => prev.map(p => p.id === restored.id ? restored : p));
    setSelectedId(restored.id);
    setMsg(`🐑 ${restored.name || restored.species_name} retornou ao seu Rancho!`);
  };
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
    if (!selected) return;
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
        setMsg('🚰 Bomba d\'água instalada no rancho! Agora você e os cuidadores podem usá-la para abastecer o bebedouro direto no rancho.');
      } else {
        setMsg(`🏠 Equipamento instalado/melhorado: ${it.title} (nível ${newLevel}).`);
      }
      await consumeOne(it.userItemId);
      setRanchEquipItems(prev => prev.filter(x => x.userItemId !== it.userItemId));
      setFarmState(prev => {
        const nf = appendRanchHistory(prev, {
          category: 'structure',
          severity: 'achievement',
          text: `🏗️ Instalou/melhorou no Rancho: ${it.title} (Nível ${newLevel}).`,
        });
        if (uid) saveRanchFarmState(uid, tenantId, nf).catch(() => {});
        return nf;
      });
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
    if (after > before) {
      for (const h of habilities.filter((h: any) => h.level === after)) p = withHistory(p, 'achievement', `Desbloqueou a habilidade "${h.name}" (treino nível ${after}).`);
      setFarmState(prev => {
        const nf = appendRanchHistory(prev, {
          category: 'pet',
          severity: 'achievement',
          petId: selected.id,
          petName: selected.name || selected.species_name,
          text: `🎓 ${selected.name || selected.species_name} subiu para treino nível ${after}!`,
        });
        if (uid) saveRanchFarmState(uid, tenantId, nf).catch(() => {});
        return nf;
      });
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
    setFarmState(prev => {
      const nf = appendRanchHistory(prev, {
        category: 'pet',
        severity: 'info',
        petId: selected.id,
        petName: nextName,
        text: `🏷️ Animal (${selected.species_name}) batizado como "${nextName}".`,
      });
      if (uid) saveRanchFarmState(uid, tenantId, nf).catch(() => {});
      return nf;
    });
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

  const handleGateStateChange = (open: boolean) => {
    if (visitorMode || !uid) return;
    const nowIso = new Date(getRealUtcMs()).toISOString();
    const next = appendRanchHistory(
      { ...farmState, gateOpen: open, gateUpdatedAt: nowIso },
      {
        category: 'ranch',
        severity: open && !activeCaretaker ? 'warning' : 'info',
        text: open
          ? (activeCaretaker ? '🚪 Porteira do cercado aberta (animais podem pastar sob supervisão do cuidador).' : '🚪 Porteira do cercado aberta sem cuidador.')
          : '🚪 Porteira do cercado fechada.',
      }
    );
    setFarmState(next);
    saveRanchFarmState(uid, tenantId, next).catch(() => {});
  };

  const handleToggleGate = () => {
    if (visitorMode || !uid || penLevel <= 0) return;
    const curOpen = Boolean(farmState.gateOpen);
    if (!curOpen) {
      handleGateStateChange(true);
      setMsg(
        activeCaretaker
          ? '🚪 Porteira aberta! Os animais podem sair para pastar no gramado verde.'
          : '🚪 Porteira aberta! Atenção: sem cuidador e sem supervisão, os bichos podem comer a horta ou fugir se você sair.'
      );
    } else {
      handleGateStateChange(false);
      setHerdTriggerId(`herd_${Date.now()}`);
      const hasHerder = pets.some(p => {
        if (p.state !== 'ranch' && p.state !== 'equipped') return false;
        const m = (p.animal_model_id && modelById.get(String(p.animal_model_id))) || (p.species_name && modelByName.get(String(p.species_name).toLowerCase()));
        return Boolean((m?.config as any)?.stats?.canHerd);
      });
      setMsg(hasHerder ? '🚪 Porteira fechada! Seu animal de pastoreio está recolhendo o rebanho pro cercado.' : '🚪 Porteira fechada! Recolhendo os animais de volta ao cercado.');
    }
  };

  const handleTriggerHerding = () => {
    if (visitorMode || !uid || penLevel <= 0) return;
    setHerdTriggerId(`herd_${Date.now()}`);
    const hasHerder = pets.some(p => {
      if (p.state !== 'ranch' && p.state !== 'equipped') return false;
      const m = (p.animal_model_id && modelById.get(String(p.animal_model_id))) || (p.species_name && modelByName.get(String(p.species_name).toLowerCase()));
      return Boolean((m?.config as any)?.stats?.canHerd);
    });
    setMsg(hasHerder ? '🐕 Animal de pastoreio em ação, guiando o rebanho de volta ao cercado!' : '🤠 Chamando os animais de volta para o cercado!');
  };

  const handleCropEatenByPet = async (slotIndex: number, petId: string) => {
    if (visitorMode || !uid) return;
    const slot = farmState.slots[slotIndex];
    if (!slot || slot.state !== 'planted') return;
    const nowMs = getRealUtcMs();
    const nowIso = new Date(nowMs).toISOString();
    const nextSlots = [...farmState.slots];
    nextSlots[slotIndex] = slot.plantVisualType === 'tree'
      ? { ...slot, treeEstablished: true, plantedAt: nowIso, watered: false, fertilized: false }
      : { index: slot.index, state: 'raw', soilQuality: 0.9, watered: false, fertilized: false };
    const pet = pets.find(p => p.id === petId);
    const pName = pet ? (pet.name || pet.species_name || 'Animal') : 'Animal';
    const nextFarmWithLog = appendRanchHistory({ ...farmState, slots: nextSlots }, {
      category: 'crop',
      severity: 'warning',
      petId: pet?.id,
      petName: pName,
      text: `🌾 ${pName} pastou solto sem supervisão e comeu ${slot.itemTitle || 'plantação madura'} da horta.`,
    });
    setFarmState(nextFarmWithLog);
    saveRanchFarmState(uid, tenantId, nextFarmWithLog).catch(() => {});

    if (pet) {
      const fed = withHistory(feedPet(pet, 4, nowMs, false), 'record', `Comeu ${slot.itemTitle || 'plantação madura'} da horta sem supervisão!`);
      setPets(prev => prev.map(x => x.id === pet.id ? fed : x));
      savePet(fed).catch(() => {});
      setMsg(`🌾 ${pet.name || pet.species_name} pastou solto sem supervisão e comeu ${slot.itemTitle || 'sua colheita'} na horta!`);
    }
  };

  const handleAdoptStray = async (entry: NeighborStrayEntry) => {
    if (!uid) return;
    try {
      const adopted = await adoptNeighborStrayPet({
        rotation: entry.rotation,
        pet: entry.pet,
        hostUserId: uid,
        hostUserName: userData?.name || 'Jogador',
      });
      setStraysAtMyRanch(prev => prev.filter(s => s.pet.id !== entry.pet.id));
      setPets(prev => [...prev, adopted]);
      setSelectedId(adopted.id);
      setMsg(`🏡 Você adotou ${adopted.name || adopted.species_name} para o seu Rancho!`);
      try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
    } catch (e: any) {
      setMsg(`❌ Erro ao adotar: ${e?.message || e}`);
    }
  };

  const handleReturnStrayDirect = async (entry: NeighborStrayEntry) => {
    try {
      await returnStrayDirectlyToOwner({
        rotation: entry.rotation,
        pet: entry.pet,
        hostUserName: userData?.name || 'Vizinho',
      });
      setStraysAtMyRanch(prev => prev.filter(s => s.pet.id !== entry.pet.id));
      setMsg(`💚 ${entry.pet.name || entry.pet.species_name} foi devolvido(a) para ${entry.rotation.originalOwnerName}!`);
    } catch (e: any) {
      setMsg(`❌ Erro ao devolver: ${e?.message || e}`);
    }
  };

  const handleRequestStrayRansom = async (entry: NeighborStrayEntry) => {
    const coins = Math.max(10, parseInt(ransomDrafts[entry.pet.id] || '100', 10) || 100);
    try {
      const nextRot = await requestStrayRansomFromHost({
        rotation: entry.rotation,
        pet: entry.pet,
        hostUserName: userData?.name || 'Vizinho',
        ransomCoins: coins,
      });
      setStraysAtMyRanch(prev => prev.map(s => s.pet.id === entry.pet.id ? { ...s, rotation: nextRot } : s));
      setMsg(`📬 Pedido de resgate (${coins} moedas) enviado para ${entry.rotation.originalOwnerName}!`);
    } catch (e: any) {
      setMsg(`❌ Erro ao pedir resgate: ${e?.message || e}`);
    }
  };

  const handlePayStrayRansom = async (entry: NeighborStrayEntry) => {
    if (!uid) return;
    try {
      const { recoveredPet, paidCoins } = await payRansomAndRecoverStrayPet({
        rotation: entry.rotation,
        pet: entry.pet,
        ownerId: uid,
      });
      if (userData && typeof userData.coins === 'number') {
        userData.coins = Math.max(0, userData.coins - paidCoins);
      }
      setMyLostStrays(prev => prev.filter(s => s.pet.id !== entry.pet.id));
      setPets(prev => prev.some(x => x.id === recoveredPet.id) ? prev.map(x => x.id === recoveredPet.id ? recoveredPet : x) : [...prev, recoveredPet]);
      setSelectedId(recoveredPet.id);
      setMsg(`🎉 Resgate pago (${paidCoins}m)! ${recoveredPet.name || recoveredPet.species_name} voltou para o seu Rancho!`);
      try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
    } catch (e: any) {
      setMsg(`❌ ${e?.message || e}`);
    }
  };

  const buildPetView = (p: Pet, isNeighborStray = false, strayOwnerName?: string): RanchPetView => {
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
    const activeMom = !isNeighborStray && life.isDependentBaby ? getActiveMotherForBaby(p, pets, nowTick) : null;
    const isOrphan = !isNeighborStray && life.isDependentBaby && !activeMom;
    const nursingBabies = !isNeighborStray ? getDependentBabiesForMother(p, pets, nowTick) : [];
    const visApp = resolvePetVisualAppearance(p);
    const spName = (p.species_name || m?.name || '').trim();
    const rawName = (p.name || '').trim();
    const hasCustomName = Boolean(rawName && spName && rawName.toLowerCase() !== spName.toLowerCase()) || Boolean(rawName && !spName && rawName !== 'Pet');
    const gender = resolvePetGender(p.id, visApp);
    return {
      id: p.id, name: p.name || p.species_name || 'Pet',
      hasCustomName,
      gender,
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
      canHerd: Boolean(cfg?.stats?.canHerd),
      isNeighborStray,
      strayOwnerName,
      sounds: petSounds,
      state: p.state, angry: c?.suggested === 'angry', sad: c?.suggested === 'sad', selected: !isNeighborStray && p.id === selectedId,
      hunger: c?.hunger, thirst: c?.thirst, interaction: c?.interaction, training: p.training,
      energy: c?.energy, hygiene: c?.hygiene, bladder: c?.bladder,
      appearance: visApp,
    };
  };

  const ownPetViews: RanchPetView[] = pets.filter(p => p.state !== 'ran_away').map(p => buildPetView(p, false));
  const petViews: RanchPetView[] = [
    ...ownPetViews,
    ...(!visitorMode ? straysAtMyRanch.map(s => buildPetView(s.pet, true, s.rotation.originalOwnerName)) : []),
  ];

  const generalHistoryEntries = useMemo<RanchHistoryEntry[]>(() => {
    const farmList = Array.isArray(farmState.ranchHistory) ? [...farmState.ranchHistory] : [];
    const seen = new Set(farmList.map(e => `${e.at.slice(0, 16)}_${e.text.slice(0, 32)}`));
    const criticalRegex = /nasceu|fugiu|faleceu|abatido|adotado|devolvido|resgatado|vendido|adquirido|batizado|horta|desbloqueou|solto/i;
    for (const p of pets) {
      const pName = p.name || p.species_name || 'Animal';
      for (let i = 0; i < (p.history || []).length; i++) {
        const h = p.history![i];
        if (h.type !== 'achievement' && !criticalRegex.test(h.text)) continue;
        const k = `${String(h.at).slice(0, 16)}_${h.text.slice(0, 32)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const alreadyNamed = p.name && h.text.toLowerCase().includes(p.name.toLowerCase());
        farmList.push({
          id: `legacy_${p.id}_${i}`,
          at: h.at,
          category: 'pet',
          severity: h.type === 'achievement' ? 'achievement' : 'info',
          petId: p.id,
          petName: pName,
          text: alreadyNamed ? h.text : `${pName}: ${h.text}`,
        });
      }
    }
    return farmList.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [farmState.ranchHistory, pets]);

  const petFilteredHistoryEntries = useMemo<RanchHistoryEntry[]>(() => {
    if (!selected) return [];
    const list: RanchHistoryEntry[] = [];
    const seen = new Set<string>();
    const sName = (selected.name || '').trim().toLowerCase();
    for (const e of generalHistoryEntries) {
      if (e.petId === selected.id || (sName && sName !== 'pet' && e.text.toLowerCase().includes(sName))) {
        list.push(e);
        seen.add(`${e.at.slice(0, 16)}_${e.text.slice(0, 32)}`);
      }
    }
    for (let i = 0; i < (selected.history || []).length; i++) {
      const h = selected.history![i];
      const k = `${String(h.at).slice(0, 16)}_${h.text.slice(0, 32)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({
        id: `sel_${selected.id}_${i}`,
        at: h.at,
        category: 'pet',
        severity: h.type === 'achievement' ? 'achievement' : 'info',
        petId: selected.id,
        petName: selected.name || selected.species_name,
        text: h.text,
      });
    }
    return list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [generalHistoryEntries, selected]);

  if (!isOpen) return null;

  const heartBar = (value: number, color: string, Icon: any, label: string, compact = false, barKey?: string) => {
    const tr = getNeedTrend(barKey, value);
    const downMarks = tr.dir === 'down' ? '<'.repeat(tr.chevrons) : '';
    const upMarks = tr.dir === 'up' ? '>'.repeat(tr.chevrons) : '';
    const trendTitle =
      tr.dir === 'down'
        ? (tr.chevrons === 3 ? 'Diminuindo muito rápido' : tr.chevrons === 2 ? 'Diminuindo rápido' : 'Diminuindo gradualmente')
        : tr.dir === 'up'
          ? (tr.chevrons === 3 ? 'Subindo muito rápido' : tr.chevrons === 2 ? 'Subindo rápido' : 'Subindo gradualmente')
          : undefined;
    return (
      <div style={{ marginBottom: compact ? 4 : 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: compact ? '0.7rem' : '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
          <Icon size={compact ? 11 : 13} color={color} /> {label} <span style={{ marginLeft: 'auto', color: 'var(--text-primary)', fontWeight: 600 }}>{Math.round(value)}%</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 3 : 5 }} title={trendTitle}>
          {downMarks && (
            <span
              style={{
                color: '#ef4444',
                fontWeight: 900,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: compact ? '0.72rem' : '0.84rem',
                lineHeight: 1,
                letterSpacing: '-0.12em',
                textShadow: '0 0 6px rgba(239,68,68,0.65)',
                flexShrink: 0,
              }}
            >
              {downMarks}
            </span>
          )}
          <div style={{ flex: 1, minWidth: 0, height: compact ? 6 : 10, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: '100%', background: color, transition: 'width .25s' }} />
          </div>
          {upMarks && (
            <span
              style={{
                color: '#22c55e',
                fontWeight: 900,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: compact ? '0.72rem' : '0.84rem',
                lineHeight: 1,
                letterSpacing: '-0.12em',
                textShadow: '0 0 6px rgba(34,197,94,0.65)',
                flexShrink: 0,
              }}
            >
              {upMarks}
            </span>
          )}
        </div>
      </div>
    );
  };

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
            <button onClick={doBottleFeedOrphan} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.62rem', borderRadius: 8, background: 'rgba(244,63,94,0.22)', border: '1px solid rgba(244,63,94,0.55)', color: '#fecdd3', cursor: 'pointer', fontSize: '0.73rem', fontWeight: 700 }}>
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
              <button key={f.userItemId} onClick={() => doFeed(f)} title={`${f.title} (+${f.feedHours}h)`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: 'pointer', fontSize: '0.73rem' }}>
                <Utensils size={12} /> Alimentar ({f.title})
              </button>
            )) : <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Sem ração na mochila.</span>}
            <button onClick={doWater} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(59,130,246,0.16)', border: '1px solid rgba(59,130,246,0.4)', color: '#93c5fd', cursor: 'pointer', fontSize: '0.73rem' }}><Droplet size={12} /> Dar água</button>
          </>
        )}
        <button onClick={doInteract} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(234,179,8,0.16)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.73rem' }}><Smile size={12} /> Interagir</button>
        <button onClick={doBath} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(6,182,212,0.16)', border: '1px solid rgba(6,182,212,0.4)', color: '#67e8f9', cursor: 'pointer', fontSize: '0.73rem' }}>🛁 Dar banho</button>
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
      <div data-tour-id="tour-farm-panel" style={{ padding: 10, borderRadius: 10, background: 'rgba(22, 163, 74, 0.08)', border: '1px solid rgba(34, 197, 94, 0.3)', display: 'flex', flexDirection: 'column', gap: 10 }}>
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
                    {slot.state === 'raw' ? 'Grama' : slot.state === 'tilled' ? `Arado (${Math.round(slot.soilQuality * 100)}%)` : `${slot.plantVisualType === 'tree' ? '🌳 ' : ''}${slot.itemTitle || 'Planta'} (${Math.round(slot.soilQuality * 100)}%)`}
                  </span>
                </div>
                {prog && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: prog.isSpoiling ? '#fca5a5' : '#cbd5e1' }}>
                      <span>
                        {prog.isSpoiled
                          ? '🥀 Apodreceu'
                          : prog.isSpoiling
                            ? '⚠️ Estragando'
                            : prog.isMature
                              ? `✨ Colher (${Math.ceil(prog.windowRemainingHours)}h)`
                              : prog.canHarvest
                                ? '✨ Pronto!'
                                : slot.treeEstablished
                                  ? '🌳 Nova safra'
                                  : 'Crescimento'}
                      </span>
                      <span>
                        {prog.isSpoiled
                          ? '❤️ 0% (Limpar)'
                          : prog.isMature && !prog.isSpoiling
                            ? `Janela ${Math.round(prog.windowRemainingPct)}% · ❤️${Math.round(prog.healthPct)}%`
                            : `${Math.round(prog.maturityPct)}% · ❤️${Math.round(prog.healthPct)}%`}
                      </span>
                    </div>
                    <div style={{ height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${prog.isSpoiled ? 100 : Math.round(prog.isSpoiling ? prog.healthPct : prog.isMature ? prog.windowRemainingPct : prog.maturityPct)}%`, height: '100%', background: prog.isSpoiled ? '#7f1d1d' : prog.isSpoiling ? '#ef4444' : prog.canHarvest ? '#facc15' : '#4ade80' }} />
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
                    <button onClick={() => triggerFarmSlotAction(slot.index, 'till')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}>⛏️ Arar</button>
                  )}
                  {slot.state === 'tilled' && (
                    <>
                      <button onClick={() => triggerFarmSlotAction(slot.index, 'plant')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontSize: '0.68rem', cursor: 'pointer' }}>🌱 Plantar</button>
                      {!slot.fertilized && (farmState.fertilizerCount || 0) > 0 && (
                        <button onClick={() => triggerFarmSlotAction(slot.index, 'fertilize')} style={{ padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(132,204,22,0.18)', border: '1px solid rgba(132,204,22,0.45)', color: '#bef264', fontSize: '0.68rem', cursor: 'pointer' }}>♻️ Adubar</button>
                      )}
                    </>
                  )}
                  {slot.state === 'planted' && prog && (
                    <>
                      {!slot.watered && !prog.isSpoiling && (
                        <button onClick={() => triggerFarmSlotAction(slot.index, 'water')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(59,130,246,0.18)', border: '1px solid rgba(59,130,246,0.45)', color: '#93c5fd', fontSize: '0.68rem', cursor: 'pointer' }}>💧 Regar</button>
                      )}
                      {!slot.fertilized && !prog.isSpoiling && (farmState.fertilizerCount || 0) > 0 && (
                        <button onClick={() => triggerFarmSlotAction(slot.index, 'fertilize')} style={{ padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(132,204,22,0.18)', border: '1px solid rgba(132,204,22,0.45)', color: '#bef264', fontSize: '0.68rem', cursor: 'pointer' }}>♻️ Adubar</button>
                      )}
                      {prog.canHarvest && (
                        <button onClick={() => triggerFarmSlotAction(slot.index, 'harvest')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(250,204,21,0.22)', border: '1px solid rgba(250,204,21,0.55)', color: '#fde047', fontWeight: 700, fontSize: '0.68rem', cursor: 'pointer' }}>🧺 Colher</button>
                      )}
                      {prog.isSpoiled && (
                        <button onClick={() => triggerFarmSlotAction(slot.index, 'clear_spoiled')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(239,68,68,0.22)', border: '1px solid rgba(239,68,68,0.55)', color: '#fecaca', fontWeight: 700, fontSize: '0.68rem', cursor: 'pointer' }}>
                          {hasCompost ? '♻️ Limpar p/ Composteira' : '🧹 Limpar Canteiro'}
                        </button>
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

  const formatHistoryTimestamp = (iso: string) => {
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return '—';
    return `${dt.toLocaleDateString('pt-BR')} às ${dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  };

  const categoryIconOf = (cat: RanchHistoryCategory) => {
    if (cat === 'caretaker') return '🧑‍🌾';
    if (cat === 'pet') return '🐾';
    if (cat === 'crop') return '🌾';
    if (cat === 'structure') return '🏗️';
    return '🏠';
  };

  const renderStrayBanners = () => {
    if (visitorMode || (straysAtMyRanch.length === 0 && myLostStrays.length === 0)) return null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {straysAtMyRanch.map(entry => {
          const hoursLeft = Math.max(
            1,
            Math.ceil((entry.rotation.hopDurationHours || 12) - (nowTick - Date.parse(entry.rotation.hopStartedAt || entry.rotation.lostAt)) / 3600000)
          );
          return (
            <div key={`stray_${entry.pet.id}`} style={{ padding: '0.6rem 0.8rem', borderRadius: 10, background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', color: '#e0f2fe' }}>
                <b>🔎 Animal perdido fora do seu cercado:</b> {entry.pet.name || entry.pet.species_name} (de <b>{entry.rotation.originalOwnerName}</b>) · segue para outro rancho em ~{hoursLeft}h
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button onClick={() => handleReturnStrayDirect(entry)} style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(34,197,94,0.2)', border: '1px solid rgba(34,197,94,0.5)', color: '#86efac', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                  ↩️ Devolver ao Dono
                </button>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="number"
                    min={10}
                    value={ransomDrafts[entry.pet.id] || String(entry.rotation.ransomOffer?.ransomCoins || 100)}
                    onChange={e => setRansomDrafts(prev => ({ ...prev, [entry.pet.id]: e.target.value }))}
                    style={{ width: 62, padding: '0.24rem 0.4rem', borderRadius: 6, background: '#0f172a', border: '1px solid rgba(250,204,21,0.45)', color: '#fde047', fontSize: '0.72rem' }}
                  />
                  <button onClick={() => handleRequestStrayRansom(entry)} style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.5)', color: '#fde047', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                    💰 Pedir Resgate
                  </button>
                </div>
                <button onClick={() => handleAdoptStray(entry)} style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(168,85,247,0.2)', border: '1px solid rgba(168,85,247,0.5)', color: '#e9d5ff', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                  🏡 Adotar
                </button>
              </div>
            </div>
          );
        })}
        {myLostStrays.map(entry => {
          const hasRansom = Boolean(entry.rotation.ransomOffer?.requestedByHost);
          const ransomVal = Number(entry.rotation.ransomOffer?.ransomCoins || 100);
          return (
            <div key={`lost_${entry.pet.id}`} style={{ padding: '0.6rem 0.8rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', color: '#fecaca' }}>
                <b>🚨 Seu animal {entry.pet.name || entry.pet.species_name} se perdeu!</b> Avistado fora do rancho de <b>{entry.rotation.currentHostName}</b>.
              </div>
              {hasRansom ? (
                <button onClick={() => handlePayStrayRansom(entry)} style={{ padding: '0.28rem 0.65rem', borderRadius: 7, background: 'rgba(250,204,21,0.24)', border: '1px solid #facc15', color: '#fef08a', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                  💰 Pagar Resgate ({ransomVal}m) e Recuperar
                </button>
              ) : (
                <span style={{ fontSize: '0.72rem', color: '#fde68a' }}>Aguardando contato/decisão de {entry.rotation.currentHostName}…</span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderHistoryPanel = (alwaysOpen = false) => {
    const activeEntries = historyFilter === 'pet' && selected ? petFilteredHistoryEntries : generalHistoryEntries;
    const isExpanded = alwaysOpen || showHistory;
    return (
      <div style={{ borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-glass)', padding: '8px 10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            onClick={() => { if (!alwaysOpen) setShowHistory(v => !v); }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: alwaysOpen ? 'default' : 'pointer', padding: '2px 0', fontSize: '0.82rem', fontWeight: 700 }}
          >
            <BookOpen size={14} /> Histórico do Rancho ({generalHistoryEntries.length})
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {isExpanded && (
              <>
                <button
                  type="button"
                  onClick={() => setHistoryFilter('all')}
                  style={{
                    padding: '0.18rem 0.5rem', borderRadius: 999, fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer',
                    border: historyFilter === 'all' ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)',
                    background: historyFilter === 'all' ? 'rgba(251,191,36,0.2)' : 'rgba(255,255,255,0.04)',
                    color: historyFilter === 'all' ? '#fde68a' : 'var(--text-secondary)',
                  }}
                >
                  🏡 Geral ({generalHistoryEntries.length})
                </button>
                {selected && (
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('pet')}
                    style={{
                      padding: '0.18rem 0.5rem', borderRadius: 999, fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer',
                      border: historyFilter === 'pet' ? '1px solid #38bdf8' : '1px solid var(--border-glass)',
                      background: historyFilter === 'pet' ? 'rgba(56,189,248,0.2)' : 'rgba(255,255,255,0.04)',
                      color: historyFilter === 'pet' ? '#7dd3fc' : 'var(--text-secondary)',
                    }}
                  >
                    🐾 Só {selected.name || selected.species_name} ({petFilteredHistoryEntries.length})
                  </button>
                )}
              </>
            )}
            {!alwaysOpen && (
              <button
                type="button"
                onClick={() => setShowHistory(v => !v)}
                style={{ background: 'transparent', border: 'none', fontSize: '0.72rem', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                {showHistory ? '▲ Ocultar' : '▼ Abrir'}
              </button>
            )}
          </div>
        </div>
        {isExpanded && (
          <div style={{ maxHeight: alwaysOpen ? 260 : 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
            {activeEntries.map((h) => {
              const isAch = h.severity === 'achievement';
              const isCrit = h.severity === 'critical';
              const isWarn = h.severity === 'warning';
              return (
                <div
                  key={h.id}
                  style={{
                    display: 'flex', gap: 7, fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                    background: isCrit
                      ? 'rgba(239,68,68,0.12)'
                      : isWarn
                        ? 'rgba(245,158,11,0.10)'
                        : isAch
                          ? 'rgba(251,191,36,0.10)'
                          : 'rgba(255,255,255,0.04)',
                    border: isCrit
                      ? '1px solid rgba(239,68,68,0.42)'
                      : isWarn
                        ? '1px solid rgba(245,158,11,0.36)'
                        : isAch
                          ? '1px solid rgba(251,191,36,0.36)'
                          : '1px solid var(--border-glass)',
                    borderRadius: 8, padding: '0.42rem 0.6rem',
                  }}
                >
                  <span style={{ flexShrink: 0, marginTop: 1 }}>{isAch ? <Trophy size={14} color="#fbbf24" /> : categoryIconOf(h.category)}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: isCrit ? '#fecaca' : isWarn ? '#fde68a' : isAch ? '#fbbf24' : 'var(--text-primary)' }}>{h.text}</div>
                    <div style={{ fontSize: '0.66rem', opacity: 0.78, marginTop: 2 }}>
                      📅 {formatHistoryTimestamp(h.at)}
                    </div>
                  </div>
                </div>
              );
            })}
            {activeEntries.length === 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {historyFilter === 'pet' && selected
                  ? `Sem eventos críticos registrados para ${selected.name || selected.species_name} ainda.`
                  : 'Sem ocorrências registradas no Rancho ainda.'}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const describeQueuedTask = (cmd: RanchCareCommand): { icon: string; text: string } => {
    const petNameOf = (pid?: string) => {
      const found = pid ? pets.find(p => p.id === pid) : null;
      return found ? (found.name || found.species_name || 'Animal') : 'Animal';
    };
    if (cmd.kind === 'feed') return { icon: '🍖', text: `Alimentar ${petNameOf(cmd.petId)} com ${cmd.foodTitle}` };
    if (cmd.kind === 'bottle_feed') return { icon: '🍼', text: `Dar mamadeira para ${petNameOf(cmd.petId)}` };
    if (cmd.kind === 'water') return { icon: '💧', text: `Levar ${petNameOf(cmd.petId)} ao bebedouro` };
    if (cmd.kind === 'interact') return { icon: '💬', text: `Conversar / brincar com ${petNameOf(cmd.petId)}` };
    if (cmd.kind === 'bath') return { icon: '🛁', text: `Dar banho em ${petNameOf(cmd.petId)}` };
    if (cmd.kind === 'refill_water') {
      return {
        icon: '🚰',
        text: cmd.via === 'pump' ? "Encher bebedouro na Bomba d'Água" : `Encher bebedouro com ${cmd.waterTitle || 'água'}`,
      };
    }
    if (cmd.kind === 'farm') {
      const actLabel: Record<string, string> = {
        till: 'Arar solo',
        plant: 'Plantar',
        water: 'Regar canteiro',
        fertilize: 'Adubar solo',
        harvest: 'Colher',
        clear_spoiled: 'Limpar estragados',
      };
      return {
        icon: '🌱',
        text: `${actLabel[cmd.farmAction] || 'Horta'} (Lote #${cmd.slotIndex + 1}${cmd.seedTitle ? ` · ${cmd.seedTitle}` : ''})`,
      };
    }
    return { icon: '📋', text: 'Ação no Rancho' };
  };

  const removeQueueItem = (idx: number) => {
    setTaskQueue(prev => {
      const target = prev[idx];
      const next = prev.filter((_, i) => i !== idx);
      if (target) {
        const desc = describeQueuedTask(target);
        setMsg(`🗑️ Removida da fila: "${desc.text}" (${next.length} restante${next.length === 1 ? '' : 's'}).`);
      }
      return next;
    });
  };

  const moveQueueItem = (idx: number, delta: -1 | 1) => {
    setTaskQueue(prev => {
      const swap = idx + delta;
      if (swap < 0 || swap >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[swap];
      copy[swap] = tmp;
      return copy;
    });
  };

  const renderTaskQueuePanel = (inFullscreen = false) => {
    if (visitorMode || taskQueue.length === 0) return null;
    return (
      <div
        style={{
          padding: '8px 10px',
          borderRadius: 10,
          background: 'rgba(250, 204, 21, 0.08)',
          border: '1px solid rgba(250, 204, 21, 0.38)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>📋 Fila de Ações Solicitadas ({taskQueue.length})</span>
            <span style={{ fontSize: '0.68rem', fontWeight: 500, color: '#fef3c7', opacity: 0.85 }}>
              {farmerRoutine.isWorkingHours
                ? 'Executando em sequência (1º → último)'
                : `Aguardando expediente (${formatMinutesHHMM(farmerRoutine.offDutyReason === 'lunch' ? farmerRoutine.lunchEndMinute : farmerRoutine.workStartMinute)})`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => { setTaskQueue([]); setMsg('🗑️ Fila de ações esvaziada.'); }}
              style={{ padding: '0.18rem 0.5rem', borderRadius: 6, background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.45)', color: '#fca5a5', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
            >
              🗑️ Limpar tudo
            </button>
            {!inFullscreen && (
              <button
                type="button"
                onClick={() => setShowQueuePanel(false)}
                style={{ background: 'transparent', border: 'none', color: '#cbd5e1', fontSize: '0.72rem', cursor: 'pointer' }}
              >
                ▲ Ocultar
              </button>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: inFullscreen ? 230 : 150, overflowY: 'auto' }}>
          {taskQueue.map((cmd, idx) => {
            const d = describeQueuedTask(cmd);
            return (
              <div
                key={cmd.id || `${cmd.kind}_${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '0.32rem 0.55rem',
                  borderRadius: 8,
                  background: 'rgba(15, 23, 42, 0.72)',
                  border: '1px solid rgba(148, 163, 184, 0.24)',
                  fontSize: '0.74rem',
                }}
              >
                <span style={{ minWidth: 24, textAlign: 'center', fontWeight: 800, color: '#fbbf24', fontSize: '0.72rem' }}>
                  {idx + 1}º
                </span>
                <span>{d.icon}</span>
                <span style={{ flex: 1, color: '#f1f5f9' }}>{d.text}</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveQueueItem(idx, -1)}
                    title="Subir na fila"
                    style={{
                      padding: '0.12rem 0.34rem', borderRadius: 5,
                      background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(148,163,184,0.28)',
                      color: idx === 0 ? '#475569' : '#cbd5e1', cursor: idx === 0 ? 'default' : 'pointer', fontSize: '0.66rem',
                    }}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    disabled={idx === taskQueue.length - 1}
                    onClick={() => moveQueueItem(idx, 1)}
                    title="Descer na fila"
                    style={{
                      padding: '0.12rem 0.34rem', borderRadius: 5,
                      background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(148,163,184,0.28)',
                      color: idx === taskQueue.length - 1 ? '#475569' : '#cbd5e1', cursor: idx === taskQueue.length - 1 ? 'default' : 'pointer', fontSize: '0.66rem',
                    }}
                  >
                    ▼
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQueueItem(idx)}
                    title="Apagar esta ação da fila"
                    style={{
                      padding: '0.14rem 0.45rem', borderRadius: 5,
                      background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.5)',
                      color: '#fecaca', cursor: 'pointer', fontSize: '0.68rem', fontWeight: 700,
                    }}
                  >
                    ✕ Apagar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderLandPanel = (inFullscreen = false) => {
    const userXp = Number(userData?.xp || 0);
    const curRank = getRankForXp(userXp, userData?.classId);
    const curRankIdx = Math.max(0, RANKS.findIndex(r => r.name === curRank.name));
    const userCoins = Number(userData?.coins ?? 0);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: inFullscreen ? 'transparent' : 'rgba(15,23,42,0.55)', border: inFullscreen ? 'none' : '1px solid rgba(250,204,21,0.35)', borderRadius: 10, padding: inFullscreen ? 2 : 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <div style={{ fontSize: '0.78rem', color: '#fde68a', fontWeight: 700 }}>
            🗺️ Propriedade Atual: <span style={{ color: '#fff' }}>{currentLandSpec.name}</span> — {currentLandSpec.hectares} ha ({currentLandSpec.squareMeters.toLocaleString('pt-BR')} m²) · 🏅 Patente: <span style={{ color: curRank.color }}>{curRank.name}</span>
          </div>
          {!inFullscreen && (
            <button type="button" onClick={() => setShowLandPanel(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}>✕ Fechar</button>
          )}
        </div>
        <div style={{ fontSize: '0.7rem', color: '#cbd5e1' }}>
          1 hectare (ha) = 10.000 m². Alcance novas patentes e junte moedas para expandir seu rancho lote a lote sem pular etapas. Use <b>WASD</b> ou <b>Setas</b> para caminhar por toda a sua terra!
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 6 }}>
          {RANCH_LAND_TIERS.map(t => {
            const owned = currentLandTierIdx >= t.tier;
            const isNext = currentLandTierIdx + 1 === t.tier;
            const req = getRankRequirementForLandTier(t.tier, RANKS);
            const rankOk = curRankIdx >= req.rankIndex || userXp >= req.minXp;
            const coinsOk = userCoins >= t.coinsCost;
            return (
              <div
                key={t.tier}
                style={{
                  padding: '7px 9px', borderRadius: 8,
                  border: owned ? '1px solid rgba(34,197,94,0.5)' : isNext ? '1px solid rgba(250,204,21,0.55)' : '1px solid rgba(148,163,184,0.25)',
                  background: owned ? 'rgba(34,197,94,0.12)' : isNext ? 'rgba(234,179,8,0.1)' : 'rgba(15,23,42,0.45)',
                  display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.7rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, color: owned ? '#86efac' : '#f8fafc' }}>
                  <span>{t.name}</span>
                  <span>{t.hectares} ha</span>
                </div>
                <div style={{ color: '#94a3b8', fontSize: '0.66rem' }}>{t.squareMeters.toLocaleString('pt-BR')} m² · Patente: <b style={{ color: req.color }}>{req.rankName}</b></div>
                {owned ? (
                  <span style={{ color: '#4ade80', fontWeight: 700, fontSize: '0.68rem' }}>✅ Adquirido</span>
                ) : isNext ? (
                  <button
                    type="button"
                    onClick={handleExpandLandTier}
                    disabled={!rankOk}
                    style={{
                      marginTop: 2, padding: '0.24rem 0.5rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, cursor: rankOk ? 'pointer' : 'not-allowed',
                      border: rankOk ? '1px solid rgba(250,204,21,0.65)' : '1px solid rgba(148,163,184,0.3)',
                      background: rankOk ? (coinsOk ? 'rgba(234,179,8,0.25)' : 'rgba(239,68,68,0.2)') : 'rgba(30,41,59,0.6)',
                      color: rankOk ? '#fde68a' : '#94a3b8',
                    }}
                  >
                    {rankOk ? `🛒 Comprar (${t.coinsCost} 🪙)` : `🔒 Requer ${req.rankName}`}
                  </button>
                ) : (
                  <span style={{ color: '#64748b', fontSize: '0.66rem' }}>🔒 Compre o lote anterior primeiro ({t.coinsCost} 🪙)</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderBuildToolbar = (inFullscreen = false) => (
    <div
      style={{
        pointerEvents: 'auto',
        marginTop: inFullscreen ? 0 : 6,
        background: inFullscreen ? 'rgba(14, 116, 144, 0.88)' : 'rgba(14, 116, 144, 0.22)',
        backdropFilter: inFullscreen ? 'blur(10px)' : undefined,
        border: '1px solid rgba(56,189,248,0.55)',
        borderRadius: 10,
        padding: '7px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <span style={{ fontSize: '0.73rem', fontWeight: 800, color: '#e0f2fe' }}>
          🏗️ Construtor ({currentLandSpec.hectares} ha · ⏸️ Simulação pausada) {movingStructureId ? `· ✋ "${movingStructureLabel}" (verde = livre · vermelho = bloqueado · R/↻: Girar · Dir/Esc: Cancelar)` : '· 🖱️ Esq: Selecionar/Arrastar/Construir · R/↻: Girar · 🖱️ Dir: Câmera · WASD: Terreno'}
        </span>
        <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {movingStructureId && (
            <button type="button" onClick={handleRotateSelectedStructure} style={{ padding: '0.14rem 0.48rem', borderRadius: 6, background: 'rgba(250,204,21,0.24)', border: '1px solid rgba(250,204,21,0.6)', color: '#fde047', fontSize: '0.68rem', cursor: 'pointer', fontWeight: 700 }}>
              ↻ Girar 90° (R)
            </button>
          )}
          {penLevel > 0 && !layoutDoc.legacyPenDissolved && (
            <button type="button" onClick={handleDissolveLegacyPen} title="Transformar o cercado agrupado em peças individuais para fazer em L, retangular ou expandir" style={{ padding: '0.14rem 0.48rem', borderRadius: 6, background: 'rgba(168,85,247,0.24)', border: '1px solid rgba(168,85,247,0.55)', color: '#e9d5ff', fontSize: '0.68rem', cursor: 'pointer', fontWeight: 700 }}>
              ✂️ Desagrupar Cercado
            </button>
          )}
          {isStaffAccount && (
            <button type="button" onClick={() => setStaffSimulateStudent(v => !v)} title="Alternar entre criação livre de Staff e simulação real como aluno (exigindo materiais/moedas)" style={{ padding: '0.14rem 0.48rem', borderRadius: 6, background: staffFreeMode ? 'rgba(34,197,94,0.24)' : 'rgba(245,158,11,0.24)', border: staffFreeMode ? '1px solid rgba(34,197,94,0.55)' : '1px solid rgba(245,158,11,0.55)', color: staffFreeMode ? '#86efac' : '#fde68a', fontSize: '0.68rem', cursor: 'pointer', fontWeight: 700 }}>
              {staffFreeMode ? '🧪 Staff: Livre' : '🎓 Simulando Aluno'}
            </button>
          )}
          {movingStructureId && (
            <button type="button" onClick={() => { setMovingStructureId(null); setMovingStructureLabel(''); }} style={{ padding: '0.14rem 0.45rem', borderRadius: 6, background: 'rgba(239,68,68,0.28)', border: '1px solid rgba(239,68,68,0.55)', color: '#fecaca', fontSize: '0.68rem', cursor: 'pointer', fontWeight: 700 }}>
              Cancelar mover
            </button>
          )}
          <button type="button" onClick={() => { setBuildMode(false); setMovingStructureId(null); }} style={{ padding: '0.14rem 0.45rem', borderRadius: 6, background: 'rgba(15,23,42,0.45)', border: '1px solid rgba(148,163,184,0.45)', color: '#e2e8f0', fontSize: '0.68rem', cursor: 'pointer', fontWeight: 700 }}>
            ✕ Fechar Construtor
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxHeight: inFullscreen ? 110 : undefined, overflowY: inFullscreen ? 'auto' : undefined }}>
        {BUILD_TOOLS.map(tl => {
          const active = buildTool === tl.id && !movingStructureId;
          const cStr = [
            tl.cost.woodLogs ? `${tl.cost.woodLogs}🪵` : '',
            tl.cost.stones ? `${tl.cost.stones}🪨` : '',
            tl.cost.branches ? `${tl.cost.branches}🌿` : '',
            tl.cost.strawHandfuls ? `${tl.cost.strawHandfuls}🌾` : '',
            tl.coins ? `${tl.coins}🪙` : '',
          ].filter(Boolean).join(' ');
          return (
            <button
              key={tl.id}
              type="button"
              title={tl.hint}
              onClick={() => { setMovingStructureId(null); setBuildTool(tl.id); }}
              style={{
                padding: '0.2rem 0.5rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.69rem', fontWeight: 700,
                border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.35)',
                background: active ? 'rgba(56,189,248,0.34)' : 'rgba(15,23,42,0.6)',
                color: active ? '#ffffff' : '#cbd5e1',
              }}
            >
              {tl.label}{cStr ? ` (${cStr})` : ''}
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderPetsMasterDetail = (compactFullscreen = false) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(175px, 215px) 1fr', gap: 12 }}>
      {/* Lista de pets */}
      <div data-tour-id={compactFullscreen ? undefined : 'tour-pet-list'} style={{ background: 'rgba(0,0,0,0.25)', borderRadius: 10, padding: 10, maxHeight: compactFullscreen ? 310 : 360, overflowY: 'auto' }}>
        {loading ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Carregando…</div>
          : pets.filter(p => p.state !== 'ran_away').length === 0 ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nenhum animal ativo no rancho.</div>
          : pets.filter(p => p.state !== 'ran_away').map(p => {
            const c = computed.get(p.id);
            const life = computePetLifeState(p, nowTick);
            const isOrphan = life.isDependentBaby && !getActiveMotherForBaby(p, pets, nowTick);
            const nursing = getDependentBabiesForMother(p, pets, nowTick).length > 0;
            const on = p.id === selectedId;
            return (
              <button key={p.id} onClick={() => setSelectedId(p.id)} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 6, padding: '0.5rem', borderRadius: 8, marginBottom: 6, cursor: 'pointer', border: on ? '1px solid var(--accent-primary)' : '1px solid var(--border-glass)', background: on ? 'rgba(59,130,246,0.18)' : 'transparent', color: 'var(--text-primary)' }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{life.stageEmoji} {p.name || p.species_name || 'Pet'}</span>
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
        {isStaffAccount && ranAwayPets.length > 0 && (
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#fde68a', marginBottom: 6 }}>
              🛠️ [Staff] Fugidos ({ranAwayPets.length})
            </div>
            {ranAwayPets.map(rp => (
              <div key={`ra_${rp.id}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '0.35rem 0.45rem', borderRadius: 6, background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)', marginBottom: 4 }}>
                <span style={{ fontSize: '0.72rem', color: '#fef3c7', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {rp.name || rp.species_name}
                </span>
                <button
                  type="button"
                  onClick={() => handleStaffRestorePet(rp)}
                  style={{ padding: '0.18rem 0.45rem', borderRadius: 5, background: 'rgba(34,197,94,0.22)', border: '1px solid rgba(34,197,94,0.55)', color: '#86efac', fontSize: '0.66rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                >
                  Restaurar
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Detalhes do pet selecionado */}
      <div>
        {!selected ? <div style={{ color: 'var(--text-secondary)' }}>Nenhum animal ativo selecionado no rancho.</div> : (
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

              <div data-tour-id={compactFullscreen ? undefined : 'tour-pet-bars'}>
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
                  if (bar.key === 'training') return <div key={bar.key}>{heartBar(selected.training || 0, bar.color, bar.Icon, bar.label, false, bar.key)}</div>;
                  return sc ? <div key={bar.key}>{heartBar((sc as any)[bar.key] ?? 0, bar.color, bar.Icon, bar.label, false, bar.key)}</div> : null;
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
              </div>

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
                              <button onClick={doBottleFeedOrphan} style={{ padding: '0.24rem 0.55rem', borderRadius: 7, background: 'rgba(244,63,94,0.32)', border: '1px solid rgba(251,113,133,0.7)', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}>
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

              <div data-tour-id={compactFullscreen ? undefined : 'tour-pet-actions'}>{renderActionButtons(false)}</div>
            </div>

            {/* Coluna Direita: Personalização + Produção / Reprodução / Bazar + Histórico */}
            <div data-tour-id={compactFullscreen ? undefined : 'tour-pet-right'} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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

              {!compactFullscreen && renderHistoryPanel(false)}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const renderContextEntityPanel = () => {
    if (!contextEntity || buildMode) return null;

    const panelBoxStyle: React.CSSProperties = {
      position: 'absolute',
      left: 12,
      bottom: isFullscreen ? 82 : 10,
      zIndex: 28,
      width: 'min(470px, calc(100% - 134px))',
      maxHeight: isFullscreen ? '46vh' : 240,
      overflowY: 'auto',
      background: 'rgba(15, 23, 42, 0.94)',
      backdropFilter: 'blur(14px)',
      border: '1px solid rgba(148, 163, 184, 0.38)',
      borderRadius: 12,
      padding: '10px 12px',
      boxShadow: '0 16px 40px rgba(0, 0, 0, 0.65)',
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
    };

    const closeBtn = (
      <button
        type="button"
        onClick={() => { setContextEntity(null); if (contextEntity.kind === 'pet') setSelectedId(null); }}
        style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(148,163,184,0.3)', borderRadius: 6, color: '#cbd5e1', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.45rem' }}
      >
        ✕ Fechar
      </button>
    );

    if (contextEntity.kind === 'pet') {
      const pet = pets.find(p => p.id === contextEntity.petId && p.state !== 'dead' && p.state !== 'ran_away');
      if (!pet) return null;
      const pComp = computed.get(pet.id);
      const life = computePetLifeState(pet, nowTick);
      const pGender = resolvePetGender(pet.id, pet.stats?.appearance);
      return (
        <div style={{ ...panelBoxStyle, borderColor: 'rgba(250, 204, 21, 0.48)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid rgba(148,163,184,0.18)', paddingBottom: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.84rem', color: '#f8fafc' }}>
                {life.stageEmoji} {pet.name || pet.species_name}
              </strong>
              <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.42rem', borderRadius: 999, background: pGender === 'female' ? 'rgba(236,72,153,0.18)' : 'rgba(56,189,248,0.18)', color: pGender === 'female' ? '#f472b6' : '#7dd3fc', fontWeight: 700 }}>
                {pGender === 'female' ? '♀️ Fêmea' : '♂️ Macho'}
              </span>
              <span style={{ fontSize: '0.68rem', color: '#ec4899', fontWeight: 700 }}>
                ❤️ Nv.{pet.relationship} · {relationshipName(pet.relationship)}
              </span>
              {pet.stats?.appearance?.accessory && pet.stats.appearance.accessory !== 'none' && (
                <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.42rem', borderRadius: 999, background: 'rgba(168,85,247,0.18)', border: '1px solid rgba(168,85,247,0.45)', color: '#e9d5ff', fontWeight: 700 }}>
                  🎀 {PET_ACCESSORY_OPTIONS.find(o => o.id === pet.stats?.appearance?.accessory)?.label || pet.stats.appearance.accessory}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(pet.id);
                  setContextEntity(null);
                  if (isFullscreen) setFullscreenPanelTab('pet');
                  else {
                    const el = document.querySelector('[data-tour-id="tour-pet-list"]');
                    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                }}
                style={{ padding: '0.16rem 0.48rem', borderRadius: 6, background: 'rgba(59,130,246,0.2)', border: '1px solid rgba(59,130,246,0.5)', color: '#93c5fd', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🐾 Detalhes / Skin
              </button>
              {closeBtn}
            </div>
          </div>

          {pComp && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(96px, 1fr))', gap: '4px 10px' }}>
              {BARS.slice(0, 6).map(b => (
                <div key={b.key}>{heartBar((pComp as any)[b.key] ?? 0, b.color, b.Icon, b.label, true, b.key)}</div>
              ))}
            </div>
          )}

          {pComp && pComp.stress >= 25 && (
            <div style={{ fontSize: '0.68rem', color: pComp.stress >= 50 ? '#fca5a5' : '#fde047', fontWeight: 700 }}>
              {pComp.stress >= 50 ? '😠 Alerta de Estresse / Surto:' : '😐 Desconforto:'} {Math.round(pComp.stress)}% — garanta comida, água, socialização e palha limpa ({Math.round(hayFreshness)}%).
            </div>
          )}

          {renderActionButtons(true)}
        </div>
      );
    }

    if (contextEntity.kind === 'farmer') {
      return (
        <div style={{ ...panelBoxStyle, borderColor: 'rgba(56, 189, 248, 0.48)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid rgba(148,163,184,0.18)', paddingBottom: 6 }}>
            <strong style={{ fontSize: '0.84rem', color: '#f8fafc' }}>
              👨‍🌾 {userData?.name || 'Fazendeiro(a)'} · {farmerRoutine.isWorkingHours ? 'Em Expediente' : 'Descansando'}
            </strong>
            {closeBtn}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: '0.73rem', alignItems: 'center' }}>
            <span style={{ padding: '0.2rem 0.55rem', borderRadius: 8, border: `1px solid ${moodProfile.color}66`, background: `${moodProfile.color}1a`, color: moodProfile.color, fontWeight: 700 }}>
              {moodProfile.emoji} Humor: {moodProfile.label} ({moodProfile.score >= 0 ? '+' : ''}{moodProfile.score}) · Vel. {Math.round(moodProfile.workSpeedMult * 100)}%
            </span>
            <span style={{ padding: '0.2rem 0.55rem', borderRadius: 8, background: 'rgba(34,197,94,0.14)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontWeight: 700 }}>
              🌱 Lavoura Nv.{farmingSkill.level} ({farmState.farmingXp || 0} XP)
            </span>
          </div>
          {moodProfile.reasons.length > 0 && (
            <div style={{ fontSize: '0.68rem', color: '#cbd5e1' }}>
              {moodProfile.reasons.slice(0, 3).join(' · ')}
            </div>
          )}
          {!visitorMode && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setWorkOutfit(v => !v)}
                style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: '1px solid rgba(234,179,8,0.45)', background: workOutfit ? 'rgba(234,179,8,0.2)' : 'rgba(255,255,255,0.06)', color: workOutfit ? '#fde68a' : '#e2e8f0', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
              >
                {workOutfit ? '🧑‍🌾 Roupa de Roça (Ativa)' : '👕 Roupa Comum (Trocar p/ Roça)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextEntity(null);
                  if (isFullscreen) setFullscreenPanelTab('land');
                  else setShowLandPanel(v => !v);
                }}
                style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: '1px solid rgba(250,204,21,0.45)', background: 'rgba(250,204,21,0.14)', color: '#fde68a', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🗺️ Terras ({currentLandSpec.hectares} ha)
              </button>
              {farmerInsideHouse && (
                <button
                  type="button"
                  onClick={() => setKnockTriggerId(x => x + 1)}
                  style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: '1px solid rgba(245,158,11,0.5)', background: 'rgba(245,158,11,0.18)', color: '#fde68a', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  🚪 Bater na Porta
                </button>
              )}
              {pets.filter(p => !p.equipped && p.state === 'ranch').length > 0 && (
                <button
                  type="button"
                  onClick={() => { setShooTriggerId(x => x + 1); setMsg('📣 Afastando os bichos das estruturas...'); }}
                  style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: '1px solid rgba(168,85,247,0.45)', background: 'rgba(168,85,247,0.16)', color: '#e9d5ff', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  📣 Afastar Bichos
                </button>
              )}
              {isStaffAccount && (
                <button
                  type="button"
                  onClick={() => setStaffSimulateStudent(v => !v)}
                  style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: staffFreeMode ? '1px solid rgba(34,197,94,0.5)' : '1px solid rgba(245,158,11,0.5)', background: staffFreeMode ? 'rgba(34,197,94,0.18)' : 'rgba(245,158,11,0.18)', color: staffFreeMode ? '#86efac' : '#fde68a', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  {staffFreeMode ? '🧪 Staff Livre (Ativo)' : '🎓 Simulando Aluno'}
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (contextEntity.kind === 'caretaker') {
      const working = activeCaretaker ? (resolveWorkingCaretakerNpc(activeCaretaker) || activeCaretaker) : null;
      const status = activeCaretaker ? getCaretakerWorkStatus(activeCaretaker, nowTick) : null;
      return (
        <div style={{ ...panelBoxStyle, borderColor: 'rgba(16, 185, 129, 0.5)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid rgba(148,163,184,0.18)', paddingBottom: 6 }}>
            <strong style={{ fontSize: '0.84rem', color: '#6ee7b7' }}>
              {activeCaretaker ? `🧑‍🌾 ${working?.name} (${activeCaretaker.medicalLeave ? 'Substituto Médico' : 'Cuidador(a) Contratado(a)'})` : '📰 Classificados de Cuidadores'}
            </strong>
            {closeBtn}
          </div>
          {!activeCaretaker ? (
            <div style={{ fontSize: '0.74rem', color: '#cbd5e1' }}>
              Você ainda não contratou um(a) cuidador(a) para ajudar nos cuidados dos bichos e da horta enquanto estiver fora.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.73rem', color: '#e2e8f0' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.45)', color: '#6ee7b7', fontWeight: 700 }}>
                  ⏰ Expediente: 05h30 – 19h30
                </span>
                {status && <span style={{ color: '#fde68a', fontWeight: 600 }}>{status.statusNote}</span>}
              </div>
              {working?.bio && <div style={{ color: '#cbd5e1', fontStyle: 'italic' }}>"{working.bio}"</div>}
              {Array.isArray(working?.traits) && working.traits.length > 0 && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {working.traits.map((t: any, idx: number) => (
                    <span key={idx} style={{ fontSize: '0.67rem', padding: '0.12rem 0.42rem', borderRadius: 6, background: t.polarity === 'negative' ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)', color: t.polarity === 'negative' ? '#fca5a5' : '#86efac' }}>
                      {t.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {!visitorMode && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => { setContextEntity(null); setShowCaretakerModal(true); }}
                style={{ padding: '0.3rem 0.65rem', borderRadius: 7, background: 'rgba(16,185,129,0.22)', border: '1px solid rgba(16,185,129,0.55)', color: '#6ee7b7', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer' }}
              >
                <Newspaper size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                {activeCaretaker ? 'Gerenciar Contrato / Classificados' : 'Abrir Diário Rural (Contratar)'}
              </button>
            </div>
          )}
        </div>
      );
    }

    // kind === 'structure'
    const sid = contextEntity.structId;
    const meta = getStructureCatalogMeta(sid);
    const lvl = meta.upgradeKind ? Math.max(1, equipLevel(meta.upgradeKind)) : 1;
    const maxHp = getStructureMaxHp(sid, lvl);
    const hpRec = farmState.structureHp?.[sid];
    const curHp = hpRec ? Math.min(maxHp, Math.max(0, hpRec.hp)) : maxHp;
    const hpPct = Math.round((curHp / Math.max(1, maxHp)) * 100);
    const hpColor = hpPct <= 30 ? '#ef4444' : hpPct <= 60 ? '#f59e0b' : '#22c55e';
    const repairCost = getStructureRepairCost(sid, curHp, maxHp);
    const repairParts = [
      repairCost.woodLogs ? `${repairCost.woodLogs}🪵` : '',
      repairCost.stones ? `${repairCost.stones}🪨` : '',
      repairCost.strawHandfuls ? `${repairCost.strawHandfuls}🌾` : '',
      repairCost.coins ? `${repairCost.coins}🪙` : '',
    ].filter(Boolean).join(' ');

    const isFoodTrough = sid.includes('food_trough');
    const isWaterTrough = sid.includes('water_trough');
    const isPump = sid.includes('pump');
    const isHay = sid.includes('hay');
    const isCompost = sid.includes('compost');
    const isHorta = sid.includes('horta');
    const isStock = sid.includes('stock');
    const isPen = sid === 'primary_pen' || sid.startsWith('fence_');
    const isHouse = sid === 'primary_house';
    const plantedUnfert = isCompost
      ? farmState.slots.slice(0, hortaSlotsCount).filter(s => (s.state === 'planted' || s.state === 'tilled') && !s.fertilized)
      : [];

    return (
      <div style={{ ...panelBoxStyle, borderColor: hpPct < 35 ? 'rgba(239,68,68,0.6)' : 'rgba(148,163,184,0.45)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, borderBottom: '1px solid rgba(148,163,184,0.18)', paddingBottom: 6 }}>
          <strong style={{ fontSize: '0.84rem', color: '#f8fafc' }}>
            {meta.icon} {meta.title || contextEntity.label} <span style={{ fontSize: '0.72rem', color: '#fbbf24' }}>· Nv.{lvl}</span>
          </strong>
          {closeBtn}
        </div>
        <div style={{ fontSize: '0.72rem', color: '#cbd5e1', lineHeight: 1.35 }}>{meta.description}</div>

        {/* Barra de Integridade (HP) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#cbd5e1' }}>
            <span>🛡️ Integridade / Conservação {meta.indoorProtected && lvl >= 3 ? '(Abrigo Nv.3 protegido)' : '(Desgaste climático & surtos)'}</span>
            <b style={{ color: hpColor }}>{Math.round(curHp)}/{maxHp} HP ({hpPct}%)</b>
          </div>
          <div style={{ height: 7, borderRadius: 4, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
            <div style={{ width: `${hpPct}%`, height: '100%', background: hpColor, transition: 'width .25s' }} />
          </div>
        </div>

        {/* Status atual do objeto */}
        <div style={{ fontSize: '0.72rem', color: '#e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {isFoodTrough && <span>🍽️ Ração atual no cocho: <b style={{ color: '#fbbf24' }}>{Math.round(foodLevel)}%</b></span>}
          {isWaterTrough && <span>💧 Água no bebedouro: <b style={{ color: '#38bdf8' }}>{Math.round(waterLevel)}%</b></span>}
          {isHay && <span>🌾 Frescor atual da palha: <b style={{ color: hayFreshness < 30 ? '#fca5a5' : '#86efac' }}>{Math.round(hayFreshness)}%</b></span>}
          {isCompost && <span>♻️ Composto acumulado: <b>{(farmState.poopStored || 0) + (farmState.spoiledCount || 0)}</b> · Adubo pronto: <b style={{ color: '#bef264' }}>{farmState.fertilizerCount || 0}</b></span>}
          {isHorta && <span>🌱 Lotes plantados: <b style={{ color: '#86efac' }}>{farmState.slots.slice(0, hortaSlotsCount).filter(s => s.state === 'planted').length}/{hortaSlotsCount}</b></span>}
          {isStock && <span>📦 Itens colhidos guardados: <b style={{ color: '#fde68a' }}>{(farmState.harvestStock || []).reduce((s, e) => s + e.quantity, 0)} unid.</b></span>}
          {isPen && <span>🚪 Porteira: <b style={{ color: farmState.gateOpen ? '#fde047' : '#86efac' }}>{farmState.gateOpen ? 'Aberta (bichos podem pastar)' : 'Fechada (segura)'}</b></span>}
          {isHouse && <span>🏠 Expediente: 05h30–20h00 · Clique na porta quando dormindo para chamar o fazendeiro.</span>}
        </div>

        {/* Ações exclusivas deste objeto */}
        {!visitorMode && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {curHp < maxHp * 0.99 && (
              <button
                type="button"
                onClick={() => handleRepairStructure(sid, lvl)}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(34,197,94,0.2)', border: '1px solid rgba(34,197,94,0.55)', color: '#86efac', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🔧 Reparar ({staffFreeMode ? 'Staff Livre' : repairParts})
              </button>
            )}
            {meta.upgradeKind && equipLevel(meta.upgradeKind) > 0 && equipLevel(meta.upgradeKind) < 3 && (
              <button
                type="button"
                onClick={() => handleUpgradeStructure(meta.upgradeKind!, meta.title)}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(168,85,247,0.22)', border: '1px solid rgba(168,85,247,0.55)', color: '#e9d5ff', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                ⬆️ Evoluir p/ Nv.{equipLevel(meta.upgradeKind) + 1}
              </button>
            )}
            {isFoodTrough && (feedItems[0] || (farmState.harvestStock || [])[0]) && (
              <button
                type="button"
                onClick={() => {
                  if (feedItems[0]) refillFoodTrough(feedItems[0]);
                  else {
                    const st0 = farmState.harvestStock[0];
                    refillFoodTrough({ itemId: st0.itemId, title: st0.itemTitle, feedHours: st0.feedHours, userItemId: st0.key }, true);
                  }
                }}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.5)', color: '#fde68a', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🍽️ Encher Cocho ({feedItems[0]?.title || farmState.harvestStock[0]?.itemTitle})
              </button>
            )}
            {(isWaterTrough || isPump) && hasWater && hasWaterPump && waterLevel < 99 && (
              <button
                type="button"
                onClick={() => doRefillWaterTrough('pump')}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(6,182,212,0.22)', border: '1px solid rgba(34,211,238,0.55)', color: '#67e8f9', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🚰 Bombear Água p/ Bebedouro
              </button>
            )}
            {isWaterTrough && !hasWaterPump && waterItems[0] && waterLevel < 99 && (
              <button
                type="button"
                onClick={() => doRefillWaterTrough('item', waterItems[0])}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(59,130,246,0.2)', border: '1px solid rgba(59,130,246,0.5)', color: '#93c5fd', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                💧 Usar {waterItems[0].title}
              </button>
            )}
            {isHay && hayFreshness < 90 && (
              <button
                type="button"
                onClick={replaceHayBedding}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(234,179,8,0.2)', border: '1px solid rgba(234,179,8,0.5)', color: '#fde68a', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🌾 Trocar Palha Fresca
              </button>
            )}
            {isCompost && ((farmState.poopStored || 0) + (farmState.spoiledCount || 0) > 0) && (
              <button
                type="button"
                onClick={handleConvertCompost}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(132,204,22,0.22)', border: '1px solid rgba(132,204,22,0.55)', color: '#bef264', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                ⚗️ Converter em Adubo
              </button>
            )}
            {isCompost && (farmState.fertilizerCount || 0) > 0 && plantedUnfert.slice(0, 3).map(sl => (
              <button
                key={`cf_${sl.index}`}
                type="button"
                onClick={() => triggerFarmSlotAction(sl.index, 'fertilize')}
                style={{ padding: '0.24rem 0.52rem', borderRadius: 7, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.5)', color: '#86efac', fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer' }}
              >
                ♻️ Adubar Lote #{sl.index + 1}
              </button>
            ))}
            {(isHorta || isStock) && (
              <button
                type="button"
                onClick={() => { setContextEntity(null); setFullscreenPanelTab('none'); setShowFarmDrawer(true); }}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(34,197,94,0.22)', border: '1px solid rgba(34,197,94,0.5)', color: '#86efac', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                {isHorta ? '🌱 Abrir Painel da Horta' : '📦 Ver Estoque & Vendas'}
              </button>
            )}
            {isPen && penLevel > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleToggleGate}
                  style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.5)', color: '#fde047', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  🚪 {farmState.gateOpen ? 'Fechar Porteira' : 'Abrir Porteira'}
                </button>
                {farmState.gateOpen && (
                  <button
                    type="button"
                    onClick={handleTriggerHerding}
                    style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(56,189,248,0.18)', border: '1px solid rgba(56,189,248,0.5)', color: '#7dd3fc', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    🐕 Recolher Rebanho
                  </button>
                )}
                {!layoutDoc.legacyPenDissolved && (
                  <button
                    type="button"
                    onClick={handleDissolveLegacyPen}
                    style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(168,85,247,0.18)', border: '1px solid rgba(168,85,247,0.45)', color: '#e9d5ff', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    ✂️ Desagrupar Cercado
                  </button>
                )}
              </>
            )}
            {isHouse && farmerInsideHouse && (
              <button
                type="button"
                onClick={() => setKnockTriggerId(x => x + 1)}
                style={{ padding: '0.26rem 0.58rem', borderRadius: 7, background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.5)', color: '#fde68a', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🚪 Bater na Porta
              </button>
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
            {!visitorMode && (
              <>
                {penLevel > 0 && farmState.gateOpen && (
                  <button
                    onClick={handleTriggerHerding}
                    title="Porteira aberta! Clique para recolher os animais de volta ao cercado"
                    style={{
                      padding: '0.3rem 0.6rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
                      border: '1px solid rgba(250,204,21,0.55)', background: 'rgba(250,204,21,0.2)', color: '#fde047',
                    }}
                  >
                    🐕 Porteira Aberta · Recolher
                  </button>
                )}
                <button
                  data-tour-id="tour-classifieds"
                  onClick={() => {
                    if (activeCaretaker) {
                      setContextEntity(prev => prev?.kind === 'caretaker' ? null : { kind: 'caretaker' });
                    } else {
                      setShowCaretakerModal(true);
                    }
                  }}
                  title={activeCaretaker ? 'Ver detalhes, horário de chegada e expediente do(a) cuidador(a)' : 'Diário Rural — Contratar cuidador(a) para o Rancho'}
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(16,185,129,0.48)', background: activeCaretaker ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.1)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Newspaper size={14} /> {activeCaretaker ? `🧑‍🌾 ${(resolveWorkingCaretakerNpc(activeCaretaker) || activeCaretaker).name} · 05h30–19h30${activeCaretaker.medicalLeave ? ' (Subst.)' : ''}` : 'Classificados'}
                </button>
                <button
                  onClick={() => {
                    if (isFullscreen) {
                      setContextEntity(null);
                      setFullscreenPanelTab(t => t === 'land' ? 'none' : 'land');
                    } else {
                      setShowLandPanel(v => !v);
                    }
                  }}
                  title="Ver hectares do terreno e expandir lotes conforme patente e moedas"
                  style={{
                    padding: '0.3rem 0.58rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
                    border: (isFullscreen ? fullscreenPanelTab === 'land' : showLandPanel) ? '1px solid #facc15' : '1px solid rgba(250,204,21,0.42)',
                    background: (isFullscreen ? fullscreenPanelTab === 'land' : showLandPanel) ? 'rgba(250,204,21,0.24)' : 'rgba(250,204,21,0.1)',
                    color: '#fde68a',
                  }}
                >
                  🗺️ {currentLandSpec.hectares} ha
                </button>
                <button
                  onClick={() => {
                    setBuildMode(v => {
                      const next = !v;
                      if (next) setContextEntity(null);
                      if (!next) { setMovingStructureId(null); setMovingStructureLabel(''); }
                      return next;
                    });
                  }}
                  title="Construir casa peça por peça, desenhar cercados/porteiras/hortas no grid ou mover estruturas existentes"
                  style={{
                    padding: '0.3rem 0.62rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700,
                    border: buildMode ? '1px solid #38bdf8' : '1px solid var(--border-glass)',
                    background: buildMode ? 'rgba(56,189,248,0.24)' : 'rgba(255,255,255,0.06)',
                    color: buildMode ? '#7dd3fc' : 'var(--text-secondary)',
                  }}
                >
                  {buildMode ? '✅ Fechar Construtor' : '🏗️ Construir / Editar'}
                </button>
                <button
                  onClick={() => { toggleFullscreen(false); setTutorialStep(0); setTutorialOpen(true); }}
                  title="Ver tutorial interativo completo do Rancho"
                  style={{ padding: '0.3rem 0.58rem', borderRadius: 8, border: '1px solid rgba(250,204,21,0.45)', background: 'rgba(250,204,21,0.14)', color: '#fde047', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <HelpCircle size={14} /> <span>Tutorial</span>
                </button>
                <button
                  onClick={async () => {
                    const hasBeacon = Boolean(materialsDoc.entryBeacon);
                    const tgt = latestCamTargetRef.current || { x: 0, y: 0.9, z: 0 };
                    const nextDoc: RanchMaterialsDoc = {
                      ...materialsDoc,
                      entryBeacon: hasBeacon ? null : { x: Number(tgt.x.toFixed(2)), z: Number(tgt.z.toFixed(2)) },
                    };
                    setMaterialsDoc(nextDoc);
                    await saveRanchMaterials(uid, tenantId, nextDoc);
                    setMsg(hasBeacon ? '📍 Sinalizador removido (usará o último ponto visto).' : '📍 Sinalizador de entrada fixado neste local da câmera!');
                  }}
                  title="Fixar ponto focal inicial ao entrar no rancho (ou usar último ponto visto)"
                  style={{ padding: '0.3rem 0.55rem', borderRadius: 8, border: materialsDoc.entryBeacon ? '1px solid rgba(239,68,68,0.55)' : '1px solid var(--border-glass)', background: materialsDoc.entryBeacon ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.06)', color: materialsDoc.entryBeacon ? '#fecaca' : 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}
                >
                  {materialsDoc.entryBeacon ? '📍 Entrada Fixa' : '📍 Marcar Entrada'}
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
              onClick={() => toggleFullscreen()}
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
        <div data-tour-id="tour-ranch-3d" style={{ flex: isFullscreen ? 1 : '0 0 auto', minHeight: 0, position: 'relative' }}>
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
            gateOpen={Boolean(farmState.gateOpen)}
            herdTriggerId={herdTriggerId}
            cameraFocus={cameraFocus}
            careCommand={careCommand}
            structureHp={farmState.structureHp || {}}
            onSelectPet={(id) => {
              setSelectedId(id);
              setFullscreenPanelTab('none');
              setShowFarmDrawer(false);
              setContextEntity(id ? { kind: 'pet', petId: id } : null);
            }}
            onSelectStructure={(structId, label) => {
              setFullscreenPanelTab('none');
              setShowFarmDrawer(false);
              setContextEntity({ kind: 'structure', structId, label });
            }}
            onSelectFarmer={() => {
              setFullscreenPanelTab('none');
              setShowFarmDrawer(false);
              setContextEntity({ kind: 'farmer' });
            }}
            onSelectCaretaker={() => {
              setFullscreenPanelTab('none');
              setShowFarmDrawer(false);
              setContextEntity({ kind: 'caretaker' });
            }}
            onClearFocus={() => {
              setContextEntity(null);
              setSelectedId(null);
            }}
            onStructureDamaged={handleStructureDamaged}
            onGateStateChange={handleGateStateChange}
            onToggleGateClick={handleToggleGate}
            onCropEatenByPet={handleCropEatenByPet}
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
            onOwnerFarmTend={(kind: 'water' | 'till', slotIndex: number) => {
              if (visitorMode || !uid) return;
              const nowIso = new Date(getRealUtcMs()).toISOString();
              const slot = farmState.slots[slotIndex];
              if (!slot) return;
              if (kind === 'water' && slot.state === 'planted' && !slot.watered) {
                const nextSlots = farmState.slots.map(s => s.index === slotIndex ? { ...s, watered: true, wateredAt: nowIso } : s);
                const ns = { ...farmState, slots: nextSlots };
                setFarmState(ns);
                saveRanchFarmState(uid, tenantId, ns).catch(() => {});
              } else if (kind === 'till' && slot.state === 'raw') {
                const nextSlots = farmState.slots.map(s => s.index === slotIndex ? { ...s, state: 'tilled' as const, soilQuality: Math.min(1.25, 1.0 + farmingSkill.level * 0.03) } : s);
                const ns = { ...farmState, slots: nextSlots, farmingXp: (farmState.farmingXp || 0) + 2 };
                setFarmState(ns);
                saveRanchFarmState(uid, tenantId, ns).catch(() => {});
              }
            }}
            onPetPoop={handleAutonomousPoop}
            onPetClean={handleAutonomousClean}
            onCompostDeposit={handleCompostDeposit}
            onPetMentored={handlePetMentored}
            onCareStep={handleCareStep}
            onCareComplete={handleCareComplete}
            onCropSlotClick={handleCropSlotClick}
            onWaterActionClick={handleWaterActionClick}
            stagingItems={materialsDoc.stagingQueue || []}
            scatteredCollectibles={materialsDoc.scatteredCollectibles || []}
            entryBeacon={materialsDoc.entryBeacon || null}
            initialCameraTarget={materialsDoc.lastCameraTarget || null}
            onCameraTargetChange={(pos) => {
              latestCamTargetRef.current = pos;
              if (!visitorMode && uid) {
                const nextDoc = { ...materialsDoc, lastCameraTarget: pos };
                saveRanchMaterials(uid, tenantId, nextDoc).catch(() => {});
              }
            }}
            onClickStagingItem={handleClickStagingItem}
            onClickScatteredMaterial={handleClickScatteredMaterial}
            layoutDoc={layoutDoc}
            isBareStarterLand={ranchItems.length === 0 && !layoutDoc.customized}
            buildMode={buildMode}
            buildTool={buildTool}
            movingStructureId={movingStructureId}
            rotatePreviewNonce={rotateGhostNonce}
            landGridRadius={currentLandSpec.gridRadius}
            landHectares={currentLandSpec.hectares}
            landTierName={currentLandSpec.name}
            shooTriggerId={shooTriggerId}
            knockTriggerId={knockTriggerId}
            moodWorkSpeedMult={moodProfile.workSpeedMult}
            moodScore={moodProfile.score}
            structureLevels={{
              food: equipLevel('food_trough') || 1,
              water: equipLevel('water_trough') || 1,
              hay: equipLevel('hay') || 1,
              bath: equipLevel('bath_station') || 1,
              stock: equipLevel('harvest_stock') || 1,
              breeding: equipLevel('breeding_nest') || 1,
            }}
            onGridCellClick={handleGridCellClick}
            onSelectStructureMove={handleSelectStructureMove}
            onCancelMove={() => {
              setMovingStructureId(null);
              setMovingStructureLabel('');
              setMsg('✅ Posição do objeto mantida!');
            }}
            onBlockedEdit={(reason) => setMsg(reason)}
            onHouseDoorKnock={(wasDreaming) => {
              markSleepDisruptedStart(uid, tenantId, getRealUtcMs()).then(() => setMoodBump(x => x + 1)).catch(() => {});
              recordMoodEvent(uid, tenantId, wasDreaming ? 'woken_dream' : 'woken_knock').then(() => setMoodBump(x => x + 1)).catch(() => {});
              setMsg(wasDreaming ? '😠 Você acordou o fazendeiro de pijama bem no meio de um sonho! Cada hora sem dormir vai pesar no humor.' : '😡 Você acordou o fazendeiro de pijama! O tempo sem dormir na madrugada vai afetar o humor.');
            }}
            onFarmerSleepResumed={() => {
              if (visitorMode || !uid) return;
              markSleepResumed(uid, tenantId, getRealUtcMs()).then(() => setMoodBump(x => x + 1)).catch(() => {});
            }}
            onFarmerInsideChange={setFarmerInsideHouse}
            onToggleCustomGate={handleToggleCustomGate}
            height={isFullscreen ? '100%' : 275}
          />

          {/* Modal contextual exclusivo ao clicar em Pet, Objeto, Fazendeiro ou Cuidador */}
          {renderContextEntityPanel()}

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

          {/* Controles flutuantes no modo TELA CHEIA (sempre visíveis + paridade total com modo Normal!) */}
          {isFullscreen && (
            <div style={{ position: 'absolute', left: 12, right: 12, bottom: 12, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none', zIndex: 26 }}>
              {!visitorMode && buildMode && renderBuildToolbar(true)}
              {showFarmDrawer && (
                <div style={{ pointerEvents: 'auto', maxHeight: '40vh', overflowY: 'auto', background: 'rgba(15,23,42,0.94)', backdropFilter: 'blur(12px)', borderRadius: 12, border: '1px solid rgba(34,197,94,0.4)' }}>
                  {renderFarmPanel()}
                </div>
              )}
              {fullscreenPanelTab !== 'none' && (
                <div style={{ pointerEvents: 'auto', maxHeight: '50vh', overflowY: 'auto', background: 'rgba(15,23,42,0.95)', backdropFilter: 'blur(14px)', borderRadius: 12, border: '1px solid rgba(148,163,184,0.35)', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(148,163,184,0.2)', paddingBottom: 6 }}>
                    <strong style={{ fontSize: '0.84rem', color: '#f8fafc' }}>
                      {fullscreenPanelTab === 'pet' ? '🐾 Detalhes, Gestão & Personalização dos Animais'
                        : fullscreenPanelTab === 'history' ? '📜 Histórico do Rancho & dos Animais'
                        : fullscreenPanelTab === 'queue' ? `📋 Fila de Ações Solicitadas (${taskQueue.length})`
                        : fullscreenPanelTab === 'equip' ? `🏠 Instalar Equipamentos & Estruturas (${ranchEquipItems.length})`
                        : fullscreenPanelTab === 'land' ? `🗺️ Terreno & Expansão em Hectares (${currentLandSpec.hectares} ha)`
                        : '🚨 Animais Perdidos & Vizinhos'}
                    </strong>
                    <button onClick={() => setFullscreenPanelTab('none')} style={{ background: 'transparent', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700 }}>✕ Fechar</button>
                  </div>
                  {fullscreenPanelTab === 'pet' && renderPetsMasterDetail(true)}
                  {fullscreenPanelTab === 'history' && renderHistoryPanel(true)}
                  {fullscreenPanelTab === 'queue' && renderTaskQueuePanel(true)}
                  {fullscreenPanelTab === 'strays' && renderStrayBanners()}
                  {fullscreenPanelTab === 'land' && renderLandPanel(true)}
                  {fullscreenPanelTab === 'equip' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>
                        🏗️ Cercado: <b>{penLevel ? `Nv.${penLevel}` : '🔒'}</b> · Banho: <b>{hasBath ? '✅' : '🔒'}</b> · Bomba d'Água: <b>{hasWaterPump ? '✅' : '🔒'}</b> · Horta: <b>{hasHorta ? `Nv.${hortaLevel}` : '🔒'}</b> · Silo: <b>{hasStock ? '✅' : '🔒'}</b> · Composteira: <b>{hasCompost ? '✅' : '🔒'}</b> · Ninho: <b>{hasBreeding ? '✅' : '🔒'}</b>
                      </div>
                      {ranchEquipItems.length === 0 ? (
                        <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Nenhum equipamento de rancho aguardando instalação na mochila.</div>
                      ) : (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {ranchEquipItems.map((it: any) => (
                            <button key={it.userItemId} onClick={() => installEquip(it)} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0.35rem 0.7rem', borderRadius: 8, background: 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.5)', color: '#fde68a', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700 }}>
                              🏠 Instalar {it.title} (nv.{it.level})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.9)', backdropFilter: 'blur(10px)', border: '1px solid rgba(148,163,184,0.28)', borderRadius: 12, padding: '8px 136px 8px 12px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
                {/* Telemetria essencial fixa (sem poluição visual: ações de cada item/animal abrem ao clicar neles) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', color: dayNight.isNight ? '#c7d2fe' : '#fde68a', fontWeight: 700 }}>{dayNight.emoji} {dayNight.brasiliaTimeStr}</span>
                    <span style={{ fontSize: '0.7rem', color: '#e0f2fe' }}>{seasonInfo.emoji} {seasonInfo.name}</span>
                    {weatherDesc && tenantWeather && <span style={{ fontSize: '0.7rem', color: '#c7d2fe' }}>{weatherDesc.emoji} {weatherDesc.label}</span>}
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
                      <button
                        type="button"
                        onClick={() => { setContextEntity(null); setFullscreenPanelTab(t => t === 'queue' ? 'none' : 'queue'); }}
                        style={{ fontSize: '0.68rem', padding: '0.16rem 0.5rem', borderRadius: 999, background: fullscreenPanelTab === 'queue' ? 'rgba(250,204,21,0.34)' : 'rgba(250,204,21,0.2)', border: '1px solid rgba(250,204,21,0.55)', color: '#fde047', fontWeight: 700, cursor: 'pointer' }}
                      >
                        📋 Fila ({taskQueue.length})
                      </button>
                    )}
                    <span style={{ fontSize: '0.72rem', color: foodLevel < 20 ? '#fca5a5' : '#fbbf24' }}>🍽️ Cocho: {Math.round(foodLevel)}%</span>
                    <span style={{ fontSize: '0.72rem', color: waterLevel < 20 ? '#fca5a5' : '#38bdf8' }}>💧 Água: {Math.round(waterLevel)}%</span>
                    {hasHay && (
                      <span style={{ fontSize: '0.72rem', color: hayFreshness < 25 ? '#fca5a5' : hayFreshness < 55 ? '#fde047' : '#86efac' }}>
                        🌾 Palha: {Math.round(hayFreshness)}%
                      </span>
                    )}
                    {activeCaretaker && (
                      <button
                        type="button"
                        onClick={() => setContextEntity(prev => prev?.kind === 'caretaker' ? null : { kind: 'caretaker' })}
                        style={{ fontSize: '0.68rem', padding: '0.12rem 0.48rem', borderRadius: 999, background: activeCaretaker.medicalLeave ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.18)', border: activeCaretaker.medicalLeave ? '1px solid rgba(245,158,11,0.45)' : '1px solid rgba(16,185,129,0.45)', color: activeCaretaker.medicalLeave ? '#fde68a' : '#6ee7b7', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {activeCaretaker.medicalLeave ? '🚑' : '🧑‍🌾'} {(resolveWorkingCaretakerNpc(activeCaretaker) || activeCaretaker).name} · {getCaretakerWorkStatus(activeCaretaker, nowTick).statusNote}
                      </button>
                    )}
                    {!visitorMode && ranchEquipItems.length > 0 && (
                      <button
                        onClick={() => { setContextEntity(null); setFullscreenPanelTab(t => t === 'equip' ? 'none' : 'equip'); }}
                        style={{ padding: '0.2rem 0.52rem', borderRadius: 6, background: fullscreenPanelTab === 'equip' ? 'rgba(234,179,8,0.32)' : 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.55)', color: '#fde68a', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        🏠 Instalar ({ranchEquipItems.length})
                      </button>
                    )}
                    {!visitorMode && (
                      <span style={{ padding: '0.16rem 0.45rem', borderRadius: 6, background: 'rgba(15,23,42,0.55)', border: '1px solid rgba(148,163,184,0.28)', color: '#cbd5e1', fontSize: '0.68rem', fontWeight: 700 }}>
                        🪵{materialsDoc.woodLogs || 0} 🪨{materialsDoc.stones || 0} 🌿{materialsDoc.branches || 0} 🌾{materialsDoc.strawHandfuls || 0}
                      </span>
                    )}
                    {!visitorMode && (materialsDoc.stagingQueue || []).length > 0 && (() => {
                      const stg0 = materialsDoc.stagingQueue[0];
                      const canStore = hasStock && (stg0.kind === 'fruit_crate' || stg0.kind === 'ration_bag');
                      return (
                        <>
                          <button
                            onClick={() => handleClickStagingItem(stg0, 'trough')}
                            style={{ padding: '0.2rem 0.52rem', borderRadius: 6, background: 'rgba(245,158,11,0.24)', border: '1px solid rgba(245,158,11,0.55)', color: '#fde68a', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            📦 Borda ({materialsDoc.stagingQueue.length})
                          </button>
                          {canStore && (
                            <button
                              onClick={() => handleClickStagingItem(stg0, 'stock')}
                              style={{ padding: '0.2rem 0.52rem', borderRadius: 6, background: 'rgba(16,185,129,0.24)', border: '1px solid rgba(16,185,129,0.55)', color: '#6ee7b7', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              🏪 Guardar ({stg0.title})
                            </button>
                          )}
                        </>
                      );
                    })()}
                    {!visitorMode && (straysAtMyRanch.length > 0 || myLostStrays.length > 0) && (
                      <button
                        onClick={() => { setContextEntity(null); setFullscreenPanelTab(t => t === 'strays' ? 'none' : 'strays'); }}
                        style={{ padding: '0.2rem 0.52rem', borderRadius: 6, background: 'rgba(239,68,68,0.24)', border: '1px solid rgba(239,68,68,0.6)', color: '#fecaca', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        🚨 Perdidos ({straysAtMyRanch.length + myLostStrays.length})
                      </button>
                    )}
                    <button
                      onClick={() => { setContextEntity(null); setFullscreenPanelTab(t => t === 'pet' ? 'none' : 'pet'); }}
                      style={{ padding: '0.2rem 0.55rem', borderRadius: 6, background: fullscreenPanelTab === 'pet' ? 'rgba(59,130,246,0.32)' : 'rgba(59,130,246,0.16)', border: '1px solid rgba(59,130,246,0.55)', color: '#93c5fd', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      🐾 Pet & Gestão ({pets.filter(p => p.state !== 'ran_away' && p.state !== 'dead').length})
                    </button>
                    <button
                      onClick={() => { setContextEntity(null); setFullscreenPanelTab(t => t === 'history' ? 'none' : 'history'); }}
                      style={{ padding: '0.2rem 0.55rem', borderRadius: 6, background: fullscreenPanelTab === 'history' ? 'rgba(168,85,247,0.32)' : 'rgba(168,85,247,0.16)', border: '1px solid rgba(168,85,247,0.55)', color: '#e9d5ff', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      📜 Histórico ({generalHistoryEntries.length})
                    </button>
                    <span style={{ fontSize: '0.67rem', color: '#94a3b8' }}>
                      💡 Clique em um animal, objeto, fazendeiro ou cuidador no rancho para abrir suas opções
                    </span>
                  </div>
                  {msg && <div style={{ color: '#86efac', fontSize: '0.74rem' }}>{msg}</div>}
                </div>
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

            {renderStrayBanners() && <div style={{ marginTop: 8 }}>{renderStrayBanners()}</div>}

            {/* Faixa de Estação Real & Clima Sincronizado do Tenant + Estruturas Desbloqueadas */}
            <div data-tour-id="tour-status-strip" style={{ marginTop: 8, background: 'rgba(0,0,0,0.22)', borderRadius: 10, padding: '6px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.75rem', color: 'var(--text-secondary)', alignItems: 'center' }}>
                <span
                  title={dayNight.syncedFromInternet ? 'Relógio oficial de Brasília sincronizado via internet (anti-fraude)' : 'Sincronizando horário oficial de Brasília...'}
                  style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: dayNight.isNight ? 'rgba(30,41,59,0.9)' : 'rgba(251,191,36,0.16)', border: dayNight.isNight ? '1px solid rgba(129,140,248,0.45)' : '1px solid rgba(251,191,36,0.45)', color: dayNight.isNight ? '#c7d2fe' : '#fde68a', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  {dayNight.emoji} {dayNight.brasiliaTimeStr} BRT · {dayNight.label}
                </span>
                <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: farmerRoutine.isWorkingHours ? (dayNight.isNight ? 'rgba(245,158,11,0.16)' : 'rgba(34,197,94,0.14)') : 'rgba(168,85,247,0.18)', border: farmerRoutine.isWorkingHours ? (dayNight.isNight ? '1px solid rgba(245,158,11,0.45)' : '1px solid rgba(34,197,94,0.4)') : '1px solid rgba(168,85,247,0.45)', color: farmerRoutine.isWorkingHours ? (dayNight.isNight ? '#fde68a' : '#86efac') : '#e9d5ff', fontWeight: 700 }}>
                  {farmerRoutine.isWorkingHours
                    ? (dayNight.isNight ? '🌆 Encerrando dia (dorme às 20h00)' : '👨‍🌾 Em expediente')
                    : farmerRoutine.offDutyReason === 'lunch'
                      ? `🍽️ Almoço (volta ${formatMinutesHHMM(farmerRoutine.lunchEndMinute)})`
                      : farmerRoutine.offDutyReason === 'morning_chill'
                        ? `☕ Café/Descanso (expediente ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`
                        : (farmerRoutine.minuteOfDay >= 20 * 60 && farmerRoutine.minuteOfDay < farmerRoutine.lightsOffMinute ? '🥱 Recolhendo para dormir' : `😴 Dormindo (expediente ${formatMinutesHHMM(farmerRoutine.workStartMinute)})`)}
                </span>
                {taskQueue.length > 0 && (
                  <span style={{ padding: '0.16rem 0.5rem', borderRadius: 999, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)', color: '#fde047', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <button type="button" onClick={() => setShowQueuePanel(v => !v)} style={{ background: 'transparent', border: 'none', color: '#fde047', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, padding: 0 }}>
                      📋 Fila ({taskQueue.length}) {showQueuePanel ? '▲' : '▼'}
                    </button>
                    <button type="button" onClick={() => setTaskQueue([])} style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '0.68rem', fontWeight: 700, padding: 0 }}>Limpar</button>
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
                <div data-tour-id="tour-refill-actions" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {ranchEquipItems.map((it: any) => (
                    <button key={it.userItemId} onClick={() => installEquip(it)} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.24rem 0.55rem', borderRadius: 6, background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.72rem' }}>
                      🏠 Instalar {it.title} (nv.{it.level})
                    </button>
                  ))}
                  <span style={{ fontSize: '0.69rem', color: '#94a3b8' }}>
                    💡 Clique em qualquer objeto, animal, porteira ou avatar no 3D para interagir, reparar ou evoluir.
                  </span>
                </div>
              )}
            </div>

            {!visitorMode && (
              <div style={{ marginTop: 6, background: 'rgba(15,23,42,0.45)', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 9, padding: '5px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: '0.73rem' }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, color: '#cbd5e1' }}>🧱 Materiais:</span>
                  <span title="Troncos obtidos derrubando árvores com machado ou abrindo kits">🪵 <b>{materialsDoc.woodLogs || 0}</b></span>
                  <span title="Pedras coletadas nos cenários">🪨 <b>{materialsDoc.stones || 0}</b></span>
                  <span title="Galhos coletados nos cenários">🌿 <b>{materialsDoc.branches || 0}</b></span>
                  <span title="Palha solta coletada (100 = 1 fardo)">🌾 <b>{materialsDoc.strawHandfuls || 0}</b></span>
                  {(materialsDoc.stagingQueue || []).length > 0 && (() => {
                    const stg0 = materialsDoc.stagingQueue[0];
                    const canStore = hasStock && (stg0.kind === 'fruit_crate' || stg0.kind === 'ration_bag');
                    return (
                      <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => handleClickStagingItem(stg0, 'trough')}
                          style={{ padding: '0.16rem 0.5rem', borderRadius: 6, background: 'rgba(245,158,11,0.2)', border: '1px solid rgba(245,158,11,0.5)', color: '#fde68a', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}
                        >
                          📦 Borda ({materialsDoc.stagingQueue.length}): {stg0.kind === 'fence_kit' ? `Abrir ${stg0.title}` : `Levar ${stg0.title}`}
                        </button>
                        {canStore && (
                          <button
                            type="button"
                            onClick={() => handleClickStagingItem(stg0, 'stock')}
                            style={{ padding: '0.16rem 0.5rem', borderRadius: 6, background: 'rgba(16,185,129,0.2)', border: '1px solid rgba(16,185,129,0.5)', color: '#6ee7b7', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}
                          >
                            🏪 Guardar no Armazém
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  {(materialsDoc.scatteredCollectibles || []).length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const addLogs = (materialsDoc.scatteredCollectibles || []).reduce((acc, n) => acc + (n.kind === 'woodLogs' ? n.amount : 0), 0);
                        const nextDoc: RanchMaterialsDoc = { ...materialsDoc, woodLogs: (materialsDoc.woodLogs || 0) + addLogs, scatteredCollectibles: [] };
                        setMaterialsDoc(nextDoc);
                        await saveRanchMaterials(uid, tenantId, nextDoc);
                        setMsg(`🪵 Coletou +${addLogs} troncos do chão para seus materiais!`);
                      }}
                      style={{ padding: '0.16rem 0.5rem', borderRadius: 6, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontWeight: 700, cursor: 'pointer', fontSize: '0.7rem' }}
                    >
                      🪵 Recolher troncos ({materialsDoc.scatteredCollectibles.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {!visitorMode && showLandPanel && renderLandPanel(false)}

            {!visitorMode && buildMode && renderBuildToolbar(false)}

            <div style={{ flex: 1, overflowY: 'auto', marginTop: 10, paddingRight: 4, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {showQueuePanel && renderTaskQueuePanel(false)}

              {showFarmDrawer && renderFarmPanel()}

              {renderPetsMasterDetail(false)}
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
            loadRanchFarmState(uid).then(fs => setFarmState(fs)).catch(() => {});
          }}
        />
      )}

      {!visitorMode && (
        <RanchTutorialOverlay
          isOpen={tutorialOpen}
          stepIdx={tutorialStep}
          onStepChange={setTutorialStep}
          onCloseTemporary={() => setTutorialOpen(false)}
          onDismissForever={dismissTutorialForever}
          onSyncSection={section => {
            toggleFullscreen(false);
            setCameraFocus(section);
            setShowFarmDrawer(section === 'crops');
          }}
        />
      )}
    </div>
  );
}
