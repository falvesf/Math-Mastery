import { supabase } from './supabase';
import { getBrasiliaAsLocalDate, getRealUtcMs } from './serverTime';

export type MoodEventKind =
  | 'woken_knock'
  | 'woken_dream'
  | 'night_insomnia'
  | 'good_sleep'
  | 'forge_break'
  | 'game_defeat'
  | 'game_victory'
  | 'pet_lost'
  | 'pet_died'
  | 'pet_bite'
  | 'good_harvest'
  | 'pet_care';

export interface MoodEventRecord {
  id: string;
  kind: MoodEventKind;
  delta: number;
  label: string;
  at: string;
}

export interface PlayerMoodDoc {
  events: MoodEventRecord[];
  lastSleepDayKey?: string;
  lastNightWakeDayKey?: string;
  wokenAngryDayKey?: string;
  wokenDreamDayKey?: string;
  insomniaDayKey?: string;
  /** Timestamp UTC (ms) de quando o sono do avatar foi interrompido de madrugada (mantém contagem mesmo em Modo Construção!) */
  sleepDisruptedAtMs?: number | null;
  /** Minutos de sono perdidos acumulados na noite/dia atual */
  lostSleepMinutesToday?: number;
  lostSleepDayKey?: string;
  updatedAt: string;
}

export type MoodTier = 'radiant' | 'happy' | 'normal' | 'stressed' | 'exhausted';

export interface PlayerMoodProfile {
  score: number; // -100..+100
  tier: MoodTier;
  label: string;
  emoji: string;
  color: string;
  workSpeedMult: number;
  workPrecisionChance: number;
  combatHpMult: number;
  combatDamageMult: number;
  moveSpeedMult: number;
  reasons: string[];
}

export interface NightSleepVisualState {
  isDreaming: boolean;
  dreamText: string | null;
  nightWakeActivity: 'none' | 'water' | 'wander_read' | 'wander_exercise';
}

const COLLECTION = 'player_mood_state';
const LS_PREFIX = 'math_mastery_player_mood_';

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getBrtDayKey(nowMs = getRealUtcMs()): string {
  const d = getBrasiliaAsLocalDate(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadLocalMoodDoc(uid?: string): PlayerMoodDoc {
  const fallback: PlayerMoodDoc = { events: [], updatedAt: new Date(getRealUtcMs()).toISOString() };
  if (!uid) return fallback;
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...fallback, ...parsed, events: Array.isArray(parsed?.events) ? parsed.events : [] };
    }
  } catch { /* noop */ }
  return fallback;
}

export function saveLocalMoodDoc(uid: string, doc: PlayerMoodDoc): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${LS_PREFIX}${uid}`, JSON.stringify(doc));
  } catch { /* noop */ }
}

export async function loadPlayerMoodDoc(uid: string): Promise<PlayerMoodDoc> {
  const local = loadLocalMoodDoc(uid);
  if (!uid) return local;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', uid)
      .maybeSingle();
    if (data?.data && typeof data.data === 'object') {
      const remote: PlayerMoodDoc = {
        events: Array.isArray((data.data as any).events) ? (data.data as any).events : [],
        lastSleepDayKey: (data.data as any).lastSleepDayKey,
        lastNightWakeDayKey: (data.data as any).lastNightWakeDayKey,
        wokenAngryDayKey: (data.data as any).wokenAngryDayKey,
        wokenDreamDayKey: (data.data as any).wokenDreamDayKey,
        insomniaDayKey: (data.data as any).insomniaDayKey,
        sleepDisruptedAtMs: (data.data as any).sleepDisruptedAtMs ?? null,
        lostSleepMinutesToday: Number((data.data as any).lostSleepMinutesToday || 0),
        lostSleepDayKey: (data.data as any).lostSleepDayKey,
        updatedAt: (data.data as any).updatedAt || local.updatedAt,
      };
      const merged = Date.parse(remote.updatedAt) >= Date.parse(local.updatedAt || '') ? remote : local;
      saveLocalMoodDoc(uid, merged);
      return merged;
    }
  } catch { /* noop */ }
  return local;
}

export async function savePlayerMoodDoc(uid: string, tenantId: string | null | undefined, doc: PlayerMoodDoc): Promise<PlayerMoodDoc> {
  const nextDoc: PlayerMoodDoc = {
    ...doc,
    events: (doc.events || []).slice(-35),
    updatedAt: new Date(getRealUtcMs()).toISOString(),
  };
  saveLocalMoodDoc(uid, nextDoc);
  if (!uid) return nextDoc;
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', uid)
      .maybeSingle();
    if (existing?.id) {
      await supabase.from('system_collections').update({ data: nextDoc, tenant_id: tenantId || null }).eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: uid,
        tenant_id: tenantId || null,
        data: nextDoc,
      });
    }
  } catch { /* noop */ }
  return nextDoc;
}

const DEFAULT_DELTAS: Record<MoodEventKind, { delta: number; label: string }> = {
  woken_knock: { delta: -14, label: 'Acordado à força no descanso' },
  woken_dream: { delta: -28, label: 'Acordado bem no meio de um sonho!' },
  night_insomnia: { delta: -10, label: 'Noite mal dormida / insônia' },
  good_sleep: { delta: 18, label: 'Noite bem dormida e descansada' },
  forge_break: { delta: -12, label: 'Item quebrou na Forja' },
  game_defeat: { delta: -9, label: 'Derrota recente em desafio/batalha' },
  game_victory: { delta: 10, label: 'Vitória motivadora em desafio!' },
  pet_lost: { delta: -22, label: 'Animal perdido ou fugiu do rancho' },
  pet_died: { delta: -32, label: 'Perda de animal no rancho' },
  pet_bite: { delta: -14, label: 'Mordida/incidente com animal' },
  good_harvest: { delta: 8, label: 'Boa colheita no rancho!' },
  pet_care: { delta: 4, label: 'Cuidado carinhoso com os bichos' },
};

export async function recordMoodEvent(
  uid: string | undefined | null,
  tenantId: string | null | undefined,
  kind: MoodEventKind,
  customLabel?: string,
  customDelta?: number
): Promise<PlayerMoodDoc | null> {
  if (!uid) return null;
  const cur = loadLocalMoodDoc(uid);
  const nowMs = getRealUtcMs();
  const cutoff = nowMs - 48 * 3600000;
  const freshEvents = (cur.events || []).filter(e => Date.parse(e.at) >= cutoff);
  const spec = DEFAULT_DELTAS[kind];
  const dayKey = getBrtDayKey(nowMs);
  const nextDoc: PlayerMoodDoc = {
    ...cur,
    events: [
      ...freshEvents,
      {
        id: `${kind}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        kind,
        delta: customDelta ?? spec.delta,
        label: customLabel || spec.label,
        at: new Date(nowMs).toISOString(),
      },
    ],
    ...(kind === 'woken_knock' ? { wokenAngryDayKey: dayKey } : {}),
    ...(kind === 'woken_dream' ? { wokenDreamDayKey: dayKey, wokenAngryDayKey: dayKey } : {}),
    ...(kind === 'night_insomnia' ? { insomniaDayKey: dayKey } : {}),
    updatedAt: new Date(nowMs).toISOString(),
  };
  return savePlayerMoodDoc(uid, tenantId, nextDoc);
}

/**
 * Determina aleatoriamente por noite se o fazendeiro está sonhando neste instante do sono profundo
 * ou se teve um breve despertar noturno (água / banheiro / insônia).
 */
export function getNightSleepVisualState(uid?: string | null, nowMs = getRealUtcMs()): NightSleepVisualState {
  const dayKey = getBrtDayKey(nowMs);
  const seed = hashStr(`${uid || 'anon'}_${dayKey}`);
  const brt = getBrasiliaAsLocalDate(nowMs);
  const mins = brt.getUTCHours() * 60 + brt.getUTCMinutes();
  // Só durante período noturno de sono (21h00 até 05h00)
  const inDeepNight = mins >= 21 * 60 || mins < 5 * 60;
  if (!inDeepNight) return { isDreaming: false, dreamText: null, nightWakeActivity: 'none' };

  // ~65% das noites têm períodos de sonho; em alguns dias não sonha nada!
  const hasDreamNight = (seed % 100) < 65;
  const dreamWindowMod = (Math.floor(nowMs / 60000) + (seed % 19)) % 17;
  const isDreaming = hasDreamNight && dreamWindowMod >= 2 && dreamWindowMod <= 5;
  const dreams = [
    '💭 Sonhando com colheita dourada...',
    '💭 Sonhando com 100 hectares...',
    '💭 Sonhando com bichinhos felizes...',
    '💭 Sonhando com chuva tranquila...',
  ];
  const dreamText = isDreaming ? dreams[(seed + Math.floor(nowMs / 180000)) % dreams.length] : null;

  // Pequena janela noturna (~1x na madrugada) para levantar, beber água ou andar se perdeu o sono
  let nightWakeActivity: NightSleepVisualState['nightWakeActivity'] = 'none';
  const wakeRoll = (seed >> 4) % 100;
  if (wakeRoll < 42 && mins >= 1 * 60 && mins <= 3 * 60 + 40) {
    const targetMin = 75 + ((seed >> 8) % 110); // entre 01h15 e 03h05
    if (Math.abs(mins - targetMin) <= 6) {
      nightWakeActivity = wakeRoll < 18 ? 'water' : wakeRoll < 30 ? 'wander_read' : 'wander_exercise';
    }
  }
  return { isDreaming, dreamText, nightWakeActivity };
}

/** Soma minutos noturnos (20h00–05h30 Brasília) entre `fromMs` e `toMs` perdidos sem dormir. */
function computeNightSleepMinutesBetween(fromMs: number, toMs: number): number {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  const cappedStart = Math.max(fromMs, toMs - 10 * 3600000);
  const stepMs = 5 * 60000;
  let minsTotal = 0;
  for (let t = cappedStart; t < toMs; t += stepMs) {
    const end = Math.min(toMs, t + stepMs);
    const mid = (t + end) / 2;
    const brt = getBrasiliaAsLocalDate(mid);
    const m = brt.getUTCHours() * 60 + brt.getUTCMinutes();
    if (m >= 20 * 60 || m < 5 * 60 + 30) {
      minsTotal += (end - t) / 60000;
    }
  }
  return minsTotal;
}

export async function markSleepDisruptedStart(
  uid: string | undefined | null,
  tenantId: string | null | undefined,
  nowMs = getRealUtcMs()
): Promise<PlayerMoodDoc | null> {
  if (!uid) return null;
  const cur = loadLocalMoodDoc(uid);
  const dayKey = getBrtDayKey(nowMs);
  const sameDay = cur.lostSleepDayKey === dayKey;
  if (cur.sleepDisruptedAtMs && Number.isFinite(cur.sleepDisruptedAtMs)) return cur;
  const nextDoc: PlayerMoodDoc = {
    ...cur,
    lostSleepDayKey: dayKey,
    lostSleepMinutesToday: sameDay ? Number(cur.lostSleepMinutesToday || 0) : 0,
    sleepDisruptedAtMs: nowMs,
    updatedAt: new Date(nowMs).toISOString(),
  };
  return savePlayerMoodDoc(uid, tenantId, nextDoc);
}

export async function markSleepResumed(
  uid: string | undefined | null,
  tenantId: string | null | undefined,
  nowMs = getRealUtcMs()
): Promise<PlayerMoodDoc | null> {
  if (!uid) return null;
  const cur = loadLocalMoodDoc(uid);
  if (!cur.sleepDisruptedAtMs) return cur;
  const dayKey = getBrtDayKey(nowMs);
  const prevStored = cur.lostSleepDayKey === dayKey ? Number(cur.lostSleepMinutesToday || 0) : 0;
  const added = computeNightSleepMinutesBetween(cur.sleepDisruptedAtMs, nowMs);
  const nextDoc: PlayerMoodDoc = {
    ...cur,
    lostSleepDayKey: dayKey,
    lostSleepMinutesToday: Math.round((prevStored + added) * 10) / 10,
    sleepDisruptedAtMs: null,
    updatedAt: new Date(nowMs).toISOString(),
  };
  return savePlayerMoodDoc(uid, tenantId, nextDoc);
}

/** Calcula o perfil acumulado de humor com base em sono, horas sem dormir, dívidas, moedas, perdas e jogos. */
export function computePlayerMoodProfile(
  uid?: string | null,
  userData?: any,
  nowMs = getRealUtcMs()
): PlayerMoodProfile {
  const doc = loadLocalMoodDoc(uid || undefined);
  const dayKey = getBrtDayKey(nowMs);
  const seed = hashStr(`${uid || 'anon'}_${dayKey}`);
  const cutoff = nowMs - 36 * 3600000;

  let score = 8; // base neutra-positiva
  const reasons: string[] = [];

  // 1) Qualidade do sono de hoje (caso não tenha sido acordado à força nem tido insônia)
  const storedLostMins = doc.lostSleepDayKey === dayKey ? Number(doc.lostSleepMinutesToday || 0) : 0;
  const activeLostMins = doc.sleepDisruptedAtMs ? computeNightSleepMinutesBetween(doc.sleepDisruptedAtMs, nowMs) : 0;
  const totalLostSleepMins = storedLostMins + activeLostMins;
  if (totalLostSleepMins >= 5) {
    const lostHours = totalLostSleepMins / 60;
    const sleepLossPenalty = Math.min(56, Math.max(4, Math.round(lostHours * 12)));
    score -= sleepLossPenalty;
    const hLabel = lostHours >= 1 ? `${lostHours.toFixed(1)}h` : `${Math.round(totalLostSleepMins)}min`;
    reasons.push(`😫 Perdeu ${hLabel} de sono de madrugada`);
  }
  if (doc.wokenDreamDayKey === dayKey) {
    reasons.push('😠 Acordado no meio do sonho');
  } else if (doc.wokenAngryDayKey === dayKey) {
    reasons.push('😡 Acordado batendo na porta');
  } else if (doc.insomniaDayKey === dayKey) {
    reasons.push('🥱 Insônia durante a madrugada');
  } else if (totalLostSleepMins < 15) {
    const greatRest = (seed % 100) < 42;
    score += greatRest ? 26 : 14;
    reasons.push(greatRest ? '😴 Sono ótimo e restaurador hoje' : '😊 Descansou bem durante a noite');
  }

  // 2) Finanças (dívidas não pagas no cartão e saldo apertado)
  const coins = Number(userData?.coins ?? 500);
  const cardDebt = Number(
    userData?.creditCardDebt ??
    userData?.credit_card_debt ??
    userData?.bankDebt ??
    userData?.unpaidDebt ??
    0
  );
  if (cardDebt > 0) {
    const pen = Math.min(35, 14 + Math.round(cardDebt / 80));
    score -= pen;
    reasons.push(`💳 Dívida no cartão (${cardDebt}m)`);
  } else if (userData && coins < 45) {
    score -= 10;
    reasons.push('🪙 Poucas moedas disponíveis');
  }

  // 3) Acúmulo de eventos recentes (últimas 36h)
  let eventTotal = 0;
  let badCount = 0;
  let winCount = 0;
  for (const ev of (doc.events || [])) {
    const evMs = Date.parse(ev.at);
    if (!Number.isFinite(evMs) || evMs < cutoff) continue;
    const ageHrs = Math.max(0, (nowMs - evMs) / 3600000);
    const weight = ageHrs <= 12 ? 1.0 : 0.55;
    eventTotal += ev.delta * weight;
    if (ev.delta < 0) badCount += 1;
    else if (ev.delta > 0) winCount += 1;
  }
  score = Math.max(-100, Math.min(100, Math.round(score + eventTotal)));
  if (badCount >= 2) reasons.push(`📉 Acúmulo de contratempos recentes (${badCount})`);
  else if (winCount >= 2) reasons.push(`🏆 Boa fase e vitórias recentes!`);

  let tier: MoodTier = 'normal';
  let label = 'Normal';
  let emoji = '😐';
  let color = '#94a3b8';
  if (score >= 45) {
    tier = 'radiant'; label = 'Radiante'; emoji = '😄'; color = '#4ade80';
  } else if (score >= 18) {
    tier = 'happy'; label = 'Bem-humorado'; emoji = '🙂'; color = '#38bdf8';
  } else if (score <= -45) {
    tier = 'exhausted'; label = 'Exausto / Frustrado'; emoji = '😫'; color = '#f87171';
  } else if (score <= -15) {
    tier = 'stressed'; label = 'Estressado'; emoji = '😟'; color = '#fbbf24';
  }

  const norm = score / 100; // -1..+1
  const workSpeedMult = score >= 18
    ? Number((1 + Math.min(0.14, norm * 0.16)).toFixed(3))
    : score <= -15
      ? Number((1 + Math.max(-0.28, norm * 0.28)).toFixed(3))
      : 1;
  const workPrecisionChance = score <= -20 ? Math.max(0.72, 1 + norm * 0.25) : 1;
  const combatHpMult = score >= 25
    ? Number((1 + Math.min(0.08, norm * 0.1)).toFixed(3))
    : score <= -20
      ? Number((1 + Math.max(-0.14, norm * 0.14)).toFixed(3))
      : 1;
  const combatDamageMult = score >= 25
    ? Number((1 + Math.min(0.1, norm * 0.12)).toFixed(3))
    : score <= -20
      ? Number((1 + Math.max(-0.14, norm * 0.14)).toFixed(3))
      : 1;
  const moveSpeedMult = score >= 25
    ? Number((1 + Math.min(0.09, norm * 0.11)).toFixed(3))
    : score <= -20
      ? Number((1 + Math.max(-0.15, norm * 0.15)).toFixed(3))
      : 1;

  return {
    score,
    tier,
    label,
    emoji,
    color,
    workSpeedMult,
    workPrecisionChance,
    combatHpMult,
    combatDamageMult,
    moveSpeedMult,
    reasons: reasons.slice(0, 3),
  };
}
