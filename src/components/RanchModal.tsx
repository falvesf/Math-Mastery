import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Heart, Droplet, Smile, Dumbbell, Trophy, BookOpen, Utensils, Check, Edit2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { resolveRanchPlaylist } from '../lib/ranchMusic';
import { fetchAnimalModels } from '../lib/model3d';
import { filterAvailableRows } from '../lib/inventorySlots';
import {
  fetchPets, savePet, fetchRanch, upsertRanch, fetchRanchItems, computePet, feedPet,
  withHistory, relationshipName, RELATIONSHIP_LEVELS, equipPet, releasePet, type Pet,
} from '../lib/pets';
import { PET_COAT_PRESETS, PET_ACCESSORY_OPTIONS, resolvePetGender, type PetAppearance } from '../lib/petCustomization';
import { getAdvancedLiveExtra, saveRanchSession } from '../lib/ranchSession';
import Ranch3D, { type RanchPetView } from './Ranch3D';

interface RanchModalProps {
  isOpen: boolean;
  onClose: () => void;
  userData: any;
  visitorMode?: boolean;
  visitorName?: string;
}

/** Infere o tipo de equipamento do rancho a partir do nome do item (fallback). */
function inferRanchKind(title: string): string {
  const t = (title || '').toLowerCase();
  if (t.includes('bomba') || t.includes('pump')) return 'water_pump';
  if (t.includes('palha') || t.includes('feno') || t.includes('hay') || t.includes('cama')) return 'hay';
  if (t.includes('água') || t.includes('agua') || t.includes('bebed') || t.includes('water')) return 'water_trough';
  return 'food_trough';
}

// @ts-ignore
const BARS = [
  { key: 'hunger', label: 'Fome', color: '#ef4444', Icon: Utensils },
  { key: 'thirst', label: 'Sede', color: '#3b82f6', Icon: Droplet },
  { key: 'interaction', label: 'Interação', color: '#eab308', Icon: Smile },
  { key: 'energy', label: 'Energia', color: '#a855f7', Icon: Heart },
  { key: 'hygiene', label: 'Higiene', color: '#06b6d4', Icon: Droplet },
  { key: 'bladder', label: 'Fisiológico', color: '#84cc16', Icon: Sparkles },
  { key: 'training', label: 'Treinamento', color: '#22c55e', Icon: Dumbbell },
] as const;

export default function RanchModal({ isOpen, onClose, userData, visitorMode = false, visitorName = 'Visitante' }: RanchModalProps) {
  const [pets, setPets] = useState<Pet[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [ranch, setRanch] = useState<{ water_level: number; water_updated_at: string } | null>(null);
  const [ranchItems, setRanchItems] = useState<{ id: string; kind: string; level: number }[]>([]);
  const [feedItems, setFeedItems] = useState<any[]>([]);
  const [quiz, setQuiz] = useState<any>(null);
  const [ranchEquipItems, setRanchEquipItems] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [workOutfit, setWorkOutfit] = useState(true);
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
      const [p, m, r, ri] = await Promise.all([
        fetchPets(uid),
        fetchAnimalModels(tenantId).catch(() => []),
        fetchRanch(uid),
        fetchRanchItems(uid),
      ]);
      setPets(p); setModels(m); setRanch(r); setRanchItems(ri);
      // Itens do jogador: RAÇÃO (pet_feed) e EQUIPAMENTOS de rancho (ranch_item)
      // (itens BLOQUEADOS da mochila não aparecem — não podem ser usados).
      let { data: inv } = await supabase.from('user_items').select('*').eq('student_id', uid);
      inv = filterAvailableRows(inv || [], userData, userData?.inventoryPreferences?.slotMap || {});
      const storeIds = Array.from(new Set((inv || []).map((i: any) => i.item_id).filter(Boolean)));
      let store: any[] = [];
      if (storeIds.length) {
        const { data: st } = await supabase.from('store_items').select('*').in('id', storeIds);
        store = st || [];
      }
      const feed = (inv || []).map((i: any) => {
        const s = store.find((x: any) => x.id === i.item_id && x.data?.gameEffect === 'pet_feed');
        if (!s) return null;
        return { userItemId: i.id, itemId: i.item_id, title: s.name || s.data?.title || i.item_id, feedHours: Number(s.data?.feedHours) || 1, imageUrl: s.data?.imageUrl || '' };
      }).filter(Boolean);
      setFeedItems(feed);
      const equip = (inv || []).map((i: any) => {
        const s = store.find((x: any) => x.id === i.item_id && x.data?.gameEffect === 'ranch_item');
        if (!s) return null;
        return { userItemId: i.id, itemId: i.item_id, title: s.name || s.data?.title || i.item_id, kind: s.data?.ranchKind || inferRanchKind(s.name || s.data?.title || ''), level: Math.max(1, Number(s.data?.ranchLevel) || 1), imageUrl: s.data?.imageUrl || '' };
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
            energy: Math.max(5, cur.energy - 0.6),
            hygiene: Math.max(5, cur.hygiene - 0.35),
            bladder: Math.max(5, cur.bladder - 1.1),
            hungerDrop: cur.hungerDrop + 0.12,
            thirstDrop: cur.thirstDrop + 0.15,
            interDrop: cur.interDrop + 0.10,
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

  const handleAutonomousDrink = async (petId?: string) => {
    if (petId) {
      setLiveExtra(prev => {
        const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
        return { ...prev, [petId]: { ...cur, thirstDrop: Math.max(0, cur.thirstDrop - 8), bladder: Math.max(5, cur.bladder - 12) } };
      });
    }
    if (visitorMode || !uid || !ranch) return;
    const cur = Math.max(0, ranch.water_level - 1.5);
    const nowIso = new Date().toISOString();
    setRanch({ water_level: cur, water_updated_at: nowIso });
    await upsertRanch(uid, tenantId, { water_level: cur, water_updated_at: nowIso }).catch(() => {});
  };

  const handleAutonomousEat = (petId: string) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, hungerDrop: Math.max(0, cur.hungerDrop - 10), bladder: Math.max(5, cur.bladder - 14) } };
    });
  };

  const handleAutonomousSleep = (petId: string) => {
    setLiveExtra(prev => {
      const cur = prev[petId] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [petId]: { ...cur, energy: Math.min(100, cur.energy + 18) } };
    });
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

  const doBath = () => {
    if (!selected) return;
    setLiveExtra(prev => {
      const cur = prev[selected.id] || { energy: 92, hygiene: 95, bladder: 88, hungerDrop: 0, thirstDrop: 0, interDrop: 0 };
      return { ...prev, [selected.id]: { ...cur, hygiene: 100 } };
    });
    setMsg(`🛁 ${selected.name || selected.species_name} tomou um banho e ficou limpinho!`);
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
      `Recebeu carinho do visitante ${visitorName} (sob supervisão do dono).`
    );
    setPets(prev => prev.map(p => p.id === selected.id ? updated : p));
    await savePet(updated).catch(() => {});
    setMsg(`💚 Você fez carinho em ${selected.name || selected.species_name} sob supervisão de ${userData?.name || 'dono'}!`);
  };

  const modelById = useMemo(() => {
    const m = new Map<string, any>();
    for (const mm of models) m.set(String(mm.id), mm);
    return m;
  }, [models]);

  const petViews: RanchPetView[] = pets.filter(p => p.state !== 'ran_away').map(p => {
    const mm = p.animal_model_id ? modelById.get(String(p.animal_model_id)) : null;
    const isModel = (u?: string) => !!u && /\.(glb|gltf)(\?|$)/i.test(u);
    const modelUrl = (mm?.url && isModel(mm.url)) ? mm.url : '';
    const cfg = mm?.config || {};
    const skinUrl = [cfg.customSkinUrl, mm?.url].find((u: string) => u && !isModel(u)) || '';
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

  const selected = pets.find(p => p.id === selectedId) || null;
  const sc = selected ? computed.get(selected.id) : null;
  const selectedAnimalCfg: any = selected?.animal_model_id ? (modelById.get(String(selected.animal_model_id))?.config || {}) : {};
  const trainingHabilities: any[] = selectedAnimalCfg?.stats?.trainingHabilities || [];
  const trainLevel = Math.min(5, Math.floor((selected?.training || 0) / 20) + 1);

  const basicRanch = ranchItems.some(r => r.kind === 'food_trough') && ranchItems.some(r => r.kind === 'water_trough') && ranchItems.some(r => r.kind === 'hay');
  // Água do bebedouro decai em tempo real (perde ~100%/24h). A bomba d'água reabastece.
  const waterLevel = (() => {
    if (!ranch) return 100;
    const hrs = Math.max(0, (Date.now() - new Date(ranch.water_updated_at).getTime()) / 3600000);
    const lvl = Number(ranch.water_level) || 0;
    const cap = 100 + ranchItems.filter(r => r.kind === 'water_trough').reduce((s, r) => s + (r.level - 1) * 20, 0);
    return Math.max(0, Math.min(cap, lvl - (100 / 24) * hrs));
  })();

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
      // Só consome o item DEPOIS de instalar com sucesso.
      await consumeOne(it.userItemId);
      setRanchEquipItems(prev => prev.filter(x => x.userItemId !== it.userItemId));
      load();
    } catch (e: any) {
      const code = e?.code || '';
      const extra = code === '42P01' ? ' (a tabela "ranch_items" não existe — rode o migration_pets.sql no Supabase)' : (code === '42501' ? ' (permissão negada — verifique as policies/RLS de "ranch_items")' : '');
      setMsg(`❌ Não foi possível instalar "${it.title}": ${e?.message || e}${extra}. O item NÃO foi consumido.`);
    }
  };

  const doFeed = async (feed: any) => {
    if (!selected) return;
    const fed = feedPet(selected, feed.feedHours, Date.now());
    const withH = withHistory(fed, 'record', `Alimentado com ${feed.title} (+${feed.feedHours}h de saciedade).`);
    setPets(prev => prev.map(p => p.id === selected.id ? withH : p));
    await savePet(withH);
    // Consome 1 unidade da ração
    try {
      const { data: row } = await supabase.from('user_items').select('data').eq('id', feed.userItemId).maybeSingle();
      const cur = Number((row as any)?.data?.quantity) || 1;
      const q = Math.max(0, cur - 1);
      if (q <= 0) await supabase.from('user_items').delete().eq('id', feed.userItemId);
      else await supabase.from('user_items').update({ data: { ...((row as any)?.data || {}), quantity: q } }).eq('id', feed.userItemId);
    } catch { /* noop */ }
    setMsg(`🍖 ${selected.name || 'Pet'} comeu ${feed.title}.`);
    load();
  };

  const doWater = async () => {
    if (!selected || !sc) return;
    const p = { ...selected, thirst: 100, thirst_updated_at: new Date().toISOString() };
    const withH = withHistory(p, 'record', 'Bebeu água no bebedouro.');
    setPets(prev => prev.map(x => x.id === selected.id ? withH : x));
    await savePet(withH);
    await upsertRanch(uid, tenantId, { water_level: Math.max(0, waterLevel - 15), water_updated_at: new Date().toISOString() });
    setMsg(`💧 ${selected.name || 'Pet'} bebeu água.`);
    load();
  };

  const doInteract = async () => {
    if (!selected) return;
    const p = { ...selected, interaction: 100, interaction_updated_at: new Date().toISOString() };
    const withH = withHistory(p, 'record', 'Interagiu com o dono.');
    setPets(prev => prev.map(x => x.id === selected.id ? withH : x));
    await savePet(withH);
    setMsg(`😊 Você interagiu com ${selected.name || 'o pet'}.`);
    load();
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

  // Aplica o treino (usado após vencer o mini-desafio; consome a comida predileta).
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

  // Treinar = mini-desafio de matemática (3 perguntas). Acertar todas treina o pet.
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
    const updated: Pet = {
      ...selected,
      stats: { ...(selected.stats || {}), appearance: nextApp },
    };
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

  if (!isOpen) return null;

  const heartBar = (value: number, color: string, Icon: any, label: string) => (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
        <Icon size={13} color={color} /> {label} <span style={{ marginLeft: 'auto', color: 'var(--text-primary)', fontWeight: 600 }}>{Math.round(value)}%</span>
      </div>
      <div style={{ height: 10, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: '100%', background: color, transition: 'width .3s' }} />
      </div>
    </div>
  );

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(2,6,23,0.82)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onMouseDown={e => setBackdropDown(e.target === e.currentTarget)}
      onClick={e => { if (backdropDown && e.target === e.currentTarget) onClose(); setBackdropDown(false); }}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(1120px, 100%)', height: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#0f172a', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 16, padding: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.75)' }}>
        <div style={{ flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
            🐴 {visitorMode ? `Rancho de ${userData?.name || 'Jogador'}` : 'Rancho / Fazenda'}{' '}
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>({petViews.length} animais)</span>
            {visitorMode && (
              <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.5rem', borderRadius: 999, background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.4)', color: '#7dd3fc' }}>
                👀 Visitando sob supervisão do dono
              </span>
            )}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!visitorMode && (
              <button
                onClick={() => setWorkOutfit(v => !v)}
                style={{ padding: '0.32rem 0.65rem', borderRadius: 8, border: '1px solid var(--border-glass)', background: workOutfit ? 'rgba(234,179,8,0.18)' : 'rgba(255,255,255,0.06)', color: workOutfit ? '#fde68a' : 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
                title="Alternar visual do seu avatar no rancho"
              >
                {workOutfit ? '🧑‍🌾 Roupa de Roça' : '👕 Roupa Comum'}
              </button>
            )}
            <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
          </div>
        </div>

        {!basicRanch && (
          <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 8, padding: '0.6rem', marginBottom: 10, color: '#fca5a5', fontSize: '0.82rem' }}>
            ⚠️ Rancho sem condições básicas (cocho de comida, bebedouro e palha). Sem isso você <b>não consegue domesticar</b> novos animais. Nível de água do bebedouro: <b>{Math.round(waterLevel)}%</b>.
          </div>
        )}

        {/* Cena 3D do rancho */}
        <Ranch3D
          pets={petViews}
          waterLevel={waterLevel}
          hasFood={ranchItems.some(r => r.kind === 'food_trough')}
          hasWater={ranchItems.some(r => r.kind === 'water_trough')}
          hasHay={ranchItems.some(r => r.kind === 'hay')}
          playerAvatarConfig={userData?.avatarConfig}
          workOutfit={workOutfit}
          visitorName={visitorMode ? visitorName : null}
          sessionOwnerId={uid}
          onSelectPet={setSelectedId}
          onPetDrink={handleAutonomousDrink}
          onPetEat={handleAutonomousEat}
          onPetSleep={handleAutonomousSleep}
          onPetPoop={handleAutonomousPoop}
          onPetClean={handleAutonomousClean}
          onPetMentored={handlePetMentored}
          height={275}
        />

        {msg && <div style={{ marginTop: 6, color: '#86efac', fontSize: '0.8rem' }}>{msg}</div>}

        {/* Equipamentos do Rancho (compacto, sempre visível abaixo da cena) */}
        <div style={{ marginTop: 8, background: 'rgba(0,0,0,0.22)', borderRadius: 10, padding: '6px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.76rem', color: 'var(--text-secondary)', alignItems: 'center' }}>
            <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>🏠 Rancho:</span>
            <span>🍽️ Cocho: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('food_trough') || '—'}</b></span>
            <span>💧 Bebedouro: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('water_trough') || '—'}</b> <span style={{ color: '#93c5fd' }}>({Math.round(waterLevel)}%)</span></span>
            <span>🌾 Palha: <b style={{ color: 'var(--text-primary)' }}>{equipLevel('hay') || '—'}</b></span>
          </div>
          {!visitorMode && ranchEquipItems.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ranchEquipItems.map((it: any) => (
                <button key={it.userItemId} onClick={() => installEquip(it)} title={`Instalar/melhorar (nível ${it.level})`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.25rem 0.55rem', borderRadius: 6, background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.72rem' }}>
                  🏠 {it.title} (nv.{it.level})
                </button>
              ))}
            </div>
          )}
        </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', marginTop: 10, paddingRight: 4 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 12 }}>
          {/* Lista de pets */}
          <div style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: 10, maxHeight: 360, overflowY: 'auto' }}>
            {loading ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Carregando…</div>
              : pets.length === 0 ? <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nenhum animal domesticado ainda. Domesticar animais no mapa ainda virá na próxima fase.</div>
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
                        <input
                          type="text"
                          value={renameVal}
                          onChange={e => setRenameVal(e.target.value)}
                          maxLength={24}
                          placeholder="Novo nome do pet"
                          style={{ flex: 1, minWidth: 120, padding: '0.3rem 0.5rem', borderRadius: 6, background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                        />
                        <button onClick={doRenamePet} style={{ padding: '0.3rem 0.6rem', borderRadius: 6, background: 'rgba(16,185,129,0.25)', border: '1px solid rgba(16,185,129,0.5)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.75rem' }}>Salvar</button>
                        <button onClick={() => setRenaming(false)} style={{ padding: '0.3rem 0.5rem', borderRadius: 6, background: 'transparent', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem' }}>Cancelar</button>
                      </div>
                    ) : (
                      <>
                        <h4 style={{ margin: 0, color: 'var(--text-primary)' }}>
                          {selected.name || selected.species_name}{' '}
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({selected.species_name})</span>
                        </h4>
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '0.14rem 0.5rem',
                            borderRadius: 999,
                            background: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? 'rgba(236,72,153,0.16)' : 'rgba(56,189,248,0.16)',
                            border: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '1px solid rgba(236,72,153,0.45)' : '1px solid rgba(56,189,248,0.45)',
                            color: resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '#f472b6' : '#7dd3fc',
                          }}
                          title="Sexo definido na domesticação (imutável)"
                        >
                          {resolvePetGender(selected.id, selected.stats?.appearance) === 'female' ? '♀️ Fêmea' : '♂️ Macho'}
                        </span>
                        {!visitorMode && (
                          <button
                            onClick={() => { setRenameVal(selected.name || selected.species_name || ''); setRenaming(true); }}
                            title="Dar nome ao animal"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '0.18rem 0.45rem', borderRadius: 6, background: 'rgba(255,255,255,0.07)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.7rem' }}
                          >
                            <Edit2 size={11} /> Renomear
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {/* Relacionamento */}
                  {(() => {
                    const relInfo = RELATIONSHIP_LEVELS[selected.relationship];
                    return (
                      <div style={{ marginBottom: 10 }} title={relInfo ? `${relInfo.name}: As barras duram ${relInfo.barHours}h antes de esvaziar.` : undefined}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 2 }}>
                          <Heart size={13} color="#ec4899" /> Relacionamento <span style={{ marginLeft: 'auto', color: '#ec4899', fontWeight: 700 }}>Nv.{selected.relationship} · {relationshipName(selected.relationship)}</span>
                        </div>
                        <div style={{ height: 10, background: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' }}>
                          <div style={{ width: `${(selected.relationship / 5) * 100}%`, height: '100%', background: '#ec4899' }} />
                        </div>
                        {relInfo && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            Barras duram {relInfo.barHours}h · Espera: {relInfo.waitHours}h
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {BARS.map(bar => {
                    if (bar.key === 'training') {
                      return <div key={bar.key}>{heartBar(selected.training || 0, bar.color, bar.Icon, bar.label)}</div>;
                    }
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

                  {/* Atributos */}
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

                  {/* Desafio de treino (mini-prova de matemática) */}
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

                  {/* Ações */}
                  {visitorMode ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                      <button onClick={doVisitorPet} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0.45rem 0.8rem', borderRadius: 8, background: 'rgba(16,185,129,0.18)', border: '1px solid rgba(16,185,129,0.45)', color: '#6ee7b7', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>
                        💚 Fazer carinho (Visitante)
                      </button>
                    </div>
                  ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {feedItems.length > 0 ? feedItems.slice(0, 6).map((f: any) => (
                      <button key={f.userItemId} onClick={() => doFeed(f)} title={`${f.title} (+${f.feedHours}h)`} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(34,197,94,0.15)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: 'pointer', fontSize: '0.74rem' }}>
                        <Utensils size={13} /> Alimentar ({f.title})
                      </button>
                    )) : <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Sem ração no inventário.</span>}
                    <button onClick={doWater} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.4)', color: '#93c5fd', cursor: 'pointer', fontSize: '0.74rem' }}><Droplet size={13} /> Dar água</button>
                    <button onClick={doInteract} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(234,179,8,0.15)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a', cursor: 'pointer', fontSize: '0.74rem' }}><Smile size={13} /> Interagir</button>
                    <button onClick={doBath} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(6,182,212,0.15)', border: '1px solid rgba(6,182,212,0.4)', color: '#67e8f9', cursor: 'pointer', fontSize: '0.74rem' }}>🛁 Dar banho</button>
                    <button onClick={startTrain} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(34,197,94,0.15)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', cursor: 'pointer', fontSize: '0.74rem' }}><Dumbbell size={13} /> Treinar</button>
                    <button onClick={doEquipToggle} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: selected.equipped ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.15)', border: selected.equipped ? '1px solid rgba(16,185,129,0.5)' : '1px solid rgba(239,68,68,0.4)', color: selected.equipped ? '#6ee7b7' : '#fca5a5', cursor: 'pointer', fontSize: '0.74rem' }}>{selected.equipped ? '🔓 Desequipar' : '⚔️ Equipar p/ batalha'}</button>
                    <button onClick={doReleasePet} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.32rem 0.6rem', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.72rem' }} title="Devolver este animal para a natureza">🌿 Soltar</button>
                    {selected.equipped && <span style={{ fontSize: '0.7rem', color: '#6ee7b7', alignSelf: 'center' }}>Ativo em batalhas</span>}
                  </div>
                  )}
                </div>

                {/* Coluna Direita: Personalização 3D + Histórico Recolhível */}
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
                            <button
                              key={pr.label}
                              onClick={() => updateAppearance({ coatColor: pr.color })}
                              title={pr.label}
                              style={{
                                padding: pr.color ? 0 : '0.15rem 0.45rem',
                                width: pr.color ? 20 : 'auto',
                                height: 20,
                                borderRadius: 999,
                                background: pr.color || 'rgba(255,255,255,0.08)',
                                border: active ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.25)',
                                color: 'var(--text-primary)',
                                fontSize: '0.68rem',
                                cursor: 'pointer',
                              }}
                            >
                              {pr.color ? '' : 'Original'}
                            </button>
                          );
                        })}
                        <input
                          type="color"
                          value={selected.stats?.appearance?.coatColor || '#ffffff'}
                          onChange={e => updateAppearance({ coatColor: e.target.value })}
                          title="Cor personalizada da pelagem"
                          style={{ width: 22, height: 20, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Acessório:</span>
                      <select
                        value={selected.stats?.appearance?.accessory || 'none'}
                        onChange={e => updateAppearance({ accessory: e.target.value as PetAppearance['accessory'] })}
                        style={{ padding: '0.25rem 0.45rem', borderRadius: 6, background: '#1e293b', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.74rem' }}
                      >
                        {PET_ACCESSORY_OPTIONS.map(opt => (
                          <option key={opt.id} value={opt.id}>{opt.label}</option>
                        ))}
                      </select>
                      {(selected.stats?.appearance?.accessory || 'none') !== 'none' && (
                        <input
                          type="color"
                          value={selected.stats?.appearance?.accessoryColor || (selected.stats?.appearance?.gender === 'female' ? '#ec4899' : '#3b82f6')}
                          onChange={e => updateAppearance({ accessoryColor: e.target.value })}
                          title="Cor do acessório"
                          style={{ width: 24, height: 22, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                        />
                      )}
                    </div>
                  </div>
                  )}

                {/* Histórico recolhível */}
                <div style={{ borderRadius: 10, background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border-glass)', padding: '6px 10px' }}>
                  <button
                    onClick={() => setShowHistory(v => !v)}
                    style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', padding: '2px 0', fontSize: '0.82rem', fontWeight: 700 }}
                  >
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
      </div>
    </div>
  );
}
