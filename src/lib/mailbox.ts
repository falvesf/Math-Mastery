import { supabase } from './supabase';
import { activateClaimedBankCard, type BankCardInfo } from './bank';

export interface MailboxAttachmentItem {
  itemId: string;
  title: string;
  imageUrl?: string;
  quantity: number;
}

export interface MailboxAttachmentBankCard {
  tierId: string;
  cardTitle: string;
  accountName: string;
  expiryLabel: string;
  cardNumberMasked: string;
}

export interface MailboxAttachments {
  coins?: number;
  xp?: number;
  items?: MailboxAttachmentItem[];
  bankCard?: MailboxAttachmentBankCard;
}

export interface MailboxMessage {
  id: string;
  tenantId: string;
  senderType: 'admin' | 'teacher' | 'bank';
  senderName: string;
  senderId?: string;
  targetType: 'all' | 'class' | 'user';
  targetValue?: string; // className ou userId
  title: string;
  body: string;
  attachments?: MailboxAttachments;
  createdAt: string;
  expiresAt?: string;
  readBy: string[];
  claimedBy: string[];
  deletedBy?: string[];
}

export function hasUnclaimedMailboxAttachments(m: MailboxMessage, userId: string): boolean {
  const hasAtt = !!(
    (m.attachments?.coins || 0) > 0 ||
    (m.attachments?.xp || 0) > 0 ||
    (m.attachments?.items?.length || 0) > 0 ||
    !!m.attachments?.bankCard
  );
  return hasAtt && !(m.claimedBy || []).includes(userId);
}

const COLLECTION = 'mailbox_messages';

export async function fetchStudentMailboxMessages(
  userId: string,
  tenantId: string,
  classId?: string | null
): Promise<MailboxMessage[]> {
  if (!userId || !tenantId) return [];
  try {
    const { data, error } = await supabase
      .from('system_collections')
      .select('id, doc_id, data')
      .eq('collection_name', COLLECTION)
      .eq('tenant_id', tenantId);

    if (error || !data) return [];

    const now = Date.now();
    const msgs: MailboxMessage[] = [];
    for (const row of data as any[]) {
      const m = row.data as MailboxMessage | undefined;
      if (!m || !m.id) continue;
      if (m.expiresAt && new Date(m.expiresAt).getTime() < now) continue;

      const matches =
        m.targetType === 'all' ||
        (m.targetType === 'class' && classId && m.targetValue === classId) ||
        (m.targetType === 'user' && m.targetValue === userId);

      if (matches && !(Array.isArray(m.deletedBy) && m.deletedBy.includes(userId))) {
        msgs.push({
          ...m,
          readBy: Array.isArray(m.readBy) ? m.readBy : [],
          claimedBy: Array.isArray(m.claimedBy) ? m.claimedBy : [],
          deletedBy: Array.isArray(m.deletedBy) ? m.deletedBy : [],
        });
      }
    }

    msgs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return msgs;
  } catch (e) {
    console.error('Erro ao carregar caixa de mensagens:', e);
    return [];
  }
}

export async function sendMailboxMessage(input: {
  tenantId: string;
  senderType: 'admin' | 'teacher' | 'bank';
  senderName: string;
  senderId?: string;
  targetType: 'all' | 'class' | 'user';
  targetValue?: string;
  title: string;
  body: string;
  attachments?: MailboxAttachments;
  dedupeKey?: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const id = input.dedupeKey || `mail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const docId = `mail_${input.tenantId}_${id}`;

    if (input.dedupeKey) {
      const { data: existing } = await supabase
        .from('system_collections')
        .select('id')
        .eq('collection_name', COLLECTION)
        .eq('doc_id', docId)
        .maybeSingle();
      if (existing?.id) return { ok: true, id };
    }

    const msg: MailboxMessage = {
      id,
      tenantId: input.tenantId,
      senderType: input.senderType,
      senderName: input.senderName,
      senderId: input.senderId,
      targetType: input.targetType,
      targetValue: input.targetValue,
      title: input.title,
      body: input.body,
      attachments: input.attachments,
      createdAt: new Date().toISOString(),
      readBy: [],
      claimedBy: [],
    };

    const { error } = await supabase.from('system_collections').insert({
      collection_name: COLLECTION,
      doc_id: docId,
      tenant_id: input.tenantId,
      data: msg,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, id };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao enviar mensagem' };
  }
}

export async function deleteMailboxMessagesForUser(
  tenantId: string,
  messageIds: string[],
  userId: string
): Promise<{ deletedIds: string[]; blockedIds: string[] }> {
  const deletedIds: string[] = [];
  const blockedIds: string[] = [];
  for (const messageId of messageIds) {
    const docId = `mail_${tenantId}_${messageId}`;
    try {
      const { data: row } = await supabase
        .from('system_collections')
        .select('id, data')
        .eq('collection_name', COLLECTION)
        .eq('doc_id', docId)
        .maybeSingle();
      if (!row?.data) continue;
      const msg = row.data as MailboxMessage;
      if (hasUnclaimedMailboxAttachments(msg, userId)) {
        blockedIds.push(messageId);
        continue;
      }
      if (msg.targetType === 'user' && msg.targetValue === userId) {
        const { error: delErr } = await supabase
          .from('system_collections')
          .delete()
          .eq('id', row.id);
        if (!delErr) {
          deletedIds.push(messageId);
          continue;
        }
      }
      const deletedBy = Array.isArray(msg.deletedBy) ? [...msg.deletedBy] : [];
      if (!deletedBy.includes(userId)) deletedBy.push(userId);
      const { error: updErr } = await supabase
        .from('system_collections')
        .update({ data: { ...msg, deletedBy } })
        .eq('id', row.id);
      if (!updErr) deletedIds.push(messageId);
    } catch { /* noop */ }
  }
  return { deletedIds, blockedIds };
}

export async function markMailboxMessageRead(
  tenantId: string,
  messageId: string,
  userId: string
): Promise<void> {
  const docId = `mail_${tenantId}_${messageId}`;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    if (!data?.data) return;
    const msg = data.data as MailboxMessage;
    const readBy = Array.isArray(msg.readBy) ? [...msg.readBy] : [];
    if (!readBy.includes(userId)) {
      readBy.push(userId);
      await supabase
        .from('system_collections')
        .update({ data: { ...msg, readBy } })
        .eq('id', data.id);
    }
  } catch { /* noop */ }
}

export async function claimMailboxAttachments(
  tenantId: string,
  messageId: string,
  userId: string
): Promise<{ ok: boolean; message: string; addedCoins?: number; addedXp?: number; addedItemsCount?: number; activatedBankCard?: boolean; claimedBankCard?: BankCardInfo }> {
  const docId = `mail_${tenantId}_${messageId}`;
  try {
    const { data: row } = await supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    if (!row?.data) return { ok: false, message: 'Mensagem não encontrada.' };

    const msg = row.data as MailboxMessage;
    const claimedBy = Array.isArray(msg.claimedBy) ? [...msg.claimedBy] : [];
    if (claimedBy.includes(userId)) {
      return { ok: false, message: 'Os anexos desta mensagem já foram resgatados.' };
    }

    const att = msg.attachments;
    const coins = Math.max(0, Math.floor(Number(att?.coins || 0)));
    const xp = Math.max(0, Math.floor(Number(att?.xp || 0)));
    const items = Array.isArray(att?.items) ? att!.items! : [];
    const hasBankCard = !!att?.bankCard;

    if (coins === 0 && xp === 0 && items.length === 0 && !hasBankCard) {
      return { ok: false, message: 'Esta mensagem não possui recursos para resgatar.' };
    }

    // Marca como resgatado primeiro (evita resgate duplo)
    const readBy = Array.isArray(msg.readBy) ? [...msg.readBy] : [];
    if (!readBy.includes(userId)) readBy.push(userId);
    claimedBy.push(userId);
    await supabase
      .from('system_collections')
      .update({ data: { ...msg, readBy, claimedBy } })
      .eq('id', row.id);

    // Credita moedas e XP
    if (coins > 0 || xp > 0) {
      const { data: u } = await supabase.from('users').select('coins, xp').eq('id', userId).single();
      if (u) {
        const nextCoins = Number(u.coins || 0) + coins;
        const nextXp = Number(u.xp || 0) + xp;
        await supabase.from('users').update({ coins: nextCoins, xp: nextXp }).eq('id', userId);
        if (xp > 0) {
          await supabase.from('xp_logs').insert({
            student_id: userId,
            tenant_id: tenantId,
            amount: xp,
            reason: `Correio: ${msg.title}`,
            type: 'add',
          });
        }
        if (coins > 0) {
          await supabase.from('coin_logs').insert({
            student_id: userId,
            tenant_id: tenantId,
            amount: coins,
            reason: `Correio: ${msg.title}`,
            type: 'add',
          });
        }
      }
    }

    // Entrega itens na mochila
    let addedItemsCount = 0;
    if (items.length > 0) {
      const itemIds = items.map(i => i.itemId).filter(Boolean);
      const { data: storeRows } = await supabase.from('store_items').select('*').in('id', itemIds);
      const storeMap: Record<string, any> = {};
      (storeRows || []).forEach((s: any) => { storeMap[s.id] = s; });

      for (const attItem of items) {
        const s = storeMap[attItem.itemId];
        const sd = (s?.data || {}) as any;
        const qty = Math.max(1, Math.floor(Number(attItem.quantity || 1)));
        await supabase.from('user_items').insert({
          student_id: userId,
          item_id: attItem.itemId,
          equipped: false,
          data: {
            ...sd,
            itemTitle: sd.title || s?.name || attItem.title,
            itemImageUrl: sd.imageUrl || s?.image_url || attItem.imageUrl || '',
            itemType: sd.type || s?.type || 'other',
            rarity: s?.rarity || sd.rarity || 'common',
            quantity: qty,
            fromMailbox: true,
            purchasedAt: new Date().toISOString(),
          },
        });
        addedItemsCount += qty;
      }
    }

    let activatedBankCard = false;
    let claimedBankCard: BankCardInfo | undefined;
    if (hasBankCard) {
      const cardRes = await activateClaimedBankCard(userId, tenantId);
      if (cardRes.ok) {
        activatedBankCard = true;
        claimedBankCard = cardRes.card;
      }
    }

    return {
      ok: true,
      message: 'Recursos resgatados com sucesso!',
      addedCoins: coins,
      addedXp: xp,
      addedItemsCount,
      activatedBankCard,
      claimedBankCard,
    };
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Erro ao resgatar recursos.' };
  }
}
