// @ts-ignore - Three do skinview3d (mesma instância usada pelos modelos 3D do projeto)
import * as THREE from 'skinview3d/node_modules/three';

import type { PetInjury } from './petGenetics';

export interface PetAppearance {
  gender?: 'male' | 'female';
  coatColor?: string | null;
  accessory?: 'none' | 'collar' | 'saddle' | 'cape' | 'bow' | 'crown' | 'bandana' | 'hat';
  accessoryColor?: string;
  injuries?: PetInjury[];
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
  { id: 'bandana', label: 'Bandana' },
  { id: 'saddle', label: 'Sela' },
  { id: 'cape', label: 'Roupinha' },
  { id: 'bow', label: 'Laço' },
  { id: 'hat', label: 'Chapeuzinho' },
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

  // Restaura eventuais membros ocultados anteriormente antes de recalcular
  modelRoot.traverse((ch: any) => {
    if (ch?.userData?.__petHiddenByInjury) {
      ch.visible = true;
      delete ch.userData.__petHiddenByInjury;
    }
  });

  if (!appearance) return;
  const acc = appearance.accessory || 'none';
  const injuries: PetInjury[] = Array.isArray(appearance.injuries) ? appearance.injuries : [];
  if (acc === 'none' && injuries.length === 0) return;

  host.updateMatrixWorld(true);
  modelRoot.updateMatrixWorld(true);
  const invHost = new THREE.Matrix4().copy(host.matrixWorld).invert();
  const toHostMat = new THREE.Matrix4();
  const samplePt = new THREE.Vector3();

  // Mede o bounding box exato de modelRoot no espaço local do host (sem distorção por rotação/escala de cena)
  const box = new THREE.Box3();
  modelRoot.traverse((ch: any) => {
    if (!ch.isMesh || !ch.geometry?.attributes?.position) return;
    ch.updateMatrixWorld(true);
    toHostMat.multiplyMatrices(invHost, ch.matrixWorld);
    const pos = ch.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 180));
    for (let i = 0; i < pos.count; i += step) {
      samplePt.fromBufferAttribute(pos, i).applyMatrix4(toHostMat);
      box.expandByPoint(samplePt);
    }
  });
  if (box.isEmpty()) {
    box.setFromObject(modelRoot);
    box.applyMatrix4(invHost);
  }
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  if (size.x <= 0.001 || size.y <= 0.001 || size.z <= 0.001) return;

  // Amostra vértices reais do GLB para medir a largura exata do tronco (atrás da cabeça) e da cabeça/pescoço
  let torsoMinX = Infinity, torsoMaxX = -Infinity, torsoMinY = Infinity, torsoMaxY = -Infinity, torsoMinZ = Infinity, torsoMaxZ = -Infinity;
  let headMinX = Infinity, headMaxX = -Infinity, headMaxY = -Infinity, headMinY = Infinity, headMaxZ = -Infinity;
  const v = new THREE.Vector3();
  modelRoot.traverse((ch: any) => {
    if (!ch.isMesh || !ch.geometry?.attributes?.position) return;
    ch.updateMatrixWorld(true);
    toHostMat.multiplyMatrices(invHost, ch.matrixWorld);
    const pos = ch.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 120));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toHostMat);
      // Região do tronco (estritamente o barril do corpo, sem patas abertas)
      if (v.y >= box.min.y + size.y * 0.46 && v.y <= box.max.y - size.y * 0.08 && v.z <= center.z + size.z * 0.08) {
        if (v.x < torsoMinX) torsoMinX = v.x;
        if (v.x > torsoMaxX) torsoMaxX = v.x;
        if (v.y < torsoMinY) torsoMinY = v.y;
        if (v.y > torsoMaxY) torsoMaxY = v.y;
        if (v.z < torsoMinZ) torsoMinZ = v.z;
        if (v.z > torsoMaxZ) torsoMaxZ = v.z;
      }
      // Região da cabeça/pescoço (estritamente frente superior, evitando o tronco largo)
      if (v.y >= box.min.y + size.y * 0.54 && v.z >= center.z + size.z * 0.25) {
        if (v.x < headMinX) headMinX = v.x;
        if (v.x > headMaxX) headMaxX = v.x;
        if (v.y > headMaxY) headMaxY = v.y;
        if (v.y < headMinY) headMinY = v.y;
        if (v.z > headMaxZ) headMaxZ = v.z;
      }
    }
  });

  const torsoW = Number.isFinite(torsoMinX) ? Math.max(size.x * 0.45, (torsoMaxX - torsoMinX)) : size.x * 0.72;
  const torsoCx = Number.isFinite(torsoMinX) ? (torsoMinX + torsoMaxX) / 2 : center.x;
  const torsoBotY = Number.isFinite(torsoMinY) ? torsoMinY : box.min.y + size.y * 0.34;
  const torsoTopY = Number.isFinite(torsoMaxY) ? torsoMaxY : box.max.y - size.y * 0.16;
  const torsoH = Math.max(size.y * 0.25, torsoTopY - torsoBotY);
  const torsoLenZ = Number.isFinite(torsoMinZ) ? Math.max(size.z * 0.4, torsoMaxZ - torsoMinZ) : size.z * 0.6;
  const torsoCz = Number.isFinite(torsoMinZ) ? (torsoMinZ + torsoMaxZ) / 2 : center.z - size.z * 0.1;

  const headW = Number.isFinite(headMinX) ? Math.max(size.x * 0.3, headMaxX - headMinX) : size.x * 0.45;
  const headCx = Number.isFinite(headMinX) ? (headMinX + headMaxX) / 2 : center.x;
  const headTopY = Number.isFinite(headMaxY) ? headMaxY : box.max.y;
  const headBotY = Number.isFinite(headMinY) ? headMinY : box.min.y + size.y * 0.48;
  const headFrontZ = Number.isFinite(headMaxZ) ? headMaxZ : box.max.z;

  const accColor = appearance.accessoryColor || (appearance.gender === 'female' ? '#ec4899' : '#3b82f6');
  const mainMat = new THREE.MeshStandardMaterial({ color: accColor, roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.7 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.35, metalness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#4a2e18', roughness: 0.85 });
  const strawMat = new THREE.MeshStandardMaterial({ color: '#e6c35c', roughness: 0.9 });

  const px = Math.max(0.015, Math.min(torsoW, size.y) * 0.045);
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
    // Coleira com inclinação para frente na parte inferior para ficar bem visível sobre o peito
    const neckR = Math.max(headW * 0.47, px * 2.9);
    const cy = headBotY + (headTopY - headBotY) * 0.28;
    const cz = headFrontZ - headW * 0.40;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(neckR, px * 0.48, 8, 22), mainMat);
    ring.rotation.x = -0.36;
    ring.position.set(headCx, cy, cz);
    ring.castShadow = true;
    group.add(ring);
    addBox(px * 1.05, px * 1.15, px * 0.65, headCx, cy - neckR * 0.94, cz + neckR * 0.36, goldMat);
  } else if (acc === 'bandana') {
    // Bandana de tecido grosso dobrado ao redor do pescoço + triângulo largo no peito (sem aro fino!)
    const bw = headW * 0.92;
    const cy = headBotY + (headTopY - headBotY) * 0.20;
    const cz = headFrontZ - headW * 0.42;
    const thick = px * 1.15;
    // Faixa de tecido grosso envolvendo frente e laterais do pescoço
    addBox(bw, px * 1.6, thick, headCx, cy, cz + headW * 0.26, mainMat);
    addBox(thick, px * 1.5, headW * 0.62, headCx - bw * 0.48, cy + px * 0.15, cz - headW * 0.02, mainMat);
    addBox(thick, px * 1.5, headW * 0.62, headCx + bw * 0.48, cy + px * 0.15, cz - headW * 0.02, mainMat);
    // Nó traseiro
    addBox(bw * 0.55, px * 1.3, thick, headCx, cy + px * 0.3, cz - headW * 0.30, trimMat);
    // Lenço triangular grosso e largo caído no peito
    const by = cy - px * 0.9;
    const bz = cz + headW * 0.32;
    addBox(bw * 0.92, px * 1.2, thick, headCx, by, bz, mainMat);
    addBox(bw * 0.72, px * 1.15, thick, headCx, by - px * 1.1, bz + px * 0.08, mainMat);
    addBox(bw * 0.48, px * 1.1, thick, headCx, by - px * 2.15, bz + px * 0.14, mainMat);
    addBox(bw * 0.24, px * 1.0, thick, headCx, by - px * 3.1, bz + px * 0.18, trimMat);
  } else if (acc === 'saddle') {
    // Sela colada nas costas do tronco
    const sw = torsoW + px * 0.42;
    const sd = torsoLenZ * 0.46;
    const sy = torsoTopY + px * 0.22;
    addBox(sw, px * 0.65, sd, torsoCx, sy, torsoCz, mainMat);
    addBox(sw * 0.84, px * 0.6, px * 1.0, torsoCx, sy + px * 0.5, torsoCz + sd * 0.38, darkMat);
    addBox(sw * 0.84, px * 0.5, px * 0.9, torsoCx, sy + px * 0.45, torsoCz - sd * 0.38, darkMat);
    const flapH = torsoH * 0.62;
    addBox(px * 0.52, flapH, sd * 0.68, torsoCx - sw * 0.50, sy - flapH * 0.48, torsoCz, mainMat);
    addBox(px * 0.52, flapH, sd * 0.68, torsoCx + sw * 0.50, sy - flapH * 0.48, torsoCz, mainMat);
    addBox(px * 0.52, px * 0.95, px * 0.95, torsoCx - sw * 0.51, sy - flapH - px * 0.3, torsoCz, goldMat);
    addBox(px * 0.52, px * 0.95, px * 0.95, torsoCx + sw * 0.51, sy - flapH - px * 0.3, torsoCz, goldMat);
  } else if (acc === 'cape') {
    // Roupinha justa na superfície externa da pelagem (sem afundar e sem sobrar)
    const sw = torsoW + px * 0.52;
    const sd = torsoLenZ * 0.60;
    const sy = torsoTopY + px * 0.25;
    const by = torsoBotY - px * 0.25;
    const wrapH = sy - by;
    addBox(sw, px * 0.50, sd, torsoCx, sy, torsoCz, mainMat);
    addBox(sw, px * 0.50, sd * 0.92, torsoCx, by, torsoCz, mainMat);
    addBox(sw * 1.005, px * 0.48, px * 0.85, torsoCx, sy + px * 0.20, torsoCz - sd * 0.45, trimMat);
    addBox(px * 0.50, wrapH, sd * 0.92, torsoCx - sw * 0.50, (sy + by) / 2, torsoCz, mainMat);
    addBox(px * 0.50, wrapH, sd * 0.92, torsoCx + sw * 0.50, (sy + by) / 2, torsoCz, mainMat);
    addBox(px * 1.1, px * 0.75, px * 0.75, torsoCx, sy + px * 0.45, torsoCz + sd * 0.45, goldMat);
  } else if (acc === 'bow') {
    // Laço visível e equilibrado no topo da cabeça
    const hy = headTopY + px * 0.55;
    const hz = headFrontZ - headW * 0.35;
    addBox(px * 1.4, px * 1.4, px * 1.2, headCx, hy, hz, trimMat);
    addBox(px * 2.5, px * 1.9, px * 1.0, headCx - px * 1.95, hy + px * 0.15, hz, mainMat);
    addBox(px * 2.5, px * 1.9, px * 1.0, headCx + px * 1.95, hy + px * 0.15, hz, mainMat);
  } else if (acc === 'hat') {
    // Chapeuzinho de palha com fita colorida
    const hy = headTopY + px * 0.25;
    const hz = headFrontZ - headW * 0.42;
    const brimW = headW * 1.08;
    addBox(brimW, px * 0.55, brimW, headCx, hy, hz, strawMat);
    addBox(headW * 0.66, px * 1.4, headW * 0.66, headCx, hy + px * 0.9, hz, strawMat);
    addBox(headW * 0.69, px * 0.55, headW * 0.69, headCx, hy + px * 0.52, hz, mainMat);
  } else if (acc === 'crown') {
    const hy = headTopY + px * 0.35;
    const hz = headFrontZ - headW * 0.4;
    const cw = headW * 0.48;
    addBox(cw, px * 0.9, cw, headCx, hy, hz, goldMat);
    [-cw * 0.35, 0, cw * 0.35].forEach(ox => {
      addBox(px * 0.85, px * 1.1, px * 0.85, headCx + ox, hy + px * 0.95, hz + cw * 0.36, goldMat);
    });
    addBox(px * 0.8, px * 0.8, px * 0.9, headCx, hy + px * 0.15, hz + cw * 0.52, mainMat);
  }

  // ---- CICATRIZES E PARTES AUSENTES (RimWorld) ----
  if (injuries.length > 0) {
    const scarMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.82 });
    const paleScarMat = new THREE.MeshStandardMaterial({ color: '#fda4af', roughness: 0.78 });
    const darkSocketMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.95 });
    const bandageMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.9 });
    const hornStumpMat = new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.85 });

    // Detecta meshes/grupos nomeados de patas ou chifres no GLB para ocultar o membro perdido quando separado
    const legNodes: THREE.Object3D[] = [];
    const hornNodes: THREE.Object3D[] = [];
    modelRoot.traverse((ch: any) => {
      const n = String(ch?.name || '').toLowerCase();
      if (!n || ch === modelRoot) return;
      if (/(leg|pata|foot|paw|hoof|fl_limb|fr_limb|bl_limb|br_limb|limb)/i.test(n) && (ch.isMesh || ch.children?.length)) {
        legNodes.push(ch);
      }
      if (/(horn|antler|chifre|galhada)/i.test(n) && (ch.isMesh || ch.children?.length)) {
        hornNodes.push(ch);
      }
    });

    for (const inj of injuries) {
      if (inj.kind === 'missing_eye_left' || inj.kind === 'missing_eye_right') {
        const side = inj.kind === 'missing_eye_left' ? -1 : 1;
        const ex = headCx + side * headW * 0.30;
        const ey = headBotY + (headTopY - headBotY) * 0.58;
        const ez = headFrontZ - px * 0.15;
        addBox(px * 1.4, px * 1.3, px * 0.7, ex, ey, ez, darkSocketMat);
        const slash1 = addBox(px * 2.2, px * 0.42, px * 0.55, ex, ey, ez + px * 0.25, scarMat);
        slash1.rotation.z = side * 0.65;
        const slash2 = addBox(px * 1.8, px * 0.32, px * 0.55, ex, ey - px * 0.35, ez + px * 0.28, paleScarMat);
        slash2.rotation.z = -side * 0.55;
      } else if (inj.kind === 'missing_leg') {
        const lIdx = Math.abs(Number(inj.legIndex) || 0) % 4;
        const isLeft = lIdx % 2 === 0;
        const isFront = lIdx < 2;
        if (legNodes.length >= 2) {
          // Oculta uma pata específica do GLB se o modelo tiver malhas separadas
          const targetLeg = legNodes[lIdx % legNodes.length];
          targetLeg.visible = false;
          targetLeg.userData.__petHiddenByInjury = true;
        }
        const lx = torsoCx + (isLeft ? -1 : 1) * (torsoW * 0.38);
        const lz = torsoCz + (isFront ? 1 : -1) * (torsoLenZ * 0.32);
        const ly = Math.max(box.min.y + px * 1.2, torsoBotY - px * 0.6);
        // Coto enfaixado + cicatriz bem visível no quadril/ombro da pata perdida
        addBox(px * 2.0, px * 1.6, px * 2.0, lx, ly + px * 0.5, lz, bandageMat);
        addBox(px * 1.7, px * 0.7, px * 1.7, lx, ly - px * 0.45, lz, scarMat);
      } else if (inj.kind === 'broken_horn') {
        if (hornNodes.length >= 2) {
          const hNode = hornNodes[0];
          hNode.visible = false;
          hNode.userData.__petHiddenByInjury = true;
        }
        const hx = headCx + headW * 0.36;
        const hy = headTopY + px * 0.25;
        const hz = headFrontZ - headW * 0.36;
        addBox(px * 1.35, px * 1.2, px * 1.35, hx, hy, hz, hornStumpMat);
        addBox(px * 1.45, px * 0.45, px * 1.45, hx, hy - px * 0.45, hz, scarMat);
      } else if (inj.kind === 'torn_ear') {
        const hx = headCx - headW * 0.48;
        const hy = headTopY - px * 0.6;
        const hz = headFrontZ - headW * 0.42;
        addBox(px * 1.1, px * 1.4, px * 1.0, hx, hy, hz, bandageMat);
        addBox(px * 1.2, px * 0.5, px * 1.1, hx, hy + px * 0.15, hz, scarMat);
      } else if (inj.kind === 'bite_scar') {
        const bx = torsoCx + torsoW * 0.48;
        const by = torsoBotY + torsoH * 0.66;
        const bz = torsoCz + torsoLenZ * 0.24;
        addBox(px * 0.65, px * 1.6, px * 2.2, bx, by, bz, scarMat);
        addBox(px * 0.72, px * 0.6, px * 1.4, bx + px * 0.1, by + px * 0.2, bz, paleScarMat);
      } else if (inj.kind === 'scratch_flank') {
        const sx = torsoCx - torsoW * 0.50;
        const sy = torsoBotY + torsoH * 0.55;
        const sz = torsoCz;
        [-1, 0, 1].forEach(k => {
          const strip = addBox(px * 0.55, px * 0.45, torsoLenZ * 0.44, sx, sy + k * px * 1.05, sz + k * px * 0.4, k === 0 ? scarMat : paleScarMat);
          strip.rotation.x = 0.35;
        });
      }
    }
  }

  host.add(group);
}

export type HumanInjuryKind =
  | 'scratch_face'
  | 'missing_eye'
  | 'torn_ear'
  | 'bite_arm'
  | 'missing_hand'
  | 'missing_leg';

export interface HumanInjury {
  id: string;
  kind: HumanInjuryKind;
  label: string;
  severity: 'light' | 'moderate' | 'severe';
  cause: string;
  occurredAt: string;
}

/**
 * Aplica cicatrizes, tapa-olho, curativos ou partes perdidas (estilo RimWorld) em um PlayerObject em bloco (skinview3d).
 */
export function attachHumanInjuries(po: any, injuries?: HumanInjury[] | null) {
  if (!po?.skin) return;
  const parts = [po.skin.head, po.skin.leftArm, po.skin.rightArm, po.skin.leftLeg, po.skin.rightLeg, po.skin.body];
  parts.forEach(part => {
    if (!part) return;
    const old = part.getObjectByName?.('__human_injury__');
    if (old) part.remove(old);
  });
  try {
    if (po.skin.rightArm) po.skin.rightArm.scale.set(1, 1, 1);
    if (po.skin.leftLeg) po.skin.leftLeg.scale.set(1, 1, 1);
  } catch { /* noop */ }

  if (!Array.isArray(injuries) || injuries.length === 0) return;

  const scarMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.85 });
  const paleScarMat = new THREE.MeshStandardMaterial({ color: '#fda4af', roughness: 0.8 });
  const patchMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.7 });
  const bandageMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.9 });
  const woodPegMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 });

  const makeG = (parent: any) => {
    let g = parent.getObjectByName?.('__human_injury__');
    if (!g) {
      g = new THREE.Group();
      g.name = '__human_injury__';
      parent.add(g);
    }
    return g;
  };

  for (const inj of injuries) {
    if (inj.kind === 'scratch_face' && po.skin.head) {
      const hg = makeG(po.skin.head);
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.5, 0.4), scarMat);
      s1.position.set(1.6, 3.2, 4.15);
      s1.rotation.z = 0.45;
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.4, 0.4), paleScarMat);
      s2.position.set(1.7, 2.3, 4.15);
      s2.rotation.z = 0.42;
      hg.add(s1, s2);
    } else if (inj.kind === 'missing_eye' && po.skin.head) {
      const hg = makeG(po.skin.head);
      const eyePatch = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.9, 0.55), patchMat);
      eyePatch.position.set(-1.9, 4.1, 4.15);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.65, 8.3), patchMat);
      strap.position.set(0, 4.4, 0);
      strap.rotation.z = 0.16;
      const scar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.7, 0.5), scarMat);
      scar.position.set(-1.9, 3.9, 4.22);
      scar.rotation.z = -0.35;
      hg.add(eyePatch, strap, scar);
    } else if (inj.kind === 'torn_ear' && po.skin.head) {
      const hg = makeG(po.skin.head);
      const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.3, 2.2), bandageMat);
      wrap.position.set(4.15, 3.6, 0);
      const cut = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.6, 1.8), scarMat);
      cut.position.set(4.18, 3.8, 0);
      hg.add(wrap, cut);
    } else if (inj.kind === 'bite_arm' && po.skin.rightArm) {
      const ag = makeG(po.skin.rightArm);
      const band = new THREE.Mesh(new THREE.BoxGeometry(4.35, 3.2, 4.35), bandageMat);
      band.position.set(0, -3.5, 0);
      const spot = new THREE.Mesh(new THREE.BoxGeometry(4.42, 0.85, 2.2), scarMat);
      spot.position.set(0, -3.4, 0);
      ag.add(band, spot);
    } else if (inj.kind === 'missing_hand' && po.skin.rightArm) {
      po.skin.rightArm.scale.set(1, 0.68, 1);
      const ag = makeG(po.skin.rightArm);
      const stump = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 4.2), bandageMat);
      stump.position.set(0, -6.4, 0);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.8, 3.8), scarMat);
      tip.position.set(0, -7.8, 0);
      ag.add(stump, tip);
    } else if (inj.kind === 'missing_leg' && po.skin.leftLeg) {
      po.skin.leftLeg.scale.set(1, 0.62, 1);
      const lg = makeG(po.skin.leftLeg);
      const band = new THREE.Mesh(new THREE.BoxGeometry(4.25, 2.4, 4.25), bandageMat);
      band.position.set(0, -6.6, 0);
      const peg = new THREE.Mesh(new THREE.BoxGeometry(1.5, 6.2, 1.5), woodPegMat);
      peg.position.set(0, -9.8, 0);
      lg.add(band, peg);
    }
  }
}
