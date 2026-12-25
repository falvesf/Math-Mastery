import { useEffect, useRef } from 'react';
// @ts-ignore - Three do skinview3d (mesma instância usada pelos avatares/monstros)
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { PlayerObject } from 'skinview3d';
import { applyTextureAnisotropy } from '../lib/studioEnv';
import { generateMinecraftSkinUrl } from '../lib/SkinGenerator';
import { applyPetCoatColor, attachPetAccessories, type PetAppearance } from '../lib/petCustomization';
import { getRanchSession, saveRanchSession } from '../lib/ranchSession';

export interface RanchPetView {
  id: string;
  name: string;
  modelUrl?: string;
  skinUrl?: string;
  slim?: boolean;
  state: 'ranch' | 'equipped' | 'ran_away' | 'dead';
  angry?: boolean;
  sad?: boolean;
  selected?: boolean;
  hunger?: number;
  thirst?: number;
  interaction?: number;
  training?: number;
  energy?: number;
  hygiene?: number;
  bladder?: number;
  appearance?: PetAppearance | null;
}

interface Ranch3DProps {
  pets: RanchPetView[];
  waterLevel: number; // 0..100
  hasFood?: boolean;
  hasWater?: boolean;
  hasHay?: boolean;
  playerAvatarConfig?: any;
  workOutfit?: boolean;
  visitorName?: string | null;
  sessionOwnerId?: string | null;
  onSelectPet?: (id: string) => void;
  onPetDrink?: (petId: string) => void;
  onPetEat?: (petId: string) => void;
  onPetSleep?: (petId: string) => void;
  onPetPoop?: (petId: string) => void;
  onPetClean?: () => void;
  onPetMentored?: (mentorId: string, pupilId: string) => void;
  height?: number;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Desenha um balão de PENSAMENTO (nuvem com bolinhas) ou FALA (pílula com pontinha)
 * em CanvasTexture para exibir emoções, necessidades e falas naturais.
 */
function drawBubbleCanvas(text: string, kind: 'thought' | 'speech' = 'thought'): { tex: THREE.CanvasTexture; w: number; h: number } {
  const c = document.createElement('canvas');
  const ctx0 = c.getContext('2d')!;
  const isEmojiOnly = text.length <= 4 && !/[a-zA-Z0-9]/.test(text);
  const font = isEmojiOnly ? 34 : 20;
  ctx0.font = `bold ${font}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
  const tw = Math.ceil(ctx0.measureText(text).width);
  const padX = isEmojiOnly ? 18 : 22;
  const bw = Math.max(isEmojiOnly ? 68 : 110, tw + padX * 2);
  const bh = isEmojiOnly ? 52 : 44;
  c.width = bw + 12;
  c.height = bh + 28;
  const ctx = c.getContext('2d')!;
  const x = 6, y = 4;
  ctx.fillStyle = kind === 'thought' ? 'rgba(255,255,255,0.95)' : 'rgba(254,249,195,0.97)';
  ctx.strokeStyle = kind === 'thought' ? 'rgba(100,116,139,0.55)' : 'rgba(180,83,9,0.55)';
  ctx.lineWidth = 2.5;
  const r = 18;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + bw - r, y);
  ctx.quadraticCurveTo(x + bw, y, x + bw, y + r);
  ctx.lineTo(x + bw, y + bh - r);
  ctx.quadraticCurveTo(x + bw, y + bh, x + bw - r, y + bh);
  ctx.lineTo(x + r, y + bh);
  ctx.quadraticCurveTo(x, y + bh, x, y + bh - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (kind === 'thought') {
    [[x + bw * 0.45, y + bh + 7, 5], [x + bw * 0.42, y + bh + 16, 3]].forEach(([cx, cy, cr]) => {
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
  } else {
    ctx.beginPath();
    ctx.moveTo(x + bw * 0.44, y + bh);
    ctx.lineTo(x + bw * 0.50, y + bh + 13);
    ctx.lineTo(x + bw * 0.56, y + bh);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.font = `bold ${font}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + bw / 2, y + bh / 2 + 1);

  const tex = new THREE.CanvasTexture(c);
  try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
  return { tex, w: c.width, h: c.height };
}

/**
 * Rancho 3D: cercado + cochos (com nível de água) + palha + avatar do jogador + pets personalizados.
 * Mantém a cena viva sem teletransportes quando o estado do pet muda.
 */
export default function Ranch3D({
  pets,
  waterLevel,
  hasFood = true,
  hasWater = true,
  hasHay = true,
  playerAvatarConfig,
  workOutfit = true,
  visitorName = null,
  sessionOwnerId = null,
  onSelectPet,
  onPetDrink,
  onPetEat,
  onPetSleep,
  onPetPoop,
  onPetClean,
  onPetMentored,
  height = 380,
}: Ranch3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const petsRef = useRef(pets);
  petsRef.current = pets;
  const waterLevelRef = useRef(waterLevel);
  waterLevelRef.current = waterLevel;
  const workOutfitRef = useRef(workOutfit);
  workOutfitRef.current = workOutfit;
  const visitorNameRef = useRef(visitorName);
  visitorNameRef.current = visitorName;
  const workOutfitGroupRef = useRef<{ hat: THREE.Group; apron: THREE.Mesh; fork: THREE.Group } | null>(null);
  const onSelectPetRef = useRef(onSelectPet);
  onSelectPetRef.current = onSelectPet;
  const onPetDrinkRef = useRef(onPetDrink);
  onPetDrinkRef.current = onPetDrink;
  const onPetEatRef = useRef(onPetEat);
  onPetEatRef.current = onPetEat;
  const onPetSleepRef = useRef(onPetSleep);
  onPetSleepRef.current = onPetSleep;
  const onPetPoopRef = useRef(onPetPoop);
  onPetPoopRef.current = onPetPoop;
  const onPetCleanRef = useRef(onPetClean);
  onPetCleanRef.current = onPetClean;
  const onPetMentoredRef = useRef(onPetMentored);
  onPetMentoredRef.current = onPetMentored;
  const syncPetsRef = useRef<((nextPets: RanchPetView[]) => void) | null>(null);
  const petIdsKey = pets.map(p => p.id).join(',');
  const playerCfgKey = JSON.stringify(playerAvatarConfig || null);

  useEffect(() => {
    syncPetsRef.current?.(pets);
  }, [pets]);

  useEffect(() => {
    const wg = workOutfitGroupRef.current;
    if (!wg) return;
    wg.hat.visible = workOutfit;
    wg.apron.visible = workOutfit;
    wg.fork.visible = workOutfit;
  }, [workOutfit]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    const width = mount.clientWidth || 700;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#7ec8f8');
    scene.fog = new THREE.Fog(new THREE.Color('#bde4ff'), 24, 65);
    scene.add(new THREE.HemisphereLight(0xdff4ff, 0x5c7a3b, 0.75));
    const sun = new THREE.DirectionalLight(0xfff5e0, 1.35);
    sun.position.set(10, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    scene.add(sun);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 300);

    // Helper para texturas pixel-art procedurais (grama, terra, madeira, palha)
    const makePixelTex = (palette: string[], size = 16, repeat = 1) => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d')!;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          ctx.fillStyle = palette[(x * 7 + y * 13 + ((x ^ y) * 3)) % palette.length];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
      return tex;
    };

    const grassTex = makePixelTex(['#5da838', '#529930', '#67b540', '#4d8e2c'], 16, 20);
    const dirtTex = makePixelTex(['#c29258', '#b5844b', '#cca066', '#ab7b42'], 16, 6);
    const woodTex = makePixelTex(['#8b5a2b', '#7a4d22', '#9b6735', '#6e431b'], 16, 2);
    const hayTex = makePixelTex(['#e5c142', '#d4ad32', '#f0cf56', '#c59c28'], 16, 2);
    const stoneTex = makePixelTex(['#7a808a', '#686e78', '#8b919c', '#5e646e'], 16, 2);

    // Chão externo (pasto verde texturizado) + área interna do cercado (terra batida)
    const pasture = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 })
    );
    pasture.rotation.x = -Math.PI / 2;
    pasture.receiveShadow = true;
    scene.add(pasture);

    const corralFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(14.2, 14.2),
      new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.95 })
    );
    corralFloor.rotation.x = -Math.PI / 2;
    corralFloor.position.y = 0.015;
    corralFloor.receiveShadow = true;
    scene.add(corralFloor);

    // Caminho de pedrinhas na entrada frontal (+Z)
    const pathMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.8 - i * 0.1, 0.04, 0.7), pathMat);
      step.position.set(0, 0.02, 7.6 + i * 0.95);
      step.receiveShadow = true;
      scene.add(step);
    }

    // Sol e nuvens no céu
    const sunOrb = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffe484 }));
    sunOrb.position.set(22, 20, -28);
    scene.add(sunOrb);
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    [[-16, 14, -22, 4.5], [4, 16, -26, 5.5], [18, 13, -18, 3.8], [-22, 15, 6, 4.2]].forEach(([cx, cy, cz, cw]) => {
      const cg = new THREE.Group();
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(cw, 1.1, 2.2), cloudMat);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.6, 0.9, 1.8), cloudMat);
      c2.position.set(0.3, 0.7, 0);
      cg.add(c1, c2);
      cg.position.set(cx, cy, cz);
      scene.add(cg);
    });

    // Cercado rústico de madeira (mourões + travessas duplas + porteira frontal)
    const R = 7;
    const postMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc99c6d, roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xe6be8a, roughness: 0.8 });
    const postCapMat = new THREE.MeshStandardMaterial({ color: 0x5c3818, roughness: 0.9 });
    const addPost = (px: number, pz: number) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.18, 0.24), postMat);
      post.position.set(px, 0.59, pz); post.castShadow = true; post.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3), postCapMat);
      cap.position.set(px, 1.2, pz); cap.castShadow = true;
      scene.add(post, cap);
    };
    const addRail = (cx: number, cz: number, lenX: number, lenZ: number) => {
      [0.42, 0.88].forEach(ry => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.12, lenZ), railMat);
        rail.position.set(cx, ry, cz); rail.castShadow = true;
        scene.add(rail);
      });
    };
    const stepPts = [-7, -4.66, -2.33, 0, 2.33, 4.66, 7];
    stepPts.forEach(v => {
      addPost(v, -R);
      if (Math.abs(v) > 0.5) addPost(v, R); // deixa vão para porteira no centro frontal
      if (Math.abs(v) < R) { addPost(-R, v); addPost(R, v); }
    });
    // Postes da porteira frontal
    addPost(-1.35, R); addPost(1.35, R);
    addRail(0, -R, 2 * R, 0.1);
    addRail(-R, 0, 0.1, 2 * R);
    addRail(R, 0, 0.1, 2 * R);
    addRail(-4.18, R, 5.65, 0.1);
    addRail(4.18, R, 5.65, 0.1);
    // Porteira de madeira entreaberta
    const gateGroup = new THREE.Group();
    gateGroup.position.set(-1.35, 0, R);
    gateGroup.rotation.y = 0.25;
    [0.42, 0.88].forEach(ry => {
      const gr = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.08), postCapMat);
      gr.position.set(1.3, ry, 0); gr.castShadow = true;
      gateGroup.add(gr);
    });
    const gDiag = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.09, 0.07), postCapMat);
    gDiag.position.set(1.3, 0.65, 0); gDiag.rotation.z = 0.22;
    gateGroup.add(gDiag);
    scene.add(gateGroup);

    // Pequeno celeiro decorativo atrás do cercado + árvores estilizadas
    const barn = new THREE.Group();
    const barnWall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.8, 3.6), new THREE.MeshStandardMaterial({ color: 0xb83b32, roughness: 0.85 }));
    barnWall.position.y = 1.4; barnWall.castShadow = true; barnWall.receiveShadow = true;
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4e3222, roughness: 0.9 });
    const roofL = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.24, 4.1), roofMat);
    roofL.position.set(-1.15, 3.3, 0); roofL.rotation.z = 0.55; roofL.castShadow = true;
    const roofR = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.24, 4.1), roofMat);
    roofR.position.set(1.15, 3.3, 0); roofR.rotation.z = -0.55; roofR.castShadow = true;
    const barnDoor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.9, 0.12), new THREE.MeshStandardMaterial({ map: woodTex, color: 0x8b5a2b }));
    barnDoor.position.set(0, 0.95, 1.82);
    const barnWin = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 0.12), new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xf59e0b, emissiveIntensity: 0.25 }));
    barnWin.position.set(0, 2.35, 1.82);
    barn.add(barnWall, roofL, roofR, barnDoor, barnWin);
    barn.position.set(-6.5, 0, -11.5);
    barn.rotation.y = 0.25;
    scene.add(barn);

    const addTree = (tx: number, tz: number, sc = 1) => {
      const tg = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.2, 0.65), postCapMat);
      trunk.position.y = 1.1; trunk.castShadow = true;
      const leavesMat = new THREE.MeshStandardMaterial({ color: 0x3f8f34, roughness: 0.9 });
      const crown1 = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.6, 2.3), leavesMat);
      crown1.position.y = 2.6; crown1.castShadow = true;
      const crown2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5), leavesMat);
      crown2.position.y = 3.6; crown2.castShadow = true;
      tg.add(trunk, crown1, crown2);
      tg.position.set(tx, 0, tz);
      tg.scale.setScalar(sc);
      scene.add(tg);
    };
    addTree(10.5, -9.5, 1.15);
    addTree(-11.2, -4.5, 0.95);
    addTree(11.4, 5.2, 1.05);

    // Tufos de grama e florzinhas fora do cercado
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0x4ca638, roughness: 1 });
    const flowerColors = [0xfef08a, 0xf9a8d4, 0xffffff];
    [[-9.5, 3], [-10, -8], [9.5, -3], [9.8, 8.5], [-8.8, 9.5], [3.5, -10.5]].forEach(([fx, fz], i) => {
      const tuft = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 0.35), tuftMat);
      tuft.position.set(fx, 0.12, fz);
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), new THREE.MeshStandardMaterial({ color: flowerColors[i % flowerColors.length] }));
      fl.position.set(fx + 0.1, 0.3, fz);
      scene.add(tuft, fl);
    });

    // Cocho de comida detalhado (madeira com pés, bordas e ração dourada dentro)
    if (hasFood) {
      const foodTrough = new THREE.Group();
      const plankMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xa6703d, roughness: 0.85 });
      const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3818, roughness: 0.9 });
      [[-0.85, -0.38], [0.85, -0.38], [-0.85, 0.38], [0.85, 0.38]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.14), darkWoodMat);
        leg.position.set(lx, 0.14, lz); leg.castShadow = true;
        foodTrough.add(leg);
      });
      const baseP = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 1.0), plankMat);
      baseP.position.y = 0.28; baseP.castShadow = true;
      const wallF = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.32, 0.1), plankMat); wallF.position.set(0, 0.44, 0.45);
      const wallB = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.32, 0.1), plankMat); wallB.position.set(0, 0.44, -0.45);
      const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.8), plankMat); wallL.position.set(-0.95, 0.44, 0);
      const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.8), plankMat); wallR.position.set(0.95, 0.44, 0);
      const feedMound = new THREE.Mesh(
        new THREE.BoxGeometry(1.78, 0.22, 0.78),
        new THREE.MeshStandardMaterial({ map: hayTex, color: 0xe6b83a, roughness: 0.95 })
      );
      feedMound.position.y = 0.42;
      foodTrough.add(baseP, wallF, wallB, wallL, wallR, feedMound);
      foodTrough.position.set(-3.4, 0, -4.8);
      foodTrough.rotation.y = 0.18;
      scene.add(foodTrough);
    }

    // Fardos de palha amarrados + caminha de palha no chão
    if (hasHay) {
      const hayGroup = new THREE.Group();
      const hayMat = new THREE.MeshStandardMaterial({ map: hayTex, color: 0xf0cc4b, roughness: 0.95 });
      const twineMat = new THREE.MeshStandardMaterial({ color: 0x8c5321, roughness: 0.9 });
      const bedding = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.08, 14), hayMat);
      bedding.position.y = 0.04; bedding.receiveShadow = true;
      hayGroup.add(bedding);
      const addBale = (bx: number, by: number, bz: number, ry = 0) => {
        const bg = new THREE.Group();
        const bale = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.56, 0.68), hayMat);
        bale.castShadow = true; bale.receiveShadow = true;
        const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 0.7), twineMat); t1.position.x = -0.32;
        const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 0.7), twineMat); t2.position.x = 0.32;
        bg.add(bale, t1, t2);
        bg.position.set(bx, by, bz); bg.rotation.y = ry;
        hayGroup.add(bg);
      };
      addBale(-0.35, 0.32, 0.25, 0.15);
      addBale(0.65, 0.32, -0.2, -0.4);
      addBale(0.05, 0.88, 0.08, 0.55);
      hayGroup.position.set(4.2, 0, 4.1);
      scene.add(hayGroup);
    }

    // Bebedouro de pedra/madeira com bica d'água e ÁGUA AZUL visível com ondulação
    let waterMesh: THREE.Mesh | null = null;
    if (hasWater) {
      const waterGroup = new THREE.Group();
      const basinMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x868e96, roughness: 0.8 });
      const baseW = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 1.15), basinMat);
      baseW.position.y = 0.07; baseW.castShadow = true; baseW.receiveShadow = true;
      const wF = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.44, 0.12), basinMat); wF.position.set(0, 0.34, 0.515); wF.castShadow = true;
      const wB = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.44, 0.12), basinMat); wB.position.set(0, 0.34, -0.515); wB.castShadow = true;
      const wL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.92), basinMat); wL.position.set(-1.04, 0.34, 0); wL.castShadow = true;
      const wR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.92), basinMat); wR.position.set(1.04, 0.34, 0); wR.castShadow = true;
      // Bica / bomba de madeira ao lado
      const pumpPost = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.05, 0.2), postCapMat); pumpPost.position.set(-1.28, 0.525, 0); pumpPost.castShadow = true;
      const spout = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.1), basinMat); spout.position.set(-1.06, 0.82, 0);
      waterGroup.add(baseW, wF, wB, wL, wR, pumpPost, spout);

      const wl = Math.max(0, Math.min(100, waterLevel)) / 100;
      const hgt = Math.max(0.04, 0.36 * wl);
      waterMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.94, hgt, 0.88),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: wl > 0.02 ? 0.82 : 0.2,
          roughness: 0.15,
          metalness: 0.1,
          emissive: 0x0284c7,
          emissiveIntensity: 0.32,
        })
      );
      waterMesh.position.set(0, 0.14 + hgt / 2, 0);
      waterGroup.add(waterMesh);
      waterGroup.position.set(3.2, 0, -4.8);
      waterGroup.rotation.y = -0.15;
      scene.add(waterGroup);
    }

    // Pets (glb/skin) no cercado com IA de fazenda (pastar, comer, beber, dormir na palha, brincar/correr)
    type PetMode = 'graze' | 'eat' | 'drink' | 'sleep' | 'play' | 'fight' | 'mentor' | 'run' | 'pause';
    interface PetActor {
      id: string;
      g: THREE.Group;
      base: THREE.Group;
      ring?: THREE.Mesh;
      modelUrl?: string;
      skinUrl?: string;
      appearanceKey?: string;
      mode: PetMode;
      modeTimer: number;
      tx: number;
      tz: number;
      speed: number;
      curSpeed: number;
      yaw: number;
      angry: boolean;
      sad: boolean;
      dead: boolean;
      hunger: number;
      thirst: number;
      interaction: number;
      training: number;
      energy: number;
      hygiene: number;
      bladder: number;
      legPhase: number;
      legs?: any;
      mixer?: THREE.AnimationMixer;
      clips?: { walk?: THREE.AnimationClip; idle?: THREE.AnimationClip };
      animAction?: THREE.AnimationAction;
      currentAnim?: string;
      bubble?: THREE.Sprite;
      lastBubbleKey?: string;
      playTargetIdx?: number;
      drankThisVisit?: boolean;
      ateThisVisit?: boolean;
      sleptThisVisit?: boolean;
      mentoredThisVisit?: boolean;
    }
    const petGroups: PetActor[] = [];
    const loader = new GLTFLoader();
    const placeAt = () => ({ x: (Math.random() - 0.5) * 9.8, z: (Math.random() - 0.5) * 9.8 });

    const makeBubbleSprite = (): THREE.Sprite => {
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      spr.position.set(0, 2.05, 0);
      spr.visible = false;
      spr.renderOrder = 999;
      return spr;
    };

    const setActorBubble = (actor: { bubble?: THREE.Sprite; lastBubbleKey?: string }, text: string | null, kind: 'thought' | 'speech' = 'thought') => {
      if (!actor.bubble) return;
      if (!text) { actor.bubble.visible = false; actor.lastBubbleKey = undefined; return; }
      actor.bubble.visible = true;
      const key = `${kind}:${text}`;
      if (actor.lastBubbleKey === key) return;
      actor.lastBubbleKey = key;
      const { tex, w, h } = drawBubbleCanvas(text, kind);
      (actor.bubble.material as THREE.SpriteMaterial).map?.dispose?.();
      (actor.bubble.material as THREE.SpriteMaterial).map = tex;
      (actor.bubble.material as THREE.SpriteMaterial).needsUpdate = true;
      actor.bubble.scale.set(w / 72, h / 72, 1);
    };

    const buildPetVisual = async (pg: PetActor, p: RanchPetView) => {
      while (pg.base.children.length) pg.base.remove(pg.base.children[0]);
      pg.legs = undefined;
      pg.mixer = undefined;
      try {
        if (p.modelUrl) {
          const gltf: any = await loader.loadAsync(p.modelUrl);
          if (disposed) return;
          const model = gltf.scene;
          applyTextureAnisotropy(model, renderer);
          if (p.skinUrl) {
            try {
              const tl = new THREE.TextureLoader(); if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
              const tex: any = await new Promise((res, rej) => tl.load(p.skinUrl as string, res, undefined, rej));
              if (tex) { tex.flipY = false; try { tex.colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ } tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; model.traverse((ch: any) => { if (ch.isMesh && ch.material) { const ms = Array.isArray(ch.material) ? ch.material : [ch.material]; ms.forEach((m: any) => { m.map = tex; m.needsUpdate = true; }); } }); }
            } catch { /* mantém */ }
          }
          const box = new THREE.Box3().setFromObject(model); const size = new THREE.Vector3(); box.getSize(size); const c = new THREE.Vector3(); box.getCenter(c);
          const md = Math.max(0.001, size.x, size.y, size.z); const s = 1.7 / md;
          model.scale.setScalar(s); model.position.set(-c.x * s, -box.min.y * s, -c.z * s); model.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });
          if (p.appearance?.coatColor) applyPetCoatColor(model, p.appearance.coatColor);
          pg.base.add(model);
          if (p.appearance) attachPetAccessories(model, p.appearance);
          const anims: THREE.AnimationClip[] = gltf.animations || [];
          if (anims.length > 0) {
            pg.mixer = new THREE.AnimationMixer(model);
            pg.clips = {
              walk: anims.find(cl => /walk|run|move/i.test(cl.name)) || anims[0],
              idle: anims.find(cl => /idle|stand|wait/i.test(cl.name)) || anims[0],
            };
          }
        } else if (p.skinUrl) {
          const po: any = new PlayerObject(); po.skin.modelType = p.slim ? 'slim' : 'default';
          const tl = new THREE.TextureLoader(); if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
          const tex: any = await new Promise((res, rej) => tl.load(p.skinUrl as string, res, undefined, rej));
          if (tex) { tex.colorSpace = (THREE as any).SRGBColorSpace; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; po.skin.map = tex; }
          const box = new THREE.Box3().setFromObject(po); const size = new THREE.Vector3(); box.getSize(size); const h = Math.max(0.001, size.y); const s = 1.7 / h;
          po.scale.setScalar(s); po.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });
          pg.base.add(po); pg.legs = po;
        } else {
          const mat = new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.9 });
          const g2 = new THREE.Group();
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat); head.position.y = 1.25; g2.add(head);
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.25), mat); body.position.y = 0.62; g2.add(body);
          pg.base.add(g2);
        }
        if (p.state === 'dead') { pg.base.rotation.z = Math.PI / 2; pg.base.position.y = 0.5; }
        else if (p.angry) { pg.base.traverse((ch: any) => { if (ch.isMesh && ch.material) { const ms = Array.isArray(ch.material) ? ch.material : [ch.material]; ms.forEach((m: any) => { m.color = new THREE.Color(0xff5555); }); } }); }
      } catch { /* mantém */ }
    };

    syncPetsRef.current = (nextPets: RanchPetView[]) => {
      for (const p of nextPets) {
        const pg = petGroups.find(x => x.id === p.id);
        if (!pg) continue;
        pg.angry = !!p.angry;
        pg.sad = !!p.sad;
        pg.dead = p.state === 'dead';
        pg.hunger = p.hunger ?? 100;
        pg.thirst = p.thirst ?? 100;
        pg.interaction = p.interaction ?? 100;
        pg.training = p.training ?? 0;
        pg.energy = p.energy ?? 92;
        pg.hygiene = p.hygiene ?? 95;
        pg.bladder = p.bladder ?? 88;
        if (pg.ring) pg.ring.visible = !!p.selected;
        const appKey = JSON.stringify(p.appearance || null);
        if (pg.appearanceKey !== appKey) {
          pg.appearanceKey = appKey;
          buildPetVisual(pg, p);
        }
      }
    };

    const savedSession = getRanchSession(sessionOwnerId);

    (async () => {
      const totalPets = petsRef.current.length;
      for (const p of petsRef.current) {
        if (disposed) return;
        const g = new THREE.Group(); const base = new THREE.Group();
        const savedP = savedSession?.pets?.[p.id];
        const hVal = p.hunger ?? 100;
        const tVal = p.thirst ?? 100;
        let initMode: PetMode = 'graze';
        let pos = placeAt();
        let initTarget = placeAt();
        let initTimer = 2.5 + Math.random() * 3.5;
        let initYaw = Math.random() * Math.PI * 2;

        if (savedP) {
          initMode = (savedP.mode as PetMode) || 'graze';
          pos = { x: savedP.x, z: savedP.z };
          initTarget = { x: savedP.tx, z: savedP.tz };
          initTimer = Math.max(0.5, savedP.modeTimer);
          initYaw = savedP.yaw;
        } else {
          const roll = Math.random();
          if (tVal < 75 && hasWater && waterLevelRef.current > 5 && roll < 0.7) {
            initMode = 'drink';
            initTarget = { x: 3.1 + (Math.random() - 0.5) * 0.6, z: -3.65 };
            pos = Math.random() < 0.5 ? { ...initTarget } : placeAt();
          } else if (hVal < 75 && hasFood && roll < 0.7) {
            initMode = 'eat';
            initTarget = { x: -3.3 + (Math.random() - 0.5) * 0.6, z: -3.65 };
            pos = Math.random() < 0.5 ? { ...initTarget } : placeAt();
          } else if (hasHay && roll < 0.28) {
            initMode = 'sleep';
            initTarget = { x: 4.1 + (Math.random() - 0.5) * 0.9, z: 4.0 + (Math.random() - 0.5) * 0.9 };
            pos = { ...initTarget };
          } else if (totalPets >= 2 && roll < 0.52) {
            initMode = p.angry ? 'fight' : 'play';
            initTarget = placeAt();
          } else if (roll < 0.72) {
            initMode = 'pause';
            initTarget = { ...pos };
          }
        }

        g.position.set(pos.x, 0, pos.z); g.add(base); scene.add(g);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 28), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = !!p.selected;
        g.add(ring);
        const bubble = makeBubbleSprite();
        g.add(bubble);

        const actor: PetActor = {
          id: p.id, g, base, ring, modelUrl: p.modelUrl, skinUrl: p.skinUrl,
          appearanceKey: JSON.stringify(p.appearance || null),
          mode: initMode, modeTimer: initTimer,
          tx: initTarget.x, tz: initTarget.z, speed: initMode === 'graze' ? 1.05 : 1.5, curSpeed: 0, yaw: initYaw,
          angry: !!p.angry, sad: !!p.sad, dead: p.state === 'dead',
          hunger: hVal, thirst: tVal, interaction: p.interaction ?? 100, training: p.training ?? 0,
          energy: p.energy ?? 92, hygiene: p.hygiene ?? 95, bladder: p.bladder ?? 88,
          legPhase: 0, bubble,
        };
        actor.g.rotation.y = actor.yaw;
        petGroups.push(actor);
        await buildPetVisual(actor, p);
      }
      // Liga pares iniciais de brincadeira/briga se houver 2+ pets
      petGroups.forEach((pg, idx) => {
        if ((pg.mode === 'play' || pg.mode === 'fight') && petGroups.length >= 2) {
          const others = petGroups.map((o, i) => ({ o, i })).filter(x => x.i !== idx && !x.o.dead);
          if (others.length) pg.playTargetIdx = others[Math.floor(Math.random() * others.length)].i;
          else pg.mode = 'graze';
        }
      });
    })();

    // Avatar do próprio JOGADOR perambulando/trabalhando pelo rancho!
    type FarmerMode = 'stroll' | 'fork' | 'feed' | 'clean_poop' | 'pet_interact';
    let hayMessy = savedSession?.hayMessy ?? false;
    const poopList: { x: number; z: number; mesh: THREE.Group }[] = [];
    const spawnPoop = (px: number, pz: number) => {
      if (poopList.length >= 3) return;
      const pg = new THREE.Group();
      const m1 = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.95 });
      const m2 = new THREE.MeshStandardMaterial({ color: 0x3f2614, roughness: 0.95 });
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.32), m1); b1.position.y = 0.07; b1.castShadow = true;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), m2); b2.position.set(0.02, 0.18, -0.02); b2.castShadow = true;
      pg.add(b1, b2);
      pg.position.set(px, 0, pz);
      scene.add(pg);
      poopList.push({ x: px, z: pz, mesh: pg });
    };
    if (savedSession?.poops?.length) {
      savedSession.poops.forEach(pp => spawnPoop(pp.x, pp.z));
    }
    let farmerActor: {
      g: THREE.Group;
      po: any;
      mode: FarmerMode;
      timer: number;
      tx: number;
      tz: number;
      yaw: number;
      curSpeed: number;
      phase: number;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      speechLine?: string;
      targetPoop?: { x: number; z: number; mesh: THREE.Group } | null;
    } | null = null;
    (async () => {
      if (!playerAvatarConfig || disposed) return;
      try {
        const po: any = new PlayerObject();
        po.skin.modelType = playerAvatarConfig?.gender === 'female' ? 'slim' : 'default';
        const rawSkin = playerAvatarConfig?.customSkinUrl || await generateMinecraftSkinUrl(playerAvatarConfig);
        const skinUrl = rawSkin && !/^(https?:|data:|blob:)/i.test(rawSkin) ? `https://${rawSkin}` : rawSkin;
        if (skinUrl) {
          const tl = new THREE.TextureLoader(); if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
          const tex: any = await new Promise((res, rej) => tl.load(skinUrl, res, undefined, rej));
          if (tex && !disposed) {
            tex.colorSpace = (THREE as any).SRGBColorSpace;
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            po.skin.map = tex;
          }
        }
        if (disposed) return;
        const box = new THREE.Box3().setFromObject(po);
        const sz = new THREE.Vector3(); box.getSize(sz);
        const s = 1.9 / Math.max(0.001, sz.y);
        po.scale.setScalar(s);
        po.position.y = -box.min.y * s;
        po.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });

        // Roupa de roça: chapéu de palha + macacão jeans + forcado na mão (alterna visibilidade sem resetar a cena!)
        try {
          const hatGroup = new THREE.Group();
          const strawMat = new THREE.MeshStandardMaterial({ color: 0xe6c35c, roughness: 0.9 });
          const bandMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 });
          const brim = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 14), strawMat);
          brim.position.set(0, 8.2, 0);
          const crown = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 9), strawMat);
          crown.position.set(0, 9.8, 0);
          const band = new THREE.Mesh(new THREE.BoxGeometry(9.3, 1.1, 9.3), bandMat);
          band.position.set(0, 9.0, 0);
          hatGroup.add(brim, crown, band);
          hatGroup.visible = workOutfitRef.current;
          po.skin.head.add(hatGroup);

          const denimMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.85 });
          const apron = new THREE.Mesh(new THREE.BoxGeometry(8.4, 9.5, 4.5), denimMat);
          apron.position.set(0, -1.2, 0);
          apron.visible = workOutfitRef.current;
          po.skin.body.add(apron);

          const handleMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
          const ironMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.4 });
          const forkGroup = new THREE.Group();
          const pole = new THREE.Mesh(new THREE.BoxGeometry(1.1, 20, 1.1), handleMat);
          pole.position.set(0, -10, 4);
          const headBar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 1.1), ironMat);
          headBar.position.set(0, -20, 4);
          [-2, 0, 2].forEach(px => {
            const prong = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.2, 0.9), ironMat);
            prong.position.set(px, -22, 4);
            forkGroup.add(prong);
          });
          forkGroup.add(pole, headBar);
          forkGroup.rotation.x = Math.PI / 2;
          forkGroup.visible = workOutfitRef.current;
          po.skin.rightArm.add(forkGroup);
          workOutfitGroupRef.current = { hat: hatGroup, apron, fork: forkGroup };
        } catch { /* noop */ }

        const sf = savedSession?.farmer;
        const startPos = sf ? { x: sf.x, z: sf.z } : placeAt();
        const fg = new THREE.Group();
        fg.position.set(startPos.x, 0, startPos.z);
        fg.add(po);
        const fBubble = makeBubbleSprite();
        fBubble.position.set(0, 2.38, 0);
        fg.add(fBubble);
        scene.add(fg);
        farmerActor = {
          g: fg, po,
          mode: (sf?.mode as FarmerMode) || 'stroll',
          timer: sf ? Math.max(0.5, sf.timer) : (2 + Math.random() * 2.5),
          tx: sf ? sf.tx : placeAt().x,
          tz: sf ? sf.tz : placeAt().z,
          yaw: sf ? sf.yaw : (Math.random() * Math.PI * 2),
          curSpeed: 0, phase: 0, bubble: fBubble,
        };
        fg.rotation.y = farmerActor.yaw;
      } catch { /* sem avatar */ }
    })();

    // Câmera fixa confortável com órbita manual por arraste e zoom no scroll (sem ficar rodando sozinha!).
    let camYaw = 0.28;
    let camPitch = 0.52;
    let camDist = 13.5;
    let dragging = false;
    let dragMoved = false;
    let lastX = 0;
    let lastY = 0;

    const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let downAt = 0;
    const onDown = (e: MouseEvent) => {
      downAt = Date.now();
      dragging = true;
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      ndc.x = (e.offsetX / renderer.domElement.clientWidth) * 2 - 1;
      ndc.y = -(e.offsetY / renderer.domElement.clientHeight) * 2 + 1;
    };
    const onMove = (e: MouseEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      camYaw -= dx * 0.007;
      camPitch = Math.max(0.22, Math.min(1.15, camPitch + dy * 0.006));
    };
    const onUp = (e: MouseEvent) => {
      dragging = false;
      if (dragMoved || Date.now() - downAt > 350) return;
      ndc.x = (e.offsetX / renderer.domElement.clientWidth) * 2 - 1;
      ndc.y = -(e.offsetY / renderer.domElement.clientHeight) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(petGroups.map(pg => pg.g), true);
      if (hits.length) { let o: any = hits[0].object; while (o && !petGroups.some(pg => pg.g === o)) o = o.parent; const pg = petGroups.find(x => x.g === o); if (pg && onSelectPetRef.current) { const curP = petsRef.current.find(x => x.id === pg.id); if (curP) onSelectPetRef.current(curP.id); } }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDist = Math.max(7.5, Math.min(20, camDist + e.deltaY * 0.01));
    };
    renderer.domElement.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    let t = 0; let raf = 0;
    const chooseNextBehavior = (pg: PetActor, selfIdx: number) => {
      pg.drankThisVisit = false;
      pg.ateThisVisit = false;
      pg.sleptThisVisit = false;
      pg.mentoredThisVisit = false;
      const livingOthers = petGroups.map((o, idx) => ({ o, idx })).filter(x => x.idx !== selfIdx && !x.o.dead);
      const curWL = waterLevelRef.current;

      // Necessidade fisiológica baseada na barra Fisiológico (< 25% = alivia e restaura!)
      if (pg.bladder < 25 && poopList.length < 3 && Math.abs(pg.g.position.x) < 5 && Math.abs(pg.g.position.z) < 5) {
        spawnPoop(pg.g.position.x, pg.g.position.z);
        onPetPoopRef.current?.(pg.id);
      }

      // Energia baixa (< 35%) -> vai dormir na palha para recuperar!
      if (pg.energy < 35 && hasHay) {
        pg.mode = 'sleep'; pg.tx = 4.1 + (Math.random() - 0.5) * 0.9; pg.tz = 4.0 + (Math.random() - 0.5) * 0.9; pg.speed = 1.1; pg.modeTimer = 5.5 + Math.random() * 2.5;
        hayMessy = true; return;
      }

      // Lógica estrita de Fome e Sede:
      // >= 80%: NÃO come nem bebe!
      // 50-79%: chance moderada (30%) | 20-49%: chance alta (65%) | < 20%: CRÍTICO (100% prioridade!)
      const thirstChance = pg.thirst < 20 ? 1.0 : pg.thirst < 50 ? 0.65 : pg.thirst < 80 ? 0.30 : 0;
      const hungerChance = pg.hunger < 20 ? 1.0 : pg.hunger < 50 ? 0.65 : pg.hunger < 80 ? 0.30 : 0;

      if (thirstChance > 0 && hasWater && curWL > 4 && (pg.thirst <= pg.hunger || hungerChance === 0) && Math.random() < thirstChance) {
        pg.mode = 'drink'; pg.tx = 3.1 + (Math.random() - 0.5) * 0.7; pg.tz = -3.65; pg.speed = pg.thirst < 20 ? 2.2 : 1.55; pg.modeTimer = 5 + Math.random() * 2; return;
      }
      if (hungerChance > 0 && hasFood && Math.random() < hungerChance) {
        pg.mode = 'eat'; pg.tx = -3.3 + (Math.random() - 0.5) * 0.7; pg.tz = -3.65; pg.speed = pg.hunger < 20 ? 2.2 : 1.55; pg.modeTimer = 5 + Math.random() * 2; return;
      }

      // Animal já treinado pode ensinar outro com treino menor!
      const trainee = livingOthers.find(x => pg.training >= 30 && x.o.training < 90);
      if (trainee && Math.random() < 0.22) {
        pg.mode = 'mentor'; pg.playTargetIdx = trainee.idx;
        pg.tx = trainee.o.g.position.x; pg.tz = trainee.o.g.position.z;
        pg.speed = 1.65; pg.modeTimer = 5.5; return;
      }

      const r = Math.random();
      if (r < 0.20 && hasHay) {
        pg.mode = 'sleep'; pg.tx = 4.1 + (Math.random() - 0.5) * 0.9; pg.tz = 4.0 + (Math.random() - 0.5) * 0.9; pg.speed = 1.1; pg.modeTimer = 5.5 + Math.random() * 3.5;
        hayMessy = true;
      } else if (r < 0.32 && livingOthers.length > 0 && (pg.angry || livingOthers.some(x => x.o.angry) || Math.random() < 0.35)) {
        const rival = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'fight'; pg.playTargetIdx = rival.idx; pg.tx = rival.o.g.position.x; pg.tz = rival.o.g.position.z; pg.speed = 2.2; pg.modeTimer = 4.0;
      } else if (r < 0.48 && livingOthers.length > 0) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'play'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x; pg.tz = mate.o.g.position.z; pg.speed = 2.15; pg.modeTimer = 4.5 + Math.random() * 2.5;
      } else if (r < 0.68 && !pg.sad) {
        const p = placeAt(); pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 2.45; pg.modeTimer = 3.5 + Math.random() * 2;
      } else if (r < 0.80) {
        pg.mode = 'pause'; pg.tx = pg.g.position.x; pg.tz = pg.g.position.z; pg.speed = 0; pg.modeTimer = 2.2 + Math.random() * 2;
      } else {
        const p = placeAt(); pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = pg.sad ? 0.65 : 1.1; pg.modeTimer = 4.5 + Math.random() * 3;
      }
    };

    const loop = () => {
      const dt = 0.016;
      t += dt;
      const horiz = Math.cos(camPitch) * camDist;
      camera.position.set(Math.sin(camYaw) * horiz, Math.sin(camPitch) * camDist, Math.cos(camYaw) * horiz);
      camera.lookAt(0, 0.9, 0);

      // Atualiza nível 3D da água no bebedouro em tempo real!
      const curWL = Math.max(0, Math.min(100, waterLevelRef.current)) / 100;
      if (waterMesh) {
        const targetH = Math.max(0.04, 0.36 * curWL);
        const curScaleY = waterMesh.scale.y || 1;
        const baseH = (waterMesh.geometry as THREE.BoxGeometry).parameters.height || 0.36;
        const wantScaleY = targetH / Math.max(0.01, baseH);
        const nextScaleY = THREE.MathUtils.lerp(curScaleY, wantScaleY, 0.08);
        waterMesh.scale.y = nextScaleY;
        const actualH = baseH * nextScaleY;
        waterMesh.position.y = 0.14 + actualH / 2;
        (waterMesh.material as THREE.MeshStandardMaterial).opacity = curWL > 0.02 ? 0.82 : 0.18;
        if (curWL > 0.02) {
          (waterMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 + Math.sin(t * 6) * 0.1;
        }
      }

      petGroups.forEach((pg, idx) => {
        if (pg.dead) return;
        pg.modeTimer -= dt;
        if ((pg.mode === 'play' || pg.mode === 'fight' || pg.mode === 'mentor') && pg.playTargetIdx != null && petGroups[pg.playTargetIdx] && !petGroups[pg.playTargetIdx].dead) {
          const mate = petGroups[pg.playTargetIdx];
          if (pg.mode === 'play') {
            pg.tx = mate.g.position.x + Math.cos(t * 2.5 + idx) * 1.15;
            pg.tz = mate.g.position.z + Math.sin(t * 2.5 + idx) * 1.15;
          } else {
            pg.tx = mate.g.position.x + 1.05;
            pg.tz = mate.g.position.z + 0.25;
          }
        }
        if (pg.modeTimer <= 0) chooseNextBehavior(pg, idx);

        const dx = pg.tx - pg.g.position.x;
        const dz = pg.tz - pg.g.position.z;
        const dist = Math.hypot(dx, dz);
        const moving = dist > 0.24 && pg.speed > 0;

        if (moving) {
          pg.curSpeed = THREE.MathUtils.lerp(pg.curSpeed, pg.speed, 0.1);
          let vx = dx / dist;
          let vz = dz / dist;
          // Física e desvio de colisão (não atravessa outros animais, avatar ou cochos!)
          const isCloseMode = pg.mode === 'play' || pg.mode === 'fight' || pg.mode === 'mentor';
          const minEntityDist = isCloseMode ? 0.92 : 1.35;
          for (let j = 0; j < petGroups.length; j++) {
            if (j === idx || petGroups[j].dead) continue;
            const ox = pg.g.position.x - petGroups[j].g.position.x;
            const oz = pg.g.position.z - petGroups[j].g.position.z;
            const od = Math.hypot(ox, oz);
            if (od > 0.001 && od < minEntityDist) {
              const push = (minEntityDist - od) / minEntityDist;
              // Desvio tangencial + afastamento suave sem empurrar o outro
              vx += (ox / od) * push * 1.4 - (oz / od) * push * 0.85;
              vz += (oz / od) * push * 1.4 + (ox / od) * push * 0.85;
              if (!isCloseMode && od < 0.85 && pg.mode === 'graze') {
                const np = placeAt(); pg.tx = np.x; pg.tz = np.z;
              }
            }
          }
          if (farmerActor) {
            const fx = pg.g.position.x - farmerActor.g.position.x;
            const fz = pg.g.position.z - farmerActor.g.position.z;
            const fd = Math.hypot(fx, fz);
            if (fd > 0.001 && fd < 1.15) {
              const push = (1.15 - fd) / 1.15;
              vx += (fx / fd) * push * 1.3 - (fz / fd) * push * 0.7;
              vz += (fz / fd) * push * 1.3 + (fx / fd) * push * 0.7;
            }
          }
          const vLen = Math.hypot(vx, vz) || 1;
          vx /= vLen; vz /= vLen;
          const step = Math.min(dist, pg.curSpeed * dt);
          pg.g.position.x = Math.max(-5.8, Math.min(5.8, pg.g.position.x + vx * step));
          pg.g.position.z = Math.max(-5.8, Math.min(5.8, pg.g.position.z + vz * step));
          const wantYaw = Math.atan2(vx, vz);
          pg.yaw = lerpAngle(pg.yaw, wantYaw, 0.14);
          pg.g.rotation.y = pg.yaw;
          pg.base.rotation.x = THREE.MathUtils.lerp(pg.base.rotation.x, 0, 0.15);
          pg.base.position.y = THREE.MathUtils.lerp(pg.base.position.y, 0, 0.15);
          if (!pg.legs) pg.g.position.y = Math.abs(Math.sin(t * (pg.mode === 'run' || pg.mode === 'play' ? 17 : 12))) * (pg.mode === 'run' ? 0.08 : 0.045);

          // Balão de pensamento ligado às necessidades reais enquanto caminha!
          const nearPoop = poopList.some(pp => Math.hypot(pp.x - pg.g.position.x, pp.z - pg.g.position.z) < 1.8);
          const thought = pg.angry ? '😠💢'
            : nearPoop ? '🤢💨'
            : pg.thirst < 20 && pg.mode === 'drink' ? '‼️💧'
            : pg.hunger < 20 && pg.mode === 'eat' ? '‼️🌾'
            : pg.thirst < 80 && pg.mode === 'drink' ? '💧🥣'
            : pg.hunger < 80 && pg.mode === 'eat' ? '🌾🍽️'
            : pg.mode === 'play' ? '💛🐾'
            : pg.mode === 'run' ? '⚡✨'
            : pg.interaction >= 80 && farmerActor && Math.hypot(farmerActor.g.position.x - pg.g.position.x, farmerActor.g.position.z - pg.g.position.z) < 2.2 ? '❤️'
            : null;
          setActorBubble(pg, thought, 'thought');
        } else {
          pg.curSpeed = THREE.MathUtils.lerp(pg.curSpeed, 0, 0.18);
          if (pg.mode === 'eat') {
            pg.yaw = lerpAngle(pg.yaw, Math.PI, 0.12);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.22 + Math.sin(t * 8) * 0.08;
            pg.g.position.y = 0;
            setActorBubble(pg, '🌾😋', 'thought');
            if (!pg.ateThisVisit) {
              pg.ateThisVisit = true;
              onPetEatRef.current?.(pg.id);
            }
          } else if (pg.mode === 'drink') {
            pg.yaw = lerpAngle(pg.yaw, Math.PI, 0.12);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.25 + Math.sin(t * 7) * 0.07;
            pg.g.position.y = 0;
            setActorBubble(pg, '💧💧', 'thought');
            if (!pg.drankThisVisit) {
              pg.drankThisVisit = true;
              onPetDrinkRef.current?.(pg.id);
            }
          } else if (pg.mode === 'sleep') {
            pg.base.rotation.x = 0.05;
            pg.base.position.y = -0.18 + Math.sin(t * 2) * 0.02;
            pg.g.position.y = 0;
            setActorBubble(pg, '💤', 'thought');
            if (!pg.sleptThisVisit) {
              pg.sleptThisVisit = true;
              onPetSleepRef.current?.(pg.id);
            }
          } else if (pg.mode === 'fight') {
            const rival = pg.playTargetIdx != null ? petGroups[pg.playTargetIdx] : null;
            if (rival) pg.yaw = lerpAngle(pg.yaw, Math.atan2(rival.g.position.x - pg.g.position.x, rival.g.position.z - pg.g.position.z), 0.16);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = Math.sin(t * 14) * 0.22;
            pg.g.position.y = Math.abs(Math.sin(t * 12)) * 0.12;
            setActorBubble(pg, '💢💥', 'thought');
          } else if (pg.mode === 'mentor') {
            const pupil = pg.playTargetIdx != null ? petGroups[pg.playTargetIdx] : null;
            if (pupil) {
              pg.yaw = lerpAngle(pg.yaw, Math.atan2(pupil.g.position.x - pg.g.position.x, pupil.g.position.z - pg.g.position.z), 0.15);
              if (!pg.mentoredThisVisit) {
                pg.mentoredThisVisit = true;
                onPetMentoredRef.current?.(pg.id, pupil.id);
              }
            }
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = Math.sin(t * 6) * 0.12;
            pg.g.position.y = 0;
            setActorBubble(pg, '🎓✨', 'thought');
          } else if (pg.mode === 'play') {
            pg.base.rotation.x = 0;
            pg.g.position.y = Math.abs(Math.sin(t * 10)) * 0.14;
            setActorBubble(pg, '💛', 'thought');
          } else if (pg.mode === 'pause') {
            pg.base.rotation.x = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            const mood = pg.angry ? '😠💢' : pg.sad ? '😢💔' : pg.thirst < 65 ? '💧🥣' : pg.hunger < 65 ? '🌾🍽️' : (Math.sin(t * 0.5 + idx) > 0.4 ? '🦋' : '❤️');
            setActorBubble(pg, mood, 'thought');
          } else {
            pg.base.rotation.x = 0.16 + Math.sin(t * 4) * 0.05;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, pg.sad ? '😢' : pg.angry ? '💢' : '🌿', 'thought');
          }
        }

        if (pg.mixer && pg.clips) {
          const want = moving ? 'walk' : 'idle';
          if (want !== pg.currentAnim) {
            pg.currentAnim = want;
            try {
              pg.animAction?.stop();
              const cl = pg.clips[want];
              if (cl) {
                pg.animAction = pg.mixer.clipAction(cl);
                pg.animAction.reset().setLoop(THREE.LoopRepeat, Infinity).play();
              }
            } catch { /* noop */ }
          }
          try { pg.mixer.update(dt); } catch { /* noop */ }
        }
        // Pernas (avatar bloco) balançando
        if (pg.legs) {
          if (moving) { pg.legPhase += dt * (pg.mode === 'run' ? 12 : 8); const a = Math.sin(pg.legPhase) * 0.7; pg.legs.skin.leftLeg.rotation.x = a; pg.legs.skin.rightLeg.rotation.x = -a; pg.legs.skin.leftArm.rotation.x = -a * 0.85; pg.legs.skin.rightArm.rotation.x = a * 0.85; }
          else if (pg.legPhase) { pg.legPhase = 0; try { pg.legs.skin.resetJoints(); } catch { /* noop */ } }
        }
      });

      // Atualiza o avatar do JOGADOR no rancho (ações lógicas baseadas nas necessidades reais!)
      if (farmerActor) {
        farmerActor.timer -= dt;
        if (farmerActor.timer <= 0) {
          const living = petGroups.filter(x => !x.dead);
          const lonelyPet = living.find(x => x.interaction < 80 || x.sad);
          const hungryPet = living.find(x => x.hunger < 80);

          if (poopList.length > 0) {
            const pp = poopList[0];
            farmerActor.mode = 'clean_poop';
            farmerActor.targetPoop = pp;
            farmerActor.tx = pp.x + 0.55;
            farmerActor.tz = pp.z + 0.35;
            farmerActor.timer = 5.5;
            farmerActor.speechLine = ['Hora de limpar! 🧹', 'Deixando tudo limpinho!'][Math.floor(Math.random() * 2)];
          } else if (hayMessy && hasHay) {
            farmerActor.mode = 'fork';
            farmerActor.tx = 2.6 + (Math.random() - 0.5) * 0.6;
            farmerActor.tz = 3.5 + (Math.random() - 0.5) * 0.6;
            farmerActor.timer = 5;
            farmerActor.speechLine = ['Arrumando a palha! 🌾', 'Cama fofinha de novo!'][Math.floor(Math.random() * 2)];
          } else if (lonelyPet) {
            farmerActor.mode = 'pet_interact';
            farmerActor.tx = Math.max(-5.4, Math.min(5.4, lonelyPet.g.position.x + (Math.random() > 0.5 ? 1.1 : -1.1)));
            farmerActor.tz = Math.max(-5.4, Math.min(5.4, lonelyPet.g.position.z + 0.35));
            farmerActor.timer = 5;
            farmerActor.speechLine = ['Carinho pra você! 💚', 'Estou aqui, amiguinho!'][Math.floor(Math.random() * 2)];
          } else if (hungryPet && hasFood) {
            farmerActor.mode = 'feed';
            farmerActor.tx = -3.4;
            farmerActor.tz = -3.5;
            farmerActor.timer = 4.5;
            farmerActor.speechLine = ['Repondo a ração! 🥣', 'Comida fresquinha!'][Math.floor(Math.random() * 2)];
          } else if (living.length > 0 && Math.random() < 0.55) {
            const targetPet = living[Math.floor(Math.random() * living.length)];
            farmerActor.mode = 'pet_interact';
            farmerActor.tx = Math.max(-5.4, Math.min(5.4, targetPet.g.position.x + (Math.random() > 0.5 ? 1.15 : -1.15)));
            farmerActor.tz = Math.max(-5.4, Math.min(5.4, targetPet.g.position.z + 0.35));
            farmerActor.timer = 4.5 + Math.random() * 2;
            farmerActor.speechLine = visitorNameRef.current
              ? [`Bem-vindo, ${visitorNameRef.current}! 🤠`, 'Olha como ele é esperto!', 'Fique à vontade no rancho! 💚'][Math.floor(Math.random() * 3)]
              : ['Que fofura! 💚', 'Tudo em ordem por aqui!', 'Você é demais! 🐾'][Math.floor(Math.random() * 3)];
          } else {
            const p = placeAt();
            farmerActor.mode = 'stroll'; farmerActor.tx = p.x; farmerActor.tz = p.z; farmerActor.timer = 4 + Math.random() * 2.5;
            farmerActor.speechLine = undefined;
          }
        }
        const fdx = farmerActor.tx - farmerActor.g.position.x;
        const fdz = farmerActor.tz - farmerActor.g.position.z;
        const fdist = Math.hypot(fdx, fdz);
        const fMoving = fdist > 0.25;
        if (fMoving) {
          farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 1.5, 0.1);
          let fvx = fdx / fdist;
          let fvz = fdz / fdist;
          const fMinDist = farmerActor.mode === 'pet_interact' ? 0.95 : 1.30;
          for (const pg of petGroups) {
            if (pg.dead) continue;
            const ox = farmerActor.g.position.x - pg.g.position.x;
            const oz = farmerActor.g.position.z - pg.g.position.z;
            const od = Math.hypot(ox, oz);
            if (od > 0.001 && od < fMinDist) {
              const push = (fMinDist - od) / fMinDist;
              fvx += (ox / od) * push * 1.4 - (oz / od) * push * 0.8;
              fvz += (oz / od) * push * 1.4 + (ox / od) * push * 0.8;
            }
          }
          const fvLen = Math.hypot(fvx, fvz) || 1;
          fvx /= fvLen; fvz /= fvLen;
          const step = Math.min(fdist, farmerActor.curSpeed * dt);
          farmerActor.g.position.x = Math.max(-5.8, Math.min(5.8, farmerActor.g.position.x + fvx * step));
          farmerActor.g.position.z = Math.max(-5.8, Math.min(5.8, farmerActor.g.position.z + fvz * step));
          farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(fvx, fvz), 0.12);
          farmerActor.g.rotation.y = farmerActor.yaw;
          farmerActor.phase += dt * 7;
          const a = Math.sin(farmerActor.phase) * 0.6;
          farmerActor.po.skin.leftLeg.rotation.x = a;
          farmerActor.po.skin.rightLeg.rotation.x = -a;
          farmerActor.po.skin.leftArm.rotation.x = -a * 0.75;
          farmerActor.po.skin.rightArm.rotation.x = a * 0.75;
          setActorBubble(farmerActor, farmerActor.mode === 'clean_poop' ? '🧹' : farmerActor.mode === 'fork' ? '🌾' : farmerActor.mode === 'feed' ? '🥣' : null, 'thought');
        } else {
          farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 0, 0.18);
          try { farmerActor.po.skin.resetJoints(); } catch { /* noop */ }
          if (farmerActor.mode === 'clean_poop') {
            farmerActor.po.skin.rightArm.rotation.x = -0.65 + Math.sin(t * 9) * 0.55;
            setActorBubble(farmerActor, farmerActor.speechLine || 'Limpeza feita! 🧹', 'speech');
            if (farmerActor.targetPoop) {
              const idxP = poopList.indexOf(farmerActor.targetPoop);
              if (idxP !== -1 && farmerActor.timer < 3.6) {
                scene.remove(farmerActor.targetPoop.mesh);
                poopList.splice(idxP, 1);
                farmerActor.targetPoop = null;
                onPetCleanRef.current?.();
              }
            }
          } else if (farmerActor.mode === 'fork') {
            farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(4.2 - farmerActor.g.position.x, 4.1 - farmerActor.g.position.z), 0.12);
            farmerActor.g.rotation.y = farmerActor.yaw;
            farmerActor.po.skin.rightArm.rotation.x = -0.7 + Math.sin(t * 7) * 0.5;
            farmerActor.po.skin.leftArm.rotation.x = -0.45 + Math.sin(t * 7) * 0.35;
            setActorBubble(farmerActor, farmerActor.speechLine || 'Arrumando a palha! 🌾', 'speech');
            if (farmerActor.timer < 3.2) hayMessy = false;
          } else if (farmerActor.mode === 'feed') {
            farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.PI, 0.12);
            farmerActor.g.rotation.y = farmerActor.yaw;
            farmerActor.po.skin.rightArm.rotation.x = -0.6 + Math.sin(t * 6) * 0.35;
            setActorBubble(farmerActor, farmerActor.speechLine || 'Ração fresquinha! 🥣', 'speech');
          } else if (farmerActor.mode === 'pet_interact') {
            farmerActor.po.skin.rightArm.rotation.x = -0.8 + Math.sin(t * 8) * 0.25;
            setActorBubble(farmerActor, farmerActor.speechLine || 'Que fofura! 💚', 'speech');
          } else {
            setActorBubble(farmerActor, Math.sin(t * 0.6) > 0.3 ? '🦋' : '👀', 'thought');
          }
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onResize = () => { const w = mount.clientWidth || width; camera.aspect = w / height; camera.updateProjectionMatrix(); renderer.setSize(w, height); };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      if (sessionOwnerId) {
        const petsSnap: Record<string, any> = {};
        for (const pg of petGroups) {
          petsSnap[pg.id] = {
            id: pg.id,
            x: pg.g.position.x,
            z: pg.g.position.z,
            yaw: pg.yaw,
            mode: pg.mode,
            modeTimer: pg.modeTimer,
            tx: pg.tx,
            tz: pg.tz,
          };
        }
        saveRanchSession(sessionOwnerId, {
          pets: petsSnap,
          farmer: farmerActor ? {
            x: farmerActor.g.position.x,
            z: farmerActor.g.position.z,
            yaw: farmerActor.yaw,
            mode: farmerActor.mode,
            timer: farmerActor.timer,
            tx: farmerActor.tx,
            tz: farmerActor.tz,
          } : null,
          poops: poopList.map(pp => ({ x: pp.x, z: pp.z })),
          hayMessy,
        });
      }
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      renderer.domElement.removeEventListener('mousedown', onDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(raf);
      try { renderer.dispose(); } catch { /* noop */ }
      try { mount.removeChild(renderer.domElement); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petIdsKey, hasFood, hasWater, hasHay, playerCfgKey, height]);

  return <div ref={mountRef} style={{ width: '100%', height, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-glass)' }} />;
}
