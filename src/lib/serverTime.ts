import { supabase } from './supabase';

export interface BrasiliaDateParts {
  year: number;
  month: number; // 1..12
  day: number;   // 1..31
  hour: number;  // 0..23
  minute: number;
  second: number;
  minuteOfDay: number;
  formattedTime: string;
  formattedDate: string;
}

export type DayNightPhase = 'night' | 'dawn' | 'day' | 'dusk';

export interface RanchDayNightState {
  phase: DayNightPhase;
  /** Entre 19h30 e 05h00 (ou até o galo acordar às 04h30) */
  isSleepingHours: boolean;
  /** Noite visual no céu (19h30 até 05h00) */
  isNight: boolean;
  /** Galo cantando a partir das 04h30 */
  roosterCrowing: boolean;
  /** Se o galo pode acordar os animais entre 04h30 e 05h00 */
  roosterWokeRanch: boolean;
  /** 0 = escuridão total da noite, 1 = dia pleno */
  daylightFactor: number;
  minuteOfDay: number;
  brasiliaTimeStr: string;
  label: string;
  emoji: string;
  syncedFromInternet: boolean;
}

export interface FarmerRoutineState {
  minuteOfDay: number;
  shouldBeInHouse: boolean;
  lightsOn: boolean;
  showZzzBubble: boolean;
  isMorningChill: boolean;
  isLunchBreak: boolean;
  isWorkingHours: boolean;
  offDutyReason: 'sleeping' | 'morning_chill' | 'lunch' | null;
  wakeMinute: number;
  lightsOffMinute: number;
  sleepBubbleMinute: number;
  workStartMinute: number;
  lunchStartMinute: number;
  lunchEndMinute: number;
}

interface TimeAnchor {
  utcMs: number;
  perfMs: number;
  source: string;
}

let anchor: TimeAnchor | null = null;
let syncPromise: Promise<TimeAnchor | null> | null = null;
let lastAttemptPerf = -999999;

const brFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      v => { clearTimeout(t); resolve(v); },
      e => { clearTimeout(t); reject(e); }
    );
  });
}

async function fetchTimeApiIo(): Promise<{ utcMs: number; source: string }> {
  const res = await withTimeout(
    fetch('https://timeapi.io/api/Time/current/zone?timeZone=UTC', { cache: 'no-store' }),
    3500
  );
  if (!res.ok) throw new Error('timeapi_http');
  const json = await res.json();
  const iso = json?.dateTime ? (String(json.dateTime).endsWith('Z') ? String(json.dateTime) : `${json.dateTime}Z`) : '';
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) throw new Error('timeapi_parse');
  return { utcMs: ms, source: 'timeapi.io' };
}

async function fetchWorldTimeApi(): Promise<{ utcMs: number; source: string }> {
  const res = await withTimeout(
    fetch('https://worldtimeapi.org/api/timezone/America/Sao_Paulo', { cache: 'no-store' }),
    3500
  );
  if (!res.ok) throw new Error('worldtime_http');
  const json = await res.json();
  const unixSec = Number(json?.unixtime);
  if (Number.isFinite(unixSec) && unixSec > 1600000000) {
    return { utcMs: unixSec * 1000, source: 'worldtimeapi.org' };
  }
  const ms = json?.datetime ? Date.parse(String(json.datetime)) : NaN;
  if (!Number.isFinite(ms)) throw new Error('worldtime_parse');
  return { utcMs: ms, source: 'worldtimeapi.org' };
}

async function fetchSupabaseHeaderOrRpcTime(): Promise<{ utcMs: number; source: string }> {
  // 1) Tenta RPC caso exista no banco
  try {
    const { data, error } = await withTimeout(supabase.rpc('get_server_time' as any) as unknown as Promise<any>, 3000);
    if (!error && data) {
      const ms = typeof data === 'number' ? data : Date.parse(String(data));
      if (Number.isFinite(ms) && ms > 1600000000000) {
        return { utcMs: ms, source: 'supabase-rpc' };
      }
    }
  } catch { /* fallback abaixo */ }

  // 2) Tenta cabeçalho HTTP Date do endpoint Supabase (quando CORS expõe)
  const baseUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
  const anonKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;
  if (baseUrl) {
    const res = await withTimeout(
      fetch(`${String(baseUrl).replace(/\/$/, '')}/auth/v1/health`, {
        method: 'GET',
        headers: anonKey ? { apikey: String(anonKey) } : undefined,
        cache: 'no-store',
      }),
      3500
    );
    const dateHdr = res.headers.get('date');
    if (dateHdr) {
      const ms = Date.parse(dateHdr);
      if (Number.isFinite(ms) && ms > 1600000000000) {
        return { utcMs: ms, source: 'supabase-http-date' };
      }
    }
  }
  throw new Error('supabase_time_unavailable');
}

/**
 * Sincroniza o relógio com servidores reais da internet (Brasília / UTC)
 * ancorado ao contador monotônico `performance.now()`, impedindo que o aluno
 * burle estações ou ciclo dia/noite alterando a data/hora do dispositivo.
 */
export async function syncServerTime(force = false): Promise<{ synced: boolean; source: string; utcMs: number }> {
  const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;
  if (!force && anchor && nowPerf - anchor.perfMs < 5 * 60 * 1000) {
    return { synced: true, source: anchor.source, utcMs: getRealUtcMs() };
  }
  if (!force && syncPromise) {
    const r = await syncPromise;
    return { synced: !!r, source: r?.source || 'device-fallback', utcMs: getRealUtcMs() };
  }
  if (!force && nowPerf - lastAttemptPerf < 15000 && anchor) {
    return { synced: true, source: anchor.source, utcMs: getRealUtcMs() };
  }

  lastAttemptPerf = nowPerf;
  syncPromise = (async () => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    try {
      const result = await Promise.any([
        fetchSupabaseHeaderOrRpcTime(),
        fetchTimeApiIo(),
      ]).catch(() => fetchWorldTimeApi());
      const t1 = typeof performance !== 'undefined' ? performance.now() : t0;
      // Compensa metade do RTT na ancoragem
      const rttHalf = Math.max(0, (t1 - t0) / 2);
      anchor = {
        utcMs: result.utcMs + rttHalf,
        perfMs: t1,
        source: result.source,
      };
      return anchor;
    } catch {
      return anchor;
    } finally {
      syncPromise = null;
    }
  })();

  const res = await syncPromise;
  return { synced: !!res, source: res?.source || 'device-fallback', utcMs: getRealUtcMs() };
}

export function isServerTimeSynced(): boolean {
  return anchor !== null;
}

/**
 * Retorna timestamp UTC atual usando a âncora de internet + tempo decorrido monotônico
 * (immune a alterações de relógio do Windows/Android após sincronizado).
 */
export function getRealUtcMs(): number {
  if (anchor && typeof performance !== 'undefined') {
    return Math.round(anchor.utcMs + Math.max(0, performance.now() - anchor.perfMs));
  }
  return Date.now();
}

/** Extrai data/hora oficial no fuso de Brasília (America/Sao_Paulo). */
export function getBrasiliaParts(utcMs = getRealUtcMs()): BrasiliaDateParts {
  const parts = brFormatter.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const year = Number(map.year) || 2026;
  const month = Number(map.month) || 1;
  const day = Number(map.day) || 1;
  let hour = Number(map.hour);
  if (!Number.isFinite(hour) || hour === 24) hour = 0;
  const minute = Number(map.minute) || 0;
  const second = Number(map.second) || 0;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    minuteOfDay: hour * 60 + minute,
    formattedTime: `${pad(hour)}:${pad(minute)}`,
    formattedDate: `${pad(day)}/${pad(month)}/${year}`,
  };
}

/**
 * Constrói um Date local cujos getters (getFullYear, getMonth, getHours...)
 * representam exatamente o relógio oficial de Brasília, para comparar estações astronômicas.
 */
export function getBrasiliaAsLocalDate(utcMs = getRealUtcMs()): Date {
  const p = getBrasiliaParts(utcMs);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * Calcula estado Dia / Noite real em Brasília:
 * - Dormem a partir das 19h30 (`1170` min) até as 05h00 (`300` min)
 * - Se houver um Galo (`hasRooster`), ele canta a partir das 04h30 (`270` min) e pode acordar o rancho mais cedo!
 * - Amanhecer visual: 04h30–06h00 | Dia: 06h00–17h45 | Entardecer: 17h45–19h30 | Noite: 19h30–04h30
 */
export function getRanchDayNightState(hasRooster: boolean, utcMs = getRealUtcMs()): RanchDayNightState {
  const p = getBrasiliaParts(utcMs);
  const m = p.minute + p.hour * 60;
  const NIGHT_START = 19 * 60 + 30; // 1170 (19:30)
  const ROOSTER_TIME = 4 * 60 + 30; // 270 (04:30)
  const WAKE_TIME = 5 * 60;         // 300 (05:00)
  const DAY_FULL = 6 * 60;          // 360 (06:00)
  const DUSK_START = 17 * 60 + 45;  // 1065 (17:45)

  const isBetweenRoosterAndWake = m >= ROOSTER_TIME && m < WAKE_TIME;
  const roosterCrowing = hasRooster && isBetweenRoosterAndWake;
  const isClockNight = m >= NIGHT_START || m < WAKE_TIME;
  const roosterWokeRanch = roosterCrowing;
  const isSleepingHours = m >= NIGHT_START || m < (hasRooster ? ROOSTER_TIME : WAKE_TIME);

  let phase: DayNightPhase;
  let daylightFactor: number;

  if (m >= NIGHT_START || m < ROOSTER_TIME) {
    phase = 'night';
    daylightFactor = 0.0;
  } else if (m < DAY_FULL) {
    phase = 'dawn';
    daylightFactor = (m - ROOSTER_TIME) / (DAY_FULL - ROOSTER_TIME); // 0 -> 1
  } else if (m < DUSK_START) {
    phase = 'day';
    daylightFactor = 1.0;
  } else {
    phase = 'dusk';
    daylightFactor = 1.0 - (m - DUSK_START) / (NIGHT_START - DUSK_START); // 1 -> 0
  }

  daylightFactor = Math.max(0, Math.min(1, daylightFactor));
  const emoji = phase === 'night' ? '🌙' : phase === 'dawn' ? (roosterCrowing ? '🐓' : '🌅') : phase === 'dusk' ? '🌇' : '☀️';
  const label = phase === 'night'
    ? (m >= 19 * 60 + 30 && m < 20 * 60 ? 'Noite (Bichos dormindo)' : 'Noite (Descanso)')
    : phase === 'dawn'
      ? (roosterCrowing ? 'Amanhecer (Galo cantou!)' : 'Amanhecer')
      : phase === 'dusk'
        ? 'Entardecer'
        : 'Dia';

  return {
    phase,
    isSleepingHours,
    isNight: isClockNight,
    roosterCrowing,
    roosterWokeRanch,
    daylightFactor,
    minuteOfDay: m,
    brasiliaTimeStr: p.formattedTime,
    label,
    emoji,
    syncedFromInternet: isServerTimeSynced(),
  };
}

function hashFraction(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export function formatMinutesHHMM(mins: number): string {
  const norm = ((Math.floor(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
}

/**
 * Rotina diária do avatar do jogador (Brasília):
 * - Dorme a partir das 20h00 (entra na casinha)
 * - Apaga a luz aleatoriamente entre 20h01 e 21h00
 * - Balão ZzzzZzz aparece alguns minutos depois de apagar a luz
 * - Acorda após o galo cantar 3x (04h30+) ou aleatoriamente entre 05h00 e 06h00
 * - Só começa o trabalho pesado 30 minutos depois de acordar (nesse intervalo toma café, lê e se exercita)
 * - Almoço aleatório de 1h entre 11h00 e 13h00 (início entre 11h00 e 12h00, duração de 60 min)
 */
export function getFarmerRoutineState(
  hasRooster: boolean,
  ownerSeed?: string | null,
  roosterCrowsHeard = 0,
  utcMs = getRealUtcMs()
): FarmerRoutineState {
  const p = getBrasiliaParts(utcMs);
  const m = p.hour * 60 + p.minute;
  const dateSeed = `${p.formattedDate}|${ownerSeed || 'ranch'}`;
  const lightsOffMinute = 20 * 60 + 1 + Math.floor(hashFraction(`${dateSeed}|off`) * 59); // 20:01..20:59
  const sleepBubbleMinute = lightsOffMinute + 2 + Math.floor(hashFraction(`${dateSeed}|zzz`) * 4); // +2..5 min

  let wakeMinute = 5 * 60 + Math.floor(hashFraction(`${dateSeed}|wake`) * 60); // 05:00..05:59
  if (hasRooster) {
    // A partir das 04h30: acorda assim que o galo cantar 3x (ou automaticamente após ~04h34 se abriu depois)
    wakeMinute = roosterCrowsHeard >= 3 || m >= 4 * 60 + 34 ? 4 * 60 + 30 : 4 * 60 + 35;
  }
  const workStartMinute = wakeMinute + 30;
  const lunchStartMinute = 11 * 60 + Math.floor(hashFraction(`${dateSeed}|lunch`) * 61); // 11:00..12:00
  const lunchEndMinute = lunchStartMinute + 60; // termina entre 12:00..13:00

  const shouldBeInHouse = m >= 20 * 60 || m < wakeMinute;
  const lightsOn = shouldBeInHouse ? (m >= 20 * 60 && m < lightsOffMinute) : (m >= wakeMinute && m < 6 * 60);
  const showZzzBubble = shouldBeInHouse && (m >= sleepBubbleMinute || m < wakeMinute);
  const isMorningChill = !shouldBeInHouse && m < workStartMinute;
  const isLunchBreak = !shouldBeInHouse && !isMorningChill && m >= lunchStartMinute && m < lunchEndMinute;
  const isWorkingHours = !shouldBeInHouse && !isMorningChill && !isLunchBreak;
  const offDutyReason = shouldBeInHouse
    ? 'sleeping'
    : isMorningChill
      ? 'morning_chill'
      : isLunchBreak
        ? 'lunch'
        : null;

  return {
    minuteOfDay: m,
    shouldBeInHouse,
    lightsOn,
    showZzzBubble,
    isMorningChill,
    isLunchBreak,
    isWorkingHours,
    offDutyReason,
    wakeMinute,
    lightsOffMinute,
    sleepBubbleMinute,
    workStartMinute,
    lunchStartMinute,
    lunchEndMinute,
  };
}
