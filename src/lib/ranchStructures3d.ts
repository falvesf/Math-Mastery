// @ts-ignore
import * as THREE from 'skinview3d/node_modules/three';
import { RANCH_GRID_SIZE, type CustomFenceTile, type CustomHouseTile, gridToWorld } from './ranchBuilder';

export interface StructureRenderResult {
  group: THREE.Group;
  foodMound?: THREE.Mesh;
  waterMesh?: THREE.Mesh;
  leverPivot?: THREE.Group;
  restBucket?: THREE.Mesh;
  stockCrates?: THREE.Mesh[];
}

export function buildFoodTroughMesh(
  level: number,
  mats: { woodTex: THREE.Texture; hayTex: THREE.Texture; stoneTex: THREE.Texture }
): { group: THREE.Group; mound: THREE.Mesh } {
  const g = new THREE.Group();
  const lv = Math.max(1, level);
  const w = lv === 1 ? 2.0 : lv === 2 ? 2.4 : 2.85;
  const d = lv === 1 ? 1.0 : lv === 2 ? 1.15 : 1.3;
  const plankCol = lv === 1 ? 0xa6703d : lv === 2 ? 0x8b5a2b : 0x6d4c41;
  const plankMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: plankCol, roughness: 0.85 });
  const trimMat = lv >= 3
    ? new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x64748b, roughness: 0.75 })
    : new THREE.MeshStandardMaterial({ color: lv === 2 ? 0x475569 : 0x5c3818, roughness: 0.9 });

  const hx = w / 2 - 0.14;
  const hz = d / 2 - 0.12;
  [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.16), trimMat);
    leg.position.set(lx, 0.15, lz);
    leg.castShadow = true;
    g.add(leg);
  });
  const baseP = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), plankMat);
  baseP.position.y = 0.28; baseP.castShadow = true;
  const wallF = new THREE.Mesh(new THREE.BoxGeometry(w, 0.36, 0.1), plankMat); wallF.position.set(0, 0.46, d / 2 - 0.05);
  const wallB = new THREE.Mesh(new THREE.BoxGeometry(w, 0.36, 0.1), plankMat); wallB.position.set(0, 0.46, -d / 2 + 0.05);
  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, d - 0.18), trimMat); wallL.position.set(-w / 2 + 0.05, 0.46, 0);
  const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, d - 0.18), trimMat); wallR.position.set(w / 2 - 0.05, 0.46, 0);
  const mound = new THREE.Mesh(
    new THREE.BoxGeometry(w - 0.22, 0.26, d - 0.22),
    new THREE.MeshStandardMaterial({ map: mats.hayTex, color: 0xe6b83a, roughness: 0.95 })
  );
  mound.position.y = 0.44;
  g.add(baseP, wallF, wallB, wallL, wallR, mound);

  if (lv >= 2) {
    // Cobertura leve em Nv.2+ para proteger ração da chuva
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 0.1), trimMat); p1.position.set(-w / 2 + 0.12, 0.85, -d / 2 + 0.1);
    const p2 = p1.clone(); p2.position.set(w / 2 - 0.12, 0.85, -d / 2 + 0.1);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.08, d + 0.25), plankMat);
    roof.position.set(0, 1.42, 0); roof.rotation.x = 0.14; roof.castShadow = true;
    g.add(p1, p2, roof);
  }
  return { group: g, mound };
}

export function buildWaterTroughMesh(
  level: number,
  waterPct: number,
  mats: { stoneTex: THREE.Texture; woodTex: THREE.Texture }
): { group: THREE.Group; waterMesh: THREE.Mesh } {
  const g = new THREE.Group();
  const lv = Math.max(1, level);
  const w = lv === 1 ? 2.0 : lv === 2 ? 2.45 : 2.9;
  const d = lv === 1 ? 1.05 : lv === 2 ? 1.2 : 1.35;
  const basinCol = lv === 1 ? 0x868e96 : lv === 2 ? 0x64748b : 0x475569;
  const basinMat = new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: basinCol, roughness: 0.78 });
  const rimMat = lv >= 3
    ? new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.45, roughness: 0.35 })
    : new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });

  const baseW = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), basinMat);
  baseW.position.y = 0.07; baseW.castShadow = true; baseW.receiveShadow = true;
  const wF = new THREE.Mesh(new THREE.BoxGeometry(w, 0.46, 0.12), basinMat); wF.position.set(0, 0.35, d / 2 - 0.06); wF.castShadow = true;
  const wB = new THREE.Mesh(new THREE.BoxGeometry(w, 0.46, 0.12), basinMat); wB.position.set(0, 0.35, -d / 2 + 0.06); wB.castShadow = true;
  const wL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, d - 0.22), basinMat); wL.position.set(-w / 2 + 0.06, 0.35, 0); wL.castShadow = true;
  const wR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, d - 0.22), basinMat); wR.position.set(w / 2 - 0.06, 0.35, 0); wR.castShadow = true;
  const pumpPost = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.08 + (lv - 1) * 0.18, 0.22), rimMat);
  pumpPost.position.set(-w / 2 - 0.18, 0.54, 0); pumpPost.castShadow = true;
  const spout = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.1), rimMat);
  spout.position.set(-w / 2, 0.85 + (lv - 1) * 0.12, 0);
  g.add(baseW, wF, wB, wL, wR, pumpPost, spout);

  const wl = Math.max(0, Math.min(100, waterPct)) / 100;
  const hgt = Math.max(0.04, 0.36 * wl);
  const waterMesh = new THREE.Mesh(
    new THREE.BoxGeometry(w - 0.24, hgt, d - 0.24),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: wl > 0.02 ? 0.82 : 0.18,
      roughness: 0.15,
      metalness: 0.1,
      emissive: 0x0284c7,
      emissiveIntensity: 0.32,
    })
  );
  waterMesh.position.set(0, 0.14 + hgt / 2, 0);
  g.add(waterMesh);
  return { group: g, waterMesh };
}

/**
 * Estoque / Silo progressivo:
 * Nv.1 = banquinha simples de madeira
 * Nv.2 = galpão de madeira coberto
 * Nv.3 = grande celeiro + silo cilíndrico de grãos ao lado!
 */
export function buildStockStructureMesh(
  level: number,
  mats: { woodTex: THREE.Texture; stoneTex: THREE.Texture }
): { group: THREE.Group; crates: THREE.Mesh[] } {
  const g = new THREE.Group();
  const lv = Math.max(1, level);
  const crates: THREE.Mesh[] = [];
  const woodDark = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x5c3a1a, roughness: 0.9 });
  const woodMid = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x7c4a21, roughness: 0.88 });
  const crateMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0xc28a49, roughness: 0.85 });

  if (lv === 1) {
    // Nv.1: Banquinha simples
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 1.3), woodMid);
    base.position.y = 0.08; base.receiveShadow = true; base.castShadow = true;
    const post1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.32, 0.14), woodDark); post1.position.set(-0.85, 0.66, -0.54);
    const post2 = post1.clone(); post2.position.set(0.85, 0.66, -0.54);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.1, 1.4), new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.85 }));
    roof.position.set(0, 1.34, -0.04); roof.rotation.x = 0.12; roof.castShadow = true;
    g.add(base, post1, post2, roof);
  } else if (lv === 2) {
    // Nv.2: Galpão de madeira com paredes laterais e teto duas águas
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 1.75), woodDark);
    base.position.y = 0.09; base.receiveShadow = true;
    const wallB = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.55, 0.12), woodMid); wallB.position.set(0, 0.86, -0.78);
    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.55, 1.5), woodMid); wallL.position.set(-1.12, 0.86, -0.05);
    const wallR = wallL.clone(); wallR.position.set(1.12, 0.86, -0.05);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.9, 0.9, 4), new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.85 }));
    roof.position.set(0, 2.08, -0.05); roof.rotation.y = Math.PI / 4; roof.castShadow = true;
    g.add(base, wallB, wallL, wallR, roof);
  } else {
    // Nv.3: Celeiro grande + Silo alto metálico/pedra ao lado
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.2, 2.0), new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x64748b }));
    base.position.y = 0.1; base.receiveShadow = true;
    const barnBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.85, 1.7), new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.84 }));
    barnBody.position.set(-0.28, 1.08, -0.08); barnBody.castShadow = true;
    const barnRoof = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.05, 4), new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 }));
    barnRoof.position.set(-0.28, 2.52, -0.08); barnRoof.rotation.y = Math.PI / 4; barnRoof.castShadow = true;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 0.08), woodDark);
    door.position.set(-0.28, 0.82, 0.78);
    // Silo cilíndrico à direita
    const silo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.58, 2.85, 14),
      new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0xcbd5e1, metalness: 0.35, roughness: 0.5 })
    );
    silo.position.set(1.22, 1.48, -0.2); silo.castShadow = true;
    const siloDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.56, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.45, roughness: 0.4 })
    );
    siloDome.position.set(1.22, 2.9, -0.2);
    g.add(base, barnBody, barnRoof, door, silo, siloDome);
  }

  const crateCoords: [number, number, number][] = [
    [-0.54, 0.36, 0.35], [0, 0.36, 0.35], [0.54, 0.36, 0.35],
    [-0.28, 0.72, 0.1], [0.28, 0.72, 0.1], [0, 1.04, 0.1],
  ];
  crateCoords.forEach(([cx, cy, cz]) => {
    const cm = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.32, 0.4), crateMat);
    cm.position.set(cx, cy, cz); cm.castShadow = true; cm.visible = false;
    g.add(cm);
    crates.push(cm);
  });
  return { group: g, crates };
}

/**
 * Banho progressivo:
 * Nv.1 = mangueira simples acoplada na torneira
 * Nv.2 = piso de pedra com chuveiro e balde de sabão
 * Nv.3 = estação completa de banho pet coberta
 */
export function buildBathStationMesh(
  level: number,
  mats: { stoneTex: THREE.Texture; woodTex: THREE.Texture }
): THREE.Group {
  const g = new THREE.Group();
  const lv = Math.max(1, level);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.9 });
  if (lv === 1) {
    // Mangueira acoplada na torneira simples
    const faucetPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.95, 8), new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5 }));
    faucetPost.position.set(-0.75, 0.475, -0.55); faucetPost.castShadow = true;
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6 }));
    nozzle.position.set(-0.62, 0.85, -0.55);
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 18), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 }));
    hose.position.set(-0.65, 0.58, -0.52); hose.rotation.y = Math.PI / 2;
    const matPatch = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.04, 12), new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x94a3b8, roughness: 0.7 }));
    matPatch.position.y = 0.02;
    g.add(faucetPost, nozzle, hose, matPatch);
  } else {
    const padSize = lv === 2 ? 2.3 : 2.65;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(padSize, 0.08, padSize - 0.15),
      new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: lv === 3 ? 0xbae6fd : 0x94a3b8, roughness: 0.55 })
    );
    pad.position.y = 0.04; pad.receiveShadow = true;
    const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.09, 12), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    drain.position.y = 0.045;
    const hosePost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.55, 0.18), postMat);
    hosePost.position.set(-padSize / 2 + 0.18, 0.77, -padSize / 2 + 0.22); hosePost.castShadow = true;
    const hoseCoil = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 }));
    hoseCoil.position.set(-padSize / 2 + 0.3, 0.85, -padSize / 2 + 0.22); hoseCoil.rotation.y = Math.PI / 2;
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }));
    bucket.position.set(-padSize / 2 + 0.28, 0.18, padSize / 2 - 0.28); bucket.castShadow = true;
    const foamTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
    foamTop.position.set(-padSize / 2 + 0.28, 0.35, padSize / 2 - 0.28);
    g.add(pad, drain, hosePost, hoseCoil, bucket, foamTop);

    if (lv >= 3) {
      // Estação coberta Nv.3 com arco de ducha e toldo azul
      const p2 = hosePost.clone(); p2.position.set(padSize / 2 - 0.18, 0.77, -padSize / 2 + 0.22);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(padSize + 0.1, 0.1, 1.7), new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x0369a1, roughness: 0.75 }));
      canopy.position.set(0, 1.62, -0.2); canopy.rotation.x = 0.08; canopy.castShadow = true;
      const showerHead = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6 }));
      showerHead.position.set(0, 1.5, 0);
      g.add(p2, canopy, showerHead);
    }
  }
  return g;
}

/**
 * Palha / Abrigo progressivo:
 * Nv.1 = cama de palha ao relento
 * Nv.2 = cobertura aberta sobre a cama de palha
 * Nv.3 = baia fechada aconchegante de madeira com telhado
 */
export function buildHayShelterEnclosure(level: number, mats: { woodTex: THREE.Texture }): THREE.Group | null {
  const lv = Math.max(1, level);
  if (lv <= 1) return null;
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x6b4423, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: lv >= 3 ? 0x7c2d12 : 0x9a6b38, roughness: 0.85 });

  [[-1.4, -1.35], [1.4, -1.35], [-1.4, 1.35], [1.4, 1.35]].forEach(([px, pz]) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.75, 0.18), postMat);
    post.position.set(px, 0.875, pz); post.castShadow = true;
    g.add(post);
  });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 3.1), roofMat);
  roof.position.set(0, 1.82, 0); roof.rotation.x = 0.08; roof.castShadow = true;
  g.add(roof);

  if (lv >= 3) {
    // Paredes fechando 3 lados no Nv.3 para abrigo térmico
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.45, 0.12), postMat); back.position.set(0, 0.74, -1.35); back.castShadow = true;
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 2.7), postMat); left.position.set(-1.4, 0.74, 0); left.castShadow = true;
    const right = left.clone(); right.position.set(1.4, 0.74, 0);
    g.add(back, left, right);
  }
  return g;
}

/**
 * Maternidade progressiva:
 * Nv.1 = ninho de palha no chão
 * Nv.2 = cercadinho baixo ao redor do ninho
 * Nv.3 = berçário coberto aconchegante com lanterna
 */
export function buildBreedingNestMesh(
  level: number,
  mats: { hayTex: THREE.Texture; woodTex: THREE.Texture }
): THREE.Group {
  const g = new THREE.Group();
  const lv = Math.max(1, level);
  const nest = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.22, 0.18, 12),
    new THREE.MeshStandardMaterial({ map: mats.hayTex, color: 0xfde047, roughness: 0.9 })
  );
  nest.position.y = 0.09;
  g.add(nest);

  if (lv >= 2) {
    const railMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x9a6b38, roughness: 0.85 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.07, 6, 14), railMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.42;
    g.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 0.1), railMat);
      p.position.set(Math.cos(a) * 1.26, 0.26, Math.sin(a) * 1.26);
      g.add(p);
    }
  }
  if (lv >= 3) {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.85, 6), new THREE.MeshStandardMaterial({ color: 0x9d174d, roughness: 0.85 }));
    roof.position.y = 1.65; roof.castShadow = true;
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.12), new THREE.MeshStandardMaterial({ color: 0x78350f }));
    p1.position.set(-1.1, 0.675, -0.7);
    const p2 = p1.clone(); p2.position.set(1.1, 0.675, -0.7);
    g.add(roof, p1, p2);
  }
  return g;
}

/** Renderiza os blocos modulares da casa personalizada do jogador (piso, parede, porta e telhado). */
export function buildCustomHouseGroup(
  tiles: CustomHouseTile[],
  mats: { woodTex: THREE.Texture; stoneTex: THREE.Texture; hayTex: THREE.Texture; isWinter: boolean }
): THREE.Group {
  const g = new THREE.Group();
  const s = RANCH_GRID_SIZE;
  const woodFloorMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0xa6703d, roughness: 0.88 });
  const stoneFloorMat = new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x64748b, roughness: 0.85 });
  const woodWallMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x8b5a2b, roughness: 0.86 });
  const stoneWallMat = new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x78716c, roughness: 0.9 });
  const doorMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: 0x4b2b12, roughness: 0.8 });
  const strawRoofMat = new THREE.MeshStandardMaterial({ map: mats.hayTex, color: mats.isWinter ? 0xe2e8f0 : 0xd4a017, roughness: 0.92 });
  const woodRoofMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: mats.isWinter ? 0xcbd5e1 : 0x5a3419, roughness: 0.88 });
  const clayRoofMat = new THREE.MeshStandardMaterial({ color: mats.isWinter ? 0xe2e8f0 : 0xb45309, roughness: 0.82 });

  for (const t of tiles) {
    const { x, z } = gridToWorld(t.gx, t.gz);
    if (t.floor === 'wood' || t.floor === 'stone') {
      const fl = new THREE.Mesh(new THREE.BoxGeometry(s, 0.1, s), t.floor === 'stone' ? stoneFloorMat : woodFloorMat);
      fl.position.set(x, 0.05, z); fl.receiveShadow = true;
      g.add(fl);
    }
    if (t.wall === 'wood' || t.wall === 'stone') {
      const wl = new THREE.Mesh(new THREE.BoxGeometry(s - 0.08, 2.2, s - 0.08), t.wall === 'stone' ? stoneWallMat : woodWallMat);
      wl.position.set(x, 1.1, z); wl.castShadow = true; wl.receiveShadow = true;
      g.add(wl);
    } else if (t.wall === 'door') {
      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(s - 0.08, 0.45, 0.25), woodWallMat);
      topFrame.position.set(x, 1.98, z);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(s * 0.65, 1.75, 0.14), doorMat);
      leaf.position.set(x, 0.88, z);
      g.add(topFrame, leaf);
    }
    if (t.roof !== 'none') {
      const rMat = t.roof === 'straw' ? strawRoofMat : t.roof === 'clay' ? clayRoofMat : woodRoofMat;
      const rf = new THREE.Mesh(new THREE.BoxGeometry(s + 0.12, 0.22, s + 0.12), rMat);
      rf.position.set(x, 2.32, z); rf.castShadow = true;
      g.add(rf);
    }
  }
  return g;
}

/** Renderiza cercas e porteiras modulares desenhadas no grid pelo jogador. */
export function buildCustomFenceGroup(
  fences: CustomFenceTile[],
  mats: { woodTex: THREE.Texture; stoneTex: THREE.Texture }
): {
  group: THREE.Group;
  clickableGates: Array<{ key: string; mesh: THREE.Object3D }>;
  clickableFences: Array<{ key: string; kind: 'fence' | 'gate'; mesh: THREE.Object3D }>;
} {
  const g = new THREE.Group();
  const clickableGates: Array<{ key: string; mesh: THREE.Object3D }> = [];
  const clickableFences: Array<{ key: string; kind: 'fence' | 'gate'; mesh: THREE.Object3D }> = [];
  const s = RANCH_GRID_SIZE;
  const fSet = new Set(fences.map(f => f.key));

  for (const ft of fences) {
    const { x, z } = gridToWorld(ft.gx, ft.gz);
    const lv = Math.max(1, ft.level || 1);
    const fg = new THREE.Group();
    fg.position.set(x, 0, z);
    if (ft.rotation) fg.rotation.y = ft.rotation;
    const postMat = lv >= 3
      ? new THREE.MeshStandardMaterial({ map: mats.stoneTex, color: 0x64748b, roughness: 0.8 })
      : new THREE.MeshStandardMaterial({ map: mats.woodTex, color: lv === 2 ? 0x6b4423 : 0x8b5a2b, roughness: 0.86 });
    const railMat = new THREE.MeshStandardMaterial({ map: mats.woodTex, color: lv >= 2 ? 0x7c4a21 : 0xa06b38, roughness: 0.85 });

    if (ft.kind === 'gate') {
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.32, 0.24), postMat); pL.position.set(-s / 2 + 0.12, 0.66, 0);
      const pR = pL.clone(); pR.position.set(s / 2 - 0.12, 0.66, 0);
      const leaf = new THREE.Group();
      leaf.position.set(-s / 2 + 0.14, 0, 0);
      const gTop = new THREE.Mesh(new THREE.BoxGeometry(s - 0.28, 0.14, 0.12), railMat); gTop.position.set((s - 0.28) / 2, 0.9, 0);
      const gMid = gTop.clone(); gMid.position.y = 0.48;
      leaf.add(gTop, gMid);
      if (ft.open) leaf.rotation.y = Math.PI * 0.48;
      const hit = new THREE.Mesh(new THREE.BoxGeometry(s, 1.3, s), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      hit.position.y = 0.65;
      fg.add(pL, pR, leaf, hit);
      fg.userData.customGateKey = ft.key;
      clickableGates.push({ key: ft.key, mesh: fg });
      clickableFences.push({ key: ft.key, kind: 'gate', mesh: fg });
    } else {
      const postW = lv >= 3 ? 0.3 : 0.24;
      const post = new THREE.Mesh(new THREE.BoxGeometry(postW, 1.15, postW), postMat);
      post.position.y = 0.575; post.castShadow = true;
      fg.add(post);

      const hasN = fSet.has(`${ft.gx},${ft.gz - 1}`);
      const hasS = fSet.has(`${ft.gx},${ft.gz + 1}`);
      const hasW = fSet.has(`${ft.gx - 1},${ft.gz}`);
      const hasE = fSet.has(`${ft.gx + 1},${ft.gz}`);
      const railHeights = lv >= 2 ? [0.35, 0.64, 0.94] : [0.42, 0.86];

      const addArm = (dx: number, dz: number, hor: boolean) => {
        for (const ry of railHeights) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(hor ? s / 2 : 0.1, 0.11, hor ? 0.1 : s / 2), railMat);
          r.position.set(dx, ry, dz); r.castShadow = true;
          fg.add(r);
        }
      };
      if (hasN) addArm(0, -s / 4, false);
      if (hasS) addArm(0, s / 4, false);
      if (hasW) addArm(-s / 4, 0, true);
      if (hasE) addArm(s / 4, 0, true);
      if (!hasN && !hasS && !hasW && !hasE) {
        addArm(-s / 4, 0, true);
        addArm(s / 4, 0, true);
      }
      const hit = new THREE.Mesh(new THREE.BoxGeometry(s * 0.85, 1.2, s * 0.85), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      hit.position.y = 0.6;
      fg.add(hit);
      clickableFences.push({ key: ft.key, kind: 'fence', mesh: fg });
    }
    g.add(fg);
  }
  return { group: g, clickableGates, clickableFences };
}
