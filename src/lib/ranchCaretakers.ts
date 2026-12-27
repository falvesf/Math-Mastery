import { supabase } from './supabase';
import type { AvatarConfig } from '../components/AvatarCharacter';
import { getBrasiliaParts, getRealUtcMs } from './serverTime';

export type CaretakerTraitId =
  | 'dedicado'
  | 'pontual'
  | 'carinhoso'
  | 'mao_boa'
  | 'caprichoso'
  | 'enrolado'
  | 'esquecido'
  | 'atrasado'
  | 'preguicoso'
  | 'impaciente';

export interface CaretakerTraitInfo {
  id: CaretakerTraitId;
  label: string;
  positive: boolean;
  description: string;
}

export const CARETAKER_TRAITS: Record<CaretakerTraitId, CaretakerTraitInfo> = {
  dedicado: { id: 'dedicado', label: '🌟 Dedicado(a)', positive: true, description: 'Age rápido e atende necessidades urgentes sem perder tempo.' },
  pontual: { id: 'pontual', label: '⏰ Pontual', positive: true, description: 'Chega bem cedo (05h30–05h45) e fica até os bichos dormirem.' },
  carinhoso: { id: 'carinhoso', label: '💛 Carinhoso(a)', positive: true, description: 'Acalma animais estressados e cuida muito bem de filhotes órfãos.' },
  mao_boa: { id: 'mao_boa', label: '🌱 Mão Boa', positive: true, description: 'Rega as hortas plantadas e ajuda no adubo com frequência.' },
  caprichoso: { id: 'caprichoso', label: '🧹 Caprichoso(a)', positive: true, description: 'Mantém cochos, palha e curral sempre limpos.' },
  enrolado: { id: 'enrolado', label: '🐌 Enrolado(a)', positive: false, description: 'Anda devagar, faz rodeios e demora para concluir tarefas.' },
  esquecido: { id: 'esquecido', label: '🤯 Esquecido(a)', positive: false, description: 'Às vezes esquece de dar água/comida ou deixa tarefas pela metade.' },
  atrasado: { id: 'atrasado', label: '⌚ Atrasado(a)', positive: false, description: 'Costuma chegar atrasado (06h30+) e sair antes do fim do expediente.' },
  preguicoso: { id: 'preguicoso', label: '🥱 Preguiçoso(a)', positive: false, description: 'Para bastante para descansar e demora para reagir a urgências.' },
  impaciente: { id: 'impaciente', label: '😤 Impaciente', positive: false, description: 'Dá menos atenção emocional e carinho aos animais.' },
};

export interface CaretakerContract {
  hiredByUserId: string;
  hiredByUserName: string;
  mode: 'hourly' | 'daily_recurring';
  hoursBooked?: number;
  paidCoins: number;
  hiredAt: string;
  expiresAt: string | null; // null para contrato diário recorrente
  lastChargedDayKey: string; // YYYY-MM-DD (Brasília)
}

export interface RanchCaretakerNpc {
  id: string;
  name: string;
  gender: 'male' | 'female';
  avatarConfig: AvatarConfig;
  bio: string;
  /** Dia em que o anúncio/preço/traços foram sorteados */
  dailyKey: string;
  traits: CaretakerTraitId[];
  hourlyRate: number;
  dailyRate: number;
  contract: CaretakerContract | null;
}

interface PoolDoc {
  npcs: RanchCaretakerNpc[];
  lastDailyRollKey: string;
}

const COLLECTION = 'ranch_caretakers_pool';

const MALE_NAMES = [
  'Seu Sebastião', 'Zé do Curral', 'Tião Campeiro', 'Chico Lida',
  'Tonho Vaqueiro', 'Bento Roceiro', 'Damião Sítio', 'Valdir Capataz',
];
const FEMALE_NAMES = [
  'Dona Aparecida', 'Clarice Roça', 'Rosa Leiteira', 'Marlene Sementes',
  'Lúcia Fazenda', 'Tereza Curral', 'Cida Campeira', 'Neide Horta',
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
  const y = d.year;
  const m = String(d.month).padStart(2, '0');
  const day = String(d.day).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function generateCaretakerNpc(id: string, gender: 'male' | 'female', name: string, dayKey: string): RanchCaretakerNpc {
  const seed = hashSeed(`${id}_${dayKey}`);
  const pick = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(seed, s) * arr.length) % arr.length];
  const avatarSeed = hashSeed(id);
  const pickAv = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(avatarSeed, s) * arr.length) % arr.length];

  const avatarConfig: AvatarConfig = {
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
  };

  const rolled = rollDailyTraitsAndRates(id, dayKey);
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
  };
}

function rollDailyTraitsAndRates(npcId: string, dayKey: string): { traits: CaretakerTraitId[]; hourlyRate: number; dailyRate: number } {
  const seed = hashSeed(`${npcId}_${dayKey}_roll`);
  const r = (s: number) => seededRand(seed, s);
  const posPool: CaretakerTraitId[] = ['dedicado', 'pontual', 'carinhoso', 'mao_boa', 'caprichoso'];
  const negPool: CaretakerTraitId[] = ['enrolado', 'esquecido', 'atrasado', 'preguicoso', 'impaciente'];

  const archetype = r(1);
  const traits: CaretakerTraitId[] = [];
  if (archetype < 0.30) {
    // Trabalhador exemplar (2-3 positivos)
    const p1 = posPool[Math.floor(r(2) * posPool.length)];
    let p2 = posPool[Math.floor(r(3) * posPool.length)];
    if (p2 === p1) p2 = posPool[(posPool.indexOf(p1) + 1) % posPool.length];
    traits.push(p1, p2);
    if (r(4) < 0.35) {
      const p3 = posPool.find(x => !traits.includes(x));
      if (p3) traits.push(p3);
    }
  } else if (archetype < 0.72) {
    // Misto (1 positivo + 1 negativo — aluno precisa ponderar!)
    traits.push(posPool[Math.floor(r(2) * posPool.length)]);
    traits.push(negPool[Math.floor(r(3) * negPool.length)]);
    if (r(4) < 0.3) {
      const extra = posPool.find(x => !traits.includes(x));
      if (extra) traits.push(extra);
    }
  } else {
    // Trapalhão / enrolado (1-2 negativos, às vezes barato, às vezes enganoso!)
    const n1 = negPool[Math.floor(r(2) * negPool.length)];
    let n2 = negPool[Math.floor(r(3) * negPool.length)];
    if (n2 === n1) n2 = negPool[(negPool.indexOf(n1) + 1) % negPool.length];
    traits.push(n1, n2);
  }

  const posCount = traits.filter(t => CARETAKER_TRAITS[t].positive).length;
  const negCount = traits.length - posCount;
  // Preço varia diariamente com ruído para que o jogador compare valor x traços!
  const baseHr = 16 + posCount * 5 - negCount * 3 + Math.round((r(5) - 0.35) * 14);
  const hourlyRate = Math.max(8, Math.min(42, baseHr));
  const dailyRate = Math.max(55, Math.round(hourlyRate * (7.2 + r(6) * 1.4)));

  return { traits, hourlyRate, dailyRate };
}

function createInitialPool(dayKey: string): PoolDoc {
  const npcs: RanchCaretakerNpc[] = [];
  const count = 9; // limitado no mundo do tenant!
  for (let i = 0; i < count; i++) {
    const gender: 'male' | 'female' = i % 2 === 0 ? 'male' : 'female';
    const nameList = gender === 'male' ? MALE_NAMES : FEMALE_NAMES;
    const name = nameList[Math.floor(i / 2) % nameList.length];
    npcs.push(generateCaretakerNpc(`caretaker_${i + 1}`, gender, name, dayKey));
  }
  return { npcs, lastDailyRollKey: dayKey };
}

function isContractExpired(c: CaretakerContract | null, nowMs: number): boolean {
  if (!c) return true;
  if (c.mode === 'hourly' && c.expiresAt) {
    return nowMs >= new Date(c.expiresAt).getTime();
  }
  // Diário recorrente: se abandonado por > 4 dias sem renovação (ex. jogador parou de jogar), recicla automaticamente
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

/**
 * Carrega o pool compartilhado do tenant, recicla contratos vencidos e atualiza preços/traços no novo dia.
 */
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

  // Recicla contratos por hora vencidos & sorteia traços/preços diários para trabalhadores disponíveis
  pool.npcs = pool.npcs.map(npc => {
    let nextNpc = { ...npc };
    if (nextNpc.contract && isContractExpired(nextNpc.contract, nowMs)) {
      nextNpc.contract = null;
      dirty = true;
    }
    if (nextNpc.dailyKey !== dayKey && !nextNpc.contract) {
      const rolled = rollDailyTraitsAndRates(nextNpc.id, dayKey);
      nextNpc = { ...nextNpc, dailyKey: dayKey, ...rolled };
      dirty = true;
    }
    return nextNpc;
  });

  // Se virou o dia e quase todos estão ocupados, há chance de 1 novo cidadão aparecer nos classificados (até 12 max)
  if (pool.lastDailyRollKey !== dayKey) {
    pool.lastDailyRollKey = dayKey;
    dirty = true;
    const freeCount = pool.npcs.filter(n => !n.contract).length;
    if (freeCount <= 1 && pool.npcs.length < 12 && seededRand(hashSeed(dayKey), 77) < 0.6) {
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

/**
 * Busca o cuidador atualmente contratado pelo jogador e processa a cobrança diária recorrente se virou o dia.
 */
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
  const idx = pool.npcs.findIndex(n => n.contract && String(n.contract.hiredByUserId) === String(studentId));
  if (idx < 0) return { caretaker: null };

  const npc = pool.npcs[idx];
  const contract = npc.contract!;

  if (contract.mode === 'daily_recurring' && contract.lastChargedDayKey !== dayKey) {
    const cost = npc.dailyRate;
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
      return {
        caretaker: renewed,
        autoRenewMsg: `📰 Renovação diária de ${renewed.name}: -${cost} moedas para o expediente de hoje.`,
      };
    } else {
      // Sem moedas: libera o trabalhador de volta ao mundo
      pool.npcs[idx] = { ...npc, contract: null };
      await savePool(docId, tenantId || null, pool);
      return {
        caretaker: null,
        autoRenewMsg: `⚠️ Sem moedas suficientes (${cost}m) para manter ${npc.name} hoje — contrato encerrado.`,
      };
    }
  }

  return { caretaker: npc };
}

/** Retorna até 3 opções aleatórias do dia para o jornal de classificados dentre cuidadores disponíveis no tenant. */
export async function fetchDailyNewspaperClassifieds(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<{ offers: RanchCaretakerNpc[]; totalAvailable: number; totalPool: number }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const available = pool.npcs.filter(n => !n.contract);

  if (available.length <= 3) {
    return { offers: available, totalAvailable: available.length, totalPool: pool.npcs.length };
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
    totalPool: pool.npcs.length,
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

  const alreadyMine = pool.npcs.find(n => n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (alreadyMine) {
    return { ok: false, message: `Você já contratou ${alreadyMine.name}. Demita primeiro se quiser trocar.` };
  }

  const idx = pool.npcs.findIndex(n => n.id === params.caretakerId);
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
    contract: {
      hiredByUserId: params.studentId,
      hiredByUserName: params.studentName || 'Jogador',
      mode: params.mode,
      ...(params.mode === 'hourly' ? { hoursBooked: hrs } : {}),
      paidCoins: cost,
      hiredAt: new Date(nowMs).toISOString(),
      expiresAt: params.mode === 'hourly' ? new Date(nowMs + hrs * 3600000).toISOString() : null,
      lastChargedDayKey: dayKey,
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
  const idx = pool.npcs.findIndex(n => n.id === params.caretakerId && String(n.contract?.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { ok: false, message: 'Cuidador não encontrado no seu contrato.' };
  const name = pool.npcs[idx].name;
  pool.npcs[idx] = { ...pool.npcs[idx], contract: null };
  await savePool(docId, params.tenantId || null, pool);
  return { ok: true, message: `👋 ${name} foi dispensado(a) e voltou ao mercado de classificados (valor já pago não é reembolsado).` };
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
  isLazy: boolean;
  isLateType: boolean;
  statusNote: string;
}

export function getCaretakerWorkStatus(npc: RanchCaretakerNpc, nowMs = getRealUtcMs()): CaretakerWorkStatus {
  const br = getBrasiliaParts(nowMs);
  const curMin = br.minuteOfDay;
  const seed = hashSeed(`${npc.id}_${getBrasiliaDayKey(nowMs)}_sched`);

  const has = (t: CaretakerTraitId) => npc.traits.includes(t);
  const isLateType = has('atrasado') || has('preguicoso');
  const isPunctual = has('pontual') || has('dedicado');

  // Chegada base: 05:30–06:00 (330..360); pontual: 05:30–05:45; atrasado: 06:15–07:05
  let shiftStartMin = 330 + Math.floor(seededRand(seed, 1) * 30);
  let shiftEndMin = 19 * 60 + 30; // 19:30 quando os bichos vão dormir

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
  speedMult = Math.max(0.58, Math.min(1.32, speedMult));

  let skipChance = 0.06;
  if (has('esquecido')) skipChance += 0.30;
  if (has('preguicoso')) skipChance += 0.20;
  if (has('enrolado')) skipChance += 0.12;
  if (has('dedicado')) skipChance = 0.0;
  skipChance = Math.max(0, Math.min(0.62, skipChance));

  let careBonusMult = 1.0;
  if (has('carinhoso') || has('dedicado')) careBonusMult += 0.22;
  if (has('impaciente')) careBonusMult -= 0.22;

  const statusNote = expired
    ? 'Contrato encerrado'
    : inHours
      ? `Em serviço (${fmt(shiftStartMin)}–${fmt(shiftEndMin)})`
      : curMin < shiftStartMin
        ? `Chega às ${fmt(shiftStartMin)}`
        : `Saiu às ${fmt(shiftEndMin)} (bichos dormindo)`;

  return {
    onDuty: inHours,
    shiftStartMin,
    shiftEndMin,
    arrivalStr: fmt(shiftStartMin),
    departureStr: fmt(shiftEndMin),
    speedMult,
    skipChance,
    careBonusMult,
    isLazy: has('preguicoso') || has('enrolado'),
    isLateType,
    statusNote,
  };
}
