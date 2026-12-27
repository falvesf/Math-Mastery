import { supabase } from './supabase';
import { pickWildAppearance } from './petCustomization';
import { addPetRelationshipPoints, savePet, withHistory, type Pet } from './pets';

export interface AnimalPeriodicProduct {
  itemId?: string;
  itemTitle: string;
  imageUrl?: string;
  intervalHours: number;
  qty: number;
  isRefineMaterial?: boolean;
  isManure?: boolean;
  baseValue?: number;
}

export interface AnimalButcherDrop {
  itemId?: string;
  itemTitle: string;
  imageUrl?: string;
  minQty: number;
  maxQty: number;
  isRefineMaterial?: boolean;
  baseValue?: number;
}

export interface AnimalProductionConfig {
  periodic?: AnimalPeriodicProduct | null;
  butcherDrops?: AnimalButcherDrop[];
}

export function resolveSpeciesProduction(speciesName?: string | null, animalConfig?: any): AnimalProductionConfig {
  const custom = animalConfig?.stats?.farmProduction as AnimalProductionConfig | undefined;
  if (custom && (custom.periodic || (custom.butcherDrops && custom.butcherDrops.length > 0))) {
    return custom;
  }

  const s = (speciesName || '').toLowerCase();
  if (s.includes('ovelha') || s.includes('sheep') || s.includes('carneiro')) {
    return {
      periodic: { itemTitle: 'Lã Macia', intervalHours: 12, qty: 2, isRefineMaterial: true, baseValue: 35 },
      butcherDrops: [
        { itemTitle: 'Carne de Carneiro', minQty: 2, maxQty: 4, baseValue: 30 },
        { itemTitle: 'Ossos de Refino', minQty: 1, maxQty: 2, isRefineMaterial: true, baseValue: 25 },
      ],
    };
  }
  if (s.includes('vaca') || s.includes('cow') || s.includes('boi') || s.includes('touro')) {
    return {
      periodic: { itemTitle: 'Leite Fresco', intervalHours: 10, qty: 2, baseValue: 32 },
      butcherDrops: [
        { itemTitle: 'Couro Resistente', minQty: 1, maxQty: 3, isRefineMaterial: true, baseValue: 45 },
        { itemTitle: 'Carne Bovina', minQty: 3, maxQty: 5, baseValue: 35 },
        { itemTitle: 'Ossos de Refino', minQty: 2, maxQty: 3, isRefineMaterial: true, baseValue: 25 },
      ],
    };
  }
  if (s.includes('porco') || s.includes('pig') || s.includes('javali')) {
    return {
      periodic: { itemTitle: 'Esterco Orgânico', intervalHours: 8, qty: 2, isManure: true, baseValue: 18 },
      butcherDrops: [
        { itemTitle: 'Carne Suína', minQty: 2, maxQty: 4, baseValue: 30 },
        { itemTitle: 'Ossos de Refino', minQty: 1, maxQty: 3, isRefineMaterial: true, baseValue: 25 },
      ],
    };
  }
  if (s.includes('coelho') || s.includes('rabbit') || s.includes('lebre')) {
    return {
      periodic: { itemTitle: 'Esterco Fino', intervalHours: 10, qty: 1, isManure: true, baseValue: 15 },
      butcherDrops: [
        { itemTitle: 'Pele de Coelho (Refino)', minQty: 1, maxQty: 3, isRefineMaterial: true, baseValue: 42 },
      ],
    };
  }
  if (s.includes('rena') || s.includes('reindeer') || s.includes('cervo') || s.includes('veado')) {
    return {
      periodic: { itemTitle: 'Esterco Florestal', intervalHours: 10, qty: 1, isManure: true, baseValue: 18 },
      butcherDrops: [
        { itemTitle: 'Chifre de Rena (Refino)', minQty: 1, maxQty: 2, isRefineMaterial: true, baseValue: 55 },
        { itemTitle: 'Carne de Caça', minQty: 2, maxQty: 4, baseValue: 34 },
      ],
    };
  }
  if (s.includes('galinha') || s.includes('chicken') || s.includes('pato') || s.includes('duck')) {
    return {
      periodic: { itemTitle: 'Ovos Frescos', intervalHours: 8, qty: 2, baseValue: 22 },
      butcherDrops: [
        { itemTitle: 'Penas Leves (Refino)', minQty: 2, maxQty: 4, isRefineMaterial: true, baseValue: 20 },
      ],
    };
  }

  return {
    periodic: { itemTitle: 'Esterco Orgânico', intervalHours: 10, qty: 1, isManure: true, baseValue: 16 },
    butcherDrops: [
      { itemTitle: 'Ossos de Refino', minQty: 1, maxQty: 2, isRefineMaterial: true, baseValue: 24 },
    ],
  };
}

export function isPeriodicProductReady(pet: Pet, prod: AnimalPeriodicProduct, nowMs = Date.now()): { ready: boolean; progressPct: number } {
  const lastIso = (pet.stats as any)?.lastProducedAt || pet.created_at || new Date(nowMs - prod.intervalHours * 3600000).toISOString();
  const elapsedHrs = Math.max(0, (nowMs - new Date(lastIso).getTime()) / 3600000);
  const progressPct = Math.min(100, Math.round((elapsedHrs / Math.max(0.2, prod.intervalHours)) * 100));
  return { ready: elapsedHrs >= prod.intervalHours, progressPct };
}

async function grantProductToInventory(params: {
  studentId: string;
  tenantId: string | null;
  itemId?: string;
  title: string;
  imageUrl?: string;
  qty: number;
  isRefineMaterial?: boolean;
  baseValue?: number;
}) {
  const { studentId, tenantId, itemId, title, imageUrl, qty, isRefineMaterial, baseValue } = params;
  // Tenta localizar no catálogo por id ou por nome semelhante
  let storeRow: any = null;
  try {
    if (itemId) {
      const { data } = await supabase.from('store_items').select('*').eq('id', itemId).maybeSingle();
      storeRow = data;
    }
    if (!storeRow && tenantId) {
      const { data: list } = await supabase.from('store_items').select('*').eq('tenant_id', tenantId);
      storeRow = (list || []).find((r: any) => String(r.title || r.name || '').toLowerCase() === title.toLowerCase()) || null;
    }
  } catch { /* noop */ }

  const d = (storeRow?.data || {}) as any;
  const resolvedTitle = storeRow?.title || d.title || title;
  const resolvedItemId = storeRow?.id || `farm_prod_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const resolvedType = storeRow?.type || d.type || 'other';
  const resolvedImg = storeRow?.image_url || d.imageUrl || imageUrl || '';

  // Se houver storeRow real, insere usando o id do catálogo; senão usa `system_collections` fallback? No, `user_items.item_id` pode exigir UUID em algumas queries — então garantimos um fallback seguro ou buscamos qualquer item base se precisar.
  try {
    const { error } = await supabase.from('user_items').insert({
      student_id: studentId,
      item_id: resolvedItemId,
      equipped: false,
      tenant_id: tenantId,
      data: {
        ...d,
        itemTitle: resolvedTitle,
        itemDescription: d.description || (isRefineMaterial ? 'Material de refino produzido no Rancho.' : 'Produto fresco da fazenda.'),
        itemImageUrl: resolvedImg,
        itemType: resolvedType,
        gameEffect: d.gameEffect || 'none',
        isRefineMaterial: !!isRefineMaterial,
        rarity: d.rarity || (isRefineMaterial ? 'uncommon' : 'common'),
        minSalePrice: d.minSalePrice || Math.max(10, Math.round((baseValue || 25) * 0.6)),
        quantity: qty,
        fromRanch: true,
        equipped: false,
      },
    });
    if (!error) return { ok: true, usedBag: true, coinsAwarded: 0, title: resolvedTitle };
  } catch { /* fallback moedas abaixo se item_id for UUID estrito e não existir item cadastrado */ }

  // Fallback seguro em moedas caso o admin ainda não tenha cadastrado um item específico no catálogo para esse subproduto
  const coins = Math.max(10, (baseValue || 25) * qty);
  const { data: u } = await supabase.from('users').select('coins').eq('id', studentId).maybeSingle();
  await supabase.from('users').update({ coins: Number(u?.coins || 0) + coins }).eq('id', studentId);
  return { ok: true, usedBag: false, coinsAwarded: coins, title: resolvedTitle };
}

export async function collectAnimalProduct(params: {
  pet: Pet;
  studentId: string;
  tenantId: string | null;
  product: AnimalPeriodicProduct;
}): Promise<{ pet: Pet; message: string; manureAdded: number }> {
  const { pet, studentId, tenantId, product } = params;
  const nowIso = new Date().toISOString();
  const nextPet = addPetRelationshipPoints(
    withHistory({ ...pet, stats: { ...(pet.stats || {}), lastProducedAt: nowIso } }, 'record', `Produziu ${product.qty}x ${product.itemTitle}.`),
    1
  );
  await savePet(nextPet);

  if (product.isManure) {
    return {
      pet: nextPet,
      manureAdded: product.qty,
      message: `♻️ Coletou ${product.qty}x ${product.itemTitle} de ${pet.name || pet.species_name} para a Composteira!`,
    };
  }

  const res = await grantProductToInventory({
    studentId,
    tenantId,
    itemId: product.itemId,
    title: product.itemTitle,
    imageUrl: product.imageUrl,
    qty: product.qty,
    isRefineMaterial: product.isRefineMaterial,
    baseValue: product.baseValue,
  });

  return {
    pet: nextPet,
    manureAdded: 0,
    message: res.usedBag
      ? `🧺 Coletou ${product.qty}x ${res.title} de ${pet.name || pet.species_name} para sua Mochila!`
      : `🪙 ${product.qty}x ${res.title} vendido direto (+${res.coinsAwarded} moedas)!`,
  };
}

export async function butcherAnimalForDrops(params: {
  pet: Pet;
  studentId: string;
  tenantId: string | null;
  drops: AnimalButcherDrop[];
}): Promise<{ summary: string }> {
  const { pet, studentId, tenantId, drops } = params;
  const gained: string[] = [];
  for (const d of drops) {
    const qty = d.minQty + Math.floor(Math.random() * Math.max(1, d.maxQty - d.minQty + 1));
    const res = await grantProductToInventory({
      studentId,
      tenantId,
      itemId: d.itemId,
      title: d.itemTitle,
      imageUrl: d.imageUrl,
      qty,
      isRefineMaterial: d.isRefineMaterial,
      baseValue: d.baseValue,
    });
    gained.push(`${qty}x ${res.title}${res.usedBag ? '' : ` (+${res.coinsAwarded}🪙)`}`);
  }
  const deadPet: Pet = withHistory({ ...pet, state: 'dead', equipped: false }, 'record', `Abatido na fazenda para obtenção de recursos (${gained.join(', ')}).`);
  await savePet(deadPet);
  return { summary: `📦 Recursos obtidos: ${gained.join(', ')}` };
}

export async function breedPetsInRanch(params: {
  parentA: Pet;
  parentB: Pet;
  studentId: string;
  tenantId: string | null;
}): Promise<{ baby?: Pet; error?: string }> {
  const { parentA, parentB, studentId, tenantId } = params;
  const now = Date.now();
  const cdHrs = 24;
  for (const pr of [parentA, parentB]) {
    const lb = (pr.stats as any)?.lastBredAt;
    if (lb && (now - new Date(lb).getTime()) / 3600000 < cdHrs) {
      return { error: `${pr.name || pr.species_name} ainda está descansando da última reprodução.` };
    }
  }

  const pickCoat = Math.random() < 0.45
    ? (parentA.stats?.appearance?.coatColor ?? null)
    : Math.random() < 0.85
      ? (parentB.stats?.appearance?.coatColor ?? null)
      : pickWildAppearance().coatColor;

  const babyAppearance = {
    gender: (Math.random() < 0.5 ? 'male' : 'female') as 'male' | 'female',
    coatColor: pickCoat,
    accessory: 'none' as const,
  };
  const nowIso = new Date(now).toISOString();
  const baseName = parentA.species_name || parentB.species_name || 'Filhote';
  const { data: inserted, error } = await supabase
    .from('pets')
    .insert({
      student_id: studentId,
      tenant_id: tenantId,
      animal_model_id: parentA.animal_model_id || parentB.animal_model_id || null,
      species_name: baseName,
      name: `${baseName} Jr.`,
      level: 1,
      xp: 0,
      relationship: 2,
      hunger: 75,
      thirst: 75,
      interaction: 80,
      training: 0,
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      state: 'ranch',
      equipped: false,
      stats: {
        hp: Math.round(((parentA.stats?.hp || 60) + (parentB.stats?.hp || 60)) / 2),
        attack: Math.round(((parentA.stats?.attack || 10) + (parentB.stats?.attack || 10)) / 2),
        defense: Math.round(((parentA.stats?.defense || 5) + (parentB.stats?.defense || 5)) / 2),
        evasion: Math.round(((parentA.stats?.evasion || 2) + (parentB.stats?.evasion || 2)) / 2),
        critChance: Math.round(((parentA.stats?.critChance || 5) + (parentB.stats?.critChance || 5)) / 2),
        speed: parentA.stats?.speed || 1,
        attackSpeed: parentA.stats?.attackSpeed || 1,
        appearance: babyAppearance,
      },
      history: [{
        at: nowIso,
        type: 'achievement',
        text: `Nasceu no Rancho! Filho(a) de ${parentA.name || baseName} e ${parentB.name || baseName}.`,
      }],
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await Promise.all([
    savePet(withHistory({ ...parentA, stats: { ...(parentA.stats || {}), lastBredAt: nowIso } }, 'record', `Teve um filhote com ${parentB.name || baseName}!`)),
    savePet(withHistory({ ...parentB, stats: { ...(parentB.stats || {}), lastBredAt: nowIso } }, 'record', `Teve um filhote com ${parentA.name || baseName}!`)),
  ]);

  return { baby: inserted as Pet };
}
