// @ts-ignore - Three do skinview3d (mesma instância usada pelos modelos 3D do projeto)
import * as THREE from 'skinview3d/node_modules/three';

export interface PetAppearance {
  gender?: 'male' | 'female';
  coatColor?: string | null;
  accessory?: 'none' | 'collar' | 'saddle' | 'cape' | 'bow' | 'crown' | 'bandana';
  accessoryColor?: string;
}

export const PET_COAT_PRESETS: { label: string; color: string | null }[] = [
  { label: 'Original', color: null },
  { label: 'Preto', color: '#1f2937' },
  { label: 'Cinza', color: '#9ca3af' },
  { label: 'Branco', color: '#f8fafc' },
  { label: 'Marrom', color: '#7c4a2d' },
  { label: 'Caramelo', color: '#d97706' },
  { label: 'Dourado', color: '#facc15' },
  { label: 'Rosa', color: '#f472b6' },
  { label: 'Azul', color: '#38bdf8' },
];

export const WILD_COAT_COLORS: (string | null)[] = [
  null,       // Original da espécie
  '#1f2937',  // Preto
  '#9ca3af',  // Cinza
  '#f8fafc',  // Branco
  '#7c4a2d',  // Marrom
  '#d97706',  // Caramelo
  '#e6ccb2',  // Bege
  '#b45309',  // Ruivo
];

export function pickWildAppearance(): PetAppearance {
  return {
    gender: Math.random() < 0.5 ? 'male' : 'female',
    coatColor: WILD_COAT_COLORS[Math.floor(Math.random() * WILD_COAT_COLORS.length)],
    accessory: 'none',
  };
}

export function resolvePetGender(petId?: string, appearance?: PetAppearance | null): 'male' | 'female' {
  if (appearance?.gender === 'male' || appearance?.gender === 'female') return appearance.gender;
  let sum = 0;
  for (let i = 0; i < (petId || '').length; i++) sum += petId!.charCodeAt(i);
  return sum % 2 === 0 ? 'male' : 'female';
}

export const PET_ACCESSORY_OPTIONS: { id: NonNullable<PetAppearance['accessory']>; label: string }[] = [
  { id: 'none', label: 'Sem acessório' },
  { id: 'collar', label: 'Coleira' },
  { id: 'saddle', label: 'Sela' },
  { id: 'cape', label: 'Roupa / Capa' },
  { id: 'bandana', label: 'Bandana' },
  { id: 'bow', label: 'Laço' },
  { id: 'crown', label: 'Coroa' },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Pinta a skin interna (.map) de um modelo GLB preservando olhos/detalhes escuros e sombreamento.
 * Faz fallback para tint no material caso a textura não permita leitura de canvas.
 */
export function applyPetCoatColor(model: THREE.Object3D, coatColor?: string | null) {
  if (!coatColor) return;
  const [tr, tg, tb] = hexToRgb(coatColor);
  const textureCache = new Map<any, THREE.CanvasTexture>();

  model.traverse((ch: any) => {
    if (!ch.isMesh || !ch.material) return;
    const isArr = Array.isArray(ch.material);
    const mats = isArr ? ch.material : [ch.material];
    const nextMats = mats.map((origMat: any) => {
      const mat = origMat.clone();
      const map = mat.map;
      if (map && map.image && (map.image.width || map.image.naturalWidth)) {
        if (textureCache.has(map)) {
          mat.map = textureCache.get(map);
          mat.needsUpdate = true;
          return mat;
        }
        try {
          const img = map.image;
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              if (d[i + 3] < 10) continue;
              const r = d[i], g = d[i + 1], b = d[i + 2];
              const maxC = Math.max(r, g, b);
              const minC = Math.min(r, g, b);
              const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
              const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
              // Preserva olhos/contornos muito escuros (< 14% brilho) e detalhes de pele muito saturados se não forem pelagem
              if (lum < 0.14) continue;
              const blend = sat < 0.28 ? 0.92 : 0.72;
              const factor = Math.max(0.28, Math.min(1.15, lum * 1.08));
              const nr = Math.min(255, Math.round(tr * factor));
              const ng = Math.min(255, Math.round(tg * factor));
              const nb = Math.min(255, Math.round(tb * factor));
              d[i] = Math.round(r * (1 - blend) + nr * blend);
              d[i + 1] = Math.round(g * (1 - blend) + ng * blend);
              d[i + 2] = Math.round(b * (1 - blend) + nb * blend);
            }
            ctx.putImageData(imgData, 0, 0);
            const newTex = new THREE.CanvasTexture(canvas);
            newTex.flipY = map.flipY;
            newTex.magFilter = THREE.NearestFilter;
            newTex.minFilter = THREE.NearestFilter;
            try { (newTex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
            newTex.needsUpdate = true;
            textureCache.set(map, newTex);
            mat.map = newTex;
            mat.needsUpdate = true;
            return mat;
          }
        } catch {
          // CORS/tainted canvas fallback: aplica tint suave no material
        }
      }
      mat.color = new THREE.Color(coatColor);
      mat.needsUpdate = true;
      return mat;
    });
    ch.material = isArr ? nextMats : nextMats[0];
  });
}

/**
 * Mede a bounding box exata do modelo GLB e acopla acessórios voxel em escala fina (1/2 bloco por pixel)
 * sob medida para o animal.
 */
export function attachPetAccessories(modelRoot: THREE.Object3D, appearance?: PetAppearance | null) {
  const host = modelRoot.parent || modelRoot;
  const old = host.getObjectByName('__pet_accessory__');
  if (old) host.remove(old);

  if (!appearance) return;
  const acc = appearance.accessory || 'none';
  if (acc === 'none') return;

  modelRoot.updateMatrixWorld(true);
  // Mede no espaço do host (1:1 com a escala final do animal) para nunca encolher/deslocar o acessório!
  const box = new THREE.Box3().setFromObject(modelRoot);
  if (modelRoot.parent) {
    modelRoot.parent.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(modelRoot.parent.matrixWorld).invert();
    box.applyMatrix4(inv);
  }
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  if (size.x <= 0.001 || size.y <= 0.001 || size.z <= 0.001) return;

  const accColor = appearance.accessoryColor || (appearance.gender === 'female' ? '#ec4899' : '#3b82f6');
  const mainMat = new THREE.MeshStandardMaterial({ color: accColor, roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.7 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.35, metalness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#3b2414', roughness: 0.85 });

  // Unidade fina (~1/2 bloco por pixel proporcional ao corpo do pet)
  const px = Math.max(0.02, Math.min(size.x, size.y, size.z) * 0.06);
  const group = new THREE.Group();
  group.name = '__pet_accessory__';

  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return m;
  };

  if (acc === 'collar') {
    const cy = box.min.y + size.y * 0.56;
    const cz = center.z + size.z * 0.24;
    const cw = size.x * 0.66;
    const cd = px * 2.5;
    addBox(cw, px * 2.0, cd, center.x, cy, cz, mainMat);
    addBox(px * 1.7, px * 1.8, px * 1.4, center.x, cy - px * 1.5, cz + cd * 0.55, goldMat);
  } else if (acc === 'bandana') {
    const cy = box.min.y + size.y * 0.54;
    const cz = center.z + size.z * 0.26;
    addBox(size.x * 0.72, px * 1.7, px * 2.6, center.x, cy, cz, mainMat);
    addBox(size.x * 0.48, px * 2.0, px * 1.2, center.x, cy - px * 1.5, cz + px * 1.2, mainMat);
    addBox(size.x * 0.26, px * 1.5, px * 1.2, center.x, cy - px * 2.8, cz + px * 1.2, trimMat);
  } else if (acc === 'saddle') {
    const sy = box.max.y - size.y * 0.16;
    const sz = center.z - size.z * 0.04;
    const sw = size.x * 1.06;
    const sd = size.z * 0.46;
    addBox(sw, px * 1.6, sd, center.x, sy, sz, mainMat);
    addBox(sw * 0.85, px * 1.4, px * 1.5, center.x, sy + px * 1.2, sz + sd * 0.38, darkMat);
    addBox(sw * 0.85, px * 1.2, px * 1.3, center.x, sy + px * 1.1, sz - sd * 0.38, darkMat);
    // Abas laterais e estribos
    addBox(px * 1.2, size.y * 0.28, sd * 0.74, center.x - sw * 0.51, sy - size.y * 0.14, sz, mainMat);
    addBox(px * 1.2, size.y * 0.28, sd * 0.74, center.x + sw * 0.51, sy - size.y * 0.14, sz, mainMat);
    addBox(px * 1.0, px * 1.6, px * 1.6, center.x - sw * 0.53, sy - size.y * 0.29, sz, goldMat);
    addBox(px * 1.0, px * 1.6, px * 1.6, center.x + sw * 0.53, sy - size.y * 0.29, sz, goldMat);
  } else if (acc === 'cape') {
    const sy = box.max.y - size.y * 0.17;
    const sz = center.z - size.z * 0.05;
    const sw = size.x * 1.08;
    const sd = size.z * 0.58;
    addBox(sw, px * 1.4, sd, center.x, sy, sz, mainMat);
    addBox(sw * 1.02, px * 1.1, px * 1.3, center.x, sy + px * 0.5, sz - sd * 0.46, trimMat);
    addBox(px * 1.2, size.y * 0.30, sd * 0.88, center.x - sw * 0.51, sy - size.y * 0.15, sz, mainMat);
    addBox(px * 1.2, size.y * 0.30, sd * 0.88, center.x + sw * 0.51, sy - size.y * 0.15, sz, mainMat);
    addBox(px * 2.2, px * 1.4, px * 1.4, center.x, sy + px * 0.9, sz + sd * 0.46, goldMat);
  } else if (acc === 'bow') {
    const hy = box.max.y + px * 0.5;
    const hz = center.z + size.z * 0.28;
    addBox(px * 1.8, px * 1.8, px * 1.6, center.x, hy, hz, trimMat);
    addBox(px * 2.8, px * 2.4, px * 1.2, center.x - px * 2.2, hy + px * 0.2, hz, mainMat);
    addBox(px * 2.8, px * 2.4, px * 1.2, center.x + px * 2.2, hy + px * 0.2, hz, mainMat);
  } else if (acc === 'crown') {
    const hy = box.max.y + px * 0.6;
    const hz = center.z + size.z * 0.28;
    const cw = size.x * 0.38;
    addBox(cw, px * 1.5, cw, center.x, hy, hz, goldMat);
    [-cw * 0.36, 0, cw * 0.36].forEach(ox => {
      addBox(px * 1.3, px * 1.8, px * 1.3, center.x + ox, hy + px * 1.5, hz + cw * 0.36, goldMat);
    });
    addBox(px * 1.2, px * 1.2, px * 1.3, center.x, hy + px * 0.2, hz + cw * 0.52, mainMat);
  }

  host.add(group);
}
