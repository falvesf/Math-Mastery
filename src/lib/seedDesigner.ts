// @ts-ignore - Three do skinview3d (mesma instância usada no Rancho 3D)
import * as THREE from 'skinview3d/node_modules/three';
import type { PlantVisualType } from './ranchCrops';

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SEED_PALETTES = [
  { bag: '#d6b484', trim: '#16a34a', accent: '#15803d', seed: '#fef08a' },
  { bag: '#e2c290', trim: '#ea580c', accent: '#c2410c', seed: '#fed7aa' },
  { bag: '#d4b483', trim: '#dc2626', accent: '#991b1b', seed: '#fecaca' },
  { bag: '#cbb089', trim: '#ca8a04', accent: '#854d0e', seed: '#fde047' },
  { bag: '#d9c09a', trim: '#9333ea', accent: '#6b21a8', seed: '#e9d5ff' },
  { bag: '#cfd8b8', trim: '#0d9488', accent: '#115e59', seed: '#99f6e4' },
];

export function getSeedPalette(foodTitle: string) {
  const idx = hashStr((foodTitle || 'semente').trim().toLowerCase()) % SEED_PALETTES.length;
  return SEED_PALETTES[idx];
}

/**
 * Gera um ícone SVG (Data URL síncrono) exclusivo de pacote de sementes
 * personalizado para cada alimento cadastrado no rancho.
 */
const seedIconCache = new Map<string, string>();

export function generateSeedDesignUrl(
  foodTitle: string,
  plantVisualType: PlantVisualType = 'plant',
  foodImageUrl?: string
): string {
  const key = `${(foodTitle || '').trim().toLowerCase()}|${plantVisualType}|${foodImageUrl || ''}`;
  const cached = seedIconCache.get(key);
  if (cached) return cached;

  const pal = getSeedPalette(foodTitle);
  const h = hashStr(foodTitle || 'semente');
  const emblem =
    plantVisualType === 'tree'
      ? `<circle cx="32" cy="36" r="8" fill="${pal.trim}"/><rect x="30" y="42" width="4" height="7" rx="1" fill="#78350f"/><circle cx="29" cy="34" r="2.2" fill="#ef4444"/><circle cx="35" cy="37" r="2.2" fill="#ef4444"/>`
      : plantVisualType === 'flower'
        ? `<rect x="31" y="38" width="2.5" height="10" fill="#15803d"/><circle cx="32" cy="34" r="3.5" fill="#fde047"/><circle cx="28" cy="34" r="3" fill="${pal.trim}"/><circle cx="36" cy="34" r="3" fill="${pal.trim}"/><circle cx="32" cy="30" r="3" fill="${pal.trim}"/><circle cx="32" cy="38" r="3" fill="${pal.trim}"/>`
        : `<path d="M32 47 C32 39, 25 35, 24 29 C29 30, 32 34, 32 39 C32 34, 35 30, 40 29 C39 35, 32 39, 32 47 Z" fill="${pal.trim}"/>`;

  // Padrão sutil das 3 sementinhas no topo/lado conforme hash
  const rot = (h % 30) - 15;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.bag}"/><stop offset="100%" stop-color="#b68e5c"/></linearGradient></defs>` +
    `<path d="M16 14 L48 14 L46 21 L51 52 Q51 56 47 56 L17 56 Q13 56 13 52 L18 21 Z" fill="url(#bg)" stroke="#5c3a1a" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M18 21 L46 21" stroke="${pal.accent}" stroke-width="3" stroke-linecap="round"/>` +
    `<rect x="19" y="25" width="26" height="25" rx="5" fill="#fffbeb" stroke="${pal.accent}" stroke-width="1.8"/>` +
    emblem +
    `<g transform="rotate(${rot} 49 17)">` +
    `<ellipse cx="47" cy="15" rx="2.6" ry="4" fill="${pal.seed}" stroke="#78350f" stroke-width="1.2"/>` +
    `<ellipse cx="52" cy="19" rx="2.3" ry="3.5" fill="${pal.seed}" stroke="#78350f" stroke-width="1.2"/>` +
    `</g>` +
    `</svg>`;

  const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  seedIconCache.set(key, url);
  return url;
}

/**
 * Constrói um modelo 3D em blocos de pacote/sementes para o avatar carregar e jogar na terra.
 */
export function buildSeedPouchMesh(foodTitle: string, plantVisualType: PlantVisualType = 'plant'): THREE.Group {
  const pal = getSeedPalette(foodTitle);
  const g = new THREE.Group();
  const bagMat = new THREE.MeshStandardMaterial({ color: pal.bag, roughness: 0.9 });
  const bandMat = new THREE.MeshStandardMaterial({ color: pal.trim, roughness: 0.7 });
  const seedMat = new THREE.MeshStandardMaterial({ color: pal.seed, roughness: 0.6 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.14), bagMat);
  body.position.y = 0.17;
  body.castShadow = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.08, 0.15), bandMat);
  band.position.y = 0.22;
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.1), bagMat);
  top.position.y = 0.37;
  g.add(body, band, top);

  // Sementinhas saltando perto do pacote
  const offsets: [number, number, number][] = plantVisualType === 'tree'
    ? [[-0.14, 0.08, 0.12], [0.15, 0.05, 0.1]]
    : [[0.14, 0.1, 0.12], [-0.12, 0.06, -0.11], [0.02, 0.04, 0.14]];
  offsets.forEach(([sx, sy, sz]) => {
    const sm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.06), seedMat);
    sm.position.set(sx, sy, sz);
    sm.rotation.z = 0.35;
    g.add(sm);
  });

  return g;
}
