import { supabase } from './supabase';
import { fetchStudentAchievementHistory, type AchievementItem } from './achievementHistory';
import { getMinRankIndex, getRankForXp, initRanks, RANKS, resolveMinRankName } from './ranks';
import type { ClassGradebook, GradebookWeights, StudentGradeRecord } from './gradebook';
import { depositYearRolloverCoins } from './bank';
import { sessionCache } from './sessionCache';

export interface MemoryChestItem {
  chestItemId: string;
  itemId: string;
  itemTitle: string;
  itemImageUrl?: string;
  rarity?: string;
  itemType?: string;
  avatarPart?: string;
  minRank?: string | number;
  quantity?: number;
  adds?: any[];
  rawData: Record<string, any>;
  redeemed: boolean;
  redeemedAt?: string;
}

export interface MemoryScrollData {
  title: string;
  year: number;
  className: string;
  finalXp: number;
  finalRank: string;
  achievements: AchievementItem[];
  grades?: StudentGradeRecord | null;
  gradeWeights?: GradebookWeights;
}

export interface YearMemoryChest {
  year: number;
  chestName: string;
  archivedAt: string;
  className: string;
  finalXp: number;
  finalRank: string;
  items: MemoryChestItem[];
  scroll: MemoryScrollData;
}

export interface ClassPromotionMapping {
  sourceClassId: string;
  sourceClassName: string;
  targetClassId: string | null;
  targetClassName: string | null; // null = Sem Turma (formado / saiu)
}

export interface YearRolloverRecord {
  activeAcademicYear: number;
  lastRolledOverFrom?: number;
  rolledOverAt?: string;
  rolledOverBy?: string;
  studentsProcessed?: number;
  questsDeactivated?: number;
  chatMessagesArchived?: number;
}

// Extrai a ordem escolar da série (Ensino Fundamental: 1..9 | Ensino Médio: 10..12)
// Ex: "9º ANO B" -> 9, "1º SÉRIE A" / "1º EM" -> 10, "2º SÉRIE" -> 11, "3º SÉRIE" -> 12
function extractGradeOrder(className: string): number | null {
  const lower = (className || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const match = lower.match(/(\d+)/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  if (
    lower.includes('serie') ||
    lower.includes('em') ||
    lower.includes('medio')
  ) {
    return 9 + num; // 1º Série / EM -> 10, 2º -> 11, 3º -> 12
  }
  return num;
}

export function buildDefaultClassPromotions(
  classes: { id: string; name: string }[],
  orphanClassNames: string[] = []
): ClassPromotionMapping[] {
  const sorted = [...classes].sort((a, b) => {
    const ga = extractGradeOrder(a.name) ?? 999;
    const gb = extractGradeOrder(b.name) ?? 999;
    if (ga !== gb) return ga - gb;
    return a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });

  const grades = sorted
    .map(c => ({ ...c, grade: extractGradeOrder(c.name) }))
    .filter(c => c.grade !== null);

  const findTargetForName = (name: string) => {
    const currentGrade = extractGradeOrder(name);
    if (currentGrade === null) return null;
    const nextGradeCandidates = grades
      .filter(g => (g.grade as number) > currentGrade)
      .sort((a, b) => (a.grade as number) - (b.grade as number));
    if (nextGradeCandidates.length === 0) return null;
    const nextGrade = nextGradeCandidates[0].grade;
    const sameTrack = nextGradeCandidates.filter(g => g.grade === nextGrade);
    const letterMatch = name.match(/\b([A-Za-z])$/);
    const preferred = letterMatch
      ? sameTrack.find(t => t.name.toUpperCase().endsWith(` ${letterMatch[1].toUpperCase()}`))
      : null;
    return preferred || sameTrack[0];
  };

  const mainMappings: ClassPromotionMapping[] = sorted.map(cls => {
    const currentGrade = extractGradeOrder(cls.name);
    if (currentGrade === null) {
      return {
        sourceClassId: cls.id,
        sourceClassName: cls.name,
        targetClassId: cls.id,
        targetClassName: cls.name,
      };
    }
    const target = findTargetForName(cls.name);
    return {
      sourceClassId: cls.id,
      sourceClassName: cls.name,
      targetClassId: target ? target.id : null,
      targetClassName: target ? target.name : null,
    };
  });

  const existingNames = new Set(sorted.map(c => c.name.trim().toLowerCase()));
  const orphanMappings: ClassPromotionMapping[] = orphanClassNames
    .filter(n => n && !existingNames.has(n.trim().toLowerCase()))
    .map(name => {
      const target = findTargetForName(name);
      return {
        sourceClassId: `orphan:${name}`,
        sourceClassName: name,
        targetClassId: target ? target.id : null,
        targetClassName: target ? target.name : null,
      };
    });

  return [...mainMappings, ...orphanMappings];
}

export async function loadRolloverRecord(tenantId: string): Promise<YearRolloverRecord | null> {
  if (!tenantId) return null;
  try {
    const docId = `rollover_${tenantId}`;
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'year_rollovers')
      .eq('doc_id', docId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    return (data?.data as YearRolloverRecord) || null;
  } catch {
    return null;
  }
}

export async function needsTenantYearRollover(tenantId: string): Promise<{
  needed: boolean;
  closingYear: number;
  targetYear: number;
}> {
  const currentYear = new Date().getFullYear();
  if (!tenantId) return { needed: false, closingYear: currentYear, targetYear: currentYear };
  try {
    const rec = await loadRolloverRecord(tenantId);
    if (rec?.activeAcademicYear) {
      if (rec.activeAcademicYear >= currentYear) {
        return { needed: false, closingYear: rec.activeAcademicYear, targetYear: currentYear };
      }
      return { needed: true, closingYear: rec.activeAcademicYear, targetYear: currentYear };
    }
    // Sem registro de virada ainda: só solicita se houver alunos criados antes do ano atual
    const startOfYearIso = `${currentYear}-01-01T00:00:00.000Z`;
    const { data: oldStudents } = await supabase
      .from('users')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('role', 'student')
      .lt('created_at', startOfYearIso)
      .limit(1);
    if (oldStudents && oldStudents.length > 0) {
      return { needed: true, closingYear: currentYear - 1, targetYear: currentYear };
    }
    return { needed: false, closingYear: currentYear, targetYear: currentYear };
  } catch {
    return { needed: false, closingYear: currentYear, targetYear: currentYear };
  }
}

export async function loadStudentMemoryChests(
  studentId: string,
  tenantId: string
): Promise<YearMemoryChest[]> {
  if (!studentId || !tenantId) return [];
  try {
    const docId = `chest_${tenantId}_${studentId}`;
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'year_memory_chests')
      .eq('doc_id', docId)
      .maybeSingle();

    const chests = (data?.data as any)?.chests;
    if (!Array.isArray(chests)) return [];
    const sorted: YearMemoryChest[] = [...chests].sort((a, b) => b.year - a.year);

    // Enriquece minRank (e metadados ausentes) a partir do catálogo store_items
    // para garantir que baús de viradas anteriores também respeitem a patente mínima.
    const itemIdsToEnrich = Array.from(new Set(
      sorted.flatMap(c => (c.items || []).filter(i => i.itemId && (!i.minRank || i.minRank === 0)).map(i => i.itemId))
    ));
    if (itemIdsToEnrich.length > 0) {
      const { data: storeRows } = await supabase
        .from('store_items')
        .select('id, data')
        .in('id', itemIdsToEnrich);
      if (storeRows && storeRows.length > 0) {
        const sMap = new Map<string, any>();
        storeRows.forEach((r: any) => sMap.set(r.id, r.data || {}));
        sorted.forEach(c => {
          (c.items || []).forEach(it => {
            const sm = sMap.get(it.itemId);
            if (!sm) return;
            const resolvedRank = it.rawData?.minRank ?? it.rawData?.minRankRequired ?? sm.minRankRequired ?? sm.minRank ?? 0;
            if (resolvedRank) {
              it.minRank = resolvedRank;
              if (it.rawData && !it.rawData.minRank) {
                it.rawData = { ...it.rawData, minRank: resolvedRank };
              }
            }
          });
        });
      }
    }
    return sorted;
  } catch (err) {
    console.error('Erro ao carregar baús de lembranças:', err);
    return [];
  }
}

async function saveStudentMemoryChests(
  studentId: string,
  tenantId: string,
  chests: YearMemoryChest[]
): Promise<void> {
  const docId = `chest_${tenantId}_${studentId}`;
  const { data: existing } = await supabase
    .from('system_collections')
    .select('id')
    .eq('collection_name', 'year_memory_chests')
    .eq('doc_id', docId)
    .maybeSingle();

  if (existing?.id) {
    await supabase
      .from('system_collections')
      .update({ data: { chests }, tenant_id: tenantId })
      .eq('id', existing.id);
  } else {
    await supabase.from('system_collections').insert({
      collection_name: 'year_memory_chests',
      doc_id: docId,
      tenant_id: tenantId,
      data: { chests },
    });
  }
}

export async function redeemItemFromMemoryChest(params: {
  studentId: string;
  tenantId: string;
  year: number;
  chestItemId: string;
  studentXp: number;
  studentClassId?: string;
}): Promise<{ ok: boolean; message: string }> {
  const { studentId, tenantId, year, chestItemId, studentXp, studentClassId } = params;
  await initRanks(tenantId);

  const chests = await loadStudentMemoryChests(studentId, tenantId);
  const chestIdx = chests.findIndex(c => c.year === year);
  if (chestIdx < 0) return { ok: false, message: 'Baú não encontrado.' };

  const itemIdx = chests[chestIdx].items.findIndex(i => i.chestItemId === chestItemId);
  if (itemIdx < 0) return { ok: false, message: 'Item não encontrado neste baú.' };

  const targetItem = chests[chestIdx].items[itemIdx];
  if (targetItem.redeemed) {
    return { ok: false, message: 'Este item já foi resgatado para o seu inventário.' };
  }

  // Verifica patente mínima exigida no novo ano (inclui fallback do catálogo store_items)
  let effectiveMinRank = targetItem.minRank ?? targetItem.rawData?.minRank ?? targetItem.rawData?.minRankRequired ?? 0;
  if ((!effectiveMinRank || effectiveMinRank === 0) && targetItem.itemId) {
    const { data: storeRow } = await supabase
      .from('store_items')
      .select('data')
      .eq('id', targetItem.itemId)
      .maybeSingle();
    const sd = (storeRow?.data as any) || {};
    effectiveMinRank = sd.minRankRequired ?? sd.minRank ?? 0;
  }

  const minRankIdx = getMinRankIndex(effectiveMinRank);
  const currentRank = getRankForXp(studentXp, studentClassId);
  const currentRankIdx = RANKS.findIndex(r => r.name === currentRank.name);
  const effectiveCurrentIdx = currentRankIdx < 0 ? 0 : currentRankIdx;

  if (minRankIdx > 0 && effectiveCurrentIdx < minRankIdx) {
    const reqName = resolveMinRankName(effectiveMinRank) || 'superior';
    return {
      ok: false,
      message: `Este item exige a patente "${reqName}" no novo ano para ser resgatado. Itens que não exigem patente podem ser resgatados agora.`,
    };
  }

  // Restaura o item para user_items (desequipado) preservando minRank
  const { error: insErr } = await supabase.from('user_items').insert({
    student_id: studentId,
    item_id: targetItem.itemId,
    equipped: false,
    data: {
      ...(targetItem.rawData || {}),
      ...(effectiveMinRank ? { minRank: effectiveMinRank } : {}),
      equipped: false,
      redeemedFromYearChest: year,
    },
  });

  if (insErr) {
    console.error('Erro ao resgatar item do baú:', insErr);
    return { ok: false, message: 'Não foi possível resgatar o item agora.' };
  }

  chests[chestIdx].items[itemIdx] = {
    ...targetItem,
    redeemed: true,
    redeemedAt: new Date().toISOString(),
  };

  await saveStudentMemoryChests(studentId, tenantId, chests);
  return { ok: true, message: `"${targetItem.itemTitle}" resgatado para o seu inventário!` };
}

export async function executeTenantYearRollover(params: {
  tenantId: string;
  closingYear: number;
  newYear: number;
  adminId?: string;
  promotions: ClassPromotionMapping[];
  onProgress?: (stepLabel: string, percent: number) => void;
}): Promise<{
  ok: boolean;
  studentsProcessed: number;
  questsDeactivated: number;
  chatMessagesArchived: number;
  error?: string;
}> {
  const { tenantId, closingYear, newYear, adminId, promotions, onProgress } = params;
  if (!tenantId) {
    return { ok: false, studentsProcessed: 0, questsDeactivated: 0, chatMessagesArchived: 0, error: 'Tenant inválido.' };
  }

  try {
    onProgress?.('Carregando patentes e alunos da escola...', 5);
    await initRanks(tenantId);
    const baseRank = getRankForXp(0);

    const { data: usersData, error: usersErr } = await supabase
      .from('users')
      .select('*')
      .eq('tenant_id', tenantId);

    if (usersErr) throw usersErr;

    const allTenantUsers = usersData || [];
    const students = allTenantUsers.filter(u => u.role === 'student');
    const promoByName = new Map<string, string | null>();
    const promoById = new Map<string, string | null>();
    promotions.forEach(p => {
      promoByName.set(p.sourceClassName, p.targetClassName);
      promoById.set(p.sourceClassId, p.targetClassName);
    });

    // Busca catálogo da loja para enriquecer títulos/imagens/minRank de itens
    const { data: storeSnap } = await supabase
      .from('store_items')
      .select('id, data');
    const storeMap = new Map<string, any>();
    (storeSnap || []).forEach((s: any) => storeMap.set(s.id, s.data || {}));

    // Carrega Planilhas de Notas atuais do tenant para arquivar e incluir no Pergaminho de cada aluno
    onProgress?.('Lendo Planilhas de Notas do ano...', 8);
    const { data: gbRows } = await supabase
      .from('system_collections')
      .select('*')
      .eq('collection_name', 'gradebook')
      .eq('tenant_id', tenantId);

    const archivedGradebooks: ClassGradebook[] = [];
    const gradesByStudentId = new Map<string, { record: StudentGradeRecord; weights: GradebookWeights }>();
    const gradesByName = new Map<string, { record: StudentGradeRecord; weights: GradebookWeights }>();
    const normName = (n: string) => (n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

    (gbRows || []).forEach((row: any) => {
      const gb = row.data as ClassGradebook;
      if (!gb) return;
      archivedGradebooks.push(gb);
      const weights = gb.weights || { pesoProva: 100, pesoTrabalho: 100, pesoExtra: 100 };
      Object.values(gb.grades || {}).forEach(rec => {
        if (!rec) return;
        if (rec.studentId) gradesByStudentId.set(rec.studentId, { record: rec, weights });
        if (rec.studentName) gradesByName.set(normName(rec.studentName), { record: rec, weights });
      });
    });

    if (archivedGradebooks.length > 0) {
      const gbArchDocId = `gb_archive_${tenantId}_${closingYear}`;
      const { data: existingGbArch } = await supabase
        .from('system_collections')
        .select('id')
        .eq('collection_name', 'gradebook_archives')
        .eq('doc_id', gbArchDocId)
        .maybeSingle();

      const gbArchPayload = {
        year: closingYear,
        archivedAt: new Date().toISOString(),
        gradebooks: archivedGradebooks,
      };
      if (existingGbArch?.id) {
        await supabase.from('system_collections').update({ data: gbArchPayload, tenant_id: tenantId }).eq('id', existingGbArch.id);
      } else {
        await supabase.from('system_collections').insert({
          collection_name: 'gradebook_archives',
          doc_id: gbArchDocId,
          tenant_id: tenantId,
          data: gbArchPayload,
        });
      }
    }

    // Processa aluno por aluno: Baú de Lembranças + Pergaminho + Reset + Promoção de Turma
    for (let i = 0; i < students.length; i++) {
      const st = students[i];
      const pct = 10 + Math.round(((i + 1) / Math.max(1, students.length)) * 55);
      onProgress?.(`Arquivando baú e virando turma (${i + 1}/${students.length}): ${st.name || 'Aluno'}`, pct);

      const { data: userItems } = await supabase
        .from('user_items')
        .select('*')
        .eq('student_id', st.id);

      const achievements = await fetchStudentAchievementHistory(st.id, tenantId);
      const currentXp = Number(st.xp || 0);
      const currentRank = getRankForXp(currentXp, st.class_id).name;

      const chestItems: MemoryChestItem[] = (userItems || []).map((row: any, idx: number) => {
        const d = row.data || {};
        const storeMeta = storeMap.get(row.item_id) || {};
        return {
          chestItemId: `${closingYear}_${row.id || idx}`,
          itemId: row.item_id || d.itemId || '',
          itemTitle: d.itemTitle || d.title || d.name || storeMeta.title || 'Item',
          itemImageUrl: d.itemImageUrl || d.imageUrl || d.image_url || storeMeta.imageUrl || storeMeta.image_url || '',
          rarity: d.rarity || storeMeta.rarity || 'common',
          itemType: d.itemType || d.type || storeMeta.type || 'other',
          avatarPart: d.avatarPart || storeMeta.avatarPart || storeMeta.avatar_part || '',
          minRank: d.minRank ?? d.minRankRequired ?? storeMeta.minRankRequired ?? storeMeta.minRank ?? storeMeta.min_rank ?? 0,
          quantity: d.quantity ?? 1,
          adds: d.adds || [],
          rawData: {
            ...d,
            ...((d.minRank ?? d.minRankRequired ?? storeMeta.minRankRequired ?? storeMeta.minRank ?? storeMeta.min_rank) ? {
              minRank: d.minRank ?? d.minRankRequired ?? storeMeta.minRankRequired ?? storeMeta.minRank ?? storeMeta.min_rank,
            } : {}),
          },
          redeemed: false,
        };
      });

      const studentGradeInfo = gradesByStudentId.get(st.id) || gradesByName.get(normName(st.name || ''));

      const hadClassInClosingYear = !!st.class_id && String(st.class_id).trim() !== '' && st.class_id !== 'Sem Turma';
      if (hadClassInClosingYear) {
        const existingChests = await loadStudentMemoryChests(st.id, tenantId);
        const newChest: YearMemoryChest = {
          year: closingYear,
          chestName: `Baú ${closingYear}`,
          archivedAt: new Date().toISOString(),
          className: st.class_id || 'Sem Turma',
          finalXp: currentXp,
          finalRank: currentRank,
          items: chestItems,
          scroll: {
            title: `Pergaminho de Conquistas ${closingYear}`,
            year: closingYear,
            className: st.class_id || 'Sem Turma',
            finalXp: currentXp,
            finalRank: currentRank,
            achievements,
            grades: studentGradeInfo?.record || null,
            gradeWeights: studentGradeInfo?.weights,
          },
        };

        const filteredChests = existingChests.filter(c => c.year !== closingYear);
        await saveStudentMemoryChests(st.id, tenantId, [newChest, ...filteredChests]);
      }

      // Remove os itens do inventário ativo (ficam guardados no Baú [Ano])
      if (userItems && userItems.length > 0) {
        await supabase.from('user_items').delete().eq('student_id', st.id);
      }

      // Deposita as moedas atuais do aluno no Banco (sem cobrar manutenção até ele acessar/movimentar na patente Ouro)
      const currentCoins = Number(st.coins || 0);
      if (currentCoins > 0) {
        await depositYearRolloverCoins(st.id, tenantId, currentCoins, closingYear);
      }

      // Determina próxima turma (ou 'Ex-alunos' se última série / formado)
      let nextClass: string | null = st.class_id || null;
      let graduated = false;
      const resolveMappedTarget = (): { found: boolean; target: string | null } => {
        if (!st.class_id) return { found: false, target: null };
        if (promoByName.has(st.class_id)) return { found: true, target: promoByName.get(st.class_id) ?? null };
        if (promoById.has(st.class_id)) return { found: true, target: promoById.get(st.class_id) ?? null };
        // Fallback por série numérica (caso a turma tenha sido renomeada, ex: "7º ano" -> "7º ano A")
        if (st.class_id !== 'Ex-alunos' && st.class_id !== 'Sem Turma') {
          const g = extractGradeOrder(st.class_id);
          if (g !== null) {
            const match = promotions.find(p => extractGradeOrder(p.sourceClassName) === g);
            if (match) return { found: true, target: match.targetClassName ?? null };
          }
        }
        return { found: false, target: null };
      };
      const resolved = resolveMappedTarget();
      if (resolved.found) {
        if (resolved.target === null) {
          nextClass = 'Ex-alunos';
          graduated = true;
        } else {
          nextClass = resolved.target;
        }
      }

      const prevPrefs = st.inventory_preferences || {};
      await supabase
        .from('users')
        .update({
          class_id: nextClass,
          xp: 0,
          coins: 0,
          rank: baseRank.name,
          hp: 3,
          distributed_stats: {},
          inventory_preferences: {
            ...prevPrefs,
            lastSeenRank: baseRank.name,
            highestRankIndex: 0,
            bankUnlockHighlightSeen: false,
            ...(graduated ? { isAlumni: true, graduatedYear: closingYear } : {}),
          },
        })
        .eq('id', st.id);
    }

    // Desativa todas as missões ativas do tenant
    onProgress?.('Desativando missões do ano anterior...', 72);
    const { data: activeQuests } = await supabase
      .from('quests')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('active', true);

    const questsDeactivated = activeQuests?.length || 0;
    if (questsDeactivated > 0) {
      await supabase
        .from('quests')
        .update({ active: false })
        .eq('tenant_id', tenantId)
        .eq('active', true);
    }

    // Arquiva o chat do ano anterior e limpa o chat ativo
    onProgress?.('Arquivando mensagens do chat...', 84);
    const { data: chatMsgs } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('tenant_id', tenantId);

    const chatMessagesArchived = chatMsgs?.length || 0;
    if (chatMessagesArchived > 0) {
      const chatDocId = `chat_${tenantId}_${closingYear}`;
      const { data: existingChat } = await supabase
        .from('system_collections')
        .select('id')
        .eq('collection_name', 'chat_archives')
        .eq('doc_id', chatDocId)
        .maybeSingle();

      const archivePayload = {
        year: closingYear,
        archivedAt: new Date().toISOString(),
        messageCount: chatMessagesArchived,
        messages: chatMsgs,
      };

      if (existingChat?.id) {
        await supabase.from('system_collections').update({ data: archivePayload, tenant_id: tenantId }).eq('id', existingChat.id);
      } else {
        await supabase.from('system_collections').insert({
          collection_name: 'chat_archives',
          doc_id: chatDocId,
          tenant_id: tenantId,
          data: archivePayload,
        });
      }

      await supabase.from('chat_messages').delete().eq('tenant_id', tenantId);
    }

    // Limpa metadados de conversas ativas dos usuários deste tenant
    const tenantUserIds = allTenantUsers.map(u => u.id).filter(Boolean);
    if (tenantUserIds.length > 0) {
      await supabase.from('chat_conversations').delete().in('user_id', tenantUserIds);
    }

    // Zera Bestiário, tentativas de missões, logs de XP e Rankings de Dano / Modo Arcade do tenant
    onProgress?.('Zerando Bestiário, Ranking de Dano e Modo Arcade...', 90);
    const tenantStudentIds = students.map(s => s.id).filter(Boolean);
    if (tenantStudentIds.length > 0) {
      await supabase.from('monster_encounters').delete().in('student_id', tenantStudentIds);
      await supabase.from('quest_attempts').delete().in('student_id', tenantStudentIds);
      await supabase.from('xp_logs').delete().in('student_id', tenantStudentIds);
    }
    await supabase
      .from('system_collections')
      .delete()
      .eq('collection_name', 'quest_damage_rankings')
      .eq('tenant_id', tenantId);
    await supabase
      .from('system_collections')
      .delete()
      .eq('collection_name', 'arcade_score_rankings')
      .eq('tenant_id', tenantId);
    // Limpa as planilhas ativas para o novo ano começar no 1º Bimestre (as anteriores foram arquivadas)
    await supabase
      .from('system_collections')
      .delete()
      .eq('collection_name', 'gradebook')
      .eq('tenant_id', tenantId);

    // Registra a virada de ano concluída
    onProgress?.('Finalizando registro da virada de ano...', 95);
    const rolloverDocId = `rollover_${tenantId}`;
    const rolloverData: YearRolloverRecord = {
      activeAcademicYear: newYear,
      lastRolledOverFrom: closingYear,
      rolledOverAt: new Date().toISOString(),
      rolledOverBy: adminId,
      studentsProcessed: students.length,
      questsDeactivated,
      chatMessagesArchived,
    };

    const { data: existingRollover } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', 'year_rollovers')
      .eq('doc_id', rolloverDocId)
      .maybeSingle();

    if (existingRollover?.id) {
      await supabase.from('system_collections').update({ data: rolloverData, tenant_id: tenantId }).eq('id', existingRollover.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'year_rollovers',
        doc_id: rolloverDocId,
        tenant_id: tenantId,
        data: rolloverData,
      });
    }

    try {
      sessionCache.invalidateByPrefix('');
    } catch {}

    onProgress?.('Virada de ano concluída!', 100);
    return {
      ok: true,
      studentsProcessed: students.length,
      questsDeactivated,
      chatMessagesArchived,
    };
  } catch (err: any) {
    console.error('Erro na virada de ano:', err);
    return {
      ok: false,
      studentsProcessed: 0,
      questsDeactivated: 0,
      chatMessagesArchived: 0,
      error: err?.message || 'Erro inesperado na virada de ano.',
    };
  }
}
