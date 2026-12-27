import { supabase } from './supabase';
import { getBrasiliaAsLocalDate, getRealUtcMs } from './serverTime';

export type SeasonId = 'autumn' | 'winter' | 'spring' | 'summer';
export type WeatherCondition = 'clear' | 'drizzle' | 'rain' | 'storm' | 'drought';

export interface SeasonInfo {
  id: SeasonId;
  name: string;
  emoji: string;
  growthMult: number;
  description: string;
}

export interface TenantWeatherState {
  condition: WeatherCondition;
  startedAt: string;
  endsAt: string;
  lastRainAt: string;
  intensity: number; // 0..1
}

/**
 * Estações astronômicas exatas no Hemisfério Sul (horário local/Brasília):
 * - Outono: 20 de março às 17h25
 * - Inverno: 21 de junho às 11h11
 * - Primavera: 23 de setembro às 03h02
 * - Verão: 21 de dezembro às 23h42
 */
export function getCurrentSeasonInfo(now?: Date): SeasonInfo {
  const effectiveNow = now ?? getBrasiliaAsLocalDate();
  const y = effectiveNow.getFullYear();
  const t = effectiveNow.getTime();

  const autumnStart = new Date(y, 2, 20, 17, 25, 0).getTime();  // 20/03 17:25
  const winterStart = new Date(y, 5, 21, 11, 11, 0).getTime();  // 21/06 11:11
  const springStart = new Date(y, 8, 23, 3, 2, 0).getTime();    // 23/09 03:02
  const summerStart = new Date(y, 11, 21, 23, 42, 0).getTime(); // 21/12 23:42

  let id: SeasonId;
  if (t >= summerStart || t < autumnStart) id = 'summer';
  else if (t >= springStart) id = 'spring';
  else if (t >= winterStart) id = 'winter';
  else id = 'autumn';

  switch (id) {
    case 'autumn':
      return {
        id,
        name: 'Outono',
        emoji: '🍂',
        growthMult: 0.95,
        description: 'Clima ameno e folhas douradas. Boa época para tubérculos e grãos.',
      };
    case 'winter':
      return {
        id,
        name: 'Inverno',
        emoji: '❄️',
        growthMult: 0.45,
        description: 'Frio intenso: poucas sementes germinam e o crescimento é bem mais lento!',
      };
    case 'spring':
      return {
        id,
        name: 'Primavera',
        emoji: '🌸',
        growthMult: 1.2,
        description: 'Estação fértil e florida! Melhor momento para plantar e expandir safras.',
      };
    case 'summer':
      return {
        id,
        name: 'Verão',
        emoji: '☀️',
        growthMult: 1.05,
        description: 'Sol forte e chuvas passageiras; fique atento à seca se ficar dias sem chover.',
      };
  }
}

export function isCropAllowedInSeason(
  allowedSeasons: SeasonId[] | undefined,
  season: SeasonId,
  cropTitle?: string,
  harvestTimeHours?: number
): boolean {
  if (Array.isArray(allowedSeasons) && allowedSeasons.length > 0) {
    return allowedSeasons.includes(season);
  }
  // No inverno, apenas culturas muito resistentes crescem por padrão
  if (season === 'winter') {
    const t = (cropTitle || '').toLowerCase();
    const hardy = ['feno', 'beterraba', 'nabo', 'batata', 'trigo'].some(k => t.includes(k));
    return hardy || (Number(harvestTimeHours) > 0 && Number(harvestTimeHours) <= 8);
  }
  return true;
}

const WEATHER_COLLECTION = 'tenant_weather';

function pickNextWeather(season: SeasonId, prev: TenantWeatherState | null, nowMs: number): TenantWeatherState {
  const hrsWithoutRain = prev?.lastRainAt ? (nowMs - new Date(prev.lastRainAt).getTime()) / 3600000 : 18;
  const roll = Math.random();

  let condition: WeatherCondition = 'clear';
  let durationHours = 6 + Math.random() * 14;
  let intensity = 0;

  if (season === 'summer' && hrsWithoutRain > 48 && roll < 0.4) {
    condition = 'drought';
    durationHours = 12 + Math.random() * 36;
    intensity = 0.9;
  } else if (season === 'spring' && hrsWithoutRain > 72 && roll < 0.25) {
    condition = 'drought';
    durationHours = 10 + Math.random() * 24;
    intensity = 0.7;
  } else {
    const rainChance = season === 'summer' ? 0.36 : season === 'spring' ? 0.38 : season === 'autumn' ? 0.3 : 0.24;
    if (roll < rainChance * 0.45) {
      condition = 'drizzle';
      durationHours = 3 + Math.random() * 14;
      intensity = 0.35;
    } else if (roll < rainChance * 0.82) {
      condition = 'rain';
      // Pode chover por horas ou até ~2.5 dias!
      durationHours = 6 + Math.random() * 54;
      intensity = 0.68;
    } else if (roll < rainChance) {
      condition = 'storm';
      durationHours = 4 + Math.random() * 32;
      intensity = 1.0;
    } else {
      condition = 'clear';
      durationHours = 8 + Math.random() * 24;
      intensity = 0;
    }
  }

  const isWet = condition === 'drizzle' || condition === 'rain' || condition === 'storm';
  return {
    condition,
    startedAt: new Date(nowMs).toISOString(),
    endsAt: new Date(nowMs + durationHours * 3600000).toISOString(),
    lastRainAt: isWet ? new Date(nowMs).toISOString() : (prev?.lastRainAt || new Date(nowMs).toISOString()),
    intensity,
  };
}

/**
 * Carrega e sincroniza o clima do TENANT inteiro em `system_collections`
 * para que todos os jogadores da mesma escola vivenciem a mesma chuva, trovoada ou seca.
 */
export async function loadOrSyncTenantWeather(tenantId?: string | null, nowMs = getRealUtcMs()): Promise<TenantWeatherState> {
  const docId = tenantId || 'global';
  const season = getCurrentSeasonInfo(new Date(nowMs)).id;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', WEATHER_COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();

    const existing = data?.data as TenantWeatherState | undefined;
    if (existing && existing.endsAt && new Date(existing.endsAt).getTime() > nowMs) {
      return existing;
    }

    const next = pickNextWeather(season, existing || null, nowMs);
    if (data?.id) {
      await supabase
        .from('system_collections')
        .update({ data: next, tenant_id: tenantId || null })
        .eq('id', data.id);
    } else {
      await supabase
        .from('system_collections')
        .insert({
          collection_name: WEATHER_COLLECTION,
          doc_id: docId,
          tenant_id: tenantId || null,
          data: next,
        });
    }
    return next;
  } catch {
    return {
      condition: 'clear',
      startedAt: new Date(nowMs).toISOString(),
      endsAt: new Date(nowMs + 12 * 3600000).toISOString(),
      lastRainAt: new Date(nowMs).toISOString(),
      intensity: 0,
    };
  }
}

export function describeWeather(weather: TenantWeatherState, season: SeasonInfo, nowMs = Date.now()) {
  const elapsedHours = Math.max(0, (nowMs - new Date(weather.startedAt).getTime()) / 3600000);
  switch (weather.condition) {
    case 'drizzle':
      return {
        label: 'Garoa Fina',
        emoji: '🌦️',
        autoWaters: true,
        growthMult: 1.05,
        waterGainNote: 'Rega naturalmente a horta.',
      };
    case 'rain':
      return {
        label: elapsedHours > 24 ? 'Chuva Prolongada' : 'Chuva',
        emoji: '🌧️',
        autoWaters: true,
        growthMult: elapsedHours > 24 ? 0.82 : 1.0,
        waterGainNote: elapsedHours > 24 ? 'Encharcamento reduz crescimento (-18%).' : 'Rega a horta e abastece água.',
      };
    case 'storm':
      return {
        label: 'Temporal c/ Trovões',
        emoji: '⛈️',
        autoWaters: true,
        growthMult: 0.72,
        waterGainNote: 'Tempestade forte prejudica colheitas (-28%).',
      };
    case 'drought':
      return {
        label: 'Seca Prolongada',
        emoji: '🔥',
        autoWaters: false,
        growthMult: season.id === 'summer' || season.id === 'spring' ? 0.65 : 0.82,
        waterGainNote: 'Muito tempo sem chuva! Crescimento reduzido sem rega constante.',
      };
    default:
      return {
        label: 'Tempo Bom',
        emoji: season.id === 'winter' ? '🌥️' : '🌤️',
        autoWaters: false,
        growthMult: 1.0,
        waterGainNote: 'Condição estável para o rancho.',
      };
  }
}
