import { supabase } from './supabase';

export interface SimpleClassInfo {
  id?: string;
  name: string;
  color?: string;
}

function normalizeClassLabel(val: string | null | undefined): string {
  return String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Resolve o registro de turma ativo correspondente a `rawClassName`.
 * Se a turma foi renomeada (ex.: "7º ano" -> "7º ano A" e "7º ano" não existe mais),
 * faz o fallback determinístico para a turma renomeada (preferindo sufixo "A" / "1").
 */
export function resolveClassEntry<T extends SimpleClassInfo>(
  rawClassName: string | null | undefined,
  classes: T[]
): T | null {
  const normRaw = normalizeClassLabel(rawClassName);
  if (!normRaw || !classes || classes.length === 0) return null;

  // 1. Match exato normalizado
  const exact = classes.find(c => normalizeClassLabel(c.name) === normRaw);
  if (exact) return exact;

  // 2. Turma órfã (ex.: "7º ano" renomeada para "7º ano A", ou "7º ano" + criação de "7º ano B")
  const prefixMatches = classes
    .filter(c => {
      const nc = normalizeClassLabel(c.name);
      return nc.startsWith(normRaw + ' ') || nc.startsWith(normRaw + '-');
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  if (prefixMatches.length > 0) {
    const preferred = prefixMatches.find(c => {
      const nc = normalizeClassLabel(c.name);
      return (
        nc === `${normRaw} a` ||
        nc === `${normRaw} 1` ||
        nc === `${normRaw}-a` ||
        nc === `${normRaw} - a`
      );
    });
    return preferred || prefixMatches[0];
  }

  return null;
}

export function resolveClassName(
  rawClassName: string | null | undefined,
  classes: SimpleClassInfo[]
): string {
  const raw = String(rawClassName || '').trim();
  if (!raw) return '';
  const match = resolveClassEntry(raw, classes);
  return match ? match.name : raw;
}

/**
 * Corrige no banco (`users.class_id`) alunos vinculados a uma turma antiga que foi renomeada
 * (ex.: "7º ano" -> "7º ano A") quando a turma antiga não existe mais na escola.
 */
export async function healOrphanStudentClassesInDb(
  tenantId: string,
  classes: SimpleClassInfo[],
  students: { uid?: string; classId?: string | null; role?: string }[]
): Promise<Record<string, string>> {
  if (!tenantId || !classes || classes.length === 0 || !students || students.length === 0) {
    return {};
  }

  const exactSet = new Set(classes.map(c => normalizeClassLabel(c.name)));
  const migrations: Record<string, string> = {};

  for (const st of students) {
    if (st.role && st.role !== 'student') continue;
    const raw = String(st.classId || '').trim();
    if (!raw) continue;
    if (exactSet.has(normalizeClassLabel(raw))) continue;
    const resolved = resolveClassEntry(raw, classes);
    if (resolved && resolved.name !== raw) {
      migrations[raw] = resolved.name;
    }
  }

  const entries = Object.entries(migrations);
  if (entries.length === 0) return {};

  await Promise.all(
    entries.map(([oldName, newName]) =>
      supabase
        .from('users')
        .update({ class_id: newName })
        .eq('tenant_id', tenantId)
        .eq('class_id', oldName)
    )
  );

  return migrations;
}

export function getColorLuminance(hex?: string | null): number | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  let r: number, g: number, b: number;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length === 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  } else {
    return null;
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function isVeryDarkColor(hex?: string | null): boolean {
  const lum = getColorLuminance(hex);
  return lum !== null && lum < 0.16;
}

export function getContrastTextForColor(hex?: string | null): string {
  const lum = getColorLuminance(hex);
  if (lum === null) return '#ffffff';
  return lum > 0.55 ? '#0f172a' : '#ffffff';
}

/**
 * Estilo para badges/pills de turma mantendo a identidade da cor (ex.: preto do 9º ano)
 * com contraste garantido tanto em temas escuros quanto claros.
 */
export function getClassBadgeStyle(color?: string | null, variant: 'solid' | 'soft' = 'solid') {
  const raw = (color || '').trim() || '#64748b';
  const veryDark = isVeryDarkColor(raw);

  if (variant === 'soft') {
    if (veryDark) {
      return {
        background: raw,
        color: '#ffffff',
        border: '1px solid rgba(255, 255, 255, 0.35)',
        textShadow: 'none',
      };
    }
    return {
      background: `${raw}22`,
      color: raw,
      border: `1px solid ${raw}55`,
      textShadow: 'none',
    };
  }

  // solid
  return {
    background: raw,
    color: getContrastTextForColor(raw),
    border: veryDark ? '1px solid rgba(255, 255, 255, 0.38)' : `1px solid ${raw}`,
    textShadow: getContrastTextForColor(raw) === '#ffffff' ? '0 1px 2px rgba(0,0,0,0.45)' : 'none',
  };
}

function getSeriesBaseKey(className: string | null | undefined): string | null {
  const norm = normalizeClassLabel(className);
  if (!norm || !/\d/.test(norm)) return null;
  // Remove sufixo de variação (ex.: "6º ano a" -> "6º ano", "1º em b" -> "1º em", "7º ano - c" -> "7º ano")
  const stripped = norm.replace(/^(.*\d+(?:º|ª|o|a)?(?:\s+(?:ano|serie|série|em|medio|médio))?)\s*(?:[-–]\s*|\s+)[a-z]$/i, '$1').trim();
  return stripped || norm;
}

/**
 * Retorna a próxima turma dentro da mesma série (ex.: 6º ano A -> 6º ano B -> 6º ano C -> 6º ano A).
 * Retorna `null` se a série não tiver outras variações cadastradas.
 */
export function getNextClassVariation<T extends SimpleClassInfo>(
  currentClassName: string | null | undefined,
  classes: T[]
): T | null {
  if (!currentClassName || !classes || classes.length < 2) return null;
  const currentEntry = resolveClassEntry(currentClassName, classes);
  if (!currentEntry) return null;

  const baseKey = getSeriesBaseKey(currentEntry.name);
  if (!baseKey) return null;

  const siblings = classes
    .filter(c => getSeriesBaseKey(c.name) === baseKey)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  if (siblings.length < 2) return null;

  const idx = siblings.findIndex(c => normalizeClassLabel(c.name) === normalizeClassLabel(currentEntry.name));
  if (idx === -1) return null;

  return siblings[(idx + 1) % siblings.length];
}


