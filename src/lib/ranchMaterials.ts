import { supabase } from './supabase';
import { getBrasiliaParts, getRealUtcMs } from './serverTime';

export type RanchMaterialKey = 'woodLogs' | 'stones' | 'branches' | 'strawHandfuls';

export type RanchStagingKind =
  | 'water_bucket'
  | 'ration_bag'
  | 'fruit_crate'
  | 'hay_bale'
  | 'fence_kit'
  | 'structure_crate';

export interface RanchStagingItem {
  id: string;
  kind: RanchStagingKind;
  title: string;
  itemId?: string;
  imageUrl?: string;
  /** Peso total da porção em gramas (para ração/frutas). */
  weightGrams?: number;
  /** Quantidade de itens agrupados (ex: frutas no caixote até 50, ou madeiras no kit cerca). */
  quantity: number;
  /** Para kit cerca ou estrutura: nível do equipamento/material. */
  level?: number;
  ranchKind?: string;
  createdAt: string;
}

export interface RanchDroppedMaterialNode {
  id: string;
  kind: 'woodLogs' | 'stones' | 'branches' | 'strawHandfuls';
  amount: number;
  x: number;
  z: number;
}

export interface RanchStructureUpgradeRequirement {
  itemId: string;
  itemTitle?: string;
  qty: number;
}

export interface RanchMaterialsDoc {
  woodLogs: number;
  stones: number;
  branches: number;
  strawHandfuls: number; // 100 palhas soltas = 1 fardo cheio de cama/alimento
  stagingQueue: RanchStagingItem[];
  scatteredCollectibles: RanchDroppedMaterialNode[];
  /** Cooldown diário real de árvores derrubadas / recursos recolhidos por cenário: scenarioKey -> dayKey -> keys[] */
  dailyScenarioGathered: Record<string, Record<string, string[]>>;
  /** Sinalizador de foco inicial da câmera e memória do último alvo visto */
  entryBeacon?: { x: number; z: number } | null;
  lastCameraTarget?: { x: number; y: number; z: number } | null;
  updatedAt: string;
}

const COLLECTION = 'ranch_materials_state';

export function getBrasiliaDayString(nowMs = getRealUtcMs()): string {
  const b = getBrasiliaParts(nowMs);
  return `${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`;
}

export function createEmptyMaterialsDoc(): RanchMaterialsDoc {
  return {
    woodLogs: 0,
    stones: 0,
    branches: 0,
    strawHandfuls: 0,
    stagingQueue: [],
    scatteredCollectibles: [],
    dailyScenarioGathered: {},
    entryBeacon: null,
    lastCameraTarget: null,
    updatedAt: new Date(getRealUtcMs()).toISOString(),
  };
}

function lsKey(studentId: string): string {
  return `math_mastery_ranch_materials_${studentId}`;
}

function readLocal(studentId: string): RanchMaterialsDoc | null {
  try {
    const raw = localStorage.getItem(lsKey(studentId));
    if (!raw) return null;
    const p = JSON.parse(raw);
    return { ...createEmptyMaterialsDoc(), ...p };
  } catch {
    return null;
  }
}

function writeLocal(studentId: string, doc: RanchMaterialsDoc): void {
  try {
    localStorage.setItem(lsKey(studentId), JSON.stringify(doc));
  } catch { /* noop */ }
}

export async function loadRanchMaterials(studentId: string): Promise<RanchMaterialsDoc> {
  if (!studentId) return createEmptyMaterialsDoc();
  const local = readLocal(studentId);
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();
    if (data?.data && typeof data.data === 'object') {
      const merged: RanchMaterialsDoc = {
        ...createEmptyMaterialsDoc(),
        ...(data.data as any),
      };
      // Prune coletas antigas (> 3 dias) para manter o documento enxuto
      const todayKey = getBrasiliaDayString();
      const cleanedDaily: Record<string, Record<string, string[]>> = {};
      for (const [scKey, days] of Object.entries(merged.dailyScenarioGathered || {})) {
        if (days && typeof days === 'object' && Array.isArray(days[todayKey])) {
          cleanedDaily[scKey] = { [todayKey]: days[todayKey] };
        }
      }
      merged.dailyScenarioGathered = cleanedDaily;
      writeLocal(studentId, merged);
      return merged;
    }
  } catch { /* noop */ }
  return local || createEmptyMaterialsDoc();
}

export async function saveRanchMaterials(
  studentId: string,
  tenantId: string | null | undefined,
  doc: RanchMaterialsDoc
): Promise<void> {
  if (!studentId) return;
  const nextDoc: RanchMaterialsDoc = {
    ...doc,
    updatedAt: new Date(getRealUtcMs()).toISOString(),
  };
  writeLocal(studentId, nextDoc);
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();
    if (existing?.id) {
      await supabase.from('system_collections').update({ data: nextDoc, tenant_id: tenantId || null }).eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: studentId,
        tenant_id: tenantId || null,
        data: nextDoc,
      });
    }
  } catch { /* noop */ }
}

export async function addRanchMaterialsDelta(
  studentId: string,
  tenantId: string | null | undefined,
  delta: Partial<Record<RanchMaterialKey, number>>,
  dailyGatherTag?: { scenarioKey: string; resourceId: string }
): Promise<RanchMaterialsDoc> {
  const cur = await loadRanchMaterials(studentId);
  const next: RanchMaterialsDoc = {
    ...cur,
    woodLogs: Math.max(0, (cur.woodLogs || 0) + (delta.woodLogs || 0)),
    stones: Math.max(0, (cur.stones || 0) + (delta.stones || 0)),
    branches: Math.max(0, (cur.branches || 0) + (delta.branches || 0)),
    strawHandfuls: Math.max(0, (cur.strawHandfuls || 0) + (delta.strawHandfuls || 0)),
  };
  if (dailyGatherTag) {
    const today = getBrasiliaDayString();
    const scMap = { ...(next.dailyScenarioGathered || {}) };
    const dayArr = Array.from(new Set([...(scMap[dailyGatherTag.scenarioKey]?.[today] || []), dailyGatherTag.resourceId]));
    scMap[dailyGatherTag.scenarioKey] = { [today]: dayArr };
    next.dailyScenarioGathered = scMap;
  }
  await saveRanchMaterials(studentId, tenantId, next);
  return next;
}

export async function enqueueRanchStagingItems(
  studentId: string,
  tenantId: string | null | undefined,
  itemsToAdd: Omit<RanchStagingItem, 'id' | 'createdAt'>[]
): Promise<RanchMaterialsDoc> {
  const cur = await loadRanchMaterials(studentId);
  const nowIso = new Date(getRealUtcMs()).toISOString();
  const nextQueue = [...(cur.stagingQueue || [])];
  for (const item of itemsToAdd) {
    // Agrupa caixotes de fruta do mesmo item até 50 unidades por caixote
    if (item.kind === 'fruit_crate' && item.itemId) {
      let rem = Math.max(1, item.quantity || 1);
      for (const existing of nextQueue) {
        if (existing.kind === 'fruit_crate' && existing.itemId === item.itemId && existing.quantity < 50 && rem > 0) {
          const room = 50 - existing.quantity;
          const add = Math.min(room, rem);
          existing.quantity += add;
          rem -= add;
        }
      }
      while (rem > 0) {
        const chunk = Math.min(50, rem);
        nextQueue.push({
          ...item,
          quantity: chunk,
          id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          createdAt: nowIso,
        });
        rem -= chunk;
      }
    } else {
      nextQueue.push({
        ...item,
        id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: nowIso,
      });
    }
  }
  const next = { ...cur, stagingQueue: nextQueue.slice(-48) };
  await saveRanchMaterials(studentId, tenantId, next);
  return next;
}

// ---- CÁLCULOS MATEMÁTICOS REAIS (GRAMAS, QUILOS E PORCENTAGEM POR NÍVEL) ----

/** Capacidade do cocho de comida em gramas por nível (Nv.1 = 2,5kg, Nv.2 = 6kg, Nv.3 = 15kg). */
export function getFoodTroughCapacityGrams(level: number): number {
  const lv = Math.max(1, Math.round(level || 1));
  if (lv === 1) return 2500;
  if (lv === 2) return 6000;
  return 15000 + (lv - 3) * 10000;
}

/** Formata gramas em leitura educativa clara (ex.: 250g, 1,5 kg, 2,5 kg). */
export function formatWeightGrams(grams: number): string {
  const g = Math.max(0, Math.round(grams));
  if (g >= 1000) {
    const kg = g / 1000;
    return `${Number.isInteger(kg) ? kg : kg.toFixed(1).replace('.', ',')} kg`;
  }
  return `${g}g`;
}

/** Infere o peso em gramas de um alimento/ração caso o admin não tenha preenchido explicitamente. */
export function inferFoodWeightGrams(item: { weightGrams?: number; feedHours?: number; title?: string }): number {
  const explicit = Number(item?.weightGrams || 0);
  if (explicit > 0) return explicit;
  const title = (item?.title || '').toLowerCase();
  if (/7[.,]5\s*kg/.test(title)) return 7500;
  if (/2[.,]5\s*kg/.test(title)) return 2500;
  if (/1\s*kg/.test(title)) return 1000;
  if (/500\s*g/.test(title)) return 500;
  if (/250\s*g/.test(title)) return 250;
  // Frutas/verduras avulsas pesam ~100g (~25 un. para encher um cocho Nv.1 de 2,5 kg)
  if (/ma[çc][ãa]|cenoura|beterraba|milho|br[óo]colis|fruta|banana|ab[óo]bora|batata/.test(title)) {
    return 100;
  }
  // Ração genérica sem peso explícito
  return Math.max(250, Math.round((item?.feedHours || 1) * 500));
}

/**
 * Calcula quanto 1 porção de alimento/ração enche o cocho de comida atual,
 * retornando o percentual ganho e eventual sobra em gramas que deve ficar guardada no Armazém.
 */
export function computeFeedFillWithSurplus(params: {
  currentFoodPct: number;
  foodTroughLevel: number;
  portionGrams: number;
}): { nextFoodPct: number; addedPct: number; usedGrams: number; surplusGrams: number; capacityGrams: number } {
  const cap = getFoodTroughCapacityGrams(params.foodTroughLevel);
  const currentGrams = Math.max(0, Math.min(cap, (params.currentFoodPct / 100) * cap));
  const missingGrams = Math.max(0, cap - currentGrams);
  const usedGrams = Math.min(missingGrams, Math.max(1, params.portionGrams));
  const surplusGrams = Math.max(0, params.portionGrams - usedGrams);
  const nextFoodPct = Math.min(100, ((currentGrams + usedGrams) / cap) * 100);
  return {
    nextFoodPct,
    addedPct: Math.max(0, nextFoodPct - params.currentFoodPct),
    usedGrams,
    surplusGrams,
    capacityGrams: cap,
  };
}

/** Porcentagem do bebedouro preenchida por 1 unidade de água da loja, conforme o nível do bebedouro. */
export function getWaterRefillPctPerBucket(waterTroughLevel: number): number {
  const lv = Math.max(1, Math.round(waterTroughLevel || 1));
  if (lv === 1) return 50; // 1 água = metade do bebedouro Nv.1
  if (lv === 2) return 30; // 1 água = 30% do bebedouro Nv.2
  return 5;                // 1 água = 5% do bebedouro Nv.3+
}

/** Requisitos padrão de refines/materiais para evoluir uma estrutura de nível N → N+1 (caso não customizado no item). */
export function getDefaultStructureUpgradeCost(kind: string, fromLevel: number): { wood: number; stone: number; straw: number; coins: number } {
  const mult = Math.max(1, fromLevel);
  if (kind === 'pen_fence') return { wood: 12 * mult, stone: 4 * mult, straw: 0, coins: 350 * mult };
  if (kind === 'hay' || kind === 'breeding_nest') return { wood: 6 * mult, stone: 2 * mult, straw: 40 * mult, coins: 250 * mult };
  if (kind === 'water_trough' || kind === 'bath_station' || kind === 'water_pump') return { wood: 6 * mult, stone: 10 * mult, straw: 0, coins: 400 * mult };
  if (kind === 'harvest_stock') return { wood: 14 * mult, stone: 8 * mult, straw: 15 * mult, coins: 450 * mult };
  return { wood: 8 * mult, stone: 6 * mult, straw: 10 * mult, coins: 300 * mult };
}
