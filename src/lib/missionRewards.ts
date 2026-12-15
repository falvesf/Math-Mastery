import { supabase } from './supabase';
import { sessionCache, CACHE_KEYS } from './sessionCache';
import type { UserData } from '../contexts/AuthContext';

export interface MissionRewardResult {
  firstTime: boolean;
  xpAwarded: number;
  coinsAwarded: number;
  itemsAwarded: string[];
  questTitle?: string;
}

/**
 * Concede XP, moedas e baú configurados na missão SOMENTE na 1ª conclusão com sucesso.
 * Revisitas subsequentes não premiam novamente.
 */
export async function claimFirstTimeMissionRewards(params: {
  questId: string;
  userData: UserData;
  gameMode: string;
  updateUserDataLocally?: (patch: Partial<UserData>) => void;
}): Promise<MissionRewardResult> {
  const { questId, userData, gameMode, updateUserDataLocally } = params;
  if (!questId || !userData?.uid) {
    return { firstTime: false, xpAwarded: 0, coinsAwarded: 0, itemsAwarded: [] };
  }

  try {
    // Verifica se o aluno já concluiu esta missão alguma vez
    const { data: prevAttempts } = await supabase
      .from('quest_attempts')
      .select('id')
      .eq('quest_id', questId)
      .eq('student_id', userData.uid)
      .eq('status', 'completed')
      .limit(1);

    if (prevAttempts && prevAttempts.length > 0) {
      return { firstTime: false, xpAwarded: 0, coinsAwarded: 0, itemsAwarded: [] };
    }

    const { data: quest } = await supabase
      .from('quests')
      .select('*')
      .eq('id', questId)
      .maybeSingle();

    if (!quest) {
      return { firstTime: false, xpAwarded: 0, coinsAwarded: 0, itemsAwarded: [] };
    }

    const xpAwarded = Number(quest.xp_reward || 100);
    const chestConfig = quest.chest_config || {};
    const coinDropCfg = quest.combat_coin_config || {};

    let coinsAwarded = Number(chestConfig.coins || 0);
    if (coinsAwarded === 0 && coinDropCfg?.maxCoins) {
      coinsAwarded = Number(coinDropCfg.maxCoins || 0);
    }

    // Sorteia itens do baú configurado na missão
    const itemsAwarded: string[] = [];
    const chestItems: any[] = Array.isArray(chestConfig.items) ? chestConfig.items : [];
    for (const entry of chestItems) {
      const chance = typeof entry.chance === 'number' ? entry.chance : 100;
      if (Math.random() * 100 <= chance && entry.itemId) {
        const qty = Math.max(1, Number(entry.quantity || 1));
        const { data: storeItem } = await supabase
          .from('store_items')
          .select('*')
          .eq('id', entry.itemId)
          .maybeSingle();

        await supabase.from('user_items').insert({
          student_id: userData.uid,
          item_id: entry.itemId,
          equipped: false,
          data: {
            itemId: entry.itemId,
            itemTitle: storeItem?.title || entry.itemTitle || 'Item da Missão',
            itemImageUrl: storeItem?.image_url || '',
            itemType: storeItem?.type || 'other',
            rarity: storeItem?.rarity || 'common',
            avatarPart: storeItem?.avatar_part || '',
            minRank: storeItem?.min_rank ?? 0,
            quantity: qty,
          },
        });
        itemsAwarded.push(storeItem?.title || entry.itemTitle || 'Item');
      }
    }

    // Atualiza XP e moedas do usuário no banco
    const { data: freshUser } = await supabase
      .from('users')
      .select('xp, coins')
      .eq('id', userData.uid)
      .single();

    const nextXp = Number(freshUser?.xp ?? userData.xp ?? 0) + xpAwarded;
    const nextCoins = Number(freshUser?.coins ?? userData.coins ?? 0) + coinsAwarded;

    await supabase
      .from('users')
      .update({ xp: nextXp, coins: nextCoins })
      .eq('id', userData.uid);

    updateUserDataLocally?.({ xp: nextXp, coins: nextCoins });

    // Registra conclusão em quest_attempts
    await supabase.from('quest_attempts').insert({
      quest_id: questId,
      student_id: userData.uid,
      status: 'completed',
      chest_claimed: true,
      data: {
        earned_xp: xpAwarded,
        coinsAwarded,
        itemsAwarded,
        questTitle: quest.title || questId,
        gameMode,
      },
    });

    try {
      sessionCache.invalidate(CACHE_KEYS.questAttempts(userData.uid));
      sessionCache.invalidate(CACHE_KEYS.xpHistory(userData.uid));
    } catch {}

    return {
      firstTime: true,
      xpAwarded,
      coinsAwarded,
      itemsAwarded,
      questTitle: quest.title,
    };
  } catch (err) {
    console.error('Erro ao conceder recompensa da missão:', err);
    return { firstTime: false, xpAwarded: 0, coinsAwarded: 0, itemsAwarded: [] };
  }
}
