import { supabase } from './supabase';
import type { RubikCategory } from './gameModes';

export interface ChessRankingEntry {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  wins: number;
  losses: number;
  captures: number;
  bestTimeMs?: number;
  score: number;
  updatedAt: string;
}

export interface RubikRankingEntry {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  category: RubikCategory;
  bestTimeMs: number;
  moves: number;
  updatedAt: string;
}

export interface BoardRankingEntry {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  wins: number;
  bestNetWorth: number;
  bestCash?: number;
  bestTimeMs?: number;
  propertiesOwned: number;
  totalBuildings?: number;
  housesBuilt: number;
  hotelsBuilt: number;
  shoppingsBuilt: number;
  updatedAt: string;
}

export async function recordChessMatchResult(params: {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  won: boolean;
  captures: number;
  durationMs?: number;
  tenantId?: string | null;
}): Promise<void> {
  if (!params.studentId) return;
  const docId = 'chess_top';
  try {
    let q = supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', 'chess_rankings')
      .eq('doc_id', docId);
    if (params.tenantId) q = q.eq('tenant_id', params.tenantId);

    const { data: rows } = await q.limit(1);
    const existingRow = rows?.[0];
    const entries: ChessRankingEntry[] = Array.isArray((existingRow?.data as any)?.entries)
      ? [...(existingRow?.data as any).entries]
      : [];

    const idx = entries.findIndex(e => e.studentId === params.studentId);
    const prev = idx >= 0 ? entries[idx] : null;
    const wins = (prev?.wins || 0) + (params.won ? 1 : 0);
    const losses = (prev?.losses || 0) + (params.won ? 0 : 1);
    const captures = (prev?.captures || 0) + params.captures;
    const prevBest = prev?.bestTimeMs;
    const bestTimeMs =
      params.won && params.durationMs && params.durationMs > 0
        ? prevBest
          ? Math.min(prevBest, params.durationMs)
          : params.durationMs
        : prevBest;
    const score = wins * 100 + captures * 5 - losses * 15;

    const updated: ChessRankingEntry = {
      studentId: params.studentId,
      studentName: params.studentName,
      classId: params.classId,
      photoURL: params.photoURL,
      wins,
      losses,
      captures,
      bestTimeMs,
      score: Math.max(0, score),
      updatedAt: new Date().toISOString(),
    };

    if (idx >= 0) entries[idx] = updated;
    else entries.push(updated);

    entries.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      const aTime = a.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
      const bTime = b.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
      return b.score - a.score;
    });
    const trimmed = entries.slice(0, 50);

    if (existingRow?.id) {
      await supabase.from('system_collections').update({ data: { entries: trimmed } }).eq('id', existingRow.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'chess_rankings',
        doc_id: docId,
        tenant_id: params.tenantId || null,
        data: { entries: trimmed },
      });
    }
  } catch (err) {
    console.error('Erro ao salvar ranking de Xadrez:', err);
  }
}

export async function fetchChessRanking(tenantId?: string | null): Promise<ChessRankingEntry[]> {
  try {
    let q = supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'chess_rankings')
      .eq('doc_id', 'chess_top');
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q.limit(1);
    const entries = (data?.[0]?.data as any)?.entries;
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

export async function recordRubikBestTime(params: {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  category: RubikCategory;
  timeMs: number;
  moves: number;
  tenantId?: string | null;
}): Promise<boolean> {
  if (!params.studentId || params.timeMs <= 0) return false;
  const docId = `rubik_top_${params.category}`;
  try {
    let q = supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', 'rubik_rankings')
      .eq('doc_id', docId);
    if (params.tenantId) q = q.eq('tenant_id', params.tenantId);

    const { data: rows } = await q.limit(1);
    const existingRow = rows?.[0];
    const entries: RubikRankingEntry[] = Array.isArray((existingRow?.data as any)?.entries)
      ? [...(existingRow?.data as any).entries]
      : [];

    const idx = entries.findIndex(e => e.studentId === params.studentId);
    let isNewRecord = true;
    if (idx >= 0) {
      if (params.timeMs >= entries[idx].bestTimeMs) {
        isNewRecord = false;
      } else {
        entries[idx] = {
          studentId: params.studentId,
          studentName: params.studentName,
          classId: params.classId,
          photoURL: params.photoURL,
          category: params.category,
          bestTimeMs: params.timeMs,
          moves: params.moves,
          updatedAt: new Date().toISOString(),
        };
      }
    } else {
      entries.push({
        studentId: params.studentId,
        studentName: params.studentName,
        classId: params.classId,
        photoURL: params.photoURL,
        category: params.category,
        bestTimeMs: params.timeMs,
        moves: params.moves,
        updatedAt: new Date().toISOString(),
      });
    }

    if (!isNewRecord) return false;

    entries.sort((a, b) => a.bestTimeMs - b.bestTimeMs);
    const top10 = entries.slice(0, 10);

    if (existingRow?.id) {
      await supabase.from('system_collections').update({ data: { entries: top10 } }).eq('id', existingRow.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'rubik_rankings',
        doc_id: docId,
        tenant_id: params.tenantId || null,
        data: { entries: top10 },
      });
    }
    return true;
  } catch (err) {
    console.error('Erro ao salvar ranking do Cubo Mágico:', err);
    return false;
  }
}

export async function fetchRubikRanking(category: RubikCategory, tenantId?: string | null): Promise<RubikRankingEntry[]> {
  try {
    let q = supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'rubik_rankings')
      .eq('doc_id', `rubik_top_${category}`);
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q.limit(1);
    const entries = (data?.[0]?.data as any)?.entries;
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

export async function recordBoardMatchResult(params: {
  studentId: string;
  studentName: string;
  classId?: string;
  photoURL?: string;
  won: boolean;
  netWorth: number;
  cash?: number;
  durationMs?: number;
  propertiesOwned: number;
  totalBuildings?: number;
  housesBuilt: number;
  hotelsBuilt: number;
  shoppingsBuilt: number;
  tenantId?: string | null;
}): Promise<void> {
  if (!params.studentId) return;
  const docId = 'board_top';
  try {
    let q = supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', 'board_rankings')
      .eq('doc_id', docId);
    if (params.tenantId) q = q.eq('tenant_id', params.tenantId);

    const { data: rows } = await q.limit(1);
    const existingRow = rows?.[0];
    const entries: BoardRankingEntry[] = Array.isArray((existingRow?.data as any)?.entries)
      ? [...(existingRow?.data as any).entries]
      : [];

    const idx = entries.findIndex(e => e.studentId === params.studentId);
    const prev = idx >= 0 ? entries[idx] : null;
    const wins = (prev?.wins || 0) + (params.won ? 1 : 0);
    const bestNetWorth = Math.max(prev?.bestNetWorth || 0, Math.round(params.netWorth));
    const prevBestTime = prev?.bestTimeMs;
    const bestTimeMs =
      params.won && params.durationMs && params.durationMs > 0
        ? prevBestTime
          ? Math.min(prevBestTime, params.durationMs)
          : params.durationMs
        : prevBestTime;

    const updated: BoardRankingEntry = {
      studentId: params.studentId,
      studentName: params.studentName,
      classId: params.classId,
      photoURL: params.photoURL,
      wins,
      bestNetWorth,
      bestCash: Math.max(prev?.bestCash || 0, Math.round(params.cash ?? params.netWorth)),
      bestTimeMs,
      propertiesOwned: Math.max(prev?.propertiesOwned || 0, params.propertiesOwned),
      totalBuildings: Math.max(prev?.totalBuildings || 0, params.totalBuildings ?? 0),
      housesBuilt: (prev?.housesBuilt || 0) + params.housesBuilt,
      hotelsBuilt: (prev?.hotelsBuilt || 0) + params.hotelsBuilt,
      shoppingsBuilt: (prev?.shoppingsBuilt || 0) + params.shoppingsBuilt,
      updatedAt: new Date().toISOString(),
    };

    if (idx >= 0) entries[idx] = updated;
    else entries.push(updated);

    entries.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.bestNetWorth !== a.bestNetWorth) return b.bestNetWorth - a.bestNetWorth;
      const aTime = a.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
      const bTime = b.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });
    const trimmed = entries.slice(0, 50);

    if (existingRow?.id) {
      await supabase.from('system_collections').update({ data: { entries: trimmed } }).eq('id', existingRow.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'board_rankings',
        doc_id: docId,
        tenant_id: params.tenantId || null,
        data: { entries: trimmed },
      });
    }
  } catch (err) {
    console.error('Erro ao salvar ranking do Banco Imobiliário:', err);
  }
}

export async function fetchBoardRanking(tenantId?: string | null): Promise<BoardRankingEntry[]> {
  try {
    let q = supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'board_rankings')
      .eq('doc_id', 'board_top');
    if (tenantId) q = q.eq('tenant_id', tenantId);
    const { data } = await q.limit(1);
    const entries = (data?.[0]?.data as any)?.entries;
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

export function formatStopwatchMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((ms % 1000) / 10);
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}
