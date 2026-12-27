import { supabase } from './supabase';
import type { AvatarConfig } from '../components/AvatarCharacter';
import type { HumanInjury, HumanInjuryKind } from './petCustomization';
import { getBrasiliaParts, getRealUtcMs } from './serverTime';

export type CaretakerTraitId =
  | 'dedicado'
  | 'pontual'
  | 'carinhoso'
  | 'mao_boa'
  | 'caprichoso'
  | 'habilidoso'
  | 'preguicoso'
  | 'atrasado'
  | 'impaciente'
  | 'enrolado'
  | 'esquecido'
  | 'desajeitado';

export interface CaretakerTraitInfo {
  id: CaretakerTraitId;
  label: string;
  positive: boolean;
  description: string;
}

/** Pares estritamente opostos — nunca podem coexistir no mesmo cuidador. */
export const OPPOSITE_TRAIT_MAP: Record<CaretakerTraitId, CaretakerTraitId> = {
  dedicado: 'preguicoso',
  preguicoso: 'dedicado',
  pontual: 'atrasado',
  atrasado: 'pontual',
  carinhoso: 'impaciente',
  impaciente: 'carinhoso',
  caprichoso: 'enrolado',
  enrolado: 'caprichoso',
  mao_boa: 'esquecido',
  esquecido: 'mao_boa',
  habilidoso: 'desajeitado',
  desajeitado: 'habilidoso',
};

export const CARETAKER_TRAITS: Record<CaretakerTraitId, CaretakerTraitInfo> = {
  dedicado: { id: 'dedicado', label: '🌟 Dedicado(a)', positive: true, description: 'Age rápido e atende necessidades urgentes sem perder tempo.' },
  pontual: { id: 'pontual', label: '⏰ Pontual', positive: true, description: 'Chega bem cedo (05h30–05h45) e fica até os bichos dormirem.' },
  carinhoso: { id: 'carinhoso', label: '💛 Carinhoso(a)', positive: true, description: 'Acalma animais estressados e cuida muito bem de filhotes órfãos.' },
  mao_boa: { id: 'mao_boa', label: '🌱 Mão Boa', positive: true, description: 'Rega as hortas plantadas e ajuda no adubo com frequência.' },
  caprichoso: { id: 'caprichoso', label: '🧹 Caprichoso(a)', positive: true, description: 'Mantém cochos, palha e curral sempre limpos.' },
  habilidoso: { id: 'habilidoso', label: '🛠️ Habilidoso(a)', positive: true, description: 'Maneja animais agitados com destreza, evitando mordidas e acidentes.' },
  enrolado: { id: 'enrolado', label: '🐌 Enrolado(a)', positive: false, description: 'Anda devagar, faz rodeios e demora para concluir tarefas.' },
  esquecido: { id: 'esquecido', label: '🤯 Esquecido(a)', positive: false, description: 'Às vezes esquece de dar água/comida ou deixa tarefas pela metade.' },
  atrasado: { id: 'atrasado', label: '⌚ Atrasado(a)', positive: false, description: 'Costuma chegar atrasado (06h30+) e sair antes do fim do expediente.' },
  preguicoso: { id: 'preguicoso', label: '🥱 Preguiçoso(a)', positive: false, description: 'Para bastante para descansar e demora para reagir a urgências.' },
  impaciente: { id: 'impaciente', label: '😤 Impaciente', positive: false, description: 'Irrita os bichos facilmente e dá menos atenção emocional.' },
  desajeitado: { id: 'desajeitado', label: '🤕 Desajeitado(a)', positive: false, description: 'Esbarra nos bichos ao cuidar e corre maior risco de ser mordido(a).' },
};

export interface CaretakerContract {
  hiredByUserId: string;
  hiredByUserName: string;
  mode: 'hourly' | 'daily_recurring';
  hoursBooked?: number;
  paidCoins: number;
  hiredAt: string;
  expiresAt: string | null;
  lastChargedDayKey: string;
  introduced?: boolean;
}

export interface CaretakerMedicalLeave {
  reason: string;
  animalName: string;
  injury: HumanInjury;
  startedAt: string;
  endsAt: string;
  returnChancePct: number;
  substituteNpc: RanchCaretakerNpc;
  subIntroduced?: boolean;
}

export interface RanchCaretakerNpc {
  id: string;
  name: string;
  gender: 'male' | 'female';
  avatarConfig: AvatarConfig & { caretakerInjuries?: HumanInjury[] };
  bio: string;
  dailyKey: string;
  traits: CaretakerTraitId[];
  hourlyRate: number;
  dailyRate: number;
  contract: CaretakerContract | null;
  injuries?: HumanInjury[];
  medicalLeave?: CaretakerMedicalLeave | null;
  retired?: boolean;
}

interface PoolDoc {
  npcs: RanchCaretakerNpc[];
  lastDailyRollKey: string;
  pendingNotices?: Record<string, string[]>;
}

const COLLECTION = 'ranch_caretakers_pool';

const MALE_NAMES = [
  'Seu Sebastião', 'Zé do Curral', 'Tião Campeiro', 'Chico Lida',
  'Tonho Vaqueiro', 'Bento Roceiro', 'Damião Sítio', 'Valdir Capataz',
  'Gerson Fazenda', 'Mané Tropeiro',
];
const FEMALE_NAMES = [
  'Dona Aparecida', 'Clarice Roça', 'Rosa Leiteira', 'Marlene Sementes',
  'Lúcia Fazenda', 'Tereza Curral', 'Cida Campeira', 'Neide Horta',
  'Zulmira Campo', 'Vanda Rancho',
];

const SKIN_COLORS = ['#ffcc99', '#f1c27d', '#e0ac69', '#8d5524', '#c68642', '#3d2c23'];
const HAIR_COLORS = ['#111827', '#4a3000', '#8a4000', '#d97706', '#9ca3af', '#e5e7eb'];
const EYE_COLORS = ['#111827', '#4a3000', '#2563eb', '#15803d'];
const SHIRT_COLORS = ['#16a34a', '#2563eb', '#d97706', '#dc2626', '#9333ea', '#0d9488', '#e5e7eb', '#d63074'];
const PANTS_COLORS = ['#3a2d24', '#1e3a8a', '#374151', '#78350f', '#064e3b'];
const HAIR_STYLES_M = ['short', 'spiky', 'bald', 'messy'];
const HAIR_STYLES_F = ['long', 'ponytail', 'short', 'messy'];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number, salt: number): number {
  const x = Math.sin(seed + salt * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function getBrasiliaDayKey(nowMs = getRealUtcMs()): string {
  const d = getBrasiliaParts(nowMs);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

/** Garante que nenhum traço oposto coexista e limita a 4 traços. */
export function sanitizeTraits(rawTraits: CaretakerTraitId[]): CaretakerTraitId[] {
  const clean: CaretakerTraitId[] = [];
  for (const t of rawTraits) {
    if (!CARETAKER_TRAITS[t]) continue;
    if (clean.includes(t)) continue;
    const opp = OPPOSITE_TRAIT_MAP[t];
    if (opp && clean.includes(opp)) continue;
    clean.push(t);
    if (clean.length >= 4) break;
  }
  return clean;
}

function rollDailyTraitsAndRates(npcId: string, dayKey: string, extraSalt = ''): { traits: CaretakerTraitId[]; hourlyRate: number; dailyRate: number } {
  const seed = hashSeed(`${npcId}_${dayKey}_roll_${extraSalt}`);
  const r = (s: number) => seededRand(seed, s);
  const posPool: CaretakerTraitId[] = ['dedicado', 'pontual', 'carinhoso', 'mao_boa', 'caprichoso', 'habilidoso'];
  const negPool: CaretakerTraitId[] = ['preguicoso', 'atrasado', 'impaciente', 'enrolado', 'esquecido', 'desajeitado'];

  const targetCount = 2 + Math.floor(r(1) * 3); // 2, 3 ou 4 traços mistos
  const archetype = r(2);
  const picked: CaretakerTraitId[] = [];

  const tryPush = (candidate: CaretakerTraitId) => {
    if (picked.includes(candidate)) return false;
    const opp = OPPOSITE_TRAIT_MAP[candidate];
    if (opp && picked.includes(opp)) return false;
    picked.push(candidate);
    return true;
  };

  for (let step = 0; step < 24 && picked.length < targetCount; step++) {
    const pickPos = archetype < 0.34
      ? r(10 + step) < 0.72
      : archetype < 0.72
        ? r(10 + step) < 0.50
        : r(10 + step) < 0.28;
    const pool = pickPos ? posPool : negPool;
    const cand = pool[Math.floor(r(40 + step) * pool.length) % pool.length];
    tryPush(cand);
  }

  const traits = sanitizeTraits(picked);
  const posCount = traits.filter(t => CARETAKER_TRAITS[t].positive).length;
  const negCount = traits.length - posCount;
  const baseHr = 16 + posCount * 5 - negCount * 3 + Math.round((r(99) - 0.35) * 12);
  const hourlyRate = Math.max(8, Math.min(44, baseHr));
  const dailyRate = Math.max(55, Math.round(hourlyRate * (7.2 + r(101) * 1.4)));

  return { traits, hourlyRate, dailyRate };
}

export function generateCaretakerNpc(id: string, gender: 'male' | 'female', name: string, dayKey: string, extraSalt = ''): RanchCaretakerNpc {
  const seed = hashSeed(`${id}_${dayKey}_${extraSalt}`);
  const pick = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(seed, s) * arr.length) % arr.length];
  const avatarSeed = hashSeed(`${id}_${extraSalt}`);
  const pickAv = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(avatarSeed, s) * arr.length) % arr.length];

  const avatarConfig: AvatarConfig & { caretakerInjuries?: HumanInjury[] } = {
    gender,
    skinColor: pickAv(SKIN_COLORS, 1),
    hairColor: pickAv(HAIR_COLORS, 2),
    hairStyle: gender === 'female' ? pickAv(HAIR_STYLES_F, 3) : pickAv(HAIR_STYLES_M, 3),
    eyeColor: pickAv(EYE_COLORS, 4),
    mouthStyle: 'smile',
    facialHair: gender === 'male' && seededRand(avatarSeed, 5) < 0.45 ? 'mustache' : 'none',
    shirtColor: pickAv(SHIRT_COLORS, 6),
    pantsColor: pickAv(PANTS_COLORS, 7),
    clothingStyle: gender === 'female' && seededRand(avatarSeed, 8) < 0.45 ? 'dress' : 't-shirt',
    caretakerInjuries: [],
  };

  const rolled = rollDailyTraitsAndRates(id, dayKey, extraSalt);
  const biosMale = [
    'Acostumado com lida de curral e cuidado de rebanhos.',
    'Trabalha há anos nas fazendas da região cuidando de bichos e canteiros.',
    'Especialista em manter cochos cheios e palha renovada.',
  ];
  const biosFemale = [
    'Experiente no trato de animais de rancho, hortas e filhotes.',
    'Conhecida na cidade pela paciência com bichos ariscos e órfãos.',
    'Trabalha por hora ou diária cuidando de todo o seu rancho.',
  ];
  const bio = gender === 'female' ? pick(biosFemale, 11) : pick(biosMale, 11);

  return {
    id,
    name,
    gender,
    avatarConfig,
    bio,
    dailyKey: dayKey,
    traits: rolled.traits,
    hourlyRate: rolled.hourlyRate,
    dailyRate: rolled.dailyRate,
    contract: null,
    injuries: [],
    medicalLeave: null,
    retired: false,
  };
}

function createInitialPool(dayKey: string): PoolDoc {
  const npcs: RanchCaretakerNpc[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const gender: 'male' | 'female' = i % 2 === 0 ? 'male' : 'female';
    const nameList = gender === 'male' ? MALE_NAMES : FEMALE_NAMES;
    const name = nameList[Math.floor(i / 2) % nameList.length];
    npcs.push(generateCaretakerNpc(`caretaker_${i + 1}`, gender, name, dayKey));
  }
  return { npcs, lastDailyRollKey: dayKey, pendingNotices: {} };
}

function isContractExpired(c: CaretakerContract | null, nowMs: number): boolean {
  if (!c) return true;
  if (c.mode === 'hourly' && c.expiresAt) {
    return nowMs >= new Date(c.expiresAt).getTime();
  }
  const lastMs = new Date(c.hiredAt).getTime();
  if (Number.isFinite(lastMs) && (nowMs - lastMs) > 4 * 86400000 && c.lastChargedDayKey !== getBrasiliaDayKey(nowMs)) {
    return true;
  }
  return false;
}

async function savePool(docId: string, tenantId: string | null, pool: PoolDoc): Promise<void> {
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();

    if (existing?.id) {
      await supabase.from('system_collections').update({ data: pool, tenant_id: tenantId }).eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: docId,
        tenant_id: tenantId,
        data: pool,
      });
    }
  } catch { /* noop */ }
}

/** Retorna quem realmente está trabalhando hoje no Rancho (o substituto se o titular estiver de licença médica). */
export function resolveWorkingCaretakerNpc(primary: RanchCaretakerNpc | null | undefined): RanchCaretakerNpc | null {
  if (!primary) return null;
  if (primary.medicalLeave?.substituteNpc) {
    return primary.medicalLeave.substituteNpc;
  }
  return primary;
}

/** Carrega o pool do tenant, resolve licenças médicas concluídas, recicla contratos e atualiza traços/preços diários. */
export async function loadTenantCaretakersPool(tenantId?: string | null, nowMs = getRealUtcMs()): Promise<PoolDoc> {
  const docId = tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  let pool: PoolDoc;
  let dirty = false;

  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    if (data?.data && Array.isArray((data.data as any).npcs)) {
      pool = data.data as PoolDoc;
    } else {
      pool = createInitialPool(dayKey);
      dirty = true;
    }
  } catch {
    pool = createInitialPool(dayKey);
  }

  if (!pool.pendingNotices) pool.pendingNotices = {};

  pool.npcs = pool.npcs.map(npc => {
    let nextNpc: RanchCaretakerNpc = { ...npc, traits: sanitizeTraits(npc.traits || []) };
    if (nextNpc.traits.length !== (npc.traits || []).length) dirty = true;

    // Resolve fim de licença médica
    if (nextNpc.medicalLeave && nowMs >= new Date(nextNpc.medicalLeave.endsAt).getTime()) {
      const leave = nextNpc.medicalLeave;
      const ownerId = nextNpc.contract?.hiredByUserId || null;
      const recovered = Math.random() * 100 < leave.returnChancePct;
      if (recovered) {
        const returnedNpc: RanchCaretakerNpc = {
          ...nextNpc,
          medicalLeave: null,
        };
        if (ownerId) {
          pool.pendingNotices![ownerId] = [
            ...(pool.pendingNotices![ownerId] || []),
            `🩺 ${nextNpc.name} se recuperou da lesão (${leave.injury.label}) e reassumiu seu posto com cicatriz! ${leave.substituteNpc.name} encerrou a substituição.`,
          ];
        }
        nextNpc = returnedNpc;
      } else {
        // Não conseguiu retornar devido à gravidade da sequela -> substituto assume em definitivo!
        const sub = {
          ...leave.substituteNpc,
          contract: nextNpc.contract,
          medicalLeave: null,
          retired: false,
        };
        if (ownerId) {
          pool.pendingNotices![ownerId] = [
            ...(pool.pendingNotices![ownerId] || []),
            `📰 Devido à gravidade de "${leave.injury.label}", ${nextNpc.name} se afastou definitivamente do serviço. O(A) substituto(a) ${sub.name} assumiu a vaga de vez no seu Rancho!`,
          ];
        }
        nextNpc = sub;
      }
      dirty = true;
    }

    if (nextNpc.contract && isContractExpired(nextNpc.contract, nowMs)) {
      nextNpc.contract = null;
      nextNpc.medicalLeave = null;
      dirty = true;
    }
    if (!nextNpc.retired && nextNpc.dailyKey !== dayKey && !nextNpc.contract) {
      const rolled = rollDailyTraitsAndRates(nextNpc.id, dayKey);
      nextNpc = { ...nextNpc, dailyKey: dayKey, ...rolled };
      dirty = true;
    }
    return nextNpc;
  });

  if (pool.lastDailyRollKey !== dayKey) {
    pool.lastDailyRollKey = dayKey;
    dirty = true;
    const freeCount = pool.npcs.filter(n => !n.contract && !n.retired).length;
    if (freeCount <= 1 && pool.npcs.filter(n => !n.retired).length < 12 && seededRand(hashSeed(dayKey), 77) < 0.6) {
      const idx = pool.npcs.length;
      const g: 'male' | 'female' = idx % 2 === 0 ? 'male' : 'female';
      const used = new Set(pool.npcs.map(n => n.name));
      const list = g === 'male' ? MALE_NAMES : FEMALE_NAMES;
      const candName = list.find(nm => !used.has(nm)) || `${g === 'male' ? 'Ajudante' : 'Ajudanta'} ${idx + 1}`;
      pool.npcs.push(generateCaretakerNpc(`caretaker_${idx + 1}`, g, candName, dayKey));
    }
  }

  if (dirty) {
    await savePool(docId, tenantId || null, pool);
  }
  return pool;
}

export async function syncPlayerActiveCaretaker(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<{ caretaker: RanchCaretakerNpc | null; autoRenewMsg?: string }> {
  const { studentId, tenantId } = params;
  const nowMs = params.nowMs ?? getRealUtcMs();
  if (!studentId) return { caretaker: null };

  const docId = tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(tenantId, nowMs);

  const msgs: string[] = [...(pool.pendingNotices?.[studentId] || [])];
  if (msgs.length > 0 && pool.pendingNotices) {
    delete pool.pendingNotices[studentId];
    await savePool(docId, tenantId || null, pool);
  }

  const idx = pool.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(studentId));
  if (idx < 0) return { caretaker: null, autoRenewMsg: msgs.join(' ') || undefined };

  const npc = pool.npcs[idx];
  const contract = npc.contract!;

  if (contract.mode === 'daily_recurring' && contract.lastChargedDayKey !== dayKey) {
    const activePricingNpc = npc.medicalLeave?.substituteNpc || npc;
    const cost = activePricingNpc.dailyRate;
    const { data: uRow } = await supabase.from('users').select('coins').eq('id', studentId).maybeSingle();
    const curCoins = Number(uRow?.coins || 0);
    if (curCoins >= cost) {
      await supabase.from('users').update({ coins: curCoins - cost }).eq('id', studentId);
      const renewed: RanchCaretakerNpc = {
        ...npc,
        contract: { ...contract, lastChargedDayKey: dayKey, paidCoins: contract.paidCoins + cost },
      };
      pool.npcs[idx] = renewed;
      await savePool(docId, tenantId || null, pool);
      msgs.push(`📰 Renovação diária (${activePricingNpc.name}): -${cost} moedas para o expediente de hoje.`);
      return { caretaker: renewed, autoRenewMsg: msgs.join(' ') };
    } else {
      pool.npcs[idx] = { ...npc, contract: null, medicalLeave: null };
      await savePool(docId, tenantId || null, pool);
      msgs.push(`⚠️ Sem moedas suficientes (${cost}m) para manter ${activePricingNpc.name} hoje — contrato encerrado.`);
      return { caretaker: null, autoRenewMsg: msgs.join(' ') };
    }
  }

  return { caretaker: npc, autoRenewMsg: msgs.join(' ') || undefined };
}

/** Leitura somente-visualização do cuidador ativo de outro dono (para visitantes em tempo real, sem debitar moedas). */
export async function fetchOwnerActiveCaretaker(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<RanchCaretakerNpc | null> {
  const { studentId, tenantId } = params;
  const nowMs = params.nowMs ?? getRealUtcMs();
  if (!studentId) return null;
  const docId = tenantId || 'global';
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    const list: RanchCaretakerNpc[] = Array.isArray((data as any)?.data?.npcs) ? (data as any).data.npcs : [];
    const npc = list.find(
      n => !n.retired && n.contract && !isContractExpired(n.contract, nowMs) && String(n.contract.hiredByUserId) === String(studentId)
    );
    return npc || null;
  } catch {
    return null;
  }
}

export async function fetchDailyNewspaperClassifieds(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<{ offers: RanchCaretakerNpc[]; totalAvailable: number; totalPool: number }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const activePool = pool.npcs.filter(n => !n.retired);
  const available = activePool.filter(n => !n.contract);

  if (available.length <= 3) {
    return { offers: available, totalAvailable: available.length, totalPool: activePool.length };
  }

  const userSeed = hashSeed(`${params.studentId}_${dayKey}_news`);
  const scored = available.map((npc, idx) => ({
    npc,
    score: seededRand(userSeed, idx + 1 + hashSeed(npc.id)),
  }));
  scored.sort((a, b) => a.score - b.score);

  return {
    offers: scored.slice(0, 3).map(s => s.npc),
    totalAvailable: available.length,
    totalPool: activePool.length,
  };
}

export async function hireCaretaker(params: {
  tenantId?: string | null;
  caretakerId: string;
  studentId: string;
  studentName: string;
  mode: 'hourly' | 'daily_recurring';
  hours?: number;
  nowMs?: number;
}): Promise<{ ok: boolean; caretaker?: RanchCaretakerNpc; message: string; newBalance?: number }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);

  const alreadyMine = pool.npcs.find(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (alreadyMine) {
    return { ok: false, message: `Você já contratou ${alreadyMine.name}. Demita primeiro se quiser trocar.` };
  }

  const idx = pool.npcs.findIndex(n => !n.retired && n.id === params.caretakerId);
  if (idx < 0) return { ok: false, message: 'Cuidador não encontrado.' };
  const target = pool.npcs[idx];
  if (target.contract && !isContractExpired(target.contract, nowMs)) {
    return { ok: false, message: `${target.name} já foi contratado(a) por outro jogador!` };
  }

  const hrs = Math.max(1, Math.min(12, Math.round(params.hours || 2)));
  const cost = params.mode === 'hourly' ? target.hourlyRate * hrs : target.dailyRate;

  const { data: uRow } = await supabase.from('users').select('coins').eq('id', params.studentId).maybeSingle();
  const curCoins = Number(uRow?.coins || 0);
  if (curCoins < cost) {
    return { ok: false, message: `Moedas insuficientes! Precisa de ${cost} moedas (você tem ${curCoins}).` };
  }

  const newBalance = curCoins - cost;
  const { error: coinErr } = await supabase.from('users').update({ coins: newBalance }).eq('id', params.studentId);
  if (coinErr) return { ok: false, message: `Erro ao debitar moedas: ${coinErr.message}` };

  const updatedNpc: RanchCaretakerNpc = {
    ...target,
    medicalLeave: null,
    contract: {
      hiredByUserId: params.studentId,
      hiredByUserName: params.studentName || 'Jogador',
      mode: params.mode,
      ...(params.mode === 'hourly' ? { hoursBooked: hrs } : {}),
      paidCoins: cost,
      hiredAt: new Date(nowMs).toISOString(),
      expiresAt: params.mode === 'hourly' ? new Date(nowMs + hrs * 3600000).toISOString() : null,
      lastChargedDayKey: dayKey,
      introduced: false,
    },
  };
  pool.npcs[idx] = updatedNpc;
  await savePool(docId, params.tenantId || null, pool);

  return {
    ok: true,
    caretaker: updatedNpc,
    newBalance,
    message: params.mode === 'hourly'
      ? `📰 ${updatedNpc.name} contratado(a) por ${hrs}h (-${cost} moedas)!`
      : `📰 ${updatedNpc.name} contratado(a) em diária recorrente (-${cost} moedas hoje)!`,
  };
}

export async function dismissCaretaker(params: {
  tenantId?: string | null;
  caretakerId: string;
  studentId: string;
  nowMs?: number;
}): Promise<{ ok: boolean; message: string }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const idx = pool.npcs.findIndex(n => !n.retired && n.id === params.caretakerId && String(n.contract?.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { ok: false, message: 'Cuidador não encontrado no seu contrato.' };
  const name = pool.npcs[idx].name;
  pool.npcs[idx] = { ...pool.npcs[idx], contract: null, medicalLeave: null };
  await savePool(docId, params.tenantId || null, pool);
  return { ok: true, message: `👋 ${name} foi dispensado(a) e voltou ao mercado de classificados (valor já pago não é reembolsado).` };
}

function buildHumanInjury(kind: HumanInjuryKind, animalName: string, nowMs: number): HumanInjury {
  const nowIso = new Date(nowMs).toISOString();
  const id = `h_inj_${kind}_${Math.random().toString(36).slice(2, 6)}`;
  switch (kind) {
    case 'missing_eye':
      return { id, kind, severity: 'severe', label: 'Perdeu um olho (Tapa-olho)', cause: `Atingido no rosto ao tentar conter ${animalName}`, occurredAt: nowIso };
    case 'missing_hand':
      return { id, kind, severity: 'severe', label: 'Perdeu a mão direita', cause: `Mordida severa de ${animalName} durante o manejo`, occurredAt: nowIso };
    case 'missing_leg':
      return { id, kind, severity: 'severe', label: 'Lesão grave na perna (Prótese)', cause: `Investida violenta de ${animalName} no curral`, occurredAt: nowIso };
    case 'bite_arm':
      return { id, kind, severity: 'moderate', label: 'Mordida profunda no braço', cause: `Mordido por ${animalName} ao se descuidar`, occurredAt: nowIso };
    case 'torn_ear':
      return { id, kind, severity: 'moderate', label: 'Orelha mordida (Curativo)', cause: `Mordida lateral de ${animalName}`, occurredAt: nowIso };
    case 'scratch_face':
    default:
      return { id, kind: 'scratch_face', severity: 'light', label: 'Cicatriz no rosto', cause: `Arranhado por ${animalName} durante o trato`, occurredAt: nowIso };
  }
}

/**
 * Registra mordida/acidente de trabalho com cuidador: gera cicatriz/perda de membro e, se moderado/grave,
 * coloca em licença médica temporária com um cuidador substituto gerado pelo sistema (que pode assumir de vez!).
 */
export async function reportCaretakerBiteAccident(params: {
  tenantId?: string | null;
  studentId: string;
  animalName: string;
  nowMs?: number;
}): Promise<{ caretaker: RanchCaretakerNpc | null; message: string; wentOnLeave: boolean }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);

  const idx = pool.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { caretaker: null, message: '', wentOnLeave: false };

  const primary = pool.npcs[idx];
  const activeWorker = resolveWorkingCaretakerNpc(primary)!;
  const existingKinds = new Set((activeWorker.injuries || []).map(i => i.kind));

  const kindsPool: HumanInjuryKind[] = ['scratch_face', 'bite_arm', 'torn_ear', 'missing_eye', 'missing_hand', 'missing_leg'];
  const availKinds = kindsPool.filter(k => !existingKinds.has(k));
  const pickedKind = (availKinds.length ? availKinds : ['bite_arm', 'scratch_face'] as HumanInjuryKind[])[
    Math.floor(Math.random() * (availKinds.length || 2))
  ];
  const injury = buildHumanInjury(pickedKind, params.animalName, nowMs);

  const nextInjuries = [...(activeWorker.injuries || []), injury];
  const nextAvatar = { ...activeWorker.avatarConfig, caretakerInjuries: nextInjuries };

  // Se já estava um substituto trabalhando e ele também se machuca, apenas registra a cicatriz no substituto
  if (primary.medicalLeave?.substituteNpc) {
    const updatedSub: RanchCaretakerNpc = {
      ...activeWorker,
      injuries: nextInjuries,
      avatarConfig: nextAvatar,
    };
    const nextPrimary: RanchCaretakerNpc = {
      ...primary,
      medicalLeave: { ...primary.medicalLeave, substituteNpc: updatedSub },
    };
    pool.npcs[idx] = nextPrimary;
    await savePool(docId, params.tenantId || null, pool);
    return {
      caretaker: nextPrimary,
      wentOnLeave: false,
      message: `🩹 ${updatedSub.name} (substituto) foi ferido por ${params.animalName} (${injury.label}), mas seguiu no posto!`,
    };
  }

  // Titular se machucou!
  const updatedPrimary: RanchCaretakerNpc = {
    ...primary,
    injuries: nextInjuries,
    avatarConfig: nextAvatar,
  };

  if (injury.severity === 'light') {
    pool.npcs[idx] = updatedPrimary;
    await savePool(docId, params.tenantId || null, pool);
    return {
      caretaker: updatedPrimary,
      wentOnLeave: false,
      message: `🩹 ${updatedPrimary.name} se descuidou e levou um arranhão de ${params.animalName} (${injury.label}), mas continuou trabalhando!`,
    };
  }

  // Moderada ou grave -> entra de licença médica e sistema gera substituto temporário!
  const leaveDays = injury.severity === 'severe' ? (2 + Math.random() * 1.5) : (1 + Math.random());
  const returnChancePct = injury.severity === 'severe' ? Math.round(35 + Math.random() * 20) : Math.round(75 + Math.random() * 15);
  const subGender: 'male' | 'female' = Math.random() < 0.5 ? 'male' : 'female';
  const usedNames = new Set(pool.npcs.map(n => n.name));
  const namePool = subGender === 'male' ? MALE_NAMES : FEMALE_NAMES;
  const subName = namePool.find(nm => !usedNames.has(nm)) || `${subGender === 'male' ? 'Substituto' : 'Substituta'} ${Math.floor(Math.random() * 90 + 10)}`;
  const salt = `${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const substituteNpc = generateCaretakerNpc(`sub_${Date.now()}`, subGender, subName, dayKey, salt);
  substituteNpc.bio = `Substituto(a) temporário(a) cobrindo a licença médica de ${updatedPrimary.name}.`;

  updatedPrimary.medicalLeave = {
    reason: injury.cause,
    animalName: params.animalName,
    injury,
    startedAt: new Date(nowMs).toISOString(),
    endsAt: new Date(nowMs + leaveDays * 86400000).toISOString(),
    returnChancePct,
    substituteNpc,
    subIntroduced: false,
  };

  pool.npcs[idx] = updatedPrimary;
  await savePool(docId, params.tenantId || null, pool);
  return {
    caretaker: updatedPrimary,
    wentOnLeave: true,
    message: `🚑 ${updatedPrimary.name} sofreu "${injury.label}" com ${params.animalName} e entrou de licença médica! ${substituteNpc.name} assumiu temporariamente em seu lugar.`,
  };
}

export function isCaretakerIntroduced(npc: RanchCaretakerNpc | null | undefined): boolean {
  if (!npc || !npc.contract) return true;
  if (npc.medicalLeave?.substituteNpc) {
    return npc.medicalLeave.subIntroduced === true;
  }
  return npc.contract.introduced === true;
}

export async function markCaretakerIntroduced(params: {
  tenantId?: string | null;
  studentId: string;
  nowMs?: number;
}): Promise<RanchCaretakerNpc | null> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const idx = pool.npcs.findIndex(
    n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId)
  );
  if (idx < 0) return null;
  const npc = pool.npcs[idx];
  const updated: RanchCaretakerNpc = {
    ...npc,
    contract: npc.contract ? { ...npc.contract, introduced: true } : npc.contract,
    medicalLeave: npc.medicalLeave ? { ...npc.medicalLeave, subIntroduced: true } : npc.medicalLeave,
  };
  pool.npcs[idx] = updated;
  await savePool(docId, params.tenantId || null, pool);
  return updated;
}

export interface CaretakerWorkStatus {
  onDuty: boolean;
  shiftStartMin: number;
  shiftEndMin: number;
  arrivalStr: string;
  departureStr: string;
  speedMult: number;
  skipChance: number;
  careBonusMult: number;
  biteRiskMult: number;
  needThresholdBonus: number;
  hasPositiveMajority: boolean;
  isLazy: boolean;
  isLateType: boolean;
  hasMissingLeg: boolean;
  statusNote: string;
}

export function getCaretakerWorkStatus(npc: RanchCaretakerNpc, nowMs = getRealUtcMs()): CaretakerWorkStatus {
  const working = resolveWorkingCaretakerNpc(npc) || npc;
  const br = getBrasiliaParts(nowMs);
  const curMin = br.minuteOfDay;
  const seed = hashSeed(`${working.id}_${getBrasiliaDayKey(nowMs)}_sched`);

  const has = (t: CaretakerTraitId) => working.traits.includes(t);
  const isLateType = has('atrasado') || has('preguicoso');
  const isPunctual = has('pontual') || has('dedicado');
  const hasMissingLeg = Boolean((working.injuries || []).some(i => i.kind === 'missing_leg'));

  let shiftStartMin = 330 + Math.floor(seededRand(seed, 1) * 30);
  let shiftEndMin = 19 * 60 + 30;

  if (isPunctual && !isLateType) {
    shiftStartMin = 330 + Math.floor(seededRand(seed, 2) * 15);
  }
  if (has('atrasado')) {
    shiftStartMin += 38 + Math.floor(seededRand(seed, 3) * 42);
    shiftEndMin -= 25 + Math.floor(seededRand(seed, 4) * 35);
  } else if (has('preguicoso')) {
    shiftStartMin += 20 + Math.floor(seededRand(seed, 5) * 28);
    shiftEndMin -= 15 + Math.floor(seededRand(seed, 6) * 25);
  }

  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
  const expired = isContractExpired(npc.contract, nowMs);
  const inHours = !expired && curMin >= shiftStartMin && curMin < shiftEndMin;

  let speedMult = 1.0;
  if (has('dedicado')) speedMult += 0.22;
  if (has('enrolado')) speedMult -= 0.26;
  if (has('preguicoso')) speedMult -= 0.18;
  if (hasMissingLeg) speedMult -= 0.18;
  speedMult = Math.max(0.52, Math.min(1.32, speedMult));

  let skipChance = 0.06;
  if (has('esquecido')) skipChance += 0.30;
  if (has('preguicoso')) skipChance += 0.20;
  if (has('enrolado')) skipChance += 0.12;
  if (has('dedicado')) skipChance = 0.0;
  skipChance = Math.max(0, Math.min(0.62, skipChance));

  let careBonusMult = 1.0;
  if (has('carinhoso') || has('dedicado')) careBonusMult += 0.22;
  if (has('impaciente')) careBonusMult -= 0.22;
  if (has('habilidoso')) careBonusMult += 0.1;

  let biteRiskMult = 1.0;
  if (has('desajeitado')) biteRiskMult += 1.4;
  if (has('impaciente')) biteRiskMult += 0.6;
  if (has('enrolado')) biteRiskMult += 0.4;
  if (has('habilidoso')) biteRiskMult *= 0.25;
  if (has('carinhoso')) biteRiskMult *= 0.6;

  let needThresholdBonus = 0;
  if (has('dedicado')) needThresholdBonus += 14;
  if (has('caprichoso')) needThresholdBonus += 10;
  if (has('carinhoso')) needThresholdBonus += 8;
  if (has('mao_boa')) needThresholdBonus += 8;
  if (has('pontual')) needThresholdBonus += 4;
  if (has('habilidoso')) needThresholdBonus += 5;
  if (has('preguicoso')) needThresholdBonus -= 12;
  if (has('enrolado')) needThresholdBonus -= 8;
  if (has('esquecido')) needThresholdBonus -= 10;
  needThresholdBonus = Math.max(-18, Math.min(26, needThresholdBonus));

  const positiveCount = working.traits.filter(t => CARETAKER_TRAITS[t]?.positive).length;
  const negativeCount = working.traits.length - positiveCount;
  const hasPositiveMajority = positiveCount > negativeCount;

  const baseNote = expired
    ? 'Contrato encerrado'
    : inHours
      ? `Em serviço (${fmt(shiftStartMin)}–${fmt(shiftEndMin)})`
      : curMin < shiftStartMin
        ? `Chega às ${fmt(shiftStartMin)}`
        : `Saiu às ${fmt(shiftEndMin)} (bichos dormindo)`;

  const statusNote = npc.medicalLeave
    ? `${npc.name} em licença · Substituto(a): ${working.name} (${baseNote})`
    : baseNote;

  return {
    onDuty: inHours,
    shiftStartMin,
    shiftEndMin,
    arrivalStr: fmt(shiftStartMin),
    departureStr: fmt(shiftEndMin),
    speedMult,
    skipChance,
    careBonusMult,
    biteRiskMult,
    needThresholdBonus,
    hasPositiveMajority,
    isLazy: has('preguicoso') || has('enrolado'),
    isLateType,
    hasMissingLeg,
    statusNote,
  };
}
