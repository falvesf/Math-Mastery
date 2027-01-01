import { supabase } from './supabase';
import { addPetRelationshipPoints, savePet, withHistory, type Pet } from './pets';
import {
  breedPetGenetics, computePetLifeState, ensurePetGenetics, evaluateFosterMotherCandidate,
} from './petGenetics';
import { recordRanchHistoryEvent } from './ranchCrops';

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
  recordRanchHistoryEvent(studentId, tenantId, {
    category: 'pet',
    severity: 'warning',
    petId: pet.id,
    petName: pet.name || pet.species_name,
    text: `${pet.name || pet.species_name} foi abatido(a) para obtenção de recursos (${gained.join(', ')}).`,
  }).catch(() => {});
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
    const life = computePetLifeState(pr, now);
    if (!life.canBreed) {
      return { error: `${pr.name || pr.species_name} não pode reproduzir agora: ${life.infertileReason}.` };
    }
    const lb = (pr.stats as any)?.lastBredAt;
    if (lb && (now - new Date(lb).getTime()) / 3600000 < cdHrs) {
      return { error: `${pr.name || pr.species_name} ainda está descansando da última reprodução.` };
    }
  }

  const bred = breedPetGenetics({ parentA, parentB, nowMs: now });
  const babyAppearance = {
    gender: (Math.random() < 0.5 ? 'male' : 'female') as 'male' | 'female',
    coatColor: bred.coatColor,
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
        ...bred.stats,
        appearance: babyAppearance,
        genetics: bred.genetics,
        injuries: [],
      },
      history: [{
        at: nowIso,
        type: 'achievement',
        text: `Nasceu no Rancho! Filho(a) de ${parentA.name || baseName} e ${parentB.name || baseName} (${bred.summary}). Vai crescer aos poucos a cada dia até atingir a estatura adulta.`,
      }],
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await Promise.all([
    savePet(withHistory({
      ...parentA,
      stats: {
        ...(parentA.stats || {}),
        lastBredAt: nowIso,
        genetics: { ...ensurePetGenetics(parentA, now), hasBredOnce: true },
      },
    }, 'record', `Teve um filhote com ${parentB.name || baseName}!`)),
    savePet(withHistory({
      ...parentB,
      stats: {
        ...(parentB.stats || {}),
        lastBredAt: nowIso,
        genetics: { ...ensurePetGenetics(parentB, now), hasBredOnce: true },
      },
    }, 'record', `Teve um filhote com ${parentA.name || baseName}!`)),
  ]);

  recordRanchHistoryEvent(studentId, tenantId, {
    category: 'pet',
    severity: 'achievement',
    petId: (inserted as Pet).id,
    petName: `${baseName} Jr.`,
    text: `🐣 Nasceu filhote ${baseName} Jr. (pais: ${parentA.name || baseName} × ${parentB.name || baseName}).`,
  }).catch(() => {});

  return { baby: inserted as Pet };
}

/**
 * Tenta fazer uma outra fêmea da mesma espécie adotar e amamentar um filhote órfão.
 * Fêmeas muito novas ou inexperientes podem rejeitar; experientes ou maduras têm maior chance.
 */
export async function attemptFosterAdoption(params: {
  baby: Pet;
  candidateFemale: Pet;
  candidateNeeds?: { hunger?: number; thirst?: number; interaction?: number };
  nowMs?: number;
}): Promise<{ accepted: boolean; chancePct: number; baby: Pet; female: Pet; message: string }> {
  const nowMs = params.nowMs ?? Date.now();
  const { baby, candidateFemale, candidateNeeds } = params;
  const evalRes = evaluateFosterMotherCandidate(candidateFemale, baby, candidateNeeds, nowMs);
  if (!evalRes.eligible) {
    return {
      accepted: false,
      chancePct: 0,
      baby,
      female: candidateFemale,
      message: `⚠️ ${evalRes.blockedReason || 'Fêmea não pode amamentar este filhote.'}`,
    };
  }

  const babyGen = ensurePetGenetics(baby, nowMs);
  const femaleGen = ensurePetGenetics(candidateFemale, nowMs);
  const babyName = baby.name || baby.species_name || 'Filhote';
  const femName = candidateFemale.name || candidateFemale.species_name || 'Fêmea';
  const roll = Math.random() * 100;

  if (roll < evalRes.chancePct) {
    const nextBaby = withHistory(
      {
        ...baby,
        interaction: Math.min(100, (baby.interaction ?? 50) + 18),
        interaction_updated_at: new Date(nowMs).toISOString(),
        stats: {
          ...(baby.stats || {}),
          genetics: { ...babyGen, fosterMotherId: candidateFemale.id },
        },
      },
      'achievement',
      `Foi adotado e começou a ser amamentado por ${femName} (${evalRes.chancePct}% de afinidade).`
    );
    const nextFemale = withHistory(
      {
        ...candidateFemale,
        stats: {
          ...(candidateFemale.stats || {}),
          genetics: { ...femaleGen, hasBredOnce: true },
        },
      },
      'achievement',
      `Acolheu e passou a amamentar o filhote órfão ${babyName}!`
    );
    await Promise.all([savePet(nextBaby), savePet(nextFemale)]);
    return {
      accepted: true,
      chancePct: evalRes.chancePct,
      baby: nextBaby,
      female: nextFemale,
      message: `🤱 ${femName} acolheu ${babyName} e passou a amamentá-lo! (${evalRes.chancePct}% de chance)`,
    };
  }

  const rejMap = { ...(babyGen.fosterRejections || {}), [candidateFemale.id]: new Date(nowMs).toISOString() };
  const nextBaby = withHistory(
    {
      ...baby,
      interaction: Math.max(0, (baby.interaction ?? 50) - 8),
      interaction_updated_at: new Date(nowMs).toISOString(),
      stats: {
        ...(baby.stats || {}),
        genetics: { ...babyGen, fosterRejections: rejMap },
      },
    },
    'record',
    `${femName} rejeitou amamentar ${babyName} (${evalRes.label.toLowerCase()} — ${evalRes.chancePct}%).`
  );
  await savePet(nextBaby);
  return {
    accepted: false,
    chancePct: evalRes.chancePct,
    baby: nextBaby,
    female: candidateFemale,
    message: `💔 ${femName} rejeitou amamentar ${babyName} (${evalRes.reasons.join(', ') || evalRes.label}). Cuide manualmente ou tente uma fêmea mais experiente!`,
  };
}
