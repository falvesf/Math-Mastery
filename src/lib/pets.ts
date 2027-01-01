import { supabase } from './supabase';
import type { PetAppearance } from './petCustomization';
import {
  computePetLifeState, getDependentBabiesForMother, type PetGenetics, type PetInjury,
} from './petGenetics';
import { getRealUtcMs } from './serverTime';
import { recordRanchHistoryEvent } from './ranchCrops';

export interface PetBazarListing {
  forSale: boolean;
  price: number;
  sellerId: string;
  sellerName: string;
  tenantId?: string | null;
  listedAt: string;
}

export interface PetStats {
  hp?: number;
  attack?: number;
  defense?: number;
  evasion?: number;
  critChance?: number;
  speed?: number;
  attackSpeed?: number;
  energy?: number;
  hygiene?: number;
  bladder?: number;
  stress?: number;
  relPoints?: number;
  lastProducedAt?: string;
  lastBredAt?: string;
  bazarListing?: PetBazarListing | null;
  appearance?: PetAppearance;
  genetics?: PetGenetics;
  injuries?: PetInjury[];
  strayState?: 'neighbor_stray' | 'wild';
}

export interface PetHistoryEntry {
  at: string;
  type: 'achievement' | 'record';
  text: string;
}

export interface Pet {
  id: string;
  student_id: string;
  tenant_id?: string | null;
  animal_model_id?: string | null;
  species_name?: string | null;
  name?: string | null;
  level: number;
  xp: number;
  relationship: number; // 1..5
  hunger: number;
  thirst: number;
  interaction: number;
  training: number;
  hunger_updated_at: string;
  thirst_updated_at: string;
  interaction_updated_at: string;
  state: 'ranch' | 'equipped' | 'ran_away' | 'dead';
  equipped: boolean;
  stats?: PetStats;
  history?: PetHistoryEntry[];
  created_at?: string;
}

/** Configuração de cada NÍVEL de relacionamento. */
export const RELATIONSHIP_LEVELS: Record<number, {
  name: string;
  /** Horas que a barra dura de 100% → 0%. */
  barHours: number;
  /** Horas "aguardando comida/água" após esvaziar antes de fugir/morrer. */
  waitHours: number;
  /** O que acontece se a espera expirar: foge ou morre. */
  onStarve: 'flee' | 'die';
  /** O que acontece se a INTERAÇÃO esvaziar: foge, fica irritado ou triste. */
  onInteraction: 'flee' | 'angry' | 'sad';
  /** Bloqueio (horas) ao ficar irritado/triste [min, max]. */
  blockHours?: [number, number];
}> = {
  [-1]: { name: 'Traumatizado', barHours: 10, waitHours: 4, onStarve: 'flee', onInteraction: 'flee' },
  0: { name: 'Magoado / Desconfiado', barHours: 10, waitHours: 6, onStarve: 'flee', onInteraction: 'flee' },
  1: { name: 'Selvagem', barHours: 12, waitHours: 12, onStarve: 'flee', onInteraction: 'flee' },
  2: { name: 'Doméstico', barHours: 15, waitHours: 12, onStarve: 'flee', onInteraction: 'flee' },
  3: { name: 'Companheiro', barHours: 18, waitHours: 15, onStarve: 'die', onInteraction: 'angry', blockHours: [3, 6] },
  4: { name: 'Aliado Fiel', barHours: 21, waitHours: 18, onStarve: 'die', onInteraction: 'angry', blockHours: [1, 2] },
  5: { name: 'Alma Gêmea', barHours: 24, waitHours: 24, onStarve: 'die', onInteraction: 'sad', blockHours: [1 / 6, 1] },
};

export function relationshipName(level: number): string {
  const k = Math.max(-1, Math.min(5, Math.round(level)));
  return RELATIONSHIP_LEVELS[k]?.name || (k <= 0 ? 'Magoado' : 'Selvagem');
}

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const hoursSince = (iso: string, now: number) => Math.max(0, (now - new Date(iso).getTime()) / 3600000);

/** Decai UMA barra (0..100) em tempo real, conforme as horas do nível. */
function decayBar(value: number, updatedAt: string, barHours: number, now: number) {
  const hrs = hoursSince(updatedAt, now);
  const perHour = 100 / Math.max(0.1, barHours);
  const decayed = clamp(value - perHour * hrs);
  // Horas que a barra já passou em ZERO (para a janela de espera).
  const hoursAtZero = hrs - (value / perHour);
  return { value: decayed, hoursAtZero: Math.max(0, hoursAtZero) };
}

export interface PetComputed {
  hunger: number; thirst: number; interaction: number;
  /** Horas em que a barra está zerada (janela de espera). */
  hungerZeroH: number; thirstZeroH: number; interactionZeroH: number;
  hungry: boolean; thirsty: boolean; lonely: boolean;
  /** Situação sugerida a aplicar (fuga/morte/irritado/triste). */
  suggested: 'none' | 'flee' | 'die' | 'angry' | 'sad';
}

/**
 * Calcula o estado ATUAL do pet considerando o tempo decorrido (mesmo offline),
 * inclusive para pets equipados que também vivem e interagem no Rancho.
 */
export function computePet(pet: Pet, now = getRealUtcMs()): PetComputed {
  const lvl = RELATIONSHIP_LEVELS[Math.max(-1, Math.min(5, pet.relationship))] || RELATIONSHIP_LEVELS[1];
  if (pet.state === 'dead' || pet.state === 'ran_away') {
    return {
      hunger: pet.hunger, thirst: pet.thirst, interaction: pet.interaction,
      hungerZeroH: 0, thirstZeroH: 0, interactionZeroH: 0,
      hungry: false, thirsty: false, lonely: false, suggested: 'none',
    };
  }
  const h = decayBar(pet.hunger, pet.hunger_updated_at, lvl.barHours, now);
  const t = decayBar(pet.thirst, pet.thirst_updated_at, lvl.barHours, now);
  const i = decayBar(pet.interaction, pet.interaction_updated_at, lvl.barHours, now);
  const hungry = h.value <= 0.01, thirsty = t.value <= 0.01, lonely = i.value <= 0.01;

  let suggested: PetComputed['suggested'] = 'none';
  // Relacionamento muito baixo ou negativo -> grande propensão a fugir!
  if (pet.relationship <= -1) suggested = 'flee';
  else if (pet.relationship <= 0 && (hungry || thirsty || lonely)) suggested = 'flee';
  // Fome/Sede zeradas além da janela de espera → foge ou morre.
  else if (hungry && h.hoursAtZero >= lvl.waitHours) suggested = lvl.onStarve;
  else if (thirsty && t.hoursAtZero >= lvl.waitHours) suggested = lvl.onStarve;
  // Interação zerada isolada (com fome e sede saudáveis) não faz fugir de imediato — deixa triste/irritado;
  // só sugere fuga se combinada com fome/sede baixas ou após abandono prolongado (2x janela).
  else if (lonely && (h.value < 25 || t.value < 25) && i.hoursAtZero >= lvl.waitHours) {
    suggested = lvl.onInteraction === 'flee' ? 'flee' : (lvl.onInteraction === 'angry' ? 'angry' : 'sad');
  } else if (lonely && i.hoursAtZero >= lvl.waitHours * 2 && pet.relationship <= 1) {
    suggested = 'flee';
  } else if (lonely && i.hoursAtZero >= 0) {
    suggested = lvl.onInteraction === 'angry' ? 'angry' : 'sad';
  }

  return { hunger: h.value, thirst: t.value, interaction: i.value, hungerZeroH: h.hoursAtZero, thirstZeroH: t.hoursAtZero, interactionZeroH: i.hoursAtZero, hungry, thirsty, lonely, suggested };
}

/** Carrega os pets do aluno. */
export async function fetchPets(studentId: string): Promise<Pet[]> {
  if (!studentId) return [];
  const { data } = await supabase.from('pets').select('*').eq('student_id', studentId).order('created_at', { ascending: true });
  return (data as Pet[]) || [];
}

/** Salva um pet. */
export async function savePet(pet: Pet): Promise<void> {
  const { error } = await supabase.from('pets').update({
    name: pet.name, level: pet.level, xp: pet.xp, relationship: pet.relationship,
    hunger: pet.hunger, thirst: pet.thirst, interaction: pet.interaction, training: pet.training,
    hunger_updated_at: pet.hunger_updated_at, thirst_updated_at: pet.thirst_updated_at, interaction_updated_at: pet.interaction_updated_at,
    state: pet.state, equipped: pet.equipped, stats: pet.stats, history: pet.history,
  }).eq('id', pet.id);
  if (error) throw error;
}

/** Adiciona uma entrada no histórico (conquista ou registro). */
export function withHistory(pet: Pet, type: PetHistoryEntry['type'], text: string): Pet {
  const history = [...(pet.history || []), { at: new Date(getRealUtcMs()).toISOString(), type, text }];
  return { ...pet, history };
}

/** Alimenta o pet: adiciona `feedHours` horas de saciedade e fortalece o relacionamento (especialmente com alimento predileto). */
export function feedPet(pet: Pet, feedHours: number, now = getRealUtcMs(), isFavorite = false): Pet {
  const lvl = RELATIONSHIP_LEVELS[Math.max(1, Math.min(5, pet.relationship))];
  const add = (feedHours / lvl.barHours) * 100;
  const c = computePet(pet, now);
  const stats: PetStats = { ...(pet.stats || {}) };
  let relationship = pet.relationship;
  const gained = isFavorite ? 2 : 1;
  let pts = (stats.relPoints || 0) + gained;
  // A cada 4 pontos (ou 2 comidas prediletas) sobe o nível de relacionamento (1 -> 5)
  if (pts >= 4 && relationship < 5) {
    relationship = Math.min(5, relationship + 1);
    pts = 0;
  }
  stats.relPoints = pts;
  const iso = new Date(now).toISOString();
  return { ...pet, hunger: clamp(c.hunger + add), relationship, stats, hunger_updated_at: iso, state: 'ranch' };
}

/** Promove ou reduz pontos de relacionamento por cuidado/socialização/insistência/negligência. */
export function addPetRelationshipPoints(pet: Pet, points = 1): Pet {
  const stats: PetStats = { ...(pet.stats || {}) };
  let relationship = pet.relationship;
  let pts = (stats.relPoints || 0) + points;
  while (pts >= 4 && relationship < 5) {
    relationship = Math.min(5, relationship + 1);
    pts -= 4;
  }
  while (pts < 0 && relationship > -1) {
    relationship = Math.max(-1, relationship - 1);
    pts += 4;
  }
  if (relationship >= 5) pts = Math.max(0, Math.min(3, pts));
  if (relationship <= -1) pts = Math.max(-4, pts);
  stats.relPoints = pts;
  return { ...pet, relationship, stats };
}

/**
 * Busca pets que fugiram (`state = 'ran_away'`) no tenant para evento raro de resgate em cenários.
 * Aparece em baixa probabilidade tanto para o dono original (~7%) quanto para outros jogadores (~3.5%).
 */
export async function fetchStrayRunawayPets(tenantId: string | null | undefined, viewerId: string): Promise<Pet[]> {
  try {
    let q = supabase.from('pets').select('*').eq('state', 'ran_away').limit(25);
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q;
    const rows = (data as Pet[]) || [];
    return rows.filter(p => {
      if (p.stats?.strayState === 'neighbor_stray') return false;
      const isOwner = String(p.student_id) === String(viewerId);
      // Baixa probabilidade de encontrar o pet fugido ao entrar no cenário
      return Math.random() < (isOwner ? 0.08 : 0.035);
    });
  } catch {
    return [];
  }
}

/**
 * Resgata um pet fugido em um cenário, devolvendo-o ao Rancho do jogador que o resgatou
 * mantendo seu nível de treinamento, XP, cor de pelagem, nome e acessórios equipados.
 */
export async function rescueRunawayPet(pet: Pet, rescuerId: string, rescuerName: string): Promise<Pet> {
  const nowIso = new Date(getRealUtcMs()).toISOString();
  const prevOwner = pet.student_id;
  const restored: Pet = withHistory(
    {
      ...pet,
      student_id: rescuerId,
      state: 'ranch',
      equipped: false,
      relationship: Math.max(1, pet.relationship || 1),
      hunger: Math.max(35, pet.hunger || 35),
      thirst: Math.max(35, pet.thirst || 35),
      interaction: Math.max(40, pet.interaction || 40),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: { ...(pet.stats || {}), relPoints: 0 },
    },
    'achievement',
    prevOwner === rescuerId
      ? `Foi reencontrado e resgatado nos cenários pelo seu dono (${rescuerName})!`
      : `Foi encontrado perdido nos cenários e resgatado por ${rescuerName}!`
  );
  const { error } = await supabase.from('pets').update({
    student_id: restored.student_id,
    state: restored.state,
    equipped: false,
    relationship: restored.relationship,
    hunger: restored.hunger,
    thirst: restored.thirst,
    interaction: restored.interaction,
    hunger_updated_at: restored.hunger_updated_at,
    thirst_updated_at: restored.thirst_updated_at,
    interaction_updated_at: restored.interaction_updated_at,
    stats: restored.stats,
    history: restored.history,
  }).eq('id', pet.id);
  if (error) throw error;
  return restored;
}

/** Anuncia um pet vivo no Bazar preservando nome, cor, acessórios e treinamento. */
export async function listPetOnBazar(pet: Pet, price: number, sellerName: string, tenantId?: string | null): Promise<Pet> {
  const next: Pet = withHistory(
    {
      ...pet,
      equipped: false,
      state: 'ranch',
      stats: {
        ...(pet.stats || {}),
        bazarListing: {
          forSale: true,
          price: Math.max(1, Math.round(price)),
          sellerId: pet.student_id,
          sellerName,
          tenantId: tenantId || pet.tenant_id || null,
          listedAt: new Date().toISOString(),
        },
      },
    },
    'record',
    `Anunciado no Bazar de Animais por ${Math.round(price)} moedas.`
  );
  await savePet(next);
  return next;
}

/** Remove o anúncio do pet do Bazar, devolvendo-o ao Rancho do vendedor. */
export async function unlistPetFromBazar(pet: Pet): Promise<Pet> {
  const nextStats = { ...(pet.stats || {}) };
  delete nextStats.bazarListing;
  const next: Pet = { ...pet, stats: nextStats };
  await savePet(next);
  return next;
}

/** Lista pets à venda no Bazar (filtrando por tenant quando informado). */
export async function fetchBazarPets(tenantId?: string | null): Promise<Pet[]> {
  try {
    let q = supabase.from('pets').select('*').eq('state', 'ranch').eq('equipped', false).eq('stats->bazarListing->>forSale', 'true');
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q;
    return ((data as Pet[]) || []).filter(p => p.stats?.bazarListing?.forSale);
  } catch {
    return [];
  }
}

/** Compra um pet no Bazar: transfere propriedade preservando nome, cor, acessórios, nível e treino. */
export async function buyBazarPet(pet: Pet, buyerId: string, buyerName: string): Promise<Pet> {
  const prevOwnerId = pet.student_id;
  const nowIso = new Date(getRealUtcMs()).toISOString();
  const nextStats = { ...(pet.stats || {}) };
  delete nextStats.bazarListing;
  const transferred = withHistory(
    {
      ...pet,
      student_id: buyerId,
      state: 'ranch' as const,
      equipped: false,
      relationship: Math.max(1, pet.relationship || 1),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: nextStats,
    },
    'achievement',
    `Adquirido no Bazar por ${buyerName} (treinamento e acessórios preservados)!`
  );
  const { error } = await supabase.from('pets').update({
    student_id: transferred.student_id,
    state: 'ranch',
    equipped: false,
    relationship: transferred.relationship,
    hunger_updated_at: transferred.hunger_updated_at,
    thirst_updated_at: transferred.thirst_updated_at,
    interaction_updated_at: transferred.interaction_updated_at,
    stats: transferred.stats,
    history: transferred.history,
  }).eq('id', pet.id);
  if (error) throw error;

  // Se era mãe de filhotes dependentes no rancho do vendedor, registra que ficaram órfãos
  try {
    const pricePaid = Number(pet.stats?.bazarListing?.price || 0);
    const pName = pet.name || pet.species_name || 'Animal';
    if (prevOwnerId && prevOwnerId !== buyerId) {
      recordRanchHistoryEvent(prevOwnerId, pet.tenant_id || null, {
        category: 'pet',
        severity: 'info',
        petId: pet.id,
        petName: pName,
        text: `${pName} foi vendido(a) no Bazar para ${buyerName}${pricePaid ? ` por ${pricePaid} moedas` : ''}.`,
      }).catch(() => {});
    }
    if (buyerId) {
      recordRanchHistoryEvent(buyerId, pet.tenant_id || null, {
        category: 'pet',
        severity: 'achievement',
        petId: pet.id,
        petName: pName,
        text: `Adquiriu ${pName} no Bazar${pricePaid ? ` por ${pricePaid} moedas` : ''}!`,
      }).catch(() => {});
    }
    if (prevOwnerId && prevOwnerId !== buyerId) {
      const sellerPets = await fetchPets(prevOwnerId);
      const nowMs = Date.now();
      for (const b of sellerPets) {
        if (b.state !== 'ranch') continue;
        const life = computePetLifeState(b, nowMs);
        if (!life.isDependentBaby) continue;
        const g = life.genetics;
        if (String(g.parents?.motherId || '') === String(pet.id) || String(g.fosterMotherId || '') === String(pet.id)) {
          const orphanNote = withHistory(
            g.fosterMotherId === pet.id
              ? { ...b, stats: { ...(b.stats || {}), genetics: { ...g, fosterMotherId: null } } }
              : b,
            'record',
            `Ficou órfão de mãe após a venda de ${pet.name || pet.species_name || 'sua mãe'} no Bazar. Precisa de cuidados do jogador ou de uma mãe adotiva!`
          );
          await savePet(orphanNote).catch(() => {});
        }
      }
    }
  } catch { /* noop */ }
  return transferred;
}

/** Verifica se algum pet no rancho está passando fome ou sede e envia aviso dos vizinhos na Caixa de Correio (máx 1x a cada 12h). */
export async function checkAndSendRanchNeglectMailbox(
  studentId: string,
  tenantId?: string | null,
  foodLevel?: number,
  waterLevel?: number,
  nowMs?: number
): Promise<void> {
  if (!studentId || !tenantId) return;
  try {
    const pets = await fetchPets(studentId);
    const ranchPets = pets.filter(p => p.state !== 'dead' && p.state !== 'ran_away');
    if (ranchPets.length === 0) return;

    const now = nowMs ?? getRealUtcMs();
    const hungry = ranchPets.filter(p => {
      const c = computePet(p, now);
      return c.hungry || c.hunger < 25;
    });
    const thirsty = ranchPets.filter(p => {
      const c = computePet(p, now);
      return c.thirsty || c.thirst < 25;
    });
    if (hungry.length === 0 && thirsty.length === 0) return;

    const affected = Array.from(new Set([...hungry, ...thirsty]));
    const bucket12h = Math.floor(now / (12 * 3600000));
    const names = affected.map(p => p.name || p.species_name || 'Pet').slice(0, 3).join(', ');
    const issueLabel = hungry.length > 0 && thirsty.length > 0
      ? 'passando fome e sede'
      : hungry.length > 0
        ? 'passando fome'
        : 'passando sede';
    const emptyFood = foodLevel !== undefined && foodLevel < 15;
    const emptyWater = waterLevel !== undefined && waterLevel < 15;
    const troughNote = emptyFood && emptyWater
      ? ' e o cocho de comida e o bebedouro estão praticamente vazios'
      : emptyFood && hungry.length > 0
        ? ' e o cocho de comida está praticamente vazio'
        : emptyWater && thirsty.length > 0
          ? ' e o bebedouro está praticamente vazio'
          : '';
    const { sendMailboxMessage } = await import('./mailbox');
    await sendMailboxMessage({
      tenantId,
      senderType: 'admin',
      senderName: 'Vizinhos do Rancho',
      targetType: 'user',
      targetValue: studentId,
      title: `🚨 Vizinhos viram seus animais ${issueLabel} no Rancho!`,
      body:
        `Olá! Moradores e vizinhos próximos ao seu rancho notaram que ${names} ${affected.length > 1 ? `estão ${issueLabel}` : `está ${issueLabel}`}${troughNote}.\n\n` +
        `Visite o seu Rancho o quanto antes, abasteça o cocho/bebedouro ou cuide dos seus animais para evitar que fujam ou adoeçam por maus-tratos!`,
      dedupeKey: `ranch_neglect_${studentId}_${bucket12h}`,
    });
    recordRanchHistoryEvent(studentId, tenantId, {
      id: `neglect_${bucket12h}`,
      category: 'pet',
      severity: 'critical',
      petId: affected.length === 1 ? affected[0].id : undefined,
      petName: affected.length === 1 ? (affected[0].name || affected[0].species_name) : undefined,
      text: `⚠️ Alerta dos vizinhos: ${names} ${affected.length > 1 ? `estavam ${issueLabel}` : `estava ${issueLabel}`}${troughNote}.`,
    }).catch(() => {});
  } catch {
    /* noop */
  }
}

/** Estado do rancho (nível de água do bebedouro, etc.). */
export async function fetchRanch(studentId: string): Promise<{ water_level: number; water_updated_at: string } | null> {
  if (!studentId) return null;
  const { data } = await supabase.from('ranches').select('*').eq('student_id', studentId).maybeSingle();
  return (data as any) || null;
}

export async function upsertRanch(studentId: string, tenantId: string | null, patch: { water_level?: number; water_updated_at?: string }): Promise<void> {
  await supabase.from('ranches').upsert({ student_id: studentId, tenant_id: tenantId, ...patch }, { onConflict: 'student_id' });
}

/** Equipamentos do rancho (cochos/palha). */
export async function fetchRanchItems(studentId: string): Promise<{ id: string; kind: string; level: number }[]> {
  if (!studentId) return [];
  const { data } = await supabase.from('ranch_items').select('*').eq('student_id', studentId);
  return (data as any[]) || [];
}

/** Tem os itens BÁSICOS para domesticar? (1 cocho de comida, 1 de água, palha) */
export function hasBasicRanch(kinds: string[]): boolean {
  return kinds.includes('food_trough') && kinds.includes('water_trough') && kinds.includes('hay');
}

// ---- BATALHAS / XP ----
/** XP necessário para o próximo nível do PET (metade da curva dos monstros). */
export function petXpToNext(level: number): number {
  return Math.round(300 * Math.max(1, level));
}

/** Verifica se um pet pode ser recrutado/equipado para batalhas e aventuras. */
export function getPetRecruitBlockReason(pet: Pet, allPets: Pet[], nowMs = getRealUtcMs()): string | null {
  if (!pet || pet.state === 'dead' || pet.state === 'ran_away') return 'Este animal não está disponível no rancho.';
  const life = computePetLifeState(pet, nowMs);
  if (life.isDependentBaby) {
    const left = Math.max(0.1, life.dependencyDays - life.ageDays).toFixed(1).replace('.', ',');
    return `🍼 ${pet.name || pet.species_name} ainda é filhote dependente e não pode ser recrutado (fica independente em ${left}d).`;
  }
  const babies = getDependentBabiesForMother(pet, allPets, nowMs);
  if (babies.length > 0) {
    const names = babies.map(b => b.name || b.species_name || 'Filhote').join(', ');
    return `🤱 ${pet.name || pet.species_name} está cuidando de cria(s) (${names}) e não pode ser recrutada até que fiquem independentes!`;
  }
  return null;
}

/** Equipa um pet para batalha (só um por vez). */
export async function equipPet(studentId: string, petId: string): Promise<void> {
  if (!studentId) return;
  const allPets = await fetchPets(studentId);
  const target = allPets.find(p => String(p.id) === String(petId));
  if (target) {
    const block = getPetRecruitBlockReason(target, allPets);
    if (block) throw new Error(block);
  }
  await supabase.from('pets').update({ equipped: false, state: 'ranch' }).eq('student_id', studentId).eq('equipped', true);
  await supabase.from('pets').update({ equipped: true, state: 'equipped' }).eq('id', petId).eq('student_id', studentId);
}

/** Solta um pet domesticado de volta na natureza. */
export async function releasePet(pet: Pet): Promise<void> {
  if (!pet?.id) return;
  const updated = withHistory(
    { ...pet, equipped: false, state: 'ran_away' as const },
    'record',
    'Foi solto de volta na natureza pelo dono.'
  );
  await savePet(updated);
  if (pet.student_id) {
    recordRanchHistoryEvent(pet.student_id, pet.tenant_id || null, {
      category: 'pet',
      severity: 'warning',
      petId: pet.id,
      petName: pet.name || pet.species_name,
      text: `${pet.name || pet.species_name || 'Animal'} foi solto(a) de volta na natureza.`,
    }).catch(() => {});
  }
}

/**
 * Aplica o resultado de uma batalha ao PET equipado:
 * - monstro derrotado → ganha XP (sobe de nível com curva METADE dos monstros);
 * - monstro da MESMA ESPÉCIE → perde XP; muitos abates da mesma espécie podem fazer o pet IR EMBORA (se relacionamento baixo).
 */
export function applyPetBattleResult(pet: Pet, opts: { monsterXp: number; sameSpecies: boolean }): { pet: Pet; message: string } {
  if (!pet || (pet.state !== 'ranch' && pet.state !== 'equipped')) return { pet, message: '' };
  const xp = Math.max(0, Math.round(opts.monsterXp || 0));

  if (opts.sameSpecies) {
    const stats: any = { ...(pet.stats || {}) };
    stats.sameSpeciesKills = (stats.sameSpeciesKills || 0) + 1;
    const lost = Math.max(1, Math.round(xp * 0.5));
    let newXp = pet.xp - lost; let level = pet.level;
    if (newXp < 0) { if (level > 1) { level -= 1; newXp = petXpToNext(level) + newXp; } else newXp = 0; }
    let p = withHistory({ ...pet, xp: newXp, level, stats }, 'record', `Um ${pet.species_name || 'animal'} da mesma espécie foi abatido — perdeu ${lost} XP.`);
    if (stats.sameSpeciesKills >= 5 && pet.relationship < 3 && Math.random() < (0.05 * (6 - pet.relationship))) {
      p = withHistory({ ...p, state: 'ran_away', equipped: false }, 'achievement', `Foi embora: muitos ${pet.species_name || 'animais'} da sua espécie foram abatidos e o relacionamento estava baixo.`);
      return { pet: p, message: `💔 ${pet.name || 'Seu pet'} foi embora (muitos abates da mesma espécie).` };
    }
    return { pet: p, message: `📉 ${pet.name || 'Pet'} perdeu ${lost} XP.` };
  }

  let xpAcc = pet.xp + xp; let level = pet.level; let leveled = false;
  const stats: any = { ...(pet.stats || {}) };
  while (xpAcc >= petXpToNext(level) && level < 99) {
    xpAcc -= petXpToNext(level); level++; leveled = true;
    if (stats.hp) stats.hp = Math.round(stats.hp * 1.08);
    if (stats.attack) stats.attack = Math.round(stats.attack * 1.08);
    if (stats.defense) stats.defense = Math.round(stats.defense * 1.05 + 1);
    if (stats.speed) stats.speed = Math.round(stats.speed * 1.03 * 100) / 100;
  }
  let p: Pet = { ...pet, xp: xpAcc, level, stats };
  if (leveled) p = withHistory(p, 'achievement', `Subiu para o nível ${level}!`);
  p = withHistory(p, 'record', `Ganhou ${xp} XP em batalha.`);
  return { pet: p, message: leveled ? `⬆️ ${pet.name || 'Pet'} subiu para o nível ${level}!` : `✨ ${pet.name || 'Pet'} ganhou ${xp} XP.` };
}
