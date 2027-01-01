import { supabase } from './supabase';
import { getRealUtcMs } from './serverTime';
import { fetchPets, savePet, withHistory, feedPet, type Pet } from './pets';
import { appendRanchHistory, computeCropProgress, recordRanchHistoryEvent, saveRanchFarmState, type CropPlotSlot, type RanchFarmState } from './ranchCrops';
import { computePetLifeState, getDependentBabiesForMother } from './petGenetics';

const STRAY_COLLECTION = 'ranch_stray_rotations';
const DEFAULT_HOP_HOURS = 12;

export interface RanchStrayRotation {
  petId: string;
  tenantId: string | null;
  originalOwnerId: string;
  originalOwnerName: string;
  currentHostId: string;
  currentHostName: string;
  visitedHostIds: string[];
  eligibleHostIds: string[];
  hopStartedAt: string;
  hopDurationHours: number;
  lostAt: string;
  ransomOffer?: {
    requestedByHost?: boolean;
    ransomCoins?: number;
    note?: string;
    requestedAt?: string;
  };
  resolved?: boolean;
}

export interface NeighborRanchOwner {
  id: string;
  name: string;
}

/** Lista outros jogadores com Rancho desbloqueado no mesmo tenant. */
export async function findEligibleRanchNeighbors(
  tenantId: string | null,
  excludeIds: string[]
): Promise<NeighborRanchOwner[]> {
  try {
    let q = supabase
      .from('users')
      .select('id, name, ranch_unlocked, tenant_id')
      .eq('ranch_unlocked', true)
      .limit(80);
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q;
    const excl = new Set(excludeIds.map(String));
    const list: NeighborRanchOwner[] = ((data as any[]) || [])
      .filter(u => u?.id && !excl.has(String(u.id)))
      .map(u => ({ id: String(u.id), name: String(u.name || 'Vizinho(a)') }));

    if (list.length > 0) return list;

    // Fallback: consulta tabela `ranches` caso haja rancho criado sem flag em `users`
    let rq = supabase.from('ranches').select('student_id, tenant_id').limit(80);
    if (tenantId) rq = rq.eq('tenant_id', tenantId);
    const { data: rRows } = await rq;
    const extraIds = Array.from(new Set(((rRows as any[]) || []).map(r => String(r.student_id)).filter(id => id && !excl.has(id))));
    if (extraIds.length === 0) return [];
    const { data: uExtra } = await supabase.from('users').select('id, name').in('id', extraIds);
    const nameMap = new Map(((uExtra as any[]) || []).map(u => [String(u.id), String(u.name || 'Vizinho(a)')]));
    return extraIds.map(id => ({ id, name: nameMap.get(id) || 'Vizinho(a)' }));
  } catch {
    return [];
  }
}

async function saveRotation(rot: RanchStrayRotation): Promise<void> {
  const { data: existing } = await supabase
    .from('system_collections')
    .select('id')
    .eq('collection_name', STRAY_COLLECTION)
    .eq('doc_id', rot.petId)
    .maybeSingle();

  if (existing?.id) {
    await supabase
      .from('system_collections')
      .update({ data: rot, tenant_id: rot.tenantId })
      .eq('id', existing.id);
  } else {
    await supabase
      .from('system_collections')
      .insert({
        collection_name: STRAY_COLLECTION,
        doc_id: rot.petId,
        tenant_id: rot.tenantId,
        data: rot,
      });
  }
}

async function markPetReturnedToNature(petId: string, visitedCount: number, tenantId: string | null): Promise<void> {
  const { data: petRow } = await supabase.from('pets').select('*').eq('id', petId).maybeSingle();
  if (!petRow) return;
  const p = petRow as Pet;
  const nextStats = { ...(p.stats || {}), strayState: 'wild' as const };
  const updated = withHistory(
    { ...p, state: 'ran_away', equipped: false, stats: nextStats },
    'achievement',
    visitedCount > 0
      ? `Passou por ${visitedCount} rancho(s) vizinho(s) sem ser adotado ou resgatado e voltou livre para a natureza (cenários) mantendo acessórios e treino!`
      : 'Não foi encontrado por vizinhos a tempo e voltou livre para a natureza (cenários)!'
  );
  await savePet(updated).catch(() => {});

  if (tenantId) {
    try {
      const { sendMailboxMessage } = await import('./mailbox');
      await sendMailboxMessage({
        tenantId,
        senderType: 'admin',
        senderName: 'Vizinhos do Rancho',
        targetType: 'user',
        targetValue: p.student_id,
        title: `🌿 ${p.name || p.species_name || 'Seu animal'} voltou para a natureza!`,
        body:
          `Seu animal (${p.name || p.species_name}) percorreu todos os ranchos vizinhos da região sem ser resgatado nem adotado e acabou retornando para a vida selvagem.\n\n` +
          `Ele ainda pode ser reencontrado nos cenários das missões mantendo nome, cor, acessórios e nível de treinamento!`,
        dedupeKey: `stray_wild_${p.id}`,
      });
    } catch { /* noop */ }
  }
}

/**
 * Simula consequências offline quando o jogador deixou a PORTEIRA ABERTA sem cuidador contratado:
 * 1) Animais sem supervisão comem colheitas maduras da horta externa;
 * 2) Depois de muitas horas sozinhos fora, um animal pode se perder e aparecer fora do cercado do rancho de 1 vizinho aleatório.
 */
export async function processUnsupervisedGateOffline(params: {
  studentId: string;
  studentName: string;
  tenantId: string | null;
  farmState: RanchFarmState;
  hasPen: boolean;
  hortaSlotsCount: number;
  hasActiveCaretaker: boolean;
  nowMs?: number;
}): Promise<{ farmState: RanchFarmState; notices: string[] }> {
  const { studentId, studentName, tenantId, hasPen, hortaSlotsCount, hasActiveCaretaker } = params;
  const nowMs = params.nowMs ?? getRealUtcMs();
  let farmState = params.farmState;
  const notices: string[] = [];

  if (!hasPen || !farmState.gateOpen || hasActiveCaretaker) {
    return { farmState, notices };
  }

  const gateMs = Date.parse(farmState.gateUpdatedAt || '');
  if (!Number.isFinite(gateMs) || nowMs <= gateMs) {
    return { farmState, notices };
  }
  const elapsedHours = (nowMs - gateMs) / 3600000;
  if (elapsedHours < 1.5) return { farmState, notices };

  const pets = await fetchPets(studentId);
  // Filhotes dependentes e fêmeas com crias não saem para pastar fora do cercado, protegendo a cria de ficar órfã
  const candidates = pets.filter(
    p => !p.equipped && p.state === 'ranch' && !computePetLifeState(p, nowMs).isDependentBaby && getDependentBabiesForMother(p, pets, nowMs).length === 0
  );
  if (candidates.length === 0) return { farmState, notices };

  // 1) Se há horta externa com plantas maduras (>= 80%), bichos soltos sem monitoramento comem algumas plantações!
  const slots = [...(farmState.slots || [])];
  const eatenTitles: string[] = [];
  if (hortaSlotsCount > 0) {
    const fLevel = Math.max(1, Math.floor(Math.sqrt(Math.max(0, farmState.farmingXp || 0) / 40)) + 1);
    let maxEats = Math.min(3, Math.floor(elapsedHours / 2));
    for (let i = 0; i < Math.min(hortaSlotsCount, slots.length) && maxEats > 0; i++) {
      const s = slots[i];
      if (!s || s.state !== 'planted') continue;
      const prog = computeCropProgress(s, fLevel, nowMs);
      if (!prog.canHarvest) continue;
      const eater = candidates[eatenTitles.length % candidates.length];
      eatenTitles.push(`${s.itemTitle || `Lote #${s.index + 1}`}`);
      slots[i] = s.plantVisualType === 'tree'
        ? { ...s, plantedAt: new Date(nowMs).toISOString(), watered: false, fertilized: false, treeEstablished: true }
        : { index: s.index, state: 'raw', soilQuality: 0.9, watered: false, fertilized: false } as CropPlotSlot;
      const fed = withHistory(feedPet(eater, 4, nowMs, false), 'record', `Comeu ${s.itemTitle || 'plantação madura'} da horta porque a porteira ficou aberta sem supervisão.`);
      await savePet(fed).catch(() => {});
      maxEats -= 1;
    }
    if (eatenTitles.length > 0) {
      const cropMsg = candidates.length === 1
        ? `🌾 ${candidates[0].name || candidates[0].species_name} saiu pela porteira aberta sem supervisão e comeu ${eatenTitles.join(', ')} da sua horta!`
        : `🌾 Animais saíram pela porteira aberta sem supervisão e comeram ${eatenTitles.join(', ')} da sua horta!`;
      farmState = appendRanchHistory(
        { ...farmState, slots, gateUpdatedAt: new Date(nowMs).toISOString() },
        {
          category: 'crop',
          severity: 'warning',
          petId: candidates.length === 1 ? candidates[0].id : undefined,
          petName: candidates.length === 1 ? (candidates[0].name || candidates[0].species_name) : undefined,
          text: cropMsg,
        }
      );
      await saveRanchFarmState(studentId, tenantId, farmState);
      notices.push(cropMsg);
    }
  }

  // 2) Se ficou aberto >= 5 horas sem monitoramento nem cuidador, um animal pode se perder e aparecer num rancho vizinho!
  if (elapsedHours >= 5) {
    const wanderProb = Math.min(0.65, 0.22 + (elapsedHours - 5) * 0.06);
    if (Math.random() < wanderProb) {
      // Escolhe um animal que NÃO seja cão pastor primeiro (se houver mais de 1)
      const nonBaby = candidates;
      const lostPet = nonBaby[Math.floor(Math.random() * nonBaby.length)];
      const neighbors = await findEligibleRanchNeighbors(tenantId, [studentId]);
      const nowIso = new Date(nowMs).toISOString();

      if (neighbors.length > 0) {
        const chosen = neighbors[Math.floor(Math.random() * neighbors.length)];
        const rotation: RanchStrayRotation = {
          petId: lostPet.id,
          tenantId,
          originalOwnerId: studentId,
          originalOwnerName: studentName,
          currentHostId: chosen.id,
          currentHostName: chosen.name,
          visitedHostIds: [chosen.id],
          eligibleHostIds: neighbors.map(n => n.id),
          hopStartedAt: nowIso,
          hopDurationHours: DEFAULT_HOP_HOURS,
          lostAt: nowIso,
          resolved: false,
        };
        const updatedLost = withHistory(
          {
            ...lostPet,
            state: 'ran_away',
            equipped: false,
            stats: { ...(lostPet.stats || {}), strayState: 'neighbor_stray' },
          },
          'achievement',
          `Saiu pela porteira aberta sem cuidador e se perdeu! Apareceu nas redondezas do rancho de ${chosen.name}.`
        );
        await savePet(updatedLost);
        await saveRotation(rotation);

        notices.push(`🚨 ${lostPet.name || lostPet.species_name} saiu pela porteira aberta e se perdeu! Foi visto(a) próximo ao rancho de um(a) vizinho(a).`);
        recordRanchHistoryEvent(studentId, tenantId, {
          category: 'pet',
          severity: 'critical',
          petId: lostPet.id,
          petName: lostPet.name || lostPet.species_name,
          text: `🚨 ${lostPet.name || lostPet.species_name} saiu pela porteira aberta sem cuidador e se perdeu (visto perto do rancho de ${chosen.name}).`,
        }).catch(() => {});
        recordRanchHistoryEvent(chosen.id, tenantId, {
          category: 'pet',
          severity: 'info',
          petId: lostPet.id,
          petName: lostPet.name || lostPet.species_name,
          text: `🔎 Animal perdido avistado fora do seu cercado: ${lostPet.name || lostPet.species_name} (de ${studentName}).`,
        }).catch(() => {});

        if (tenantId) {
          try {
            const { sendMailboxMessage } = await import('./mailbox');
            await sendMailboxMessage({
              tenantId,
              senderType: 'admin',
              senderName: 'Vizinhos do Rancho',
              targetType: 'user',
              targetValue: studentId,
              title: `🚨 Animal perdido! ${lostPet.name || lostPet.species_name} saiu pela porteira aberta`,
              body:
                `Você deixou a porteira do cercado aberta sem um cuidador supervisionando, e ${lostPet.name || lostPet.species_name} acabou andando para longe e se perdeu!\n\n` +
                `Ele(a) apareceu fora do cercado de ${chosen.name}. Você pode combinar o resgate ou esperar que devolvam antes que siga para outro rancho ou volte à natureza.`,
              dedupeKey: `lost_owner_${lostPet.id}_${Math.floor(nowMs / 3600000)}`,
            });
            await sendMailboxMessage({
              tenantId,
              senderType: 'admin',
              senderName: 'Vizinhos do Rancho',
              targetType: 'user',
              targetValue: chosen.id,
              title: `🐾 Um animal perdido apareceu no seu Rancho!`,
              body:
                `${lostPet.name || lostPet.species_name} (de ${studentName}) está perdido(a) e apareceu pastando do lado de fora do seu cercado!\n\n` +
                `Visite o seu Rancho para decidir se deseja devolvê-lo(a) ao dono, pedir um resgate em moedas ou adotá-lo(a).`,
              dedupeKey: `lost_host_${lostPet.id}_${chosen.id}`,
            });
          } catch { /* noop */ }
        }
      } else {
        // Nenhum outro rancho ativo no tenant → vai direto para a natureza
        const updatedWild = withHistory(
          { ...lostPet, state: 'ran_away', equipped: false, stats: { ...(lostPet.stats || {}), strayState: 'wild' } },
          'achievement',
          'Saiu pela porteira aberta sem supervisão e retornou à natureza (cenários).'
        );
        await savePet(updatedWild);
        notices.push(`🌿 ${lostPet.name || lostPet.species_name} saiu pela porteira aberta e voltou à natureza!`);
      }

      farmState = { ...farmState, gateUpdatedAt: nowIso };
      await saveRanchFarmState(studentId, tenantId, farmState);
    }
  }

  return { farmState, notices };
}

export interface NeighborStrayEntry {
  rotation: RanchStrayRotation;
  pet: Pet;
}

/**
 * Avança o relógio de rotação dos animais perdidos entre ranchos vizinhos do tenant
 * e retorna os animais atualmente perdidos no rancho deste jogador + animais deste jogador perdidos fora.
 */
export async function syncAndFetchNeighborStrays(
  tenantId: string | null,
  viewerId: string,
  nowMs = getRealUtcMs()
): Promise<{ straysAtMyRanch: NeighborStrayEntry[]; myLostStrays: NeighborStrayEntry[] }> {
  if (!viewerId) return { straysAtMyRanch: [], myLostStrays: [] };
  try {
    let q = supabase.from('system_collections').select('*').eq('collection_name', STRAY_COLLECTION);
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data: rows } = await q;

    const allRots: Array<{ rowId: string; rot: RanchStrayRotation }> = ((rows as any[]) || [])
      .map(r => ({ rowId: String(r.id), rot: r.data as RanchStrayRotation }))
      .filter(item => item.rot && !item.rot.resolved);

    const activeRots: RanchStrayRotation[] = [];
    for (const item of allRots) {
      let rot = item.rot;
      const hopMs = Date.parse(rot.hopStartedAt || rot.lostAt || '');
      const durMs = Math.max(1, rot.hopDurationHours || DEFAULT_HOP_HOURS) * 3600000;
      if (Number.isFinite(hopMs) && nowMs - hopMs >= durMs) {
        // Expirou o tempo neste rancho → tenta próximo rancho ativo ainda não visitado
        const allNeighbors = await findEligibleRanchNeighbors(rot.tenantId ?? tenantId, [rot.originalOwnerId]);
        const visitedSet = new Set(rot.visitedHostIds.map(String));
        const nextCandidates = allNeighbors.filter(n => !visitedSet.has(n.id));
        if (nextCandidates.length > 0) {
          const nextHost = nextCandidates[Math.floor(Math.random() * nextCandidates.length)];
          rot = {
            ...rot,
            currentHostId: nextHost.id,
            currentHostName: nextHost.name,
            visitedHostIds: [...rot.visitedHostIds, nextHost.id],
            eligibleHostIds: allNeighbors.map(n => n.id),
            hopStartedAt: new Date(nowMs).toISOString(),
            ransomOffer: undefined,
          };
          await saveRotation(rot);
          activeRots.push(rot);
          if (tenantId) {
            import('./mailbox').then(({ sendMailboxMessage }) => {
              sendMailboxMessage({
                tenantId,
                senderType: 'admin',
                senderName: 'Vizinhos do Rancho',
                targetType: 'user',
                targetValue: nextHost.id,
                title: `🐾 Um animal perdido apareceu fora do seu Rancho!`,
                body: `Um animal perdido de ${rot.originalOwnerName} caminhou até os arredores do seu Rancho. Abra o Rancho para ver os detalhes!`,
                dedupeKey: `lost_host_${rot.petId}_${nextHost.id}`,
              }).catch(() => {});
            }).catch(() => {});
          }
        } else {
          // Passou por todos os ranchos ativos → volta à natureza
          rot = { ...rot, resolved: true };
          await saveRotation(rot);
          await markPetReturnedToNature(rot.petId, rot.visitedHostIds.length, rot.tenantId ?? tenantId);
        }
      } else {
        activeRots.push(rot);
      }
    }

    const relevant = activeRots.filter(
      r => String(r.currentHostId) === String(viewerId) || String(r.originalOwnerId) === String(viewerId)
    );
    if (relevant.length === 0) return { straysAtMyRanch: [], myLostStrays: [] };

    const petIds = Array.from(new Set(relevant.map(r => r.petId)));
    const { data: petRows } = await supabase.from('pets').select('*').in('id', petIds);
    const petMap = new Map(((petRows as Pet[]) || []).map(p => [String(p.id), p]));

    const straysAtMyRanch: NeighborStrayEntry[] = [];
    const myLostStrays: NeighborStrayEntry[] = [];

    for (const r of relevant) {
      const p = petMap.get(String(r.petId));
      if (!p || p.state !== 'ran_away') {
        await saveRotation({ ...r, resolved: true }).catch(() => {});
        continue;
      }
      if (String(r.currentHostId) === String(viewerId)) straysAtMyRanch.push({ rotation: r, pet: p });
      if (String(r.originalOwnerId) === String(viewerId)) myLostStrays.push({ rotation: r, pet: p });
    }

    return { straysAtMyRanch, myLostStrays };
  } catch {
    return { straysAtMyRanch: [], myLostStrays: [] };
  }
}

export async function adoptNeighborStrayPet(params: {
  rotation: RanchStrayRotation;
  pet: Pet;
  hostUserId: string;
  hostUserName: string;
}): Promise<Pet> {
  const { rotation, pet, hostUserId, hostUserName } = params;
  const nowIso = new Date(getRealUtcMs()).toISOString();
  const nextStats = { ...(pet.stats || {}) };
  delete nextStats.strayState;
  const updated = withHistory(
    {
      ...pet,
      student_id: hostUserId,
      state: 'ranch',
      equipped: false,
      relationship: Math.max(1, pet.relationship || 1),
      hunger: Math.max(45, pet.hunger || 45),
      thirst: Math.max(45, pet.thirst || 45),
      interaction: Math.max(50, pet.interaction || 50),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: nextStats,
    },
    'achievement',
    `Estava perdido(a) próximo ao rancho de ${hostUserName} e foi adotado(a)!`
  );
  await supabase.from('pets').update({
    student_id: updated.student_id,
    state: 'ranch',
    equipped: false,
    relationship: updated.relationship,
    hunger: updated.hunger,
    thirst: updated.thirst,
    interaction: updated.interaction,
    hunger_updated_at: nowIso,
    thirst_updated_at: nowIso,
    interaction_updated_at: nowIso,
    stats: updated.stats,
    history: updated.history,
  }).eq('id', pet.id);

  await saveRotation({ ...rotation, resolved: true });

  const pName = pet.name || pet.species_name;
  recordRanchHistoryEvent(hostUserId, rotation.tenantId || null, {
    category: 'pet',
    severity: 'achievement',
    petId: pet.id,
    petName: pName,
    text: `🏡 Adotou o animal perdido ${pName} (pertencia a ${rotation.originalOwnerName}).`,
  }).catch(() => {});
  recordRanchHistoryEvent(rotation.originalOwnerId, rotation.tenantId || null, {
    category: 'pet',
    severity: 'warning',
    petId: pet.id,
    petName: pName,
    text: `🏡 ${pName} (perdido) foi adotado(a) pelo vizinho ${hostUserName}.`,
  }).catch(() => {});

  if (rotation.tenantId) {
    import('./mailbox').then(({ sendMailboxMessage }) => {
      sendMailboxMessage({
        tenantId: rotation.tenantId!,
        senderType: 'admin',
        senderName: 'Vizinhos do Rancho',
        targetType: 'user',
        targetValue: rotation.originalOwnerId,
        title: `🏡 ${pet.name || pet.species_name} foi adotado(a) por um vizinho`,
        body: `${hostUserName} encontrou ${pet.name || pet.species_name} perdido(a) fora do rancho e acabou adotando o animal.`,
        dedupeKey: `stray_adopted_${pet.id}`,
      }).catch(() => {});
    }).catch(() => {});
  }
  return updated;
}

export async function requestStrayRansomFromHost(params: {
  rotation: RanchStrayRotation;
  pet: Pet;
  hostUserName: string;
  ransomCoins: number;
}): Promise<RanchStrayRotation> {
  const { rotation, pet, hostUserName, ransomCoins } = params;
  const price = Math.max(10, Math.round(ransomCoins || 50));
  const nextRot: RanchStrayRotation = {
    ...rotation,
    ransomOffer: {
      requestedByHost: true,
      ransomCoins: price,
      requestedAt: new Date(getRealUtcMs()).toISOString(),
    },
  };
  await saveRotation(nextRot);

  if (rotation.tenantId) {
    import('./mailbox').then(({ sendMailboxMessage }) => {
      sendMailboxMessage({
        tenantId: rotation.tenantId!,
        senderType: 'admin',
        senderName: `${hostUserName} (Vizinho do Rancho)`,
        targetType: 'user',
        targetValue: rotation.originalOwnerId,
        title: `💰 Resgate de ${pet.name || pet.species_name}: encontrado com ${hostUserName}!`,
        body:
          `Olá ${rotation.originalOwnerName}! Encontrei ${pet.name || pet.species_name} perdido(a) aqui perto do meu rancho.\n\n` +
          `Abra o seu Rancho para pagar o resgate de ${price} moedas e trazê-lo(a) de volta em segurança!`,
        dedupeKey: `stray_ransom_${pet.id}_${price}`,
      }).catch(() => {});
    }).catch(() => {});
  }
  return nextRot;
}

export async function returnStrayDirectlyToOwner(params: {
  rotation: RanchStrayRotation;
  pet: Pet;
  hostUserName: string;
}): Promise<void> {
  const { rotation, pet, hostUserName } = params;
  const nowIso = new Date(getRealUtcMs()).toISOString();
  const nextStats = { ...(pet.stats || {}) };
  delete nextStats.strayState;
  const updated = withHistory(
    {
      ...pet,
      student_id: rotation.originalOwnerId,
      state: 'ranch',
      equipped: false,
      hunger: Math.max(55, pet.hunger || 55),
      thirst: Math.max(55, pet.thirst || 55),
      interaction: Math.max(55, pet.interaction || 55),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: nextStats,
    },
    'achievement',
    `Devolvido(a) ao rancho por ${hostUserName} após se perder!`
  );
  await supabase.from('pets').update({
    student_id: rotation.originalOwnerId,
    state: 'ranch',
    equipped: false,
    hunger: updated.hunger,
    thirst: updated.thirst,
    interaction: updated.interaction,
    hunger_updated_at: nowIso,
    thirst_updated_at: nowIso,
    interaction_updated_at: nowIso,
    stats: nextStats,
    history: updated.history,
  }).eq('id', pet.id);

  await saveRotation({ ...rotation, resolved: true });
  recordRanchHistoryEvent(rotation.originalOwnerId, rotation.tenantId || null, {
    category: 'pet',
    severity: 'achievement',
    petId: pet.id,
    petName: pet.name || pet.species_name,
    text: `💚 ${pet.name || pet.species_name} foi devolvido(a) ao Rancho em segurança por ${hostUserName}!`,
  }).catch(() => {});
  if (rotation.tenantId) {
    import('./mailbox').then(({ sendMailboxMessage }) => {
      sendMailboxMessage({
        tenantId: rotation.tenantId!,
        senderType: 'admin',
        senderName: `${hostUserName} (Vizinho do Rancho)`,
        targetType: 'user',
        targetValue: rotation.originalOwnerId,
        title: `💚 ${pet.name || pet.species_name} foi devolvido(a) ao seu Rancho!`,
        body: `${hostUserName} encontrou seu animal perdido e o devolveu ao seu rancho em segurança!`,
        dedupeKey: `stray_returned_${pet.id}`,
      }).catch(() => {});
    }).catch(() => {});
  }
}

export async function payRansomAndRecoverStrayPet(params: {
  rotation: RanchStrayRotation;
  pet: Pet;
  ownerId: string;
}): Promise<{ recoveredPet: Pet; paidCoins: number }> {
  const { rotation, pet, ownerId } = params;
  const price = Math.max(10, Math.round(rotation.ransomOffer?.ransomCoins || 50));

  const { data: ownerRow } = await supabase.from('users').select('coins').eq('id', ownerId).maybeSingle();
  const ownerCoins = Number(ownerRow?.coins || 0);
  if (ownerCoins < price) {
    throw new Error(`Moedas insuficientes para o resgate (necessário ${price}m, seu saldo é ${ownerCoins}m).`);
  }

  await supabase.from('users').update({ coins: ownerCoins - price }).eq('id', ownerId);
  const { data: hostRow } = await supabase.from('users').select('coins').eq('id', rotation.currentHostId).maybeSingle();
  if (hostRow) {
    await supabase.from('users').update({ coins: Number(hostRow.coins || 0) + price }).eq('id', rotation.currentHostId);
  }

  const nowIso = new Date(getRealUtcMs()).toISOString();
  const nextStats = { ...(pet.stats || {}) };
  delete nextStats.strayState;
  const recoveredPet = withHistory(
    {
      ...pet,
      student_id: ownerId,
      state: 'ranch',
      equipped: false,
      hunger: Math.max(60, pet.hunger || 60),
      thirst: Math.max(60, pet.thirst || 60),
      interaction: Math.max(60, pet.interaction || 60),
      hunger_updated_at: nowIso,
      thirst_updated_at: nowIso,
      interaction_updated_at: nowIso,
      stats: nextStats,
    },
    'achievement',
    `Resgatado(a) de volta ao Rancho mediante pagamento de ${price} moedas a ${rotation.currentHostName}!`
  );

  await supabase.from('pets').update({
    student_id: ownerId,
    state: 'ranch',
    equipped: false,
    hunger: recoveredPet.hunger,
    thirst: recoveredPet.thirst,
    interaction: recoveredPet.interaction,
    hunger_updated_at: nowIso,
    thirst_updated_at: nowIso,
    interaction_updated_at: nowIso,
    stats: nextStats,
    history: recoveredPet.history,
  }).eq('id', pet.id);

  await saveRotation({ ...rotation, resolved: true });
  recordRanchHistoryEvent(ownerId, rotation.tenantId || null, {
    category: 'pet',
    severity: 'achievement',
    petId: pet.id,
    petName: pet.name || pet.species_name,
    text: `💰 Pagou resgate de ${price} moedas a ${rotation.currentHostName} e recuperou ${pet.name || pet.species_name}!`,
  }).catch(() => {});
  return { recoveredPet, paidCoins: price };
}
