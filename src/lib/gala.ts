import { supabase } from './supabase';
import type { UserData } from '../contexts/AuthContext';
import type { RankDef } from './ranks';
import { normalizeForComparison } from './nameValidation';

export type GalaOrderMode = 'alpha' | 'xp_desc';
export type GalaBestOfYearOrderMode = 'class_desc' | 'class_asc' | 'medal_asc' | 'medal_desc';
export type GalaBestOfYearStudentSort = 'alpha' | 'score_desc' | 'score_asc';
export type GalaProgramBlockId = 'melhores' | 'redacao' | 'adventure' | 'superacao' | 'lendarios' | 'top_ranking' | 'especial';
export type GalaCategoryTextKey = 'lendarios' | 'melhores' | 'redacao' | 'adventure' | 'superacao';
export interface GalaCategoryTextConfig {
  subtitle?: string;
  body?: string;
}

export const DEFAULT_GALA_CATEGORY_TEXTS: Record<GalaCategoryTextKey, { subtitle: string; body: string }> = {
  lendarios: {
    subtitle: 'Pelo seu desempenho',
    body: 'Durante o ano letivo você atingiu a meta requerida para se tornar LENDÁRIO, conquistando o total de',
  },
  melhores: {
    subtitle: 'Pelo seu desempenho',
    body: 'Durante o ano letivo você alcançou resultados que te colocaram entre os destaques.',
  },
  redacao: {
    subtitle: 'Pelo destaque no Concurso de Redação',
    body: 'Você se destacou entre os participantes do Concurso de Redação do Colégio.',
  },
  adventure: {
    subtitle: 'Pelo destaque no Projeto Adventure School',
    body: 'Você representou nossa escola e se destacou entre várias unidades escolares no Adventure School.',
  },
  superacao: {
    subtitle: 'Pela sua dedicação e superação',
    body: 'Durante o ano letivo você demonstrou esforço, perseverança e uma evolução inspiradora em sua jornada.',
  },
};
export type GalaAudioStorageKey = 'moment1' | 'moment2' | 'redacao' | 'adventure' | 'superacao' | 'especial';
export type GalaMusicKey = 'lendarios' | 'melhores' | 'redacao' | 'adventure' | 'superacao' | 'especial';

export const DEFAULT_GALA_PROGRAM_ORDER: GalaProgramBlockId[] = [
  'melhores',
  'redacao',
  'adventure',
  'superacao',
  'lendarios',
  'top_ranking',
  'especial',
];

export interface GalaBestStudentEntry {
  studentId: string;
  medalLabel: string; // Ex: "Medalha de Ouro", "Troféu Destaque", etc.
  boletimAverage?: string; // Ex: "9,5" ou "9.5" (opcional)
  subject?: string; // Ex: "Português", "Matemática", "Ensino Religioso" (Adventure School)
  customPhotoUrl?: string;
}

export interface GalaSpecialMedalEntry {
  id: string;
  studentId?: string;
  name: string;
  subtitle?: string; // Ex: "9º ano"
  photoUrl?: string;
}

export interface GalaExtraStudent {
  id: string;
  name: string;
  className: string;
  photoUrl?: string;
}

export interface GalaConfig {
  schoolArticle?: 'A' | 'O' | '';
  schoolName: string;
  year: string;
  topRankingSubtitle: string;
  melhoresTitle?: string; // Editável: ex "Melhores do Ano", "Destaques do Ano"
  redacaoTitle?: string;
  adventureTitle?: string;
  superacaoTitle?: string;
  legendaryMinXp: number; // 0 = usar o minXp da patente "Lendário"
  orderMode: GalaOrderMode;
  bestOfYearOrderMode?: GalaBestOfYearOrderMode;
  bestOfYearStudentSort?: GalaBestOfYearStudentSort;
  suspenseMode: boolean;
  includedClassIds: string[]; // vazio = todas as turmas
  excludedLegendaryIds: string[]; // alunos excluídos manualmente do momento 1
  extraLegendaryIds: string[]; // alunos incluídos manualmente no momento 1
  extraStudents?: GalaExtraStudent[]; // alunos só da Gala (4º ao 9º ano, sem login)
  customPhotos: Record<string, string>; // studentId -> url/dataUrl customizada
  customPhotosByName?: Record<string, string>; // base única por nome normalizado -> url/dataUrl
  specialMedals: GalaSpecialMedalEntry[];
  bestOfYear: Record<string, GalaBestStudentEntry>; // studentId -> entry
  redacaoAwards?: Record<string, GalaBestStudentEntry>; // Concurso de Redação
  adventureAwards?: Record<string, GalaBestStudentEntry>; // Adventure School
  superacaoAwards?: Record<string, GalaBestStudentEntry>; // Superação
  awardLayoutModes?: Partial<Record<'redacao' | 'adventure' | 'superacao', 'individual' | 'grid'>>;
  categoryTexts?: Partial<Record<GalaCategoryTextKey, GalaCategoryTextConfig>>;
  programOrder?: GalaProgramBlockId[];
  enabledProgramBlocks?: Partial<Record<GalaProgramBlockId, boolean>>;
  musicMoment1Url?: string;
  musicMoment2Url?: string;
  musicRedacaoUrl?: string;
  musicAdventureUrl?: string;
  musicSuperacaoUrl?: string;
  musicEspecialUrl?: string;
  updatedAt?: string;
}

export const DEFAULT_MEDAL_OPTIONS = [
  'Medalha de Bronze',
  'Medalha de Prata',
  'Medalha de Ouro',
  'Medalha de Diamante',
];

export function createDefaultGalaConfig(schoolName = 'Colégio Adventista de Ibiúna', legendaryMinXp = 10000): GalaConfig {
  const defaultArticle: 'A' | 'O' = /^(colégio|colegio|instituto|centro|liceu)/i.test(schoolName.trim()) ? 'O' : 'A';
  return {
    schoolArticle: defaultArticle,
    schoolName,
    year: String(new Date().getFullYear()),
    topRankingSubtitle: '6º AO 9º ANO',
    melhoresTitle: 'Melhores do Ano',
    redacaoTitle: 'Concurso de Redação',
    adventureTitle: 'Adventure School',
    superacaoTitle: 'Superação',
    legendaryMinXp,
    orderMode: 'alpha',
    bestOfYearOrderMode: 'class_desc',
    bestOfYearStudentSort: 'alpha',
    suspenseMode: true,
    includedClassIds: [],
    excludedLegendaryIds: [],
    extraLegendaryIds: [],
    extraStudents: [],
    customPhotos: {},
    customPhotosByName: {},
    specialMedals: [],
    bestOfYear: {},
    redacaoAwards: {},
    adventureAwards: {},
    superacaoAwards: {},
    programOrder: [...DEFAULT_GALA_PROGRAM_ORDER],
    enabledProgramBlocks: {
      melhores: true,
      redacao: true,
      adventure: true,
      superacao: true,
      lendarios: true,
      top_ranking: true,
      especial: true,
    },
    musicMoment1Url: '',
    musicMoment2Url: '',
    musicRedacaoUrl: '',
    musicAdventureUrl: '',
    musicSuperacaoUrl: '',
    musicEspecialUrl: '',
  };
}

export type GalaSlideType =
  | 'intro_school'
  | 'intro_lendarios'
  | 'class_title_lendarios'
  | 'student_lendario'
  | 'class_highlights'
  | 'top_ranking_title'
  | 'top_ranking_summary'
  | 'special_medal_title'
  | 'special_medal_list'
  | 'intro_melhores'
  | 'class_title_melhores'
  | 'student_melhor'
  | 'intro_redacao'
  | 'class_title_redacao'
  | 'student_redacao'
  | 'intro_adventure'
  | 'class_title_adventure'
  | 'student_adventure'
  | 'intro_superacao'
  | 'class_title_superacao'
  | 'student_superacao'
  | 'award_grid_summary'
  | 'closing_title'
  | 'closing_thanks';

export interface GalaStudentItem {
  id: string;
  name: string;
  photoUrl: string;
  xp: number;
  classId: string;
  className: string;
  medalLabel?: string;
  boletimAverage?: string;
  subject?: string;
  avatarConfig?: any;
}

export interface GalaClassTopItem {
  classId: string;
  className: string;
  topStudents: GalaStudentItem[];
}

export interface GalaSlide {
  id: string;
  index: number;
  type: GalaSlideType;
  moment: 1 | 2; // 1 = Lendários, 2 = Melhores/Redação/Adventure
  musicKey?: GalaMusicKey;
  transition: 'warp' | 'morph' | 'fade';
  classId?: string;
  className?: string;
  classColor?: string;
  schoolName?: string;
  subtitle?: string;
  sectionTitle?: string;
  hasCertificate?: boolean;
  student?: GalaStudentItem;
  topStudents?: GalaStudentItem[];
  classTops?: GalaClassTopItem[];
  specialMedals?: GalaSpecialMedalEntry[];
  gridStudents?: GalaStudentItem[];
  gridPageIndex?: number;
  gridTotalPages?: number;
}

const LOCAL_STORAGE_KEY_PREFIX = 'math_mastery_gala_config_';

const GALA_CONFIG_IDB_NAME = 'math_mastery_gala_config_db';
const GALA_CONFIG_IDB_STORE = 'configs';

function openConfigDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(GALA_CONFIG_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(GALA_CONFIG_IDB_STORE)) {
        req.result.createObjectStore(GALA_CONFIG_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveGalaConfigToIdb(tenantId: string, payload: GalaConfig): Promise<void> {
  try {
    const db = await openConfigDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(GALA_CONFIG_IDB_STORE, 'readwrite');
      tx.objectStore(GALA_CONFIG_IDB_STORE).put(payload, tenantId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

async function loadGalaConfigFromIdb(tenantId: string): Promise<Partial<GalaConfig> | null> {
  try {
    const db = await openConfigDb();
    return await new Promise<Partial<GalaConfig> | null>((resolve, reject) => {
      const tx = db.transaction(GALA_CONFIG_IDB_STORE, 'readonly');
      const req = tx.objectStore(GALA_CONFIG_IDB_STORE).get(tenantId);
      req.onsuccess = () => resolve((req.result as Partial<GalaConfig>) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

const GALA_PHOTOS_IDB_NAME = 'math_mastery_gala_photos_db';
const GALA_PHOTOS_IDB_STORE = 'photos';

function openPhotosDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(GALA_PHOTOS_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(GALA_PHOTOS_IDB_STORE)) {
        req.result.createObjectStore(GALA_PHOTOS_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function savePhotoToIdb(tenantId: string, normName: string, dataUrl: string): Promise<void> {
  try {
    const db = await openPhotosDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(GALA_PHOTOS_IDB_STORE, 'readwrite');
      tx.objectStore(GALA_PHOTOS_IDB_STORE).put(dataUrl, `${tenantId}::${normName}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

async function loadAllPhotosFromIdb(tenantId: string): Promise<Record<string, string>> {
  try {
    const db = await openPhotosDb();
    return await new Promise<Record<string, string>>((resolve) => {
      const result: Record<string, string> = {};
      const prefix = `${tenantId}::`;
      const tx = db.transaction(GALA_PHOTOS_IDB_STORE, 'readonly');
      const req = tx.objectStore(GALA_PHOTOS_IDB_STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(result);
          return;
        }
        const k = String(cursor.key || '');
        if (k.startsWith(prefix) && typeof cursor.value === 'string') {
          result[k.slice(prefix.length)] = cursor.value;
        }
        cursor.continue();
      };
      req.onerror = () => resolve(result);
    });
  } catch {
    return {};
  }
}

export async function saveGalaStudentPhoto(
  tenantId: string,
  studentName: string,
  studentId: string,
  dataUrl: string
): Promise<boolean> {
  if (!tenantId || !dataUrl) return false;
  const normName = normalizeForComparison(studentName || '') || studentId;
  await savePhotoToIdb(tenantId, normName, dataUrl);

  const safeSlug = normName.replace(/[^a-z0-9]+/g, '_').slice(0, 60);
  const docId = `photo_${tenantId.replace(/[^a-zA-Z0-9_-]/g, '_')}_${safeSlug}`;
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', 'gala_student_photos')
      .eq('doc_id', docId)
      .maybeSingle();

    const payload = { normName, studentId, studentName, dataUrl, updatedAt: new Date().toISOString() };
    if (existing?.id) {
      const { error } = await supabase
        .from('system_collections')
        .update({ data: payload, tenant_id: tenantId })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('system_collections')
        .insert({
          collection_name: 'gala_student_photos',
          doc_id: docId,
          tenant_id: tenantId,
          data: payload,
        });
      if (error) throw error;
    }
    return true;
  } catch (err) {
    console.warn('Erro ao salvar foto individual no Supabase:', err);
    return false;
  }
}

export async function loadGalaStudentPhotos(tenantId: string): Promise<Record<string, string>> {
  if (!tenantId) return {};
  const idbPhotos = await loadAllPhotosFromIdb(tenantId);
  const merged: Record<string, string> = { ...idbPhotos };
  try {
    const { data, error } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'gala_student_photos')
      .eq('tenant_id', tenantId);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const d = row.data as any;
        if (d?.normName && d?.dataUrl) {
          merged[d.normName] = d.dataUrl;
          savePhotoToIdb(tenantId, d.normName, d.dataUrl);
        }
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar fotos individuais da Gala:', err);
  }
  return merged;
}

export async function loadGalaConfig(tenantId: string, defaultSchoolName?: string, defaultMinXp?: number): Promise<GalaConfig> {
  const fallback = createDefaultGalaConfig(defaultSchoolName || 'Escola Adventista de Ibiúna', defaultMinXp || 10000);
  if (!tenantId) return fallback;

  const docId = `gala_${tenantId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [idbCached, individualPhotos] = await Promise.all([
    loadGalaConfigFromIdb(tenantId),
    loadGalaStudentPhotos(tenantId),
  ]);
  let lsCached: Partial<GalaConfig> | null = null;
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${tenantId}`);
    if (raw) lsCached = JSON.parse(raw) as Partial<GalaConfig>;
  } catch {}

  const pickNewestLocal = (): Partial<GalaConfig> | null => {
    if (idbCached?.updatedAt && lsCached?.updatedAt) {
      return idbCached.updatedAt >= lsCached.updatedAt ? idbCached : lsCached;
    }
    return idbCached || lsCached;
  };

  const attachPhotos = (cfg: GalaConfig): GalaConfig => ({
    ...cfg,
    customPhotosByName: {
      ...(cfg.customPhotosByName || {}),
      ...individualPhotos,
    },
  });

  try {
    const { data, error } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'gala_config')
      .eq('doc_id', docId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (!error && data?.data) {
      const remote = { ...fallback, ...(data.data as Partial<GalaConfig>) };
      const newestLocal = pickNewestLocal();
      if (newestLocal?.updatedAt && (!remote.updatedAt || newestLocal.updatedAt > remote.updatedAt)) {
        return attachPhotos({ ...fallback, ...newestLocal });
      }
      await saveGalaConfigToIdb(tenantId, remote);
      try {
        localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${tenantId}`, JSON.stringify(remote));
      } catch {}
      return attachPhotos(remote);
    }
  } catch (err) {
    console.warn('Erro ao carregar configuração da Gala do Supabase:', err);
  }

  const newestLocal = pickNewestLocal();
  if (newestLocal) {
    return attachPhotos({ ...fallback, ...newestLocal });
  }

  return attachPhotos(fallback);
}

export async function saveGalaConfig(tenantId: string, config: GalaConfig): Promise<boolean> {
  if (!tenantId) return false;
  const payload: GalaConfig = { ...config, updatedAt: new Date().toISOString() };

  await saveGalaConfigToIdb(tenantId, payload);
  try {
    localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${tenantId}`, JSON.stringify(payload));
  } catch {}

  const docId = `gala_${tenantId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  try {
    const syncToSupabase = async (): Promise<boolean> => {
      const { data: existing } = await supabase
        .from('system_collections')
        .select('id')
        .eq('collection_name', 'gala_config')
        .eq('doc_id', docId)
        .maybeSingle();

      if (existing?.id) {
        const { error } = await supabase
          .from('system_collections')
          .update({ data: payload, tenant_id: tenantId })
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('system_collections')
          .insert({
            collection_name: 'gala_config',
            doc_id: docId,
            tenant_id: tenantId,
            data: payload,
          });
        if (error) throw error;
      }
      return true;
    };

    const timeout = new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 25000));
    return await Promise.race([syncToSupabase(), timeout]);
  } catch (err) {
    console.error('Erro ao salvar configuração da Gala no Supabase:', err);
    return false;
  }
}

// ============================================================================
// IndexedDB para áudios locais da Gala (evita pesar no Git ou no banco)
// ============================================================================
const IDB_NAME = 'math_mastery_gala_audio';
const IDB_STORE = 'audio_files';

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function uploadGalaAudioToSupabase(
  tenantId: string,
  key: GalaAudioStorageKey,
  file: File
): Promise<string | null> {
  if (!tenantId || !file) return null;
  try {
    const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = (file.name.split('.').pop() || 'mp3').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp3';
    const filePath = `gala-audio/${safeTenant}/${key}_${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('uploads')
      .upload(filePath, file, {
        cacheControl: '3600',
        contentType: file.type || 'audio/mpeg',
        upsert: true,
      });
    if (error) {
      console.warn('Erro ao enviar trilha sonora para o Supabase Storage:', error);
      return null;
    }
    const { data } = supabase.storage.from('uploads').getPublicUrl(filePath);
    return data?.publicUrl || null;
  } catch (err) {
    console.warn('Erro ao enviar trilha sonora para o Supabase Storage:', err);
    return null;
  }
}

export async function saveGalaLocalAudio(key: GalaAudioStorageKey, file: File): Promise<string> {
  const db = await openAudioDb();
  const buffer = await file.arrayBuffer();
  const record = { name: file.name, type: file.type || 'audio/mpeg', buffer };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(record, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return file.name;
}

export async function loadGalaLocalAudio(key: GalaAudioStorageKey): Promise<{ name: string; url: string } | null> {
  try {
    const db = await openAudioDb();
    const record = await new Promise<any>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!record || !record.buffer) return null;
    const blob = new Blob([record.buffer], { type: record.type || 'audio/mpeg' });
    return { name: record.name || `${key}.mp3`, url: URL.createObjectURL(blob) };
  } catch {
    return null;
  }
}

export async function deleteGalaLocalAudio(key: GalaAudioStorageKey): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

// ============================================================================
// Resolução da meta de XP para Lendário e construção dos slides
// ============================================================================
export function resolveLegendaryMinXp(_config: GalaConfig, ranks: RankDef[]): number {
  const legendaryRank = ranks.find(r => r.name.toLowerCase().includes('lend'));
  if (legendaryRank && legendaryRank.minXp > 0) return legendaryRank.minXp;
  if (_config.legendaryMinXp && _config.legendaryMinXp > 0) return _config.legendaryMinXp;
  return 10000;
}

export function formatXpPtBr(xp: number): string {
  return Math.round(xp).toLocaleString('pt-BR');
}

function getClassSortWeight(name: string): [number, number, string] {
  const lower = (name || '').toLowerCase().trim();
  if (lower.includes('maternal')) return [0, 0, lower];
  if (lower.includes('pré i') && !lower.includes('pré ii')) return [0, 1, lower];
  if (lower.includes('pré ii')) return [0, 2, lower];
  if (lower.includes('infantil')) return [0, 3, lower];
  const emMatch = lower.match(/^(\d+)\s*[º°]?\s*em\b/);
  if (emMatch) return [2, parseInt(emMatch[1], 10), lower];
  const anoMatch = lower.match(/^(\d+)\s*[º°]?\s*ano\b/);
  if (anoMatch) return [1, parseInt(anoMatch[1], 10), lower];
  return [3, 999, lower];
}

export function sortClassesNaturally<T extends { name: string }>(classes: T[]): T[] {
  return [...classes].sort((a, b) => {
    const [ga, na, sa] = getClassSortWeight(a.name);
    const [gb, nb, sb] = getClassSortWeight(b.name);
    if (ga !== gb) return ga - gb;
    if (na !== nb) return na - nb;
    return sa.localeCompare(sb, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });
}

export function buildClassCodeDisplayMap(rawCodes: string[]): Record<string, string> {
  const uniqueCodes = Array.from(new Set(rawCodes.map(c => (c || '').trim()).filter(Boolean)));
  const shiftOrder = (s: string) => (s === 'MA' ? 0 : s === 'TA' ? 1 : s === 'NA' || s === 'NO' ? 2 : 3);

  interface ParsedCode {
    raw: string;
    groupKey: string;
    baseName: string;
    explicitLetter: string;
    shift: string;
    isEm: boolean;
  }

  const parsed: ParsedCode[] = [];
  const groups = new Map<string, ParsedCode[]>();

  for (const raw of uniqueCodes) {
    const upper = raw.toUpperCase().replace(/\s+/g, '');
    let item: ParsedCode | null = null;

    const einfa = upper.match(/^EINFA(\d{2})([A-Z])?(MA|TA|NA|NO)?$/);
    if (einfa) {
      const num = einfa[1];
      const baseName = num === '03' ? 'Maternal' : num === '04' ? 'Pré I' : num === '05' ? 'Pré II' : `Infantil ${parseInt(num, 10)}`;
      item = {
        raw,
        groupKey: `EINFA_${num}`,
        baseName,
        explicitLetter: einfa[2] || '',
        shift: einfa[3] || '',
        isEm: false,
      };
    }

    const efund = !item ? upper.match(/^EFUND(\d{2})([A-Z])?(MA|TA|NA|NO)?$/) : null;
    if (efund) {
      const num = efund[1];
      const baseName = `${parseInt(num, 10)}º ano`;
      item = {
        raw,
        groupKey: `EFUND_${num}`,
        baseName,
        explicitLetter: efund[2] || '',
        shift: efund[3] || '',
        isEm: false,
      };
    }

    const em = !item ? upper.match(/^EM(\d{2})(.*?)(MA|TA|NA|NO)?$/) : null;
    if (em) {
      const num = em[1];
      const middle = em[2] || '';
      const shift = em[3] || '';
      let track = '';
      let explicitLetter = '';
      if (middle.length === 1) {
        explicitLetter = middle;
      } else if (middle.length === 2) {
        track = middle;
      } else if (middle.length >= 3) {
        track = middle.slice(0, 2);
        explicitLetter = middle.slice(2, 3);
      }
      const baseName = `${parseInt(num, 10)}º EM${track ? ' ' + track : ''}`;
      item = {
        raw,
        groupKey: `EM_${num}_${track}`,
        baseName,
        explicitLetter,
        shift,
        isEm: true,
      };
    }

    if (item) {
      parsed.push(item);
      if (!groups.has(item.groupKey)) groups.set(item.groupKey, []);
      groups.get(item.groupKey)!.push(item);
    }
  }

  const map: Record<string, string> = {};
  for (const raw of uniqueCodes) {
    map[raw] = raw;
  }

  for (const [, items] of groups.entries()) {
    const sorted = [...items].sort((a, b) => {
      const sa = shiftOrder(a.shift);
      const sb = shiftOrder(b.shift);
      if (sa !== sb) return sa - sb;
      return a.raw.localeCompare(b.raw);
    });

    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    sorted.forEach((item, idx) => {
      if (item.explicitLetter) {
        map[item.raw] = `${item.baseName} ${item.explicitLetter}`;
      } else if (sorted.length === 1 && !item.isEm) {
        map[item.raw] = item.baseName;
      } else {
        map[item.raw] = `${item.baseName} ${letters[idx] || String(idx + 1)}`;
      }
    });
  }

  return map;
}

export function isStudentLegendary(student: UserData, minXp: number, config: GalaConfig): boolean {
  if (config.excludedLegendaryIds?.includes(student.uid)) return false;
  if (config.extraLegendaryIds?.includes(student.uid)) return true;
  const xp = student.xp || 0;
  const rankStr = (student.rank || '').toLowerCase();
  return xp >= minXp || rankStr.includes('lend');
}

export function createInitialsAvatarSvg(name: string): string {
  const parts = (name || 'A').trim().split(/\s+/);
  const initials = (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#1e293b"/><circle cx="128" cy="128" r="120" fill="none" stroke="#A97B34" stroke-width="6"/><text x="128" y="146" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="86" font-weight="700" fill="#F7E99C">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function resolveStudentPhoto(student: UserData, config: GalaConfig): string {
  const custom = config.customPhotos?.[student.uid];
  if (custom) return custom;
  const normName = normalizeForComparison(student.name || '');
  if (normName && config.customPhotosByName?.[normName]) {
    return config.customPhotosByName[normName];
  }
  const bestCustom = config.bestOfYear?.[student.uid]?.customPhotoUrl;
  if (bestCustom) return bestCustom;
  if (student.photoURL) return student.photoURL;
  return createInitialsAvatarSvg(student.name || 'Aluno');
}

export function resolveClassColor(className: string, dbColor?: string): string {
  if (dbColor && dbColor.trim()) return dbColor;
  const lower = (className || '').toLowerCase();
  if (lower.includes('4')) return '#7c3aed';
  if (lower.includes('5')) return '#d97706';
  if (lower.includes('7')) return '#C81E1E';
  if (lower.includes('8')) return '#059669';
  if (lower.includes('9')) return '#111111';
  return '#00449E';
}

export function mergeGalaClassesAndStudents(
  config: GalaConfig,
  allUsers: UserData[],
  schoolClasses: { id: string; name: string; color?: string }[]
): {
  mergedStudents: UserData[];
  mergedClasses: { id: string; name: string; color?: string }[];
} {
  const extraList = config.extraStudents || [];
  const mergedClasses = [...schoolClasses];
  const existingNames = new Set(mergedClasses.map(c => c.name.trim().toLowerCase()));
  const existingIds = new Set(mergedClasses.map(c => c.id));

  for (const ex of extraList) {
    const cname = (ex.className || '').trim();
    if (!cname) continue;
    if (!existingNames.has(cname.toLowerCase()) && !existingIds.has(cname)) {
      mergedClasses.push({
        id: cname,
        name: cname,
        color: resolveClassColor(cname),
      });
      existingNames.add(cname.toLowerCase());
      existingIds.add(cname);
    }
  }

  const extraUsers: UserData[] = extraList.map(ex => {
    const matchedCls = mergedClasses.find(
      c => c.id === ex.className || c.name.trim().toLowerCase() === (ex.className || '').trim().toLowerCase()
    );
    return {
      uid: ex.id,
      name: ex.name,
      role: 'student',
      classId: matchedCls ? matchedCls.id : ex.className,
      xp: 0,
      photoURL: ex.photoUrl || config.customPhotos?.[ex.id] || '',
      email: '',
    } as UserData;
  });

  return {
    mergedStudents: [...allUsers, ...extraUsers],
    mergedClasses: sortClassesNaturally(mergedClasses),
  };
}

export function isProgramBlockEnabled(config: GalaConfig, blockId: GalaProgramBlockId): boolean {
  return config.enabledProgramBlocks?.[blockId] !== false;
}

export function buildGalaSlides(
  config: GalaConfig,
  allUsers: UserData[],
  schoolClasses: { id: string; name: string; color?: string }[],
  ranks: RankDef[],
  onlyBlock?: GalaProgramBlockId
): GalaSlide[] {
  const slides: GalaSlide[] = [];
  const minXp = resolveLegendaryMinXp(config, ranks);

  const { mergedStudents, mergedClasses } = mergeGalaClassesAndStudents(config, allUsers, schoolClasses);
  const studentsOnly = mergedStudents.filter(u => u.role === 'student');
  const activeClasses = sortClassesNaturally(
    config.includedClassIds.length > 0
      ? mergedClasses.filter(c => config.includedClassIds.includes(c.id))
      : mergedClasses
  );

  const toItem = (u: UserData, className: string): GalaStudentItem => ({
    id: u.uid,
    name: u.name || 'Aluno',
    photoUrl: resolveStudentPhoto(u, config),
    xp: u.xp || 0,
    classId: u.classId || '',
    className,
    avatarConfig: u.avatarConfig,
  });

  const sortStudents = (list: GalaStudentItem[]) => {
    if (config.orderMode === 'xp_desc') {
      return [...list].sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name, 'pt-BR'));
    }
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };

  // 1. Abertura Institucional (exibida apenas na apresentação completa, pulada na visualização isolada por categoria)
  if (!onlyBlock) {
    slides.push({
      id: 'intro_school',
      index: 0,
      type: 'intro_school',
      moment: 1,
      transition: 'fade',
      schoolName: config.schoolName || 'Escola Adventista de Ibiúna',
      subtitle: 'Apresenta',
    });
  }

  // Pré-computa Top Ranking de cada turma para que o bloco "top_ranking" funcione em qualquer posição da ordem
  const classTops: GalaClassTopItem[] = [];
  for (const cls of activeClasses) {
    const classStudents = studentsOnly.filter(s => s.classId === cls.id || s.classId === cls.name);
    const top3 = [...classStudents]
      .filter(s => (s.xp || 0) > 0)
      .sort((a, b) => (b.xp || 0) - (a.xp || 0))
      .slice(0, 3)
      .map(s => toItem(s, cls.name));
    if (top3.length > 0) {
      classTops.push({
        classId: cls.id,
        className: cls.name,
        topStudents: top3,
      });
    }
  }

  // Helper para gerar blocos de premiação (Melhores/Destaques, Concurso de Redação, Adventure School)
  const getMedalWeight = (label: string): number => {
    const l = (label || '').toLowerCase();
    if (l.includes('diamante')) return 4;
    if (l.includes('ouro')) return 3;
    if (l.includes('prata')) return 2;
    if (l.includes('bronze')) return 1;
    return 0;
  };
  const parseAvgNum = (val?: string): number => {
    if (!val) return 0;
    const n = parseFloat(String(val).replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  };

  const appendAwardSection = (
    awardsMap: Record<string, GalaBestStudentEntry> | undefined,
    sectionTitle: string,
    introType: GalaSlideType,
    classType: GalaSlideType,
    studentType: GalaSlideType,
    idPrefix: string,
    musicKey: GalaMusicKey,
    hasCertificate = false,
    awardOrderMode?: GalaBestOfYearOrderMode,
    studentSortMode: GalaBestOfYearStudentSort = 'alpha',
    layoutMode: 'individual' | 'grid' = 'individual',
    superacaoMap?: Record<string, GalaBestStudentEntry>,
    superacaoSectionTitle?: string
  ): boolean => {
    const entries = awardsMap || {};
    const supEntries = superacaoMap || {};
    if (Object.keys(entries).length === 0 && Object.keys(supEntries).length === 0) return false;

    slides.push({
      id: `intro_${idPrefix}`,
      index: 0,
      type: introType,
      moment: 2,
      musicKey,
      transition: 'fade',
      sectionTitle,
      hasCertificate,
    });

    if (layoutMode === 'grid') {
      const gridItems: GalaStudentItem[] = [];
      for (const cls of activeClasses) {
        const inCls = studentsOnly
          .filter(s => (s.classId === cls.id || s.classId === cls.name) && entries[s.uid])
          .map(s => {
            const entry = entries[s.uid];
            return {
              ...toItem(s, cls.name),
              medalLabel: entry.medalLabel || 'Medalha de Ouro',
              boletimAverage: entry.boletimAverage || '',
              subject: entry.subject || '',
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        gridItems.push(...inCls);
      }
      if (gridItems.length === 0) return false;

      const maxPerSlide = 28;
      const totalPages = Math.max(1, Math.ceil(gridItems.length / maxPerSlide));
      for (let p = 0; p < totalPages; p++) {
        slides.push({
          id: `grid_${idPrefix}_${p + 1}`,
          index: 0,
          type: 'award_grid_summary',
          moment: 2,
          musicKey,
          transition: 'morph',
          sectionTitle,
          hasCertificate,
          gridStudents: gridItems.slice(p * maxPerSlide, (p + 1) * maxPerSlide),
          gridPageIndex: p + 1,
          gridTotalPages: totalPages,
        });
      }
      return true;
    }

    const mode = awardOrderMode || 'class_desc';

    if (mode === 'medal_asc' || mode === 'medal_desc') {
      const medalTiers = mode === 'medal_asc'
        ? ['Medalha de Bronze', 'Medalha de Prata', 'Medalha de Ouro', 'Medalha de Diamante']
        : ['Medalha de Diamante', 'Medalha de Ouro', 'Medalha de Prata', 'Medalha de Bronze'];
      const classIndexMap = new Map(activeClasses.map((c, idx) => [c.id, idx]));

      // Pré-indexa os alunos de Superação por turma para intercalar dentro da 1ª faixa (antes dos premiados da mesma turma)
      const superacaoByClassId = new Map<string, GalaStudentItem[]>();
      if (Object.keys(supEntries).length > 0) {
        for (const cls of activeClasses) {
          const inCls = studentsOnly
            .filter(s => (s.classId === cls.id || s.classId === cls.name) && supEntries[s.uid])
            .map(s => {
              const entry = supEntries[s.uid];
              return {
                ...toItem(s, cls.name),
                medalLabel: entry.medalLabel || 'Medalha de Ouro',
                boletimAverage: entry.boletimAverage || '',
                subject: entry.subject || '',
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
          if (inCls.length > 0) {
            superacaoByClassId.set(cls.id, inCls);
          }
        }
      }

      const allAwardItems: Array<{ cls: { id: string; name: string }; student: GalaStudentItem; weight: number }> = [];
      for (const cls of activeClasses) {
        const inCls = studentsOnly
          .filter(s => (s.classId === cls.id || s.classId === cls.name) && entries[s.uid])
          .map(s => {
            const entry = entries[s.uid];
            const medalLabel = entry.medalLabel || 'Medalha de Ouro';
            return {
              cls,
              weight: getMedalWeight(medalLabel),
              student: {
                ...toItem(s, cls.name),
                medalLabel,
                boletimAverage: entry.boletimAverage || '',
                subject: entry.subject || '',
              },
            };
          });
        allAwardItems.push(...inCls);
      }

      const assigned = new Set<string>();
      let superacaoInterleaved = superacaoByClassId.size === 0;

      for (const tierLabel of medalTiers) {
        const tierWeight = getMedalWeight(tierLabel);
        const tierList = allAwardItems
          .filter(item => item.weight === tierWeight && !assigned.has(item.student.id))
          .sort((a, b) => {
            const ciA = classIndexMap.get(a.cls.id) ?? 999;
            const ciB = classIndexMap.get(b.cls.id) ?? 999;
            if (ciA !== ciB) return ciA - ciB;
            if (studentSortMode !== 'alpha') {
              const avgA = parseAvgNum(a.student.boletimAverage);
              const avgB = parseAvgNum(b.student.boletimAverage);
              if (avgA !== avgB) return studentSortMode === 'score_asc' ? avgA - avgB : avgB - avgA;
            }
            return a.student.name.localeCompare(b.student.name, 'pt-BR');
          });
        if (tierList.length === 0 && superacaoInterleaved) continue;
        if (tierList.length === 0 && !superacaoInterleaved) continue;
        tierList.forEach(item => assigned.add(item.student.id));

        slides.push({
          id: `medal_${idPrefix}_${tierWeight}`,
          index: 0,
          type: classType,
          moment: 2,
          musicKey,
          transition: 'morph',
          classId: tierLabel,
          className: tierLabel,
          sectionTitle,
          hasCertificate,
        });

        if (!superacaoInterleaved) {
          superacaoInterleaved = true;
          for (const cls of activeClasses) {
            const supInCls = superacaoByClassId.get(cls.id) || [];
            const tierInCls = tierList.filter(item => item.cls.id === cls.id);
            if (supInCls.length === 0 && tierInCls.length === 0) continue;

            for (const st of supInCls) {
              slides.push({
                id: `${idPrefix}_sup_${cls.id}_${st.id}`,
                index: 0,
                type: 'student_superacao',
                moment: 2,
                musicKey,
                transition: 'morph',
                classId: cls.id,
                className: cls.name,
                sectionTitle: superacaoSectionTitle || 'Superação',
                hasCertificate: false,
                student: st,
              });
            }

            for (const item of tierInCls) {
              slides.push({
                id: `${idPrefix}_${item.cls.id}_${item.student.id}`,
                index: 0,
                type: studentType,
                moment: 2,
                musicKey,
                transition: 'morph',
                classId: item.cls.id,
                className: item.cls.name,
                sectionTitle,
                hasCertificate,
                student: item.student,
              });
            }
          }
        } else {
          for (const item of tierList) {
            slides.push({
              id: `${idPrefix}_${item.cls.id}_${item.student.id}`,
              index: 0,
              type: studentType,
              moment: 2,
              musicKey,
              transition: 'morph',
              classId: item.cls.id,
              className: item.cls.name,
              sectionTitle,
              hasCertificate,
              student: item.student,
            });
          }
        }
      }

      // Caso não tenha havido nenhuma faixa de medalha em bestOfYear, garante que Superação ainda seja emitida por turma
      if (!superacaoInterleaved) {
        for (const cls of activeClasses) {
          const supInCls = superacaoByClassId.get(cls.id) || [];
          for (const st of supInCls) {
            slides.push({
              id: `${idPrefix}_sup_${cls.id}_${st.id}`,
              index: 0,
              type: 'student_superacao',
              moment: 2,
              musicKey,
              transition: 'morph',
              classId: cls.id,
              className: cls.name,
              sectionTitle: superacaoSectionTitle || 'Superação',
              hasCertificate: false,
              student: st,
            });
          }
        }
      }

      const remaining = allAwardItems.filter(item => !assigned.has(item.student.id));
      for (const item of remaining) {
        slides.push({
          id: `${idPrefix}_${item.cls.id}_${item.student.id}`,
          index: 0,
          type: studentType,
          moment: 2,
          musicKey,
          transition: 'morph',
          classId: item.cls.id,
          className: item.cls.name,
          sectionTitle,
          hasCertificate,
          student: item.student,
        });
      }
      return true;
    }

    for (const cls of activeClasses) {
      const superacaoInClass = Object.keys(supEntries).length > 0
        ? studentsOnly
            .filter(s => (s.classId === cls.id || s.classId === cls.name) && supEntries[s.uid])
            .map(s => {
              const entry = supEntries[s.uid];
              return {
                ...toItem(s, cls.name),
                medalLabel: entry.medalLabel || 'Medalha de Ouro',
                boletimAverage: entry.boletimAverage || '',
                subject: entry.subject || '',
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        : [];

      const classAwardStudents = studentsOnly
        .filter(s => (s.classId === cls.id || s.classId === cls.name) && entries[s.uid])
        .map(s => {
          const entry = entries[s.uid];
          return {
            ...toItem(s, cls.name),
            medalLabel: entry.medalLabel || 'Medalha de Ouro',
            boletimAverage: entry.boletimAverage || '',
            subject: entry.subject || '',
          };
        })
        .sort((a, b) => {
          const wA = getMedalWeight(a.medalLabel || '');
          const wB = getMedalWeight(b.medalLabel || '');
          if (wA !== wB) return mode === 'class_asc' ? wA - wB : wB - wA;
          if (studentSortMode !== 'alpha') {
            const avgA = parseAvgNum(a.boletimAverage);
            const avgB = parseAvgNum(b.boletimAverage);
            if (avgA !== avgB) return studentSortMode === 'score_asc' ? avgA - avgB : avgB - avgA;
          }
          return a.name.localeCompare(b.name, 'pt-BR');
        });

      if (superacaoInClass.length === 0 && classAwardStudents.length === 0) continue;

      slides.push({
        id: `class_${idPrefix}_${cls.id}`,
        index: 0,
        type: classType,
        moment: 2,
        musicKey,
        transition: 'morph',
        classId: cls.id,
        className: cls.name,
        sectionTitle,
        hasCertificate,
      });

      // Subcategoria Superação é sempre chamada primeiro dentro de cada turma
      for (const st of superacaoInClass) {
        slides.push({
          id: `${idPrefix}_sup_${cls.id}_${st.id}`,
          index: 0,
          type: 'student_superacao',
          moment: 2,
          musicKey,
          transition: 'morph',
          classId: cls.id,
          className: cls.name,
          sectionTitle: superacaoSectionTitle || 'Superação',
          hasCertificate: false,
          student: st,
        });
      }

      for (const st of classAwardStudents) {
        slides.push({
          id: `${idPrefix}_${cls.id}_${st.id}`,
          index: 0,
          type: studentType,
          moment: 2,
          musicKey,
          transition: 'morph',
          classId: cls.id,
          className: cls.name,
          sectionTitle,
          hasCertificate,
          student: st,
        });
      }
    }
    return true;
  };

  const appendLendarios = () => {
    slides.push({
      id: 'intro_lendarios',
      index: 0,
      type: 'intro_lendarios',
      moment: 1,
      musicKey: 'lendarios',
      transition: 'warp',
      subtitle: 'OS LENDÁRIOS',
    });

    for (const cls of activeClasses) {
      const classStudents = studentsOnly.filter(s => s.classId === cls.id || s.classId === cls.name);
      const legendaries = sortStudents(
        classStudents
          .filter(s => isStudentLegendary(s, minXp, config))
          .map(s => toItem(s, cls.name))
      );

      const top3 = [...classStudents]
        .filter(s => (s.xp || 0) > 0)
        .sort((a, b) => (b.xp || 0) - (a.xp || 0))
        .slice(0, 3)
        .map(s => toItem(s, cls.name));

      if (legendaries.length === 0 && top3.length === 0) continue;

      const clsColor = resolveClassColor(cls.name, cls.color);

      slides.push({
        id: `class_lend_${cls.id}`,
        index: 0,
        type: 'class_title_lendarios',
        moment: 1,
        musicKey: 'lendarios',
        transition: 'morph',
        classId: cls.id,
        className: cls.name,
        classColor: clsColor,
      });

      for (const st of legendaries) {
        slides.push({
          id: `lend_${cls.id}_${st.id}`,
          index: 0,
          type: 'student_lendario',
          moment: 1,
          musicKey: 'lendarios',
          transition: 'fade',
          classId: cls.id,
          className: cls.name,
          classColor: clsColor,
          student: st,
        });
      }

      if (top3.length > 0) {
        slides.push({
          id: `highlights_${cls.id}`,
          index: 0,
          type: 'class_highlights',
          moment: 1,
          musicKey: 'lendarios',
          transition: 'morph',
          classId: cls.id,
          className: cls.name,
          classColor: clsColor,
          topStudents: top3,
        });
      }
    }
  };

  const appendTopRanking = () => {
    if (classTops.length === 0) return;
    slides.push({
      id: 'top_ranking_title',
      index: 0,
      type: 'top_ranking_title',
      moment: 1,
      musicKey: 'lendarios',
      transition: 'morph',
      subtitle: config.topRankingSubtitle || '6º AO 9º ANO',
    });

    slides.push({
      id: 'top_ranking_summary',
      index: 0,
      type: 'top_ranking_summary',
      moment: 1,
      musicKey: 'lendarios',
      transition: 'morph',
      subtitle: config.topRankingSubtitle || '6º AO 9º ANO',
      classTops,
    });
  };

  const appendEspecial = () => {
    if (!config.specialMedals || config.specialMedals.length === 0) return;
    slides.push({
      id: 'special_medal_title',
      index: 0,
      type: 'special_medal_title',
      moment: 1,
      musicKey: 'especial',
      transition: 'morph',
    });

    slides.push({
      id: 'special_medal_list',
      index: 0,
      type: 'special_medal_list',
      moment: 1,
      musicKey: 'especial',
      transition: 'morph',
      specialMedals: config.specialMedals,
    });
  };

  // Monta os blocos na ordem exata configurada pelo usuário (arrastável)
  const rawOrder = config.programOrder && config.programOrder.length > 0 ? config.programOrder : DEFAULT_GALA_PROGRAM_ORDER;
  const fullOrder: GalaProgramBlockId[] = [...rawOrder];
  DEFAULT_GALA_PROGRAM_ORDER.forEach(defId => {
    if (!fullOrder.includes(defId)) fullOrder.push(defId);
  });
  const order: GalaProgramBlockId[] = onlyBlock
    ? [onlyBlock]
    : fullOrder.filter(id => isProgramBlockEnabled(config, id));

  const melhoresTitle = (config.melhoresTitle || 'Melhores do Ano').trim() || 'Melhores do Ano';
  const redacaoTitle = (config.redacaoTitle || 'Concurso de Redação').trim() || 'Concurso de Redação';
  const adventureTitle = (config.adventureTitle || 'Adventure School').trim() || 'Adventure School';
  const superacaoTitle = (config.superacaoTitle || 'Superação').trim() || 'Superação';

  let lastMusicKey: GalaMusicKey = 'melhores';

  for (const blockId of order) {
    if (blockId === 'melhores') {
      const superacaoEnabled = isProgramBlockEnabled(config, 'superacao');
      const added = appendAwardSection(
        config.bestOfYear,
        melhoresTitle,
        'intro_melhores',
        'class_title_melhores',
        'student_melhor',
        'melhores',
        'melhores',
        false,
        config.bestOfYearOrderMode || 'class_desc',
        config.bestOfYearStudentSort || 'alpha',
        'individual',
        superacaoEnabled ? config.superacaoAwards : undefined,
        superacaoTitle
      );
      if (added) lastMusicKey = 'melhores';
    } else if (blockId === 'redacao') {
      const added = appendAwardSection(config.redacaoAwards, redacaoTitle, 'intro_redacao', 'class_title_redacao', 'student_redacao', 'redacao', 'redacao', true, undefined, 'alpha', config.awardLayoutModes?.redacao || 'individual');
      if (added) lastMusicKey = 'redacao';
    } else if (blockId === 'adventure') {
      const added = appendAwardSection(config.adventureAwards, adventureTitle, 'intro_adventure', 'class_title_adventure', 'student_adventure', 'adventure', 'adventure', false, undefined, 'alpha', config.awardLayoutModes?.adventure || 'individual');
      if (added) lastMusicKey = 'adventure';
    } else if (blockId === 'superacao') {
      // Na apresentação completa, Superação já é chamada dentro de Melhores do Ano (1º de cada turma) quando Melhores está ativo.
      // Gera bloco separado na visualização isolada (?block=superacao), se Melhores estiver vazio, ou se Melhores estiver desativado.
      const melhoresActive = isProgramBlockEnabled(config, 'melhores') && Object.keys(config.bestOfYear || {}).length > 0;
      if (onlyBlock === 'superacao' || !melhoresActive) {
        const added = appendAwardSection(config.superacaoAwards, superacaoTitle, 'intro_superacao', 'class_title_superacao', 'student_superacao', 'superacao', 'superacao', false, undefined, 'alpha', config.awardLayoutModes?.superacao || 'individual');
        if (added) lastMusicKey = 'superacao';
      }
    } else if (blockId === 'lendarios') {
      appendLendarios();
      lastMusicKey = 'lendarios';
    } else if (blockId === 'top_ranking') {
      appendTopRanking();
    } else if (blockId === 'especial') {
      appendEspecial();
    }
  }

  // Encerramento com música do último bloco ativo (apenas na apresentação completa)
  if (!onlyBlock) {
    slides.push({
      id: 'closing_thanks',
      index: 0,
      type: 'closing_thanks',
      moment: 2,
      musicKey: lastMusicKey,
      transition: 'morph',
    });
  }

  return slides.map((s, i) => ({ ...s, index: i }));
}
