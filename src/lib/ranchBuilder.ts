import { supabase } from './supabase';
import type { RanchMaterialKey } from './ranchMaterials';

export const RANCH_GRID_SIZE = 1.6;
export const RANCH_GRID_MIN = -10;
export const RANCH_GRID_MAX = 10;

export interface RanchLandTierSpec {
  tier: number;
  name: string;
  hectares: number;
  squareMeters: number;
  gridRadius: number;
  defaultRankIdx: number;
  fallbackRankName: string;
  fallbackMinXp: number;
  coinsCost: number;
  description: string;
}

/**
 * Progressão de tamanho do terreno do rancho em Hectares (1 ha = 10.000 m²),
 * desbloqueável gradualmente conforme o jogador alcança a Patente exigida e compra o lote com moedas.
 */
export const RANCH_LAND_TIERS: RanchLandTierSpec[] = [
  {
    tier: 0,
    name: 'Lote Inicial',
    hectares: 0.5,
    squareMeters: 5000,
    gridRadius: 10,
    defaultRankIdx: 0,
    fallbackRankName: 'Sem Patente',
    fallbackMinXp: 0,
    coinsCost: 0,
    description: 'Terreno compacto inicial incluído na Licença do Rancho (0,5 ha).',
  },
  {
    tier: 1,
    name: 'Pasto Sul',
    hectares: 2,
    squareMeters: 20000,
    gridRadius: 14,
    defaultRankIdx: 2,
    fallbackRankName: 'Bronze II',
    fallbackMinXp: 1200,
    coinsCost: 450,
    description: 'Expande sua propriedade para 2 hectares (4x maior que o lote inicial).',
  },
  {
    tier: 2,
    name: 'Várzea Fértil',
    hectares: 5,
    squareMeters: 50000,
    gridRadius: 18,
    defaultRankIdx: 5,
    fallbackRankName: 'Prata I',
    fallbackMinXp: 3000,
    coinsCost: 1200,
    description: 'Terras férteis adicionais para novos cercados e grandes plantações (5 ha).',
  },
  {
    tier: 3,
    name: 'Colina Verde',
    hectares: 15,
    squareMeters: 150000,
    gridRadius: 23,
    defaultRankIdx: 8,
    fallbackRankName: 'Ouro I',
    fallbackMinXp: 4800,
    coinsCost: 2800,
    description: 'Ampla propriedade rural com espaço de sobra para múltiplos rebanhos (15 ha).',
  },
  {
    tier: 4,
    name: 'Vale Alto',
    hectares: 50,
    squareMeters: 500000,
    gridRadius: 29,
    defaultRankIdx: 11,
    fallbackRankName: 'Diamante I',
    fallbackMinXp: 6600,
    coinsCost: 6000,
    description: 'Fazenda de grande porte cobrindo meio quilômetro quadrado (50 ha).',
  },
  {
    tier: 5,
    name: 'Latifúndio Real',
    hectares: 100,
    squareMeters: 1000000,
    gridRadius: 36,
    defaultRankIdx: 13,
    fallbackRankName: 'Mestre',
    fallbackMinXp: 8000,
    coinsCost: 12500,
    description: 'Maior extensão rural do reino: 100 hectares (1.000.000 m² = 1 km²)!',
  },
];

export function getRanchLandTier(tier?: number): RanchLandTierSpec {
  const idx = Math.max(0, Math.min(RANCH_LAND_TIERS.length - 1, Math.floor(Number(tier) || 0)));
  return RANCH_LAND_TIERS[idx];
}

export function getRankRequirementForLandTier(
  tier: number,
  activeRanks: Array<{ name: string; minXp: number; color?: string }>
): { rankIndex: number; rankName: string; minXp: number; color: string } {
  const spec = getRanchLandTier(tier);
  if (!activeRanks || activeRanks.length === 0) {
    return {
      rankIndex: spec.defaultRankIdx,
      rankName: spec.fallbackRankName,
      minXp: spec.fallbackMinXp,
      color: '#fbbf24',
    };
  }
  const scaledIdx =
    activeRanks.length >= 15
      ? Math.min(activeRanks.length - 1, spec.defaultRankIdx)
      : Math.min(activeRanks.length - 1, Math.round((spec.defaultRankIdx / 14) * Math.max(0, activeRanks.length - 1)));
  const r = activeRanks[scaledIdx] || activeRanks[activeRanks.length - 1];
  return {
    rankIndex: scaledIdx,
    rankName: r?.name || spec.fallbackRankName,
    minXp: Number(r?.minXp ?? spec.fallbackMinXp),
    color: r?.color || '#fbbf24',
  };
}

export type HouseFloorKind = 'none' | 'dirt' | 'wood' | 'stone';
export type HouseWallKind = 'none' | 'wood' | 'stone' | 'door';
export type HouseRoofKind = 'none' | 'straw' | 'wood' | 'clay';

export interface CustomHouseTile {
  key: string; // `${gx},${gz}`
  gx: number;
  gz: number;
  floor: HouseFloorKind;
  wall: HouseWallKind;
  roof: HouseRoofKind;
}

export interface CustomFenceTile {
  key: string; // `${gx},${gz}`
  gx: number;
  gz: number;
  kind: 'fence' | 'gate';
  level: number;
  open?: boolean;
  rotation?: number;
}

export interface PlacedRanchStructure {
  id: string; // 'primary_house' | 'primary_pen' | 'primary_food_trough' | ... ou 'extra_...'
  kind:
    | 'house'
    | 'pen_fence'
    | 'food_trough'
    | 'water_trough'
    | 'water_pump'
    | 'hay'
    | 'bath_station'
    | 'harvest_stock'
    | 'composter'
    | 'breeding_nest'
    | 'horta_tile';
  x: number;
  z: number;
  level: number;
  rotation?: number; // radianos
  /** Índice do lote da horta caso seja um canteiro desenhado manualmente no solo */
  slotIndex?: number;
}

export interface RanchLayoutDoc {
  /** true somente quando o jogador personalizou/construiu algo no grid; ranchos antigos mantêm layout padrão intacto até editarem. */
  customized: boolean;
  /** true para novos ranchos que começam só com a terra vazia (sem casa pré-construída). */
  startedFromBareLand?: boolean;
  /** Lote/extensão atual do terreno em hectares (0 = 0,5 ha .. 5 = 100 ha) */
  landTier?: number;
  /** true quando o cercado agrupado original foi convertido em peças individuais editáveis no grid */
  legacyPenDissolved?: boolean;
  houseTiles: CustomHouseTile[];
  fenceTiles: CustomFenceTile[];
  /** Posições customizadas para estruturas existentes (id -> { x, z, rotation }) ou estruturas extras independentes */
  structures: PlacedRanchStructure[];
  updatedAt: string;
}

export type BuildToolKind =
  | 'select_move'
  | 'house_floor_wood'
  | 'house_floor_stone'
  | 'house_wall_wood'
  | 'house_wall_stone'
  | 'house_door'
  | 'house_roof_straw'
  | 'house_roof_wood'
  | 'house_roof_clay'
  | 'draw_fence'
  | 'draw_gate'
  | 'draw_crop_tile'
  | 'place_food_trough'
  | 'place_water_trough'
  | 'place_bath_station'
  | 'place_hay'
  | 'place_breeding_nest'
  | 'erase_tile';

export interface BuildToolSpec {
  id: BuildToolKind;
  label: string;
  category: 'move' | 'house' | 'fence' | 'ranch';
  cost: Partial<Record<RanchMaterialKey, number>>;
  coins?: number;
  hint: string;
}

export const BUILD_TOOLS: BuildToolSpec[] = [
  { id: 'select_move', label: '✋ Mover / Girar', category: 'move', cost: {}, hint: 'Clique numa estrutura ou cercado existente e depois no grid para reposicionar.' },
  { id: 'house_floor_wood', label: '🪵 Piso Madeira', category: 'house', cost: { woodLogs: 1 }, hint: 'Coloca piso de tábua na casinha (1 tronco).' },
  { id: 'house_floor_stone', label: '🪨 Piso Pedra', category: 'house', cost: { stones: 1 }, hint: 'Coloca piso firme de pedra (1 pedra).' },
  { id: 'house_wall_wood', label: '🧱 Parede Madeira', category: 'house', cost: { woodLogs: 2 }, hint: 'Ergue parede de madeira (2 troncos).' },
  { id: 'house_wall_stone', label: '🪨 Parede Pedra', category: 'house', cost: { stones: 2 }, hint: 'Ergue parede sólida de pedra (2 pedras).' },
  { id: 'house_door', label: '🚪 Porta Casa', category: 'house', cost: { woodLogs: 2, branches: 1 }, hint: 'Insere porta para o avatar entrar e dormir.' },
  { id: 'house_roof_straw', label: '🌾 Telhado Palha', category: 'house', cost: { strawHandfuls: 12 }, hint: 'Cobertura inicial econômica de palha (12 palhas).' },
  { id: 'house_roof_wood', label: '🪵 Telhado Madeira', category: 'house', cost: { woodLogs: 2 }, hint: 'Telhado resistente de tábuas (2 troncos).' },
  { id: 'house_roof_clay', label: '🧱 Telhado Barro', category: 'house', cost: { stones: 2, strawHandfuls: 8 }, hint: 'Telhado colonial durável de barro/telha.' },
  { id: 'draw_fence', label: '🪵 Desenhar Cerca', category: 'fence', cost: { woodLogs: 1 }, hint: 'Desenha trecho de cerca livre no grid (protege bichos ou lavoura!).' },
  { id: 'draw_gate', label: '🚪 Colocar Porteira', category: 'fence', cost: { woodLogs: 2, branches: 1 }, hint: 'Adiciona porteira ligando cercados ou hortas (clique para abrir/fechar).' },
  { id: 'draw_crop_tile', label: '🌱 Desenhar Plantio', category: 'ranch', cost: { branches: 1 }, hint: 'Desenha novo canteiro cultivável diretamente no solo.' },
  { id: 'place_food_trough', label: '🍽️ + Cocho Comida', category: 'ranch', cost: { woodLogs: 4 }, coins: 180, hint: 'Instala cocho adicional independente em outro cercado.' },
  { id: 'place_water_trough', label: '💧 + Bebedouro', category: 'ranch', cost: { woodLogs: 2, stones: 4 }, coins: 180, hint: 'Instala bebedouro adicional independente.' },
  { id: 'place_bath_station', label: '🛁 + Ponto Banho', category: 'ranch', cost: { stones: 3, branches: 2 }, coins: 220, hint: 'Instala torneira/estação de banho extra.' },
  { id: 'place_hay', label: '🌾 + Cama Palha', category: 'ranch', cost: { strawHandfuls: 25 }, coins: 60, hint: 'Coloca ponto extra de descanso com palha.' },
  { id: 'place_breeding_nest', label: '💕 + Maternidade', category: 'ranch', cost: { woodLogs: 3, strawHandfuls: 20 }, coins: 260, hint: 'Adiciona outro ninho/maternidade.' },
  { id: 'erase_tile', label: '🗑️ Remover Peça', category: 'move', cost: {}, hint: 'Remove segmento de cerca, peça da casa ou estrutura extra no grid.' },
];

const COLLECTION = 'ranch_custom_layouts';

export function createEmptyLayoutDoc(startedFromBareLand = false): RanchLayoutDoc {
  return {
    customized: false,
    startedFromBareLand,
    landTier: 0,
    legacyPenDissolved: false,
    houseTiles: [],
    fenceTiles: [],
    structures: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Converte o cercado agrupado padrão (`primary_pen`) em peças individuais editáveis no grid
 * (cada trecho de cerca + a porteira), permitindo alterar formato (L, retângulo, expandir, etc.).
 */
export function dissolveLegacyPenToFenceTiles(
  penLevel: number,
  centerX: number,
  centerZ: number,
  gridRadius: number,
  existingFences: CustomFenceTile[]
): CustomFenceTile[] {
  const half = penLevel <= 1 ? 3.9 : penLevel === 2 ? 5.3 : 6.7;
  const gHalf = Math.max(2, Math.round(half / RANCH_GRID_SIZE));
  const cCell = worldToGrid(centerX, centerZ, gridRadius);
  const byKey = new Map<string, CustomFenceTile>();
  for (const f of existingFences) byKey.set(f.key, f);
  for (let gx = cCell.gx - gHalf; gx <= cCell.gx + gHalf; gx++) {
    for (let gz = cCell.gz - gHalf; gz <= cCell.gz + gHalf; gz++) {
      const onEdge = gx === cCell.gx - gHalf || gx === cCell.gx + gHalf || gz === cCell.gz - gHalf || gz === cCell.gz + gHalf;
      if (!onEdge) continue;
      const key = `${gx},${gz}`;
      if (byKey.has(key)) continue;
      const isGateCell = gx === cCell.gx - gHalf && gz === cCell.gz;
      byKey.set(key, {
        key,
        gx,
        gz,
        kind: isGateCell ? 'gate' : 'fence',
        level: Math.max(1, penLevel),
        open: false,
        rotation: isGateCell ? Math.PI / 2 : 0,
      });
    }
  }
  return Array.from(byKey.values());
}

export function gridToWorld(gx: number, gz: number): { x: number; z: number } {
  return {
    x: Number((gx * RANCH_GRID_SIZE).toFixed(2)),
    z: Number((gz * RANCH_GRID_SIZE).toFixed(2)),
  };
}

export function worldToGrid(x: number, z: number, gridRadius = RANCH_GRID_MAX): { gx: number; gz: number; key: string } {
  const rad = Math.max(RANCH_GRID_MAX, Math.floor(gridRadius || RANCH_GRID_MAX));
  const gx = Math.max(-rad, Math.min(rad, Math.round(x / RANCH_GRID_SIZE)));
  const gz = Math.max(-rad, Math.min(rad, Math.round(z / RANCH_GRID_SIZE)));
  return { gx, gz, key: `${gx},${gz}` };
}

function lsKey(studentId: string): string {
  return `math_mastery_ranch_layout_${studentId}`;
}

export async function loadRanchLayout(studentId: string): Promise<RanchLayoutDoc> {
  if (!studentId) return createEmptyLayoutDoc(false);
  let localDoc: RanchLayoutDoc | null = null;
  try {
    const raw = localStorage.getItem(lsKey(studentId));
    if (raw) localDoc = { ...createEmptyLayoutDoc(), ...JSON.parse(raw) };
  } catch { /* noop */ }
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();
    if (data?.data && typeof data.data === 'object') {
      const merged: RanchLayoutDoc = { ...createEmptyLayoutDoc(), ...(data.data as any) };
      try { localStorage.setItem(lsKey(studentId), JSON.stringify(merged)); } catch { /* noop */ }
      return merged;
    }
  } catch { /* noop */ }
  return localDoc || createEmptyLayoutDoc(false);
}

export async function saveRanchLayout(
  studentId: string,
  tenantId: string | null | undefined,
  doc: RanchLayoutDoc
): Promise<RanchLayoutDoc> {
  const nextDoc: RanchLayoutDoc = { ...doc, updatedAt: new Date().toISOString() };
  if (!studentId) return nextDoc;
  try { localStorage.setItem(lsKey(studentId), JSON.stringify(nextDoc)); } catch { /* noop */ }
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', studentId)
      .maybeSingle();
    if (existing?.id) {
      await supabase.from('system_collections').update({ data: nextDoc, tenant_id: tenantId || null }).eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: studentId,
        tenant_id: tenantId || null,
        data: nextDoc,
      });
    }
  } catch { /* noop */ }
  return nextDoc;
}

/**
 * Verifica por busca em largura (BFS a partir da borda externa do rancho) se uma coordenada do solo (x, z)
 * está completamente cercada por cercas e/ou porteiras fechadas, impedindo animais soltos de entrarem para comer a plantação.
 */
export function isWorldPointEnclosedByFences(
  worldX: number,
  worldZ: number,
  fenceTiles: CustomFenceTile[],
  legacyPen?: { hasPen: boolean; half: number; gateOpen: boolean }
): boolean {
  if (!fenceTiles || fenceTiles.length < 4) return false;
  const blocked = new Set<string>();
  for (const ft of fenceTiles) {
    if (ft.kind === 'fence' || (ft.kind === 'gate' && !ft.open)) {
      blocked.add(`${ft.gx},${ft.gz}`);
    }
  }
  let minG = RANCH_GRID_MIN - 2;
  let maxG = RANCH_GRID_MAX + 2;
  for (const ft of fenceTiles) {
    if (ft.gx - 2 < minG) minG = ft.gx - 2;
    if (ft.gz - 2 < minG) minG = ft.gz - 2;
    if (ft.gx + 2 > maxG) maxG = ft.gx + 2;
    if (ft.gz + 2 > maxG) maxG = ft.gz + 2;
  }
  const { gx: startX, gz: startZ } = worldToGrid(worldX, worldZ, Math.max(Math.abs(minG), Math.abs(maxG)));
  if (blocked.has(`${startX},${startZ}`)) return true;

  const visited = new Set<string>([`${startX},${startZ}`]);
  const queue: Array<[number, number]> = [[startX, startZ]];

  while (queue.length > 0) {
    const [cx, cz] = queue.shift()!;
    if (cx <= minG || cx >= maxG || cz <= minG || cz >= maxG) {
      return false; // Alcançou a área aberta externa sem cruzar cercas fechadas
    }
    const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      const k = `${nx},${nz}`;
      if (visited.has(k) || blocked.has(k)) continue;
      if (legacyPen?.hasPen && !legacyPen.gateOpen) {
        const w = gridToWorld(nx, nz);
        const onBorderX = Math.abs(Math.abs(w.x) - legacyPen.half) < 0.7 && Math.abs(w.z) <= legacyPen.half + 0.4;
        const onBorderZ = Math.abs(Math.abs(w.z) - legacyPen.half) < 0.7 && Math.abs(w.x) <= legacyPen.half + 0.4;
        if (onBorderX || onBorderZ) continue;
      }
      visited.add(k);
      queue.push([nx, nz]);
    }
  }
  return true;
}
