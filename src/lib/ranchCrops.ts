import { supabase } from './supabase';

export type PlantVisualType = 'tree' | 'plant' | 'flower';

export interface CropPlotSlot {
  index: number;
  state: 'raw' | 'tilled' | 'planted';
  /** Qualidade/fertilidade do solo preparada (0.85 .. 1.45) */
  soilQuality: number;
  watered: boolean;
  wateredAt?: string;
  itemId?: string;
  itemTitle?: string;
  imageUrl?: string;
  plantVisualType?: PlantVisualType;
  seedName?: string;
  /** Tempo base de maturação até 100% em horas reais (padrão 24h) */
  harvestTimeHours?: number;
  plantedAt?: string;
}

export interface RanchFarmState {
  foodLevel: number;
  foodUpdatedAt: string;
  farmingXp: number;
  slots: CropPlotSlot[];
}

export interface CropProgress {
  maturityPct: number; // 0..100
  healthPct: number;   // 0..100 (sobe com maturação; apodrece se passar da janela pós-100%)
  canHarvest: boolean; // >= 80%
  isMature: boolean;   // >= 100%
  isSpoiling: boolean; // passou 100% + janela de espera e está perdendo vida
  isSpoiled: boolean;  // vida chegou a 0
  effectiveHours: number;
  elapsedHours: number;
}

const COLLECTION = 'ranch_farm_state';
export const TOTAL_CROP_SLOTS = 12;

export function createDefaultSlots(): CropPlotSlot[] {
  return Array.from({ length: TOTAL_CROP_SLOTS }, (_, index) => ({
    index,
    state: 'raw',
    soilQuality: 1,
    watered: false,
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
 * - Solo bem preparado + rega + habilidade do fazendeiro aceleram a colheita (ex: 48h -> ~34h).
 * - A barra de vida acompanha o desenvolvimento até 100%.
 * - Em 80%+ já pode colher (rendimento proporcional e item com vida = maturityPct).
 * - Após atingir 100%, se ficar o mesmo tempo de colheita sem ser colhido, apodrece até 0% de vida e some.
 */
export function computeCropProgress(slot: CropPlotSlot, farmingLevel = 1, now = Date.now()): CropProgress {
  if (slot.state !== 'planted' || !slot.plantedAt) {
    return {
      maturityPct: 0,
      healthPct: 0,
      canHarvest: false,
      isMature: false,
      isSpoiling: false,
      isSpoiled: false,
      effectiveHours: slot.harvestTimeHours || 24,
      elapsedHours: 0,
    };
  }

  const baseHours = Math.max(0.02, Number(slot.harvestTimeHours) || 24);
  const soilMult = Math.max(0.75, Math.min(1.5, Number(slot.soilQuality) || 1));
  const waterMult = slot.watered ? 1.2 : 0.92;
  const skillMult = 1 + Math.min(0.4, (Math.max(1, farmingLevel) - 1) * 0.03);
  const effectiveHours = baseHours / (soilMult * waterMult * skillMult);

  const elapsedHours = Math.max(0, (now - new Date(slot.plantedAt).getTime()) / 3600000);
  const rawPct = (elapsedHours / effectiveHours) * 100;
  const maturityPct = Math.min(100, Math.max(0, rawPct));

  // Janela depois de atingir 100%: durante `effectiveHours` extras fica fresco; depois decai em `effectiveHours`.
  const hoursPastFull = Math.max(0, elapsedHours - effectiveHours);
  const spoilGraceHours = effectiveHours;
  let healthPct = maturityPct;
  let isSpoiling = false;
  let isSpoiled = false;

  if (hoursPastFull > spoilGraceHours) {
    isSpoiling = true;
    const spoilElapsed = hoursPastFull - spoilGraceHours;
    const spoilFrac = Math.min(1, spoilElapsed / Math.max(0.02, effectiveHours));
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
  };
}

export function computeLiveFoodLevel(foodLevel: number, foodUpdatedAt: string, petsCount: number, now = Date.now()): number {
  const hrs = Math.max(0, (now - new Date(foodUpdatedAt).getTime()) / 3600000);
  // Decai gradualmente conforme animais comem (~100% em 28h com 1 animal, mais rápido com mais)
  const ratePerHour = (100 / 28) * Math.max(0.5, Math.min(3, petsCount * 0.7 || 0.7));
  return Math.max(0, Math.min(100, (Number(foodLevel) || 0) - ratePerHour * hrs));
}

export async function loadRanchFarmState(studentId: string): Promise<RanchFarmState> {
  const fallback: RanchFarmState = {
    foodLevel: 100,
    foodUpdatedAt: new Date().toISOString(),
    farmingXp: 0,
    slots: createDefaultSlots(),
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
      farmingXp: Number(d.farmingXp || 0),
      slots: loadedSlots,
    };
  } catch {
    return fallback;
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
    console.warn('Erro ao salvar estado da horta/cocho do rancho:', e);
  }
}

export async function harvestCropSlotToInventory(params: {
  studentId: string;
  tenantId: string | null;
  slot: CropPlotSlot;
  farmingLevel: number;
  progress: CropProgress;
}): Promise<{ quantity: number; health: number; error?: string }> {
  const { studentId, tenantId, slot, farmingLevel, progress } = params;
  if (!slot.itemId || !progress.canHarvest) {
    return { quantity: 0, health: 0, error: 'Ainda não está pronto para colheita.' };
  }

  const health = Math.max(1, Math.min(100, Math.round(progress.healthPct)));
  // Base: 1 unidade se >= 80%, 2 unidades se >= 95%, + bônus por solo fértil e habilidade
  let quantity = progress.isMature ? 2 : 1;
  if (progress.isMature && (slot.soilQuality >= 1.15 || farmingLevel >= 3)) quantity += 1;
  if (progress.isMature && farmingLevel >= 6 && slot.watered) quantity += 1;
  if (progress.isSpoiling && health < 60) quantity = Math.max(1, quantity - 1);

  try {
    const { data: storeItem } = await supabase
      .from('store_items')
      .select('*')
      .eq('id', slot.itemId)
      .maybeSingle();

    const itemData = storeItem?.data || {};
    const title = storeItem?.title || itemData.title || slot.itemTitle || 'Alimento Colhido';
    const inserts = Array.from({ length: quantity }).map(() => ({
      student_id: studentId,
      item_id: slot.itemId!,
      equipped: false,
      tenant_id: tenantId,
      data: {
        itemTitle: title,
        itemImageUrl: storeItem?.image_url || itemData.imageUrl || slot.imageUrl || '',
        itemType: storeItem?.type || itemData.type || 'ranch',
        gameEffect: itemData.gameEffect || 'pet_feed',
        feedHours: itemData.feedHours ?? 1,
        cropHealth: health,
        harvestedAt: new Date().toISOString(),
        equipped: false,
      },
    }));

    const { error } = await supabase.from('user_items').insert(inserts);
    if (error) return { quantity: 0, health, error: error.message };
    return { quantity, health };
  } catch (e: any) {
    return { quantity: 0, health, error: e?.message || 'Erro ao colher alimento.' };
  }
}
