import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Heart, Droplet, Smile, Dumbbell, Trophy, BookOpen, Utensils,
  Check, Edit2, Sparkles, Maximize2, Minimize2, Sprout,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { resolveRanchPlaylist } from '../lib/ranchMusic';
import { fetchAnimalModels } from '../lib/model3d';
import { filterAvailableRows } from '../lib/inventorySlots';
import {
  fetchPets, savePet, fetchRanch, upsertRanch, fetchRanchItems, computePet, feedPet,
  addPetRelationshipPoints, withHistory, relationshipName, RELATIONSHIP_LEVELS,
  equipPet, releasePet, type Pet,
} from '../lib/pets';
import { PET_COAT_PRESETS, PET_ACCESSORY_OPTIONS, resolvePetGender, type PetAppearance } from '../lib/petCustomization';
import { getAdvancedLiveExtra, saveRanchSession } from '../lib/ranchSession';
import {
  computeCropProgress, computeLiveFoodLevel, createDefaultSlots, farmingSkillFromXp,
  harvestCropSlotToInventory, loadRanchFarmState, saveRanchFarmState,
  type PlantVisualType, type RanchFarmState,
} from '../lib/ranchCrops';
import { getSafeUrl } from '../lib/utils';
import Ranch3D, { type RanchCareCommand, type RanchPetView } from './Ranch3D';

interface RanchModalProps {
  isOpen: boolean;
  onClose: () => void;
  userData: any;
  visitorMode?: boolean;
  visitorName?: string;
}

function inferRanchKind(title: string): string {
  const t = (title || '').toLowerCase();
  if (t.includes('bomba') || t.includes('pump')) return 'water_pump';
  if (t.includes('palha') || t.includes('feno') || t.includes('hay') || t.includes('cama')) return 'hay';
  if (t.includes('água') || t.includes('agua') || t.includes('bebed') || t.includes('water')) return 'water_trough';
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
  imageUrl: string;
  harvestTimeHours: number;
  plantVisualType: PlantVisualType;
  feedHours: number;
}

export default function RanchModal({ isOpen, onClose, userData, visitorMode = false, visitorName = 'Visitante' }: RanchModalProps) {
  const [pets, setPets] = useState<Pet[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [ranch, setRanch] = useState<{ water_level: number; water_updated_at: string } | null>(null);
  const [ranchItems, setRanchItems] = useState<{ id: string; kind: string; level: number }[]>([]);
  const [feedItems, setFeedItems] = useState<any[]>([]);
  const [seedCatalog, setSeedCatalog] = useState<SeedCatalogOption[]>([]);
  const [selectedSeedId, setSelectedSeedId] = useState<string>('');
  const [farmState, setFarmState] = useState<RanchFarmState>(() => ({
    foodLevel: 100,
    foodUpdatedAt: new Date().toISOString(),
    farmingXp: 0,
    slots: createDefaultSlots(),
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
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState('');
  const [backdropDown, setBackdropDown] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const uid = userData?.uid;
  const tenantId = userData?.tenantId || null;
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);

  // Música de fundo do rancho (2 faixas em loop alternado + fade-out suave ao sair)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let tracks: string[] = [];
    let trackIdx = 0;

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
      audio.volume = 0.35;
      audio.onended = () => {
        if (cancelled || tracks.length === 0) return;
        trackIdx = (trackIdx + 1) % tracks.length;
        audio.src = tracks[trackIdx];
        audio.play().catch(() => {});
      };
      bgAudioRef.current = audio;
      audio.play().catch(() => {});
    });

    return () => {
      cancelled = true;
      const active = bgAudioRef.current;
      bgAudioRef.current = null;
      if (active) fadeOutAudio(active);
    };
  }, [isOpen, tenantId]);

  const load = async () => {
    if (!uid) return;
    setLoading(true);
    try {
      const [p, m, r, ri, fState, catalogRes] = await Promise.all([
        fetchPets(uid),
        fetchAnimalModels(tenantId).catch(() => []),
        fetchRanch(uid),
        fetchRanchItems(uid),
        loadRanchFarmState(uid),
        tenantId
          ? supabase.from('store_items').select('*').eq('tenant_id', tenantId)
          : supabase.from('store_items').select('*'),
      ]);
      setPets(p); setModels(m); setRanch(r); setRanchItems(ri);
      // Limpa plantações que já apodreceram por completo
      const fSkill = farmingSkillFromXp(fState.farmingXp);
      const cleanedSlots = fState.slots.map(s => {
        if (s.state === 'planted') {
          const prog = computeCropProgress(s, fSkill.level);
          if (prog.isSpoiled) return { index: s.index, state: 'tilled' as const, soilQuality: s.soilQuality, watered: false };
        }
        return s;
      });
      setFarmState({ ...fState, slots: cleanedSlots });

      // Alimentos cultiváveis cadastrados na loja
      const allStoreRows = (catalogRes?.data as any[]) || [];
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
        seeds.push({
          id: row.id,
          title,
          seedName: d.seedName || `Semente de ${title}`,
          imageUrl: row.image_url || d.imageUrl || d.image_url || '',
          harvestTimeHours: Number(d.harvestTimeHours) || 24,
          plantVisualType: (d.plantVisualType as PlantVisualType) || 'plant',
          feedHours: Number(d.feedHours) || 1,
        });
      }
      setSeedCatalog(seeds);
      if (!selectedSeedId && seeds.length > 0) setSelectedSeedId(seeds[0].id);

      let { data: inv } = await supabase.from('user_items').select('*').eq('student_id', uid);
      inv = filterAvailableRows(inv || [], userData, userData?.inventoryPreferences?.slotMap || {});
      const storeIds = Array.from(new Set((inv || []).map((i: any) => i.item_id).filter(Boolean)));
      let store: any[] = [];
      if (storeIds.length) {
        const { data: st } = await supabase.from('store_items').select('*').in('id', storeIds);
        store = st || [];
      }
      const feed = (inv || []).map((i: any) => {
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

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [liveExtra, setLiveExtra] = useState<Record<string, { energy: number; hygiene: number; bladder: number; hungerDrop: number; thirstDrop: number; interDrop: number }>>(() => getAdvancedLiveExtra(uid));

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
    setNowTick(Date.now());
    const id = setInterval(() => {
      setNowTick(Date.now());
      setLiveExtra(prev => {
        const next = { ...prev };
        for (const p of pets) {
          if (p.state === 'dead') continue;
          const cur = next[p.id] || {
            energy: (p.stats as any)?.energy ?? 92,
            hygiene: (p.stats as any)?.hygiene ?? 95,
            bladder: (p.stats as any)?.bladder ?? 88,
            hungerDrop: 0,
            thirstDrop: 0,
            interDrop: 0,
          };
          next[p.id] = {
            energy: Math.max(5, cur.energy - 0.35),
            hygiene: Math.max(5, cur.hygiene - 0.25),
            bladder: Math.max(5, cur.bladder - 0.75),
            hungerDrop: cur.hungerDrop + 0.08,
            thirstDrop: cur.thirstDrop + 0.1,
            interDrop: cur.interDrop + 0.07,
          };
        }
        return next;
      });
    }, 3000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pets.length]);

  const computed = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computePet> & { energy: number; hygiene: number; bladder: number }>();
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
    () => computeLiveFoodLevel(farmState.foodLevel, farmState.foodUpdatedAt, pets.filter(p => !p.equipped && p.state === 'ranch').length, nowTick),
    [farmState.foodLevel, farmState.foodUpdatedAt, pets, nowTick]
  );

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
    if (petId) {
      setLiveExtra(prev => {
        const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [petId]: { ...cur, thirstDrop: 0, bladder: Math.max(5, cur.bladder - 10) } };
      });
      if (!visitorMode) {
        const target = pets.find(p => p.id === petId);
        if (target) {
          const nowIso = new Date().toISOString();
          const curThirst = computed.get(petId)?.thirst ?? target.thirst;
          const nextThirst = Math.min(100, curThirst + 24);
          const updated = { ...target, thirst: nextThirst, thirst_updated_at: nowIso };
          setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
          savePet(updated).catch(() => {});
        }
      }
    }
    if (visitorMode || !uid || !ranch) return;
    const cur = Math.max(0, waterLevel - 2.0);
    const nowIso = new Date().toISOString();
    setRanch({ water_level: cur, water_updated_at: nowIso });
    await upsertRanch(uid, tenantId, { water_level: cur, water_updated_at: nowIso }).catch(() => {});
  };

  const handleAutonomousEat = (petId: string) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, hungerDrop: 0, bladder: Math.max(5, cur.bladder - 12) } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const nowIso = new Date().toISOString();
        const curHunger = computed.get(petId)?.hunger ?? target.hunger;
        const nextHunger = Math.min(100, curHunger + 24);
        const updated = { ...target, hunger: nextHunger, hunger_updated_at: nowIso };
        setPets(prev => prev.map(p => (p.id === petId ? updated : p)));
        savePet(updated).catch(() => {});
      }
      const nextFood = Math.max(0, foodLevel - 2.5);
      const nextFarm = { ...farmState, foodLevel: nextFood, foodUpdatedAt: new Date().toISOString() };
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

  const handlePetSleepTick = (petId: string, delta: number) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, energy: Math.min(100, cur.energy + delta) } };
    });
  };

  const handlePetSocialTick = (petId: string, delta: number) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, interDrop: Math.max(0, cur.interDrop - delta) } };
    });
    if (!visitorMode) {
      const target = pets.find(p => p.id === petId);
      if (target) {
        const nowIso = new Date().toISOString();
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
      return { ...prev, [petId]: { ...cur, bladder: 100, hygiene: Math.max(5, cur.hygiene - 14) } };
    });
  };

  const handleAutonomousClean = () => {
    setLiveExtra(prev => {
      const next = { ...prev };
      for (const k of Object.keys(next)) next[k] = { ...next[k], hygiene: Math.min(100, next[k].hygiene + 8) };
      return next;
    });
  };

  // Passos graduais em tempo real durante as animações interativas do avatar + pet
  const handleCareStep = (petId: string, stat: 'hunger' | 'thirst' | 'interaction' | 'hygiene', delta: number) => {
    const nowIso = new Date().toISOString();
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
      await finishFarmSlotAction(cmd.slotIndex, cmd.farmAction);
      return;
    }
    const target = pets.find(p => p.id === cmd.petId);
    if (!target) return;
    const nowIso = new Date().toISOString();

    if (cmd.kind === 'feed') {
      const fed = feedPet(target, cmd.feedHours, Date.now(), cmd.isFavorite);
      const withH = withHistory(
        fed,
        'record',
        `Alimentado na mão com ${cmd.foodTitle}${cmd.isFavorite ? ' ⭐ (predileto!)' : ''} (+${cmd.feedHours}h saciedade).`
      );
      setPets(prev => prev.map(p => (p.id === target.id ? withH : p)));
      await savePet(withH).catch(() => {});
      await consumeOne(cmd.userItemId);
      setMsg(`🍖 ${target.name || 'Pet'} cheirou e comeu ${cmd.foodTitle} da sua mão!`);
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

  // Ações disparadas pelos botões de cuidado (iniciam a cena 3D realista!)
  const doFeed = (feed: any) => {
    if (!selected || careCommand) return;
    const animalCfg = models.find((m: any) => String(m.id) === String(selected.animal_model_id))?.config || {};
    const favIds: string[] = animalCfg?.stats?.favoriteFoodIds || [];
    const isFavorite = favIds.includes(String(feed.itemId));
    setMsg(`🚶 Levando ${feed.title} até ${selected.name || selected.species_name}...`);
    setCareCommand({
      id: `cmd_${Date.now()}`,
      kind: 'feed',
      petId: selected.id,
      foodTitle: feed.title,
      foodImageUrl: feed.imageUrl,
      feedHours: feed.feedHours,
      isFavorite,
      userItemId: feed.userItemId,
    });
  };

  const doWater = () => {
    if (!selected || careCommand) return;
    if (waterLevel <= 2) {
      setMsg('⚠️ O bebedouro está vazio! Reabasteça com uma Bomba d\'água.');
      return;
    }
    setMsg(`💧 Guiando ${selected.name || selected.species_name} até o bebedouro...`);
    setCareCommand({ id: `cmd_${Date.now()}`, kind: 'water', petId: selected.id });
  };

  const doInteract = () => {
    if (!selected || careCommand) return;
    setMsg(`💬 Indo conversar e brincar com ${selected.name || selected.species_name}...`);
    setCareCommand({ id: `cmd_${Date.now()}`, kind: 'interact', petId: selected.id });
  };

  const doBath = () => {
    if (!selected || careCommand) return;
    setMsg(`🛁 Levando ${selected.name || selected.species_name} para a área de banho...`);
    setCareCommand({ id: `cmd_${Date.now()}`, kind: 'bath', petId: selected.id });
  };

  // Abastecer o Cocho de Comida usando 1 ração/alimento da mochila
  const refillFoodTrough = async (feed: any) => {
    if (visitorMode || !uid) return;
    const gain = Math.min(100, Math.max(20, (feed.feedHours || 1) * 18));
    const nextFood = Math.min(100, foodLevel + gain);
    const nextState: RanchFarmState = { ...farmState, foodLevel: nextFood, foodUpdatedAt: new Date().toISOString() };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    await consumeOne(feed.userItemId);
    setMsg(`🍽️ Cocho abastecido com ${feed.title}! (${Math.round(nextFood)}%)`);
    load();
  };

  // HORTA EXTERNA (lógica RimWorld individual por lote)
  const triggerFarmSlotAction = (slotIndex: number, action: 'till' | 'plant' | 'water' | 'harvest') => {
    if (visitorMode || careCommand) return;
    const seed = seedCatalog.find(s => s.id === selectedSeedId) || seedCatalog[0];
    if (action === 'plant' && !seed) {
      setMsg('⚠️ Nenhum alimento cultivável cadastrado na loja ainda.');
      return;
    }
    setCameraFocus('crops');
    setCareCommand({
      id: `farm_${Date.now()}`,
      kind: 'farm',
      slotIndex,
      farmAction: action,
      seedTitle: seed?.title,
      seedImageUrl: seed?.imageUrl,
    });
  };

  const finishFarmSlotAction = async (slotIndex: number, action: 'till' | 'plant' | 'water' | 'harvest') => {
    const slot = farmState.slots[slotIndex];
    if (!slot) return;
    const nextSlots = [...farmState.slots];
    let xpGain = 0;

    if (action === 'till') {
      const qual = Math.min(1.45, 0.92 + (farmingSkill.level - 1) * 0.04 + Math.random() * 0.14);
      nextSlots[slotIndex] = { index: slotIndex, state: 'tilled', soilQuality: Number(qual.toFixed(2)), watered: false };
      xpGain = 10;
      setMsg(`⛏️ Lote #${slotIndex + 1} arado! (Fertilidade ${Math.round(qual * 100)}%)`);
    } else if (action === 'plant') {
      const seed = seedCatalog.find(s => s.id === selectedSeedId) || seedCatalog[0];
      if (!seed) return;
      nextSlots[slotIndex] = {
        ...slot,
        state: 'planted',
        itemId: seed.id,
        itemTitle: seed.title,
        imageUrl: seed.imageUrl,
        plantVisualType: seed.plantVisualType,
        seedName: seed.seedName,
        harvestTimeHours: seed.harvestTimeHours,
        plantedAt: new Date().toISOString(),
      };
      xpGain = 14;
      setMsg(`🌱 ${seed.seedName} plantada no Lote #${slotIndex + 1}! Regue para acelerar.`);
    } else if (action === 'water') {
      nextSlots[slotIndex] = { ...slot, watered: true, wateredAt: new Date().toISOString() };
      xpGain = 8;
      setMsg(`💧 Lote #${slotIndex + 1} regado! Crescimento acelerado.`);
    } else if (action === 'harvest') {
      const prog = computeCropProgress(slot, farmingSkill.level);
      if (!prog.canHarvest) {
        setMsg(`⏳ Ainda em ${Math.round(prog.maturityPct)}% (colha a partir de 80%).`);
        return;
      }
      const res = await harvestCropSlotToInventory({
        studentId: uid,
        tenantId,
        slot,
        farmingLevel: farmingSkill.level,
        progress: prog,
      });
      if (res.error) {
        setMsg(`❌ ${res.error}`);
        return;
      }
      nextSlots[slotIndex] = { index: slotIndex, state: 'tilled', soilQuality: slot.soilQuality, watered: false };
      xpGain = 24;
      setMsg(`🧺 Colheu ${res.quantity}x ${slot.itemTitle} (Qualidade/Vida: ${res.health}%) para sua mochila!`);
    }

    const nextState: RanchFarmState = {
      ...farmState,
      foodLevel,
      foodUpdatedAt: new Date().toISOString(),
      farmingXp: (farmState.farmingXp || 0) + xpGain,
      slots: nextSlots,
    };
    setFarmState(nextState);
    await saveRanchFarmState(uid, tenantId, nextState);
    if (action === 'harvest') load();
  };

  const handleCropSlotClick = (slotIndex: number) => {
    if (visitorMode) return;
    setShowFarmDrawer(true);
    const slot = farmState.slots[slotIndex];
    if (!slot) return;
    if (slot.state === 'raw') triggerFarmSlotAction(slotIndex, 'till');
    else if (slot.state === 'tilled') triggerFarmSlotAction(slotIndex, 'plant');
    else if (slot.state === 'planted') {
      const prog = computeCropProgress(slot, farmingSkill.level);
      if (prog.canHarvest) triggerFarmSlotAction(slotIndex, 'harvest');
      else if (!slot.watered) triggerFarmSlotAction(slotIndex, 'water');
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

  const doVisitorPet = async () => {
    if (!selected) return;
    const nowIso = new Date().toISOString();
    const curInter = computed.get(selected.id)?.interaction ?? selected.interaction;
    const nextInter = Math.min(100, curInter + 8);
    const updated = withHistory(
      { ...selected, interaction: nextInter, interaction_updated_at: nowIso },
      'record',
      `${visitorName} visitou o rancho e fez carinho!`
    );
    setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
    await savePet(updated);
    setMsg(`💚 Você fez carinho em ${selected.name || selected.species_name}!`);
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

  const equipLevel = (kind: string) => ranchItems.filter(r => r.kind === kind).reduce((m, r) => Math.max(m, r.level), 0);
  const installEquip = async (it: any) => {
    try {
      if (it.kind === 'water_pump') {
        await upsertRanch(uid, tenantId, { water_level: 100, water_updated_at: new Date().toISOString() });
        setRanch({ water_level: 100, water_updated_at: new Date().toISOString() });
        setMsg('🚰 Bomba d\'água reabasteceu o bebedouro (100%).');
      } else {
        const cur = ranchItems.find(r => r.kind === it.kind);
        const newLevel = Math.max(cur?.level || 0, it.level);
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
    } else {
      await equipPet(uid, selected.id);
      setMsg('⚔️ Pet equipado para batalha! Ele ganhará XP nas batalhas.');
    }
    load();
  };

  const petViews: RanchPetView[] = pets.filter(p => p.state !== 'ran_away').map(p => {
    const m = (p.animal_model_id && modelById.get(String(p.animal_model_id))) || (p.species_name && modelByName.get(String(p.species_name).toLowerCase()));
    const cfg = (m?.config as any) || {};
    const modelUrl = m?.url && /\.(glb|gltf)/i.test(m.url) ? getSafeUrl(m.url) : undefined;
    const skinUrl = !modelUrl ? (getSafeUrl(cfg.customSkinUrl) || getSafeUrl(m?.url)) : undefined;
    const c = computed.get(p.id);
    return {
      id: p.id, name: p.name || p.species_name || 'Pet',
      modelUrl, skinUrl, slim: cfg.gender === 'female',
      state: p.state, angry: c?.suggested === 'angry', sad: c?.suggested === 'sad', selected: p.id === selectedId,
      hunger: c?.hunger, thirst: c?.thirst, interaction: c?.interaction, training: p.training,
      energy: c?.energy, hygiene: c?.hygiene, bladder: c?.bladder,
      appearance: p.stats?.appearance || null,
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

  const renderActionButtons = (compact = false) => visitorMode ? (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: compact ? 4 : 10 }}>
      <button onClick={doVisitorPet} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0.4rem 0.75rem', borderRadius: 8, background: 'rgba(16,185,129,0.18)', border: '1px solid rgba(16,185,129,0.45)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }}>
        💚 Fazer carinho (Visitante)
      </button>
    </div>
  ) : (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: compact ? 4 : 10 }}>
      {feedItems.length > 0 ? feedItems.slice(0, compact ? 3 : 6).map((f: any) => (
        <button key={f.userItemId} disabled={!!careCommand} onClick={() => doFeed(f)} title={`${f.title} (+${f.feedHours}h)`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}>
          <Utensils size={12} /> Alimentar ({f.title})
        </button>
      )) : <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Sem ração na mochila.</span>}
      <button disabled={!!careCommand} onClick={doWater} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(59,130,246,0.16)', border: '1px solid rgba(59,130,246,0.4)', color: '#93c5fd', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}><Droplet size={12} /> Dar água</button>
      <button disabled={!!careCommand} onClick={doInteract} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(234,179,8,0.16)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}><Smile size={12} /> Interagir</button>
      <button disabled={!!careCommand} onClick={doBath} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(6,182,212,0.16)', border: '1px solid rgba(6,182,212,0.4)', color: '#67e8f9', cursor: careCommand ? 'wait' : 'pointer', fontSize: '0.73rem', opacity: careCommand ? 0.55 : 1 }}>🛁 Dar banho</button>
      {selected && (
        <>
          <button onClick={startTrain} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: 'pointer', fontSize: '0.73rem' }}><Dumbbell size={12} /> Treinar</button>
          <button onClick={doEquipToggle} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: selected.equipped ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.15)', border: selected.equipped ? '1px solid rgba(16,185,129,0.5)' : '1px solid rgba(239,68,68,0.4)', color: selected.equipped ? '#6ee7b7' : '#fca5a5', cursor: 'pointer', fontSize: '0.73rem' }}>{selected.equipped ? '🔓 Desequipar' : '⚔️ Equipar'}</button>
          {!compact && <button onClick={doReleasePet} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.58rem', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.72rem' }} title="Devolver para a natureza">🌿 Soltar</button>}
        </>
      )}
    </div>
  );

  const renderFarmPanel = () => (
    <div style={{ padding: 10, borderRadius: 10, background: 'rgba(22, 163, 74, 0.08)', border: '1px solid rgba(34, 197, 94, 0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 700, color: '#86efac' }}>
          <Sprout size={16} /> Horta Externa & Colheita (Estilo RimWorld)
        </div>
        <span style={{ fontSize: '0.74rem', padding: '0.16rem 0.55rem', borderRadius: 999, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontWeight: 700 }}>
          🧑‍🌾 Habilidade Agrícola: Nv.{farmingSkill.level} ({farmingSkill.progressPct}%)
        </span>
      </div>

      {/* Seletor de semente / cultura */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>Semente p/ plantar:</span>
        {seedCatalog.length === 0 ? (
          <span style={{ fontSize: '0.72rem', color: '#fca5a5' }}>Cadastre alimentos (pet_feed) no Catálogo de Itens.</span>
        ) : seedCatalog.map(sd => {
          const on = (selectedSeedId || seedCatalog[0]?.id) === sd.id;
          return (
            <button
              key={sd.id}
              type="button"
              onClick={() => setSelectedSeedId(sd.id)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.26rem 0.55rem', borderRadius: 8,
                background: on ? 'rgba(34,197,94,0.22)' : 'rgba(255,255,255,0.04)',
                border: on ? '1px solid #22c55e' : '1px solid var(--border-glass)',
                color: 'var(--text-primary)', fontSize: '0.74rem', cursor: 'pointer', fontWeight: on ? 700 : 500,
              }}
            >
              {sd.imageUrl ? <img src={getSafeUrl(sd.imageUrl)} alt="" style={{ width: 16, height: 16, imageRendering: 'pixelated' }} /> : <span>🌱</span>}
              <span>{sd.title}</span>
              <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>({sd.harvestTimeHours}h · {sd.plantVisualType === 'tree' ? '🌳' : sd.plantVisualType === 'flower' ? '🌸' : '🌿'})</span>
            </button>
          );
        })}
      </div>

      {/* Grade dos 12 lotes independentes */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6 }}>
        {farmState.slots.map(slot => {
          const prog = slot.state === 'planted' ? computeCropProgress(slot, farmingSkill.level, nowTick) : null;
          return (
            <div key={slot.index} style={{ padding: '0.48rem', borderRadius: 8, background: 'rgba(0,0,0,0.28)', border: prog?.isSpoiling ? '1px solid rgba(239,68,68,0.55)' : prog?.canHarvest ? '1px solid rgba(250,204,21,0.55)' : '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.72rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ color: 'var(--text-primary)' }}>Lote #{slot.index + 1}</b>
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
                {slot.state === 'raw' && (
                  <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'till')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(234,179,8,0.18)', border: '1px solid rgba(234,179,8,0.45)', color: '#fde68a', fontSize: '0.68rem', cursor: 'pointer' }}>⛏️ Arar</button>
                )}
                {slot.state === 'tilled' && (
                  <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'plant')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.45)', color: '#86efac', fontSize: '0.68rem', cursor: 'pointer' }}>🌱 Plantar</button>
                )}
                {slot.state === 'planted' && prog && (
                  <>
                    {!slot.watered && !prog.isSpoiling && (
                      <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'water')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(59,130,246,0.18)', border: '1px solid rgba(59,130,246,0.45)', color: '#93c5fd', fontSize: '0.68rem', cursor: 'pointer' }}>💧 Regar</button>
                    )}
                    {prog.canHarvest && (
                      <button disabled={!!careCommand} onClick={() => triggerFarmSlotAction(slot.index, 'harvest')} style={{ flex: 1, padding: '0.22rem 0.4rem', borderRadius: 6, background: 'rgba(250,204,21,0.22)', border: '1px solid rgba(250,204,21,0.55)', color: '#fde047', fontWeight: 700, fontSize: '0.68rem', cursor: 'pointer' }}>🧺 Colher</button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1200,
        background: 'rgba(2,6,23,0.85)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: isFullscreen ? 0 : 14,
      }}
      onMouseDown={e => setBackdropDown(e.target === e.currentTarget)}
      onClick={e => { if (backdropDown && e.target === e.currentTarget) onClose(); setBackdropDown(false); }}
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
                <button key={f.id} type="button" onClick={() => setCameraFocus(f.id)} style={{ padding: '0.24rem 0.52rem', borderRadius: 6, border: 'none', background: cameraFocus === f.id ? 'var(--gold-primary)' : 'transparent', color: cameraFocus === f.id ? '#000' : 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                  {f.label}
                </button>
              ))}
            </div>
            {!visitorMode && (
              <>
                <button
                  onClick={() => { setShowFarmDrawer(v => !v); if (!showFarmDrawer) setCameraFocus('crops'); }}
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid rgba(34,197,94,0.45)', background: showFarmDrawer ? 'rgba(34,197,94,0.25)' : 'rgba(34,197,94,0.12)', color: '#86efac', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Sprout size={14} /> Horta ({farmState.slots.filter(s => s.state === 'planted').length}/12)
                </button>
                <button
                  onClick={() => setWorkOutfit(v => !v)}
                  style={{ padding: '0.3rem 0.62rem', borderRadius: 8, border: '1px solid var(--border-glass)', background: workOutfit ? 'rgba(234,179,8,0.18)' : 'rgba(255,255,255,0.06)', color: workOutfit ? '#fde68a' : 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 600 }}
                >
                  {workOutfit ? '🧑‍🌾 Roça' : '👕 Comum'}
                </button>
              </>
            )}
            <button
              onClick={() => setIsFullscreen(v => !v)}
              title={isFullscreen ? 'Sair da tela cheia' : 'Expandir para tela cheia'}
              style={{ padding: '0.3rem 0.6rem', borderRadius: 8, border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>{isFullscreen ? 'Normal' : 'Tela Cheia'}</span>
            </button>
            <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
          </div>
        </div>

        {/* Área 3D do Rancho */}
        <div style={{ flex: isFullscreen ? 1 : '0 0 auto', minHeight: 0, position: 'relative' }}>
          <Ranch3D
            pets={petViews}
            waterLevel={waterLevel}
            foodLevel={foodLevel}
            hasFood={ranchItems.some(r => r.kind === 'food_trough')}
            hasWater={ranchItems.some(r => r.kind === 'water_trough')}
            hasHay={ranchItems.some(r => r.kind === 'hay')}
            playerAvatarConfig={userData?.avatarConfig}
            workOutfit={workOutfit}
            visitorName={visitorMode ? visitorName : null}
            sessionOwnerId={uid}
            cropSlots={farmState.slots}
            farmingLevel={farmingSkill.level}
            cameraFocus={cameraFocus}
            careCommand={careCommand}
            onSelectPet={setSelectedId}
            onPetDrink={handleAutonomousDrink}
            onPetEat={handleAutonomousEat}
            onPetSleep={handleAutonomousSleep}
            onPetSleepTick={handlePetSleepTick}
            onPetSocialTick={handlePetSocialTick}
            onPetPoop={handleAutonomousPoop}
            onPetClean={handleAutonomousClean}
            onPetMentored={handlePetMentored}
            onCareStep={handleCareStep}
            onCareComplete={handleCareComplete}
            onCropSlotClick={handleCropSlotClick}
            height={isFullscreen ? '100%' : 275}
          />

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
                    {pets.map(p => (
                      <button key={p.id} onClick={() => setSelectedId(p.id)} style={{ padding: '0.24rem 0.6rem', borderRadius: 8, border: p.id === selectedId ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)', background: p.id === selectedId ? 'rgba(251,191,36,0.2)' : 'rgba(255,255,255,0.05)', color: '#fff', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
                        {p.name || p.species_name} ({Math.round(computed.get(p.id)?.hunger ?? 100)}%)
                      </button>
                    ))}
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

            {/* Barra de status dos cochos + reabastecimento rápido */}
            <div style={{ marginTop: 8, background: 'rgba(0,0,0,0.22)', borderRadius: 10, padding: '6px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.76rem', color: 'var(--text-secondary)', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>🏠 Rancho:</span>
                <span>🍽️ Cocho: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('food_trough') || '—'}</b> <span style={{ color: foodLevel < 20 ? '#fca5a5' : '#fbbf24' }}>({Math.round(foodLevel)}%)</span></span>
                <span>💧 Bebedouro: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('water_trough') || '—'}</b> <span style={{ color: waterLevel < 20 ? '#fca5a5' : '#93c5fd' }}>({Math.round(waterLevel)}%)</span></span>
                <span>🌾 Palha: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('hay') || '—'}</b></span>
              </div>
              {!visitorMode && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
              {showFarmDrawer && renderFarmPanel()}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 12 }}>
                {/* Lista de pets */}
                <div style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: 10, maxHeight: 360, overflowY: 'auto' }}>
                  {loading ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Carregando…</div>
                    : pets.length === 0 ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nenhum animal domesticado ainda.</div>
                    : pets.map(p => {
                      const c = computed.get(p.id);
                      const on = p.id === selectedId;
                      return (
                        <button key={p.id} onClick={() => setSelectedId(p.id)} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, padding: '0.5rem', borderRadius: 8, marginBottom: 6, cursor: 'pointer', border: on ? '1px solid var(--accent-primary)' : '1px solid var(--border-glass)', background: on ? 'rgba(59,130,246,0.15)' : 'transparent', color: 'var(--text-primary)' }}>
                          <span style={{ fontSize: '0.9rem', fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name || p.species_name || 'Pet'}</span>
                          <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Nv.{p.level}</span>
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
                                <div style={{ width: `${(selected.relationship / 5) * 100}%`, height: '100%', background: '#ec4899' }} />
                              </div>
                              {relInfo && <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>Barras duram {relInfo.barHours}h · Espera: {relInfo.waitHours}h</div>}
                            </div>
                          );
                        })()}

                        {BARS.map(bar => {
                          if (bar.key === 'training') return <div key={bar.key}>{heartBar(selected.training || 0, bar.color, bar.Icon, bar.label)}</div>;
                          return sc ? <div key={bar.key}>{heartBar((sc as any)[bar.key] ?? 0, bar.color, bar.Icon, bar.label)}</div> : null;
                        })}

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

                      {/* Coluna Direita: Personalização + Histórico */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
    </div>
  );
}
