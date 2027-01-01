import { supabase } from './supabase';
import { getRealUtcMs } from './serverTime';
import type { SeasonId } from './ranchWeather';

export type PlantVisualType = 'tree' | 'plant' | 'flower';
export type SeedSourceType = 'store' | 'drop_maze';

export interface CropPlotSlot {
  index: number;
  state: 'raw' | 'tilled' | 'planted';
  /** Qualidade/fertilidade do solo preparada (0.85 .. 1.75) */
  soilQuality: number;
  watered: boolean;
  wateredAt?: string;
  /** Solo adubado com composto orgânico (fezes/restos) — aumenta crescimento e rendimento */
  fertilized?: boolean;
  itemId?: string;
  itemTitle?: string;
  imageUrl?: string;
  plantVisualType?: PlantVisualType;
  seedName?: string;
  allowedSeasons?: SeasonId[];
  /** Tempo base de maturação até 100% em horas reais (padrão 24h) */
  harvestTimeHours?: number;
  /** Janela em horas após maturar para colher antes de começar a estragar (padrão 72h) */
  harvestWindowHours?: number;
  /** Árvore já formada após colheita anterior — mantém tronco/copa no local para novas safras */
  treeEstablished?: boolean;
  plantedAt?: string;
}

export interface HarvestStockEntry {
  key: string;
  itemId: string;
  itemTitle: string;
  imageUrl?: string;
  feedHours: number;
  /** Peso unitário/restante em gramas para cálculo de sobra de ração e cochos. */
  weightGrams?: number;
  surplusGrams?: number;
  storeCost?: number;
  quantity: number;
  avgHealth: number;
  harvestedAt: string;
}

export type RanchHistoryCategory = 'caretaker' | 'pet' | 'crop' | 'structure' | 'ranch';

export type RanchHistorySeverity = 'info' | 'warning' | 'critical' | 'achievement';

export interface RanchHistoryEntry {
  id: string;
  at: string; // ISO UTC timestamp
  category: RanchHistoryCategory;
  severity?: RanchHistorySeverity;
  text: string;
  petId?: string;
  petName?: string | null;
}

export interface StructureHpRecord {
  hp: number;
  maxHp: number;
  updatedAt: string;
}

export interface RanchFarmState {
  foodLevel: number;
  foodUpdatedAt: string;
  hayFreshness?: number; // 0..100 qualidade/volume da palha no chão
  hayUpdatedAt?: string;
  gateOpen?: boolean; // Estado da porteira do cercado (fechada por padrão)
  gateUpdatedAt?: string;
  farmingXp: number;
  slots: CropPlotSlot[];
  harvestStock: HarvestStockEntry[];
  poopStored: number;
  spoiledCount: number;
  fertilizerCount: number;
  ranchHistory?: RanchHistoryEntry[];
  structureHp?: Record<string, StructureHpRecord>;
}

export interface CropProgress {
  maturityPct: number; // 0..100
  healthPct: number;   // 0..100 (sobe com maturação; apodrece se passar da janela pós-100%)
  canHarvest: boolean; // >= 80%
  isMature: boolean;   // >= 100%
  isSpoiling: boolean; // passou 100% + janela de colheita e está perdendo vida
  isSpoiled: boolean;  // vida chegou a 0
  effectiveHours: number;
  elapsedHours: number;
  harvestWindowHours: number;
  windowRemainingHours: number;
  windowRemainingPct: number;
}

const COLLECTION = 'ranch_farm_state';
export const TOTAL_CROP_SLOTS = 12;

export function createDefaultSlots(): CropPlotSlot[] {
  return Array.from({ length: TOTAL_CROP_SLOTS }, (_, index) => ({
    index,
    state: 'raw',
    soilQuality: 1,
    watered: false,
    fertilized: false,
  }));
}

export function farmingSkillFromXp(xp: number): { level: number; nextLevelXp: number; progressPct: number } {
  const safe = Math.max(0, Math.floor(xp || 0));
  const level = Math.min(20, Math.floor(Math.sqrt(safe / 40)) + 1);
  const curFloor = Math.pow(level - 1, 2) * 40;
  const nextFloor = Math.pow(level, 2) * 40;
  const span = Math.max(1, nextFloor - curFloor);
  return {
    level,
    nextLevelXp: nextFloor,
    progressPct: Math.min(100, Math.round(((safe - curFloor) / span) * 100)),
  };
}

/**
 * Lógica estilo RimWorld para cada pé plantado individualmente:
 * - Solo bem preparado + adubo + rega + habilidade do fazendeiro aceleram a colheita.
 * - A barra de vida acompanha o desenvolvimento até 100%.
 * - Em 80%+ já pode colher (rendimento proporcional e item com vida = maturityPct).
 * - Após atingir 100%, se ficar o mesmo tempo de colheita sem ser colhido, apodrece até 0% de vida e vira material orgânico.
 */
export function computeCropProgress(
  slot: CropPlotSlot,
  farmingLevel = 1,
  now = getRealUtcMs(),
  seasonMult = 1,
  weatherMult = 1
): CropProgress {
  if (slot.state !== 'planted' || !slot.plantedAt) {
    const defWin = Number(slot.harvestWindowHours) > 0 ? Number(slot.harvestWindowHours) : 72;
    return {
      maturityPct: 0,
      healthPct: 0,
      canHarvest: false,
      isMature: false,
      isSpoiling: false,
      isSpoiled: false,
      effectiveHours: slot.harvestTimeHours || 24,
      elapsedHours: 0,
      harvestWindowHours: defWin,
      windowRemainingHours: defWin,
      windowRemainingPct: 100,
    };
  }

  const baseHours = Math.max(0.02, Number(slot.harvestTimeHours) || 24);
  const windowHours = Number(slot.harvestWindowHours) > 0
    ? Number(slot.harvestWindowHours)
    : Math.max(48, baseHours * 2);
  const fertMult = slot.fertilized ? 1.25 : 1;
  const soilMult = Math.max(0.75, Math.min(1.85, (Number(slot.soilQuality) || 1) * fertMult));
  const waterMult = slot.watered ? 1.2 : 0.92;
  const skillMult = 1 + Math.min(0.4, (Math.max(1, farmingLevel) - 1) * 0.03);
  const envMult = Math.max(0.35, Math.min(1.5, seasonMult * weatherMult));
  const effectiveHours = baseHours / (soilMult * waterMult * skillMult * envMult);

  const elapsedHours = Math.max(0, (now - new Date(slot.plantedAt).getTime()) / 3600000);
  const rawPct = (elapsedHours / effectiveHours) * 100;
  const maturityPct = Math.min(100, Math.max(0, rawPct));

  const hoursPastFull = Math.max(0, elapsedHours - effectiveHours);
  const windowRemainingHours = Math.max(0, windowHours - hoursPastFull);
  const windowRemainingPct = Math.max(0, Math.min(100, (windowRemainingHours / Math.max(0.02, windowHours)) * 100));
  let healthPct = maturityPct;
  let isSpoiling = false;
  let isSpoiled = false;

  if (hoursPastFull > windowHours) {
    isSpoiling = true;
    const spoilElapsed = hoursPastFull - windowHours;
    const spoilDurationHours = Math.max(6, windowHours * 0.5);
    const spoilFrac = Math.min(1, spoilElapsed / spoilDurationHours);
    healthPct = Math.max(0, 100 * (1 - spoilFrac));
    if (healthPct <= 0.1) isSpoiled = true;
  }

  return {
    maturityPct,
    healthPct,
    canHarvest: maturityPct >= 80 && !isSpoiled,
    isMature: maturityPct >= 100 && !isSpoiled,
    isSpoiling,
    isSpoiled,
    effectiveHours,
    elapsedHours,
    harvestWindowHours: windowHours,
    windowRemainingHours,
    windowRemainingPct,
  };
}

/**
 * Calcula quantas horas acordadas (05h00–19h30 horário de Brasília) se passaram entre `fromIso` e `nowMs`.
 * Durante a madrugada/noite (19h30–05h00) os bichos dormem e não comem nem bebem dos cochos.
 */
export function computeAwakeHoursBetween(fromIso: string | undefined, nowMs = getRealUtcMs()): number {
  if (!fromIso) return 0;
  const startRaw = new Date(fromIso).getTime();
  if (!Number.isFinite(startRaw) || nowMs <= startRaw) return 0;
  const cappedStart = Math.max(startRaw, nowMs - 72 * 3600000);
  const stepMs = 15 * 60000;
  let awakeHours = 0;
  for (let t = cappedStart; t < nowMs; t += stepMs) {
    const sliceEnd = Math.min(nowMs, t + stepMs);
    const mid = (t + sliceEnd) / 2;
    const brt = new Date(mid - 3 * 3600000);
    const mins = brt.getUTCHours() * 60 + brt.getUTCMinutes();
    if (mins >= 5 * 60 && mins < 19 * 60 + 30) {
      awakeHours += (sliceEnd - t) / 3600000;
    }
  }
  return awakeHours;
}

export function computeLiveFoodLevel(foodLevel: number, foodUpdatedAt: string, petsCount: number, now = getRealUtcMs()): number {
  if (petsCount <= 0) return Math.max(0, Math.min(100, Number(foodLevel) || 0));
  const awakeHrs = computeAwakeHoursBetween(foodUpdatedAt, now);
  const ratePerHour = (100 / 32) * Math.max(0.5, Math.min(3, petsCount * 0.65));
  return Math.max(0, Math.min(100, (Number(foodLevel) || 0) - ratePerHour * awakeHrs));
}

export async function loadRanchFarmState(studentId: string): Promise<RanchFarmState> {
  const fallback: RanchFarmState = {
    foodLevel: 100,
    foodUpdatedAt: new Date().toISOString(),
    farmingXp: 0,
    slots: createDefaultSlots(),
    harvestStock: [],
    poopStored: 0,
    spoiledCount: 0,
    fertilizerCount: 0,
    hayFreshness: 100,
    hayUpdatedAt: new Date().toISOString(),
    gateOpen: false,
    gateUpdatedAt: new Date().toISOString(),
    ranchHistory: [],
  };
  if (!studentId) return fallback;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();

    const d = data?.data as Partial<RanchFarmState> | undefined;
    if (!d) return fallback;

    const loadedSlots = Array.isArray(d.slots) && d.slots.length === TOTAL_CROP_SLOTS
      ? d.slots
      : createDefaultSlots().map((def, i) => (Array.isArray(d.slots) && d.slots[i] ? { ...def, ...d.slots[i], index: i } : def));

    return {
      foodLevel: d.foodLevel !== undefined ? Number(d.foodLevel) : 100,
      foodUpdatedAt: d.foodUpdatedAt || new Date().toISOString(),
      hayFreshness: d.hayFreshness !== undefined ? Math.max(0, Math.min(100, Number(d.hayFreshness))) : 100,
      hayUpdatedAt: d.hayUpdatedAt || d.foodUpdatedAt || new Date().toISOString(),
      gateOpen: d.gateOpen === true,
      gateUpdatedAt: d.gateUpdatedAt || d.foodUpdatedAt || new Date().toISOString(),
      farmingXp: Number(d.farmingXp || 0),
      slots: loadedSlots,
      harvestStock: Array.isArray(d.harvestStock) ? d.harvestStock : [],
      poopStored: Number(d.poopStored || 0),
      spoiledCount: Number(d.spoiledCount || 0),
      fertilizerCount: Number(d.fertilizerCount || 0),
      ranchHistory: Array.isArray(d.ranchHistory) ? d.ranchHistory.slice(0, 250) : [],
    };
  } catch {
    return fallback;
  }
}

export function appendRanchHistory(
  state: RanchFarmState,
  entry: Omit<RanchHistoryEntry, 'id' | 'at'> & { at?: string; id?: string }
): RanchFarmState {
  const at = entry.at || new Date(getRealUtcMs()).toISOString();
  const id = entry.id || `rh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const item: RanchHistoryEntry = {
    id,
    at,
    category: entry.category,
    severity: entry.severity || 'info',
    text: entry.text,
    ...(entry.petId ? { petId: entry.petId } : {}),
    ...(entry.petName ? { petName: entry.petName } : {}),
  };
  const prev = Array.isArray(state.ranchHistory) ? state.ranchHistory : [];
  if (entry.id && prev.some(x => x.id === entry.id)) {
    return state;
  }
  return {
    ...state,
    ranchHistory: [item, ...prev].slice(0, 250),
  };
}

export async function recordRanchHistoryEvent(
  studentId: string,
  tenantId: string | null,
  entry: Omit<RanchHistoryEntry, 'id' | 'at'> & { at?: string; id?: string }
): Promise<void> {
  if (!studentId || !entry.text) return;
  try {
    const cur = await loadRanchFarmState(studentId);
    const next = appendRanchHistory(cur, entry);
    await saveRanchFarmState(studentId, tenantId, next);
  } catch {
    // non-fatal history write
  }
}

export async function saveRanchFarmState(
  studentId: string,
  tenantId: string | null,
  state: RanchFarmState
): Promise<void> {
  if (!studentId) return;
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();

    if (existing?.id) {
      await supabase
        .from('system_collections')
        .update({ data: state, tenant_id: tenantId })
        .eq('id', existing.id);
    } else {
      await supabase
        .from('system_collections')
        .insert({
          collection_name: COLLECTION,
          doc_id: studentId,
          tenant_id: tenantId,
          data: state,
        });
    }
  } catch (e) {
    console.warn('Erro ao salvar estado da horta/estoque do rancho:', e);
  }
}

export function computeHarvestQuantity(slot: CropPlotSlot, farmingLevel: number, progress: CropProgress): { quantity: number; health: number } {
  const health = Math.max(1, Math.min(100, Math.round(progress.healthPct)));
  let quantity = progress.isMature ? 2 : 1;
  if (progress.isMature && (slot.soilQuality >= 1.15 || farmingLevel >= 3)) quantity += 1;
  if (progress.isMature && farmingLevel >= 6 && slot.watered) quantity += 1;
  if (slot.fertilized) quantity += progress.isMature ? 2 : 1;
  if (progress.isSpoiling && health < 60) quantity = Math.max(1, quantity - 1);
  return { quantity, health };
}

/**
 * Colhe o lote diretamente para o Estoque de Alimentos do Rancho (depositado pelo avatar com sua caixa!).
 */
export async function harvestCropSlotToStock(params: {
  state: RanchFarmState;
  slot: CropPlotSlot;
  farmingLevel: number;
  progress: CropProgress;
}): Promise<{ nextStock: HarvestStockEntry[]; quantity: number; health: number; itemTitle: string; error?: string }> {
  const { state, slot, farmingLevel, progress } = params;
  if (!slot.itemId || !progress.canHarvest) {
    return { nextStock: state.harvestStock, quantity: 0, health: 0, itemTitle: '', error: 'Ainda não está pronto para colheita.' };
  }

  const { quantity, health } = computeHarvestQuantity(slot, farmingLevel, progress);
  let title = slot.itemTitle || 'Alimento Colhido';
  let imageUrl = slot.imageUrl || '';
  let feedHours = 1;
  let storeCost = 40;

  try {
    const { data: storeItem } = await supabase
      .from('store_items')
      .select('title, price, image_url, data')
      .eq('id', slot.itemId)
      .maybeSingle();
    if (storeItem) {
      const d = (storeItem.data || {}) as any;
      title = storeItem.title || d.title || title;
      imageUrl = storeItem.image_url || d.imageUrl || imageUrl;
      feedHours = Number(d.feedHours) || 1;
      storeCost = Number(storeItem.price ?? d.cost) || 40;
    }
  } catch { /* noop */ }

  const key = `${slot.itemId}`;
  const prev = [...(state.harvestStock || [])];
  const idx = prev.findIndex(e => e.key === key || e.itemId === slot.itemId);
  if (idx >= 0) {
    const cur = prev[idx];
    const totalQty = cur.quantity + quantity;
    const weightedHealth = Math.round((cur.avgHealth * cur.quantity + health * quantity) / Math.max(1, totalQty));
    prev[idx] = {
      ...cur,
      itemTitle: title,
      imageUrl: imageUrl || cur.imageUrl,
      feedHours,
      storeCost,
      quantity: totalQty,
      avgHealth: weightedHealth,
      harvestedAt: new Date(getRealUtcMs()).toISOString(),
    };
  } else {
    prev.push({
      key,
      itemId: slot.itemId,
      itemTitle: title,
      imageUrl,
      feedHours,
      storeCost,
      quantity,
      avgHealth: health,
      harvestedAt: new Date(getRealUtcMs()).toISOString(),
    });
  }

  return { nextStock: prev, quantity, health, itemTitle: title };
}

/**
 * Transfere unidades do Estoque do Rancho para a Mochila (`user_items`).
 */
export async function withdrawStockToInventory(params: {
  studentId: string;
  tenantId: string | null;
  entry: HarvestStockEntry;
  qty: number;
}): Promise<{ ok: boolean; error?: string }> {
  const { studentId, tenantId, entry, qty } = params;
  if (!studentId || qty <= 0) return { ok: false, error: 'Quantidade inválida.' };
  try {
    const { data: storeItem } = await supabase
      .from('store_items')
      .select('*')
      .eq('id', entry.itemId)
      .maybeSingle();

    const itemData = (storeItem?.data || {}) as any;
    const title = storeItem?.title || itemData.title || entry.itemTitle;
    const { error } = await supabase.from('user_items').insert({
      student_id: studentId,
      item_id: entry.itemId,
      equipped: false,
      tenant_id: tenantId,
      data: {
        itemTitle: title,
        itemImageUrl: storeItem?.image_url || itemData.imageUrl || entry.imageUrl || '',
        itemType: storeItem?.type || itemData.type || 'ranch',
        gameEffect: itemData.gameEffect || 'pet_feed',
        feedHours: itemData.feedHours ?? entry.feedHours ?? 1,
        quantity: qty,
        cropHealth: entry.avgHealth,
        harvestedAt: entry.harvestedAt,
        minSalePrice: itemData.minSalePrice || 0,
        rarity: itemData.rarity || 'common',
        equipped: false,
      },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao mover para mochila.' };
  }
}

/**
 * Anuncia unidades do Estoque diretamente no Bazar (requer Licença de Venda `bazar_sale_permit`).
 */
export async function listStockOnBazar(params: {
  studentId: string;
  tenantId: string | null;
  userData: any;
  entry: HarvestStockEntry;
  qty: number;
  price: number;
}): Promise<{ ok: boolean; error?: string }> {
  const { studentId, tenantId, userData, entry, qty, price } = params;
  if (!studentId || qty <= 0 || price <= 0) return { ok: false, error: 'Quantidade e preço inválidos.' };
  try {
    const { data: inv } = await supabase.from('user_items').select('*').eq('student_id', studentId);
    const permit = (inv || []).find((r: any) => !r.data?.forSale && r.data?.gameEffect === 'bazar_sale_permit');
    if (!permit) {
      return { ok: false, error: 'Você precisa de uma Licença de Venda no Bazar (bazar_sale_permit) na mochila!' };
    }

    const { data: storeItem } = await supabase.from('store_items').select('*').eq('id', entry.itemId).maybeSingle();
    const itemData = (storeItem?.data || {}) as any;
    const minPrice = Number(itemData.minSalePrice) || 0;
    if (minPrice > 0 && price < minPrice) {
      return { ok: false, error: `O preço mínimo de revenda para este item no Bazar é ${minPrice} moedas.` };
    }

    const buffDays = Math.min(15, Math.max(1, Number(permit.data?.buffDurationDays) || 3));
    const saleExpiresAt = Date.now() + buffDays * 24 * 60 * 60 * 1000;
    const isStaff = userData?.role !== 'student' && !userData?.studentViewActive;

    let sellerClassName = isStaff ? 'Staff' : '';
    let sellerClassColor = isStaff ? '#f59e0b' : '';
    if (!isStaff && userData?.classId) {
      const { data: cls } = await supabase.from('classes').select('name, color').eq('id', userData.classId).maybeSingle();
      if (cls) {
        sellerClassName = cls.name || '';
        sellerClassColor = cls.color || '';
      }
    }

    const { error: insErr } = await supabase.from('user_items').insert({
      student_id: studentId,
      item_id: entry.itemId,
      equipped: false,
      tenant_id: tenantId,
      data: {
        itemTitle: storeItem?.title || itemData.title || entry.itemTitle,
        itemDescription: itemData.description || 'Colhido organicamente no Rancho!',
        itemImageUrl: storeItem?.image_url || itemData.imageUrl || entry.imageUrl || '',
        itemType: storeItem?.type || itemData.type || 'ranch',
        gameEffect: itemData.gameEffect || 'pet_feed',
        feedHours: itemData.feedHours ?? entry.feedHours ?? 1,
        quantity: qty,
        cropHealth: entry.avgHealth,
        minSalePrice: minPrice,
        rarity: itemData.rarity || 'common',
        forSale: true,
        price,
        preferredCurrency: 'coins',
        sellerName: userData?.name || 'Fazendeiro',
        sellerClassName,
        sellerClassColor,
        isStaffSeller: isStaff,
        sellerRole: userData?.role || 'student',
        saleExpiresAt,
        saleBuffDays: buffDays,
        equipped: false,
      },
    });
    if (insErr) return { ok: false, error: insErr.message };

    // Consome 1 unidade da Licença de Venda
    const pQty = Number(permit.data?.quantity) || 1;
    if (pQty <= 1) await supabase.from('user_items').delete().eq('id', permit.id);
    else await supabase.from('user_items').update({ data: { ...permit.data, quantity: pQty - 1 } }).eq('id', permit.id);

    try { window.dispatchEvent(new CustomEvent('bazar-badge-updated')); } catch {}
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao anunciar no Bazar.' };
  }
}

/**
 * Converte fezes coletadas + alimentos estragados armazenados na Composteira em Adubo Orgânico.
 */
export function computeLiveHayFreshness(
  savedFreshness = 100,
  updatedAt?: string,
  animalCount = 1,
  nowMs = getRealUtcMs()
): number {
  const base = Math.max(0, Math.min(100, Number(savedFreshness ?? 100)));
  if (!updatedAt) return base;
  const days = Math.max(0, (nowMs - new Date(updatedAt).getTime()) / 86400000);
  // Cai ~14% por dia + 2.5% extra por animal usando a palha (ex: em 4-6 dias precisa trocar)
  const dailyDrop = 14 + Math.max(0, animalCount) * 2.5;
  return Math.max(0, Math.min(100, base - dailyDrop * days));
}

export function convertCompostToFertilizer(state: RanchFarmState): { nextState: RanchFarmState; produced: number } {
  const rawUnits = Math.max(0, Math.floor(state.poopStored || 0)) + Math.max(0, Math.floor(state.spoiledCount || 0));
  if (rawUnits <= 0) return { nextState: state, produced: 0 };
  const produced = rawUnits * 2;
  return {
    produced,
    nextState: {
      ...state,
      poopStored: 0,
      spoiledCount: 0,
      fertilizerCount: (state.fertilizerCount || 0) + produced,
    },
  };
}

/**
 * Consome 1 unidade de semente (gameEffect = 'ranch_seed') da mochila do jogador para um alimento `foodId`.
 */
export async function consumeSeedFromInventory(studentId: string, foodId: string): Promise<boolean> {
  if (!studentId || !foodId) return false;
  try {
    const { data: rows } = await supabase
      .from('user_items')
      .select('id, item_id, data')
      .eq('student_id', studentId)
      .eq('equipped', false);

    const match = (rows || []).find((r: any) => {
      const d = r.data || {};
      if (d.forSale) return false;
      if (d.gameEffect !== 'ranch_seed') return false;
      return String(d.seedTargetFoodId || r.item_id) === String(foodId);
    });
    if (!match) return false;
    const qty = Number(match.data?.quantity) || 1;
    if (qty <= 1) {
      await supabase.from('user_items').delete().eq('id', match.id);
    } else {
      await supabase.from('user_items').update({ data: { ...match.data, quantity: qty - 1 } }).eq('id', match.id);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifica as plantações da Horta e envia mensagens específicas na Caixa de Correio para o aluno
 * quando há colheita pronta, quase apodrecendo ou que já apodreceu (se NÃO houver cuidador ativo).
 */
export async function checkAndSendCropMailboxNotifications(params: {
  studentId: string;
  tenantId?: string | null;
  farmState: RanchFarmState;
  hortaSlotsCount: number;
  hasActiveCaretaker: boolean;
  seasonGrowthMult?: number;
  weatherGrowthMult?: number;
  autoWaters?: boolean;
  nowMs?: number;
}): Promise<RanchFarmState> {
  const {
    studentId,
    tenantId,
    farmState,
    hortaSlotsCount,
    hasActiveCaretaker,
    seasonGrowthMult = 1,
    weatherGrowthMult = 1,
    autoWaters = false,
    nowMs = getRealUtcMs(),
  } = params;

  if (!studentId || !tenantId || hortaSlotsCount <= 0) return farmState;

  const farmingLevel = farmingSkillFromXp(farmState.farmingXp).level;
  const readyAlerts: Array<{ slotNum: number; cropName: string; plantedAt: string; pct: number; hoursLeft: number }> = [];
  const spoilingAlerts: Array<{ slotNum: number; cropName: string; plantedAt: string; healthPct: number }> = [];
  const spoiledAlerts: Array<{ slotNum: number; cropName: string; plantedAt: string; wasTree: boolean }> = [];

  for (let idx = 0; idx < Math.min(hortaSlotsCount, (farmState.slots || []).length); idx++) {
    const slot = farmState.slots[idx];
    if (!slot || slot.state !== 'planted' || !slot.plantedAt) continue;
    const effSlot = autoWaters ? { ...slot, watered: true } : slot;
    const prog = computeCropProgress(effSlot, farmingLevel, nowMs, seasonGrowthMult, weatherGrowthMult);
    const cropName = slot.itemTitle || 'Planta';
    const slotNum = slot.index + 1;

    if (prog.isSpoiled) {
      // Sem cuidador ativo, a planta apodrecida NÃO é removida sozinha — fica no canteiro até o avatar limpar!
      spoiledAlerts.push({
        slotNum,
        cropName,
        plantedAt: slot.plantedAt,
        wasTree: slot.plantVisualType === 'tree',
      });
    } else if (prog.isSpoiling) {
      spoilingAlerts.push({
        slotNum,
        cropName,
        plantedAt: slot.plantedAt,
        healthPct: Math.round(prog.healthPct),
      });
    } else if (prog.canHarvest) {
      readyAlerts.push({
        slotNum,
        cropName,
        plantedAt: slot.plantedAt,
        pct: Math.round(prog.maturityPct),
        hoursLeft: Math.max(1, Math.ceil(prog.windowRemainingHours)),
      });
    }
  }

  // Se houver um cuidador ativo trabalhando no rancho, não envia avisos de colheita (ele cuida disso!).
  if (hasActiveCaretaker) return farmState;

  try {
    const { sendMailboxMessage } = await import('./mailbox');

    for (const st of spoiledAlerts) {
      await sendMailboxMessage({
        tenantId,
        senderType: 'admin',
        senderName: 'Horta do Rancho',
        targetType: 'user',
        targetValue: studentId,
        title: `🥀 Sua plantação de ${st.cropName} (Lote #${st.slotNum}) apodreceu`,
        body:
          `Que pena! A plantação de ${st.cropName} que estava no Lote #${st.slotNum} da sua Horta passou muito tempo sem ser colhida e acabou apodrecendo (a saúde chegou a 0%).\n\n` +
          `O que fazer agora?\n` +
          `• Os restos apodrecidos continuam lá no canteiro! Entre no Rancho → Horta e clique em "Limpar" no Lote #${st.slotNum} para que o seu avatar retire a planta podre e leve para a Composteira (para produzir Adubo Orgânico).\n` +
          `• Dica: você também pode contratar um(a) Cuidador(a) nos Classificados do Rancho para colher no prazo ou limpar o canteiro por você quando estiver fora.`,
        dedupeKey: `crop_spoiled_${studentId}_${st.slotNum}_${st.plantedAt}`,
      });
    }

    for (const sp of spoilingAlerts) {
      await sendMailboxMessage({
        tenantId,
        senderType: 'admin',
        senderName: 'Horta do Rancho',
        targetType: 'user',
        targetValue: studentId,
        title: `⚠️ Urgente: ${sp.cropName} (Lote #${sp.slotNum}) está quase apodrecendo!`,
        body:
          `Atenção! Sua plantação de ${sp.cropName} no Lote #${sp.slotNum} passou do prazo ideal de colheita e começou a estragar.\n\n` +
          `• Situação atual: Saúde em ${sp.healthPct}% (caindo aos poucos até 0%).\n` +
          `• O que fazer agora: entre no Rancho, abra a guia "Horta" e clique em "Colher" no Lote #${sp.slotNum} antes que apodreça totalmente!`,
        dedupeKey: `crop_spoiling_${studentId}_${sp.slotNum}_${sp.plantedAt}`,
      });
    }

    for (const rd of readyAlerts) {
      await sendMailboxMessage({
        tenantId,
        senderType: 'admin',
        senderName: 'Horta do Rancho',
        targetType: 'user',
        targetValue: studentId,
        title: `🌾 Colheita pronta! ${rd.cropName} no Lote #${rd.slotNum}`,
        body:
          `Boas notícias! Sua plantação de ${rd.cropName} no Lote #${rd.slotNum} da Horta já está madura (${rd.pct}%) e pronta para ser colhida.\n\n` +
          `• Prazo antes de começar a estragar: cerca de ${rd.hoursLeft} hora(s).\n` +
          `• Como colher: abra o Rancho, clique em "🌱 Horta" no topo e depois clique em "🧺 Colher" no Lote #${rd.slotNum}. Seu avatar vai colocar tudo no Armazém (ou na sua Mochila) para alimentar seus animais ou vender!`,
        dedupeKey: `crop_ready_${studentId}_${rd.slotNum}_${rd.plantedAt}`,
      });
    }
  } catch { /* noop */ }

  return farmState;
}

export function getStructureMaxHp(structId: string, level = 1): number {
  const lv = Math.max(1, Math.min(3, Math.floor(level || 1)));
  if (structId === 'primary_house') return 400;
  if (structId === 'primary_pen') return 180 + (lv - 1) * 120;
  if (structId.startsWith('fence_')) return 100 + (lv - 1) * 70;
  if (structId === 'primary_stock') return 160 + (lv - 1) * 90;
  if (structId === 'primary_horta' || structId.startsWith('extra_crop_')) return 160 + (lv - 1) * 60;
  return 120 + (lv - 1) * 80;
}

export function getStructureCatalogMeta(structId: string): {
  title: string;
  icon: string;
  upgradeKind: string | null;
  description: string;
  indoorProtected?: boolean;
} {
  if (structId === 'primary_pen') {
    return {
      title: 'Cercado Principal',
      icon: '🪵',
      upgradeKind: 'pen_fence',
      description: 'Delimita e protege o curral dos animais. Níveis maiores ampliam o espaço e reforçam as cercas (pedra no Nv.3). Clique diretamente na porteira 3D para abrir/fechar.',
    };
  }
  if (structId.startsWith('fence_')) {
    return {
      title: 'Trecho de Cerca / Porteira',
      icon: '🚧',
      upgradeKind: 'pen_fence',
      description: 'Módulo individual do cercado. Chuvas fortes e animais furiosos desgastam sua durabilidade; repare antes de chegar a 0 HP para evitar fugas.',
    };
  }
  if (structId === 'primary_house') {
    return {
      title: 'Casa / Celeiro',
      icon: '🏠',
      upgradeKind: null,
      indoorProtected: true,
      description: 'Abrigo onde o fazendeiro descansa à noite (após 20h) e faz refeições. Clique na porta à noite para bater e chamá-lo.',
    };
  }
  if (structId.includes('food_trough')) {
    return {
      title: structId.startsWith('extra_') ? 'Cocho de Comida Extra' : 'Cocho de Comida',
      icon: '🍽️',
      upgradeKind: 'food_trough',
      description: 'Armazena ração e colheitas para alimentar os animais do rancho. Níveis maiores aumentam a capacidade e protegem da chuva.',
    };
  }
  if (structId.includes('water_trough')) {
    return {
      title: structId.startsWith('extra_') ? 'Bebedouro Extra' : 'Bebedouro',
      icon: '💧',
      upgradeKind: 'water_trough',
      description: 'Fornece água limpa para os animais hidratarem-se. Pode ser reabastecido com baldes da borda ou direto pela Bomba d\'Água.',
    };
  }
  if (structId === 'primary_pump') {
    return {
      title: 'Bomba d\'Água',
      icon: '🚰',
      upgradeKind: 'water_pump',
      description: 'Extrai água do poço diretamente no rancho sem custo de compra na Loja. Permite encher o Bebedouro manualmente ou pelo cuidador.',
    };
  }
  if (structId.includes('hay')) {
    return {
      title: structId.startsWith('extra_') ? 'Cama de Palha Extra' : 'Palha / Abrigo',
      icon: '🌾',
      upgradeKind: 'hay',
      description: 'Área de descanso dos animais. Palha fresca acelera a recuperação de energia e reduz estresse; Nv.2 cobre e Nv.3 fecha em baia térmica.',
    };
  }
  if (structId.includes('bath')) {
    return {
      title: structId.startsWith('extra_') ? 'Estação de Banho Extra' : 'Estação de Banho',
      icon: '🛁',
      upgradeKind: 'bath_station',
      description: 'Local equipado com mangueira/ducha para higienizar os animais, mantendo a saúde e evitando desconforto.',
    };
  }
  if (structId.includes('breeding')) {
    return {
      title: structId.startsWith('extra_') ? 'Maternidade Extra' : 'Maternidade / Ninho',
      icon: '💕',
      upgradeKind: 'breeding_nest',
      description: 'Ninho apropriado para reprodução entre macho e fêmea da mesma espécie com boa alimentação e espaço no curral.',
    };
  }
  if (structId === 'primary_stock') {
    return {
      title: 'Armazém / Silo',
      icon: '🏪',
      upgradeKind: 'harvest_stock',
      description: 'Guarda as colheitas, frutas e sobras de ração para abastecer o cocho, usar na horta ou negociar na Loja e no Bazar.',
    };
  }
  if (structId === 'primary_compost') {
    return {
      title: 'Composteira Orgânica',
      icon: '♻️',
      upgradeKind: 'composter',
      description: 'Transforma esterco coletado e restos podres da horta em Adubo Orgânico para acelerar o crescimento e rendimento das plantas.',
    };
  }
  if (structId === 'primary_horta' || structId.startsWith('extra_crop_')) {
    return {
      title: structId.startsWith('extra_') ? 'Canteiro Extra' : 'Campo / Horta',
      icon: '🌱',
      upgradeKind: 'horta_plot',
      description: 'Área cultivável fora do curral para arar o solo, plantar sementes compatíveis com a estação real, regar, adubar e colher alimentos.',
    };
  }
  return {
    title: 'Estrutura do Rancho',
    icon: '🏗️',
    upgradeKind: null,
    description: 'Estrutura construída no Rancho.',
  };
}

export function getStructureRepairCost(
  structId: string,
  hp: number,
  maxHp: number
): { woodLogs: number; stones: number; strawHandfuls: number; coins: number } {
  const missingFrac = Math.max(0, Math.min(1, (maxHp - hp) / Math.max(1, maxHp)));
  if (missingFrac <= 0.01) return { woodLogs: 0, stones: 0, strawHandfuls: 0, coins: 0 };
  const isStraw = structId.includes('hay') || structId.includes('breeding');
  const isStone = structId.includes('water_trough') || structId.includes('pump') || structId.includes('bath');
  return {
    woodLogs: isStraw ? 0 : Math.max(1, Math.ceil(missingFrac * 4)),
    stones: isStone ? Math.max(1, Math.ceil(missingFrac * 3)) : Math.floor(missingFrac * 2),
    strawHandfuls: isStraw ? Math.max(5, Math.ceil(missingFrac * 20)) : 0,
    coins: Math.max(5, Math.round(missingFrac * 45)),
  };
}

/**
 * Aplica desgaste climático realista por exposição ao tempo (chuva, tempestade, seca ou sol).
 * Em clima normal dura muitos meses/anos reais; tempestades e animais furiosos aceleram a degradação.
 */
export function applyWeatherWearToStructureHp(params: {
  farmState: RanchFarmState;
  activeIds: Array<{ id: string; level: number }>;
  weatherCondition?: string;
  nowMs?: number;
}): { nextFarm: RanchFarmState; brokenIds: string[]; changed: boolean } {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const nowIso = new Date(nowMs).toISOString();
  const cond = params.weatherCondition || 'clear';
  const hourlyBase =
    cond === 'storm' ? 0.11
      : cond === 'rain' ? 0.045
        : cond === 'drizzle' ? 0.02
          : cond === 'drought' ? 0.022
            : 0.008;

  const prevMap = { ...(params.farmState.structureHp || {}) };
  const brokenIds: string[] = [];
  let changed = false;

  for (const item of params.activeIds) {
    const maxHp = getStructureMaxHp(item.id, item.level);
    const meta = getStructureCatalogMeta(item.id);
    const cur = prevMap[item.id];
    if (!cur) {
      prevMap[item.id] = { hp: maxHp, maxHp, updatedAt: nowIso };
      changed = true;
      continue;
    }
    const lastMs = Date.parse(cur.updatedAt || '');
    const elapsedHrs = Number.isFinite(lastMs) ? Math.max(0, Math.min(720, (nowMs - lastMs) / 3600000)) : 0;
    const resist = (meta.indoorProtected ? 0.25 : 1) * (item.level >= 3 ? 0.45 : item.level === 2 ? 0.72 : 1);
    const loss = elapsedHrs * hourlyBase * resist;
    if (loss >= 0.05 || cur.maxHp !== maxHp) {
      const clampedPrev = Math.min(maxHp, Math.max(0, cur.hp + Math.max(0, maxHp - cur.maxHp)));
      const nextHp = Number(Math.max(0, clampedPrev - loss).toFixed(2));
      prevMap[item.id] = { hp: nextHp, maxHp, updatedAt: nowIso };
      changed = true;
      if (nextHp <= 0) brokenIds.push(item.id);
    }
  }

  return {
    nextFarm: changed ? { ...params.farmState, structureHp: prevMap } : params.farmState,
    brokenIds,
    changed,
  };
}
