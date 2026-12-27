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
import { computeCropProgress, type CropPlotSlot } from '../lib/ranchCrops';
import { getSafeUrl } from '../lib/utils';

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

export type RanchCareCommand =
  | { id: string; kind: 'feed'; petId: string; foodTitle: string; foodImageUrl?: string; feedHours: number; isFavorite?: boolean; userItemId: string }
  | { id: string; kind: 'water'; petId: string }
  | { id: string; kind: 'interact'; petId: string }
  | { id: string; kind: 'bath'; petId: string }
  | { id: string; kind: 'farm'; slotIndex: number; farmAction: 'till' | 'plant' | 'water' | 'harvest'; seedTitle?: string; seedImageUrl?: string };

interface Ranch3DProps {
  pets: RanchPetView[];
  waterLevel: number; // 0..100
  foodLevel?: number; // 0..100
  hasFood?: boolean;
  hasWater?: boolean;
  hasHay?: boolean;
  playerAvatarConfig?: any;
  workOutfit?: boolean;
  visitorName?: string | null;
  sessionOwnerId?: string | null;
  cropSlots?: CropPlotSlot[];
  farmingLevel?: number;
  cameraFocus?: 'ranch' | 'crops' | 'overview';
  careCommand?: RanchCareCommand | null;
  onSelectPet?: (id: string) => void;
  onPetDrink?: (petId: string) => void;
  onPetEat?: (petId: string) => void;
  onPetSleep?: (petId: string) => void;
  onPetSleepTick?: (petId: string, deltaEnergy: number) => void;
  onPetSocialTick?: (petId: string, deltaInteraction: number) => void;
  onPetPoop?: (petId: string) => void;
  onPetClean?: () => void;
  onPetMentored?: (mentorId: string, pupilId: string) => void;
  onCareStep?: (petId: string, stat: 'hunger' | 'thirst' | 'interaction' | 'hygiene', delta: number) => void;
  onCareComplete?: (cmd: RanchCareCommand) => void;
  onCropSlotClick?: (slotIndex: number) => void;
  height?: number | string;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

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

function drawBadgeCanvas(label: string, accentColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 46;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(4, 4, 152, 38, 12);
  ctx.fill();
  ctx.stroke();
  ctx.font = 'bold 21px "Segoe UI Emoji", "Segoe UI", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 80, 24);
  const tex = new THREE.CanvasTexture(c);
  try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
  return tex;
}

function cropSlotWorldPos(index: number): { x: number; z: number } {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return {
    x: -11.6 + col * 1.9,
    z: -3.1 + row * 2.05,
  };
}

/**
 * Rancho 3D completo: cercado + cochos com % visual + estação de banho com mangueira +
 * ações interativas em tempo real + horta externa no estilo RimWorld.
 */
export default function Ranch3D({
  pets,
  waterLevel,
  foodLevel = 100,
  hasFood = true,
  hasWater = true,
  hasHay = true,
  playerAvatarConfig,
  workOutfit = true,
  visitorName = null,
  sessionOwnerId = null,
  cropSlots = [],
  farmingLevel = 1,
  cameraFocus = 'ranch',
  careCommand = null,
  onSelectPet,
  onPetDrink,
  onPetEat,
  onPetSleep,
  onPetSleepTick,
  onPetSocialTick,
  onPetPoop,
  onPetClean,
  onPetMentored,
  onCareStep,
  onCareComplete,
  onCropSlotClick,
  height = 380,
}: Ranch3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const petsRef = useRef(pets);
  petsRef.current = pets;
  const waterLevelRef = useRef(waterLevel);
  waterLevelRef.current = waterLevel;
  const foodLevelRef = useRef(foodLevel);
  foodLevelRef.current = foodLevel;
  const workOutfitRef = useRef(workOutfit);
  workOutfitRef.current = workOutfit;
  const visitorNameRef = useRef(visitorName);
  visitorNameRef.current = visitorName;
  const cropSlotsRef = useRef(cropSlots);
  cropSlotsRef.current = cropSlots;
  const farmingLevelRef = useRef(farmingLevel);
  farmingLevelRef.current = farmingLevel;
  const cameraFocusRef = useRef(cameraFocus);
  cameraFocusRef.current = cameraFocus;
  const workOutfitGroupRef = useRef<{ hat: THREE.Group; apron: THREE.Mesh; fork: THREE.Group } | null>(null);

  const onSelectPetRef = useRef(onSelectPet); onSelectPetRef.current = onSelectPet;
  const onPetDrinkRef = useRef(onPetDrink); onPetDrinkRef.current = onPetDrink;
  const onPetEatRef = useRef(onPetEat); onPetEatRef.current = onPetEat;
  const onPetSleepRef = useRef(onPetSleep); onPetSleepRef.current = onPetSleep;
  const onPetSleepTickRef = useRef(onPetSleepTick); onPetSleepTickRef.current = onPetSleepTick;
  const onPetSocialTickRef = useRef(onPetSocialTick); onPetSocialTickRef.current = onPetSocialTick;
  const onPetPoopRef = useRef(onPetPoop); onPetPoopRef.current = onPetPoop;
  const onPetCleanRef = useRef(onPetClean); onPetCleanRef.current = onPetClean;
  const onPetMentoredRef = useRef(onPetMentored); onPetMentoredRef.current = onPetMentored;
  const onCareStepRef = useRef(onCareStep); onCareStepRef.current = onCareStep;
  const onCareCompleteRef = useRef(onCareComplete); onCareCompleteRef.current = onCareComplete;
  const onCropSlotClickRef = useRef(onCropSlotClick); onCropSlotClickRef.current = onCropSlotClick;

  // Fila/comando ativo vindo dos botões do RanchModal
  const pendingCareRef = useRef<RanchCareCommand | null>(null);
  const lastHandledCmdIdRef = useRef<string>('');
  useEffect(() => {
    if (careCommand && careCommand.id !== lastHandledCmdIdRef.current) {
      lastHandledCmdIdRef.current = careCommand.id;
      pendingCareRef.current = careCommand;
    }
  }, [careCommand]);

  useEffect(() => {
    const g = workOutfitGroupRef.current;
    if (!g) return;
    g.hat.visible = workOutfit;
    g.apron.visible = workOutfit;
    g.fork.visible = workOutfit;
  }, [workOutfit]);

  const petIdsKey = pets.map(p => p.id).sort().join(',');
  const playerCfgKey = JSON.stringify({
    gender: playerAvatarConfig?.gender,
    skin: playerAvatarConfig?.customSkinUrl || playerAvatarConfig?.skinColor || '',
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const savedSession = getRanchSession(sessionOwnerId);
    const width = Math.max(240, mount.clientWidth || 640);
    const initH = Math.max(220, mount.clientHeight || (typeof height === 'number' ? height : 340));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.Fog(0x87ceeb, 30, 72);

    const camera = new THREE.PerspectiveCamera(42, width / initH, 0.1, 130);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, initH);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    try { (renderer as any).outputColorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mount.appendChild(renderer.domElement);

    // Iluminação quente de fazenda ensolarada
    scene.add(new THREE.HemisphereLight(0xfef9c3, 0x3b6b28, 0.85));
    const sun = new THREE.DirectionalLight(0xfff5d6, 1.35);
    sun.position.set(10, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 48;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    scene.add(sun);

    // Texturas procedurais estilo pixel art
    const makePixelTex = (draw: (ctx: CanvasRenderingContext2D, s: number) => void, rep = 1, s = 16) => {
      const c = document.createElement('canvas'); c.width = s; c.height = s;
      const ctx = c.getContext('2d')!;
      draw(ctx, s);
      const tex = new THREE.CanvasTexture(c);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(rep, rep);
      try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
      return tex;
    };

    const grassTex = makePixelTex((ctx, s) => {
      const greens = ['#4c9a2a', '#55a630', '#448d24', '#63b339'];
      for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
        ctx.fillStyle = greens[Math.floor(Math.random() * greens.length)];
        ctx.fillRect(x, y, 2, 2);
      }
    }, 18);
    const dirtTex = makePixelTex((ctx, s) => {
      const browns = ['#8d6339', '#9b6e42', '#7e5630', '#a3774a'];
      for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
        ctx.fillStyle = browns[Math.floor(Math.random() * browns.length)];
        ctx.fillRect(x, y, 2, 2);
      }
    }, 7);
    const woodTex = makePixelTex((ctx, s) => {
      for (let y = 0; y < s; y++) {
        ctx.fillStyle = y % 4 === 0 ? '#6e4722' : (y % 2 === 0 ? '#85572c' : '#966537');
        ctx.fillRect(0, y, s, 1);
      }
    }, 2);
    const hayTex = makePixelTex((ctx, s) => {
      const golds = ['#e7c147', '#d8ae32', '#f2d363', '#c79b28'];
      for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
        ctx.fillStyle = golds[Math.floor(Math.random() * golds.length)];
        ctx.fillRect(x, y, 2, 2);
      }
    }, 3);
    const stoneTex = makePixelTex((ctx, s) => {
      const grays = ['#7d8590', '#8d95a0', '#6d7580', '#9ca3af'];
      for (let y = 0; y < s; y += 4) for (let x = 0; x < s; x += 4) {
        ctx.fillStyle = grays[Math.floor(Math.random() * grays.length)];
        ctx.fillRect(x, y, 4, 4);
      }
    }, 3);

    // Chão verde amplo + terra batida do cercado
    const outerGrass = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 })
    );
    outerGrass.rotation.x = -Math.PI / 2;
    outerGrass.position.y = -0.02;
    outerGrass.receiveShadow = true;
    scene.add(outerGrass);

    const penFloor = new THREE.Mesh(
      new THREE.BoxGeometry(13.4, 0.06, 13.4),
      new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.95 })
    );
    penFloor.position.y = -0.01;
    penFloor.receiveShadow = true;
    scene.add(penFloor);

    // Cerca de madeira (deixa abertura/portão na lateral esquerda x=-6.7 para o avatar sair até a horta)
    const postMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x8b5a2b, roughness: 0.85 });
    const postCapMat = new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.9 });
    const railMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xa06b38, roughness: 0.85 });
    const half = 6.7;
    const postCoords: [number, number][] = [];
    for (let i = -3; i <= 3; i++) {
      const v = (i / 3) * half;
      postCoords.push([v, -half], [v, half]);
      if (i !== -3 && i !== 3) {
        postCoords.push([half, v]);
        // Lado esquerdo deixa vão livre entre z=-1.2 e z=1.2 como portão para a horta!
        if (Math.abs(v) > 1.2) postCoords.push([-half, v]);
      }
    }
    postCoords.forEach(([px, pz]) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.15, 0.24), postMat);
      p.position.set(px, 0.57, pz);
      p.castShadow = true; p.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.28), postCapMat);
      cap.position.set(px, 1.16, pz);
      scene.add(p, cap);
    });
    const addFenceRails = (x: number, z: number, len: number, horizontal: boolean) => {
      [0.42, 0.86].forEach(ry => {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(horizontal ? len : 0.1, 0.12, horizontal ? 0.1 : len),
          railMat
        );
        rail.position.set(x, ry, z);
        rail.castShadow = true;
        scene.add(rail);
      });
    };
    addFenceRails(0, -half, half * 2, true);
    addFenceRails(0, half, half * 2, true);
    addFenceRails(half, 0, half * 2, false);
    // Lateral esquerda dividida pelo portão
    addFenceRails(-half, -4.45, 4.5, false);
    addFenceRails(-half, 4.45, 4.5, false);
    // Postes do portão aberto para a horta
    [-2.0, 2.0].forEach(gz => {
      const gp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.35, 0.28), postCapMat);
      gp.position.set(-half, 0.67, gz);
      gp.castShadow = true;
      scene.add(gp);
    });

    // Celeiro ao fundo
    const barn = new THREE.Group();
    const barnBody = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 2.8), new THREE.MeshStandardMaterial({ color: 0xb93829, roughness: 0.85 }));
    barnBody.position.y = 1.3; barnBody.castShadow = true; barnBody.receiveShadow = true;
    const barnRoof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.7, 4), new THREE.MeshStandardMaterial({ color: 0x5a3419, roughness: 0.9 }));
    barnRoof.position.y = 3.45; barnRoof.rotation.y = Math.PI / 4; barnRoof.castShadow = true;
    const barnDoor = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.85, 0.12), new THREE.MeshStandardMaterial({ color: 0x4b2b12 }));
    barnDoor.position.set(0, 0.95, 1.41);
    const cross1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: 0xf1f5f9 }));
    cross1.position.set(0, 1.0, 1.42); cross1.rotation.z = 0.55;
    const cross2 = cross1.clone(); cross2.rotation.z = -0.55;
    barn.add(barnBody, barnRoof, barnDoor, cross1, cross2);
    barn.position.set(0, 0, -9.2);
    scene.add(barn);

    // Árvores e flores ao redor (evitando a área da horta em x=-13..-7)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7d32, roughness: 0.85 });
    [[-14.5, -9], [10.5, -9.2], [11.5, 6.5], [-14.2, 8.5], [4.5, 11.2]].forEach(([tx, tz]) => {
      const tg = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.2, 0.6), trunkMat);
      tr.position.y = 1.1; tr.castShadow = true;
      const lf1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 2.2), leafMat);
      lf1.position.y = 2.8; lf1.castShadow = true;
      const lf2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.4), leafMat);
      lf2.position.y = 3.9; lf2.castShadow = true;
      tg.add(tr, lf1, lf2);
      tg.position.set(tx, 0, tz);
      scene.add(tg);
    });

    // COCHO DE COMIDA com nível visual da ração + placa flutuante de %
    let foodMound: THREE.Mesh | null = null;
    let foodBadge: THREE.Sprite | null = null;
    let lastFoodBadgePct = -1;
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
      const wallF = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.34, 0.1), plankMat); wallF.position.set(0, 0.45, 0.45);
      const wallB = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.34, 0.1), plankMat); wallB.position.set(0, 0.45, -0.45);
      const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.8), plankMat); wallL.position.set(-0.95, 0.45, 0);
      const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.8), plankMat); wallR.position.set(0.95, 0.45, 0);
      foodMound = new THREE.Mesh(
        new THREE.BoxGeometry(1.78, 0.24, 0.78),
        new THREE.MeshStandardMaterial({ map: hayTex, color: 0xe6b83a, roughness: 0.95 })
      );
      foodMound.position.y = 0.44;
      foodTrough.add(baseP, wallF, wallB, wallL, wallR, foodMound);
      foodTrough.position.set(-3.4, 0, -4.8);
      foodTrough.rotation.y = 0.18;
      scene.add(foodTrough);

      const fPct = Math.round(foodLevelRef.current);
      lastFoodBadgePct = fPct;
      foodBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawBadgeCanvas(`🍽️ ${fPct}%`, '#f59e0b'), transparent: true, depthTest: false }));
      foodBadge.scale.set(1.5, 0.43, 1);
      foodBadge.position.set(-3.4, 1.35, -4.8);
      foodBadge.renderOrder = 25;
      scene.add(foodBadge);
    }

    // PALHA (cama dos animais)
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

    // BEBEDOURO com nível visual de água + placa flutuante de %
    let waterMesh: THREE.Mesh | null = null;
    let waterBadge: THREE.Sprite | null = null;
    let lastWaterBadgePct = -1;
    if (hasWater) {
      const waterGroup = new THREE.Group();
      const basinMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x868e96, roughness: 0.8 });
      const baseW = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 1.15), basinMat);
      baseW.position.y = 0.07; baseW.castShadow = true; baseW.receiveShadow = true;
      const wF = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.44, 0.12), basinMat); wF.position.set(0, 0.34, 0.515); wF.castShadow = true;
      const wB = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.44, 0.12), basinMat); wB.position.set(0, 0.34, -0.515); wB.castShadow = true;
      const wL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.92), basinMat); wL.position.set(-1.04, 0.34, 0); wL.castShadow = true;
      const wR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.92), basinMat); wR.position.set(1.04, 0.34, 0); wR.castShadow = true;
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
          opacity: wl > 0.02 ? 0.82 : 0.18,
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

      const wPct = Math.round(waterLevelRef.current);
      lastWaterBadgePct = wPct;
      waterBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawBadgeCanvas(`💧 ${wPct}%`, '#38bdf8'), transparent: true, depthTest: false }));
      waterBadge.scale.set(1.5, 0.43, 1);
      waterBadge.position.set(3.2, 1.35, -4.8);
      waterBadge.renderOrder = 25;
      scene.add(waterBadge);
    }

    // ESTAÇÃO DE BANHO (área de pedra + suporte de mangueira + balde de espuma) em [-4.2, 0, 3.8]
    const bathPos = { x: -4.2, z: 3.8 };
    {
      const bathGroup = new THREE.Group();
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.07, 2.3),
        new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x94a3b8, roughness: 0.65 })
      );
      pad.position.y = 0.035; pad.receiveShadow = true;
      const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      drain.position.y = 0.04;
      const hosePost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 0.18), postCapMat);
      hosePost.position.set(-1.05, 0.72, -0.85); hosePost.castShadow = true;
      const hoseCoil = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 }));
      hoseCoil.position.set(-0.92, 0.85, -0.85); hoseCoil.rotation.y = Math.PI / 2;
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }));
      bucket.position.set(-0.9, 0.18, 0.75); bucket.castShadow = true;
      const foamTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      foamTop.position.set(-0.9, 0.35, 0.75);
      bathGroup.add(pad, drain, hosePost, hoseCoil, bucket, foamTop);
      bathGroup.position.set(bathPos.x, 0, bathPos.z);
      scene.add(bathGroup);

      const bathLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawBadgeCanvas('🛁 Banho', '#22d3ee'), transparent: true, depthTest: false }));
      bathLabel.scale.set(1.4, 0.4, 1);
      bathLabel.position.set(bathPos.x, 1.65, bathPos.z);
      bathLabel.renderOrder = 25;
      scene.add(bathLabel);
    }

    // HORTA EXTERNA (fora do cercado na grama verde à esquerda: 12 lotes individuais estilo RimWorld!)
    const farmSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: drawBadgeCanvas('🌱 Horta / Colheita', '#22c55e'), transparent: true, depthTest: false }));
    farmSign.scale.set(2.1, 0.55, 1);
    farmSign.position.set(-9.7, 1.85, -4.6);
    farmSign.renderOrder = 25;
    scene.add(farmSign);

    // Base cercadinha baixa decorativa da área de plantio
    const farmBorderMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    [[-12.9, 0, 0.15, 8.8], [-6.5, 0, 0.15, 8.8], [-9.7, -4.4, 6.5, 0.15], [-9.7, 4.4, 6.5, 0.15]].forEach(([bx, bz, bw, bd]) => {
      if (bx === -6.5) return; // deixa aberto pelo lado do portão do rancho
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.22, bd), farmBorderMat);
      b.position.set(bx, 0.11, bz);
      scene.add(b);
    });

    const texLoader = new THREE.TextureLoader();
    if (texLoader.setCrossOrigin) texLoader.setCrossOrigin('anonymous');
    const cropIconTexCache = new Map<string, THREE.Texture>();
    const getCropIconTex = (url: string): THREE.Texture | null => {
      if (!url) return null;
      const safe = getSafeUrl(url) || url;
      const cached = cropIconTexCache.get(safe);
      if (cached) return cached;
      const tx = texLoader.load(safe);
      try { (tx as any).colorSpace = (THREE as any).SRGBColorSpace; } catch {}
      tx.magFilter = THREE.NearestFilter;
      tx.minFilter = THREE.NearestFilter;
      cropIconTexCache.set(safe, tx);
      return tx;
    };

    const drawCropBarTex = (pct: number, health: number, canHarvest: boolean, spoiling: boolean): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 36;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath(); ctx.roundRect(2, 2, 124, 32, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(10, 20, 108, 8);
      const fillRatio = Math.max(0, Math.min(1, (spoiling ? health : pct) / 100));
      ctx.fillStyle = spoiling ? '#ef4444' : canHarvest ? '#facc15' : '#4ade80';
      ctx.fillRect(10, 20, Math.round(108 * fillRatio), 8);
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = spoiling ? '#fca5a5' : canHarvest ? '#fde047' : '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(spoiling ? `Estragando ${Math.round(health)}%` : canHarvest ? `Colher! ${Math.round(pct)}%` : `${Math.round(pct)}%`, 64, 14);
      const tx = new THREE.CanvasTexture(c);
      try { (tx as any).colorSpace = (THREE as any).SRGBColorSpace; } catch {}
      return tx;
    };

    interface CropTileActor {
      index: number;
      g: THREE.Group;
      soilMesh: THREE.Mesh;
      plantGroup: THREE.Group;
      barSprite: THREE.Sprite;
      lastSig: string;
    }
    const cropTiles: CropTileActor[] = [];
    for (let i = 0; i < 12; i++) {
      const wp = cropSlotWorldPos(i);
      const g = new THREE.Group();
      g.position.set(wp.x, 0, wp.z);
      const soilMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.08, 1.55),
        new THREE.MeshStandardMaterial({ color: 0x5c9e31, roughness: 0.95 })
      );
      soilMesh.position.y = 0.02;
      soilMesh.receiveShadow = true;
      soilMesh.userData = { cropSlotIndex: i };
      g.add(soilMesh);

      const plantGroup = new THREE.Group();
      g.add(plantGroup);

      const barSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      barSprite.scale.set(1.25, 0.35, 1);
      barSprite.position.set(0, 1.35, 0);
      barSprite.visible = false;
      barSprite.renderOrder = 24;
      g.add(barSprite);

      scene.add(g);
      cropTiles.push({ index: i, g, soilMesh, plantGroup, barSprite, lastSig: '' });
    }

    const syncCropTileVisuals = (nowMs: number) => {
      const slots = cropSlotsRef.current || [];
      const fLvl = farmingLevelRef.current || 1;
      for (const tile of cropTiles) {
        const slot = slots[tile.index];
        if (!slot) continue;
        const prog = slot.state === 'planted' ? computeCropProgress(slot, fLvl, nowMs) : null;
        const mBucket = prog ? Math.round(prog.maturityPct / 5) * 5 : 0;
        const hBucket = prog ? Math.round(prog.healthPct / 5) * 5 : 0;
        const sig = `${slot.state}|${slot.watered ? 1 : 0}|${slot.itemId || ''}|${slot.plantVisualType || 'plant'}|${mBucket}|${hBucket}|${prog?.isSpoiling ? 1 : 0}|${prog?.canHarvest ? 1 : 0}`;
        if (sig === tile.lastSig) continue;
        tile.lastSig = sig;

        // Solo visual: bruto (grama), arado (marrom claro), regado (terra úmida escura)
        const sMat = tile.soilMesh.material as THREE.MeshStandardMaterial;
        if (slot.state === 'raw') {
          sMat.color.setHex(0x55a630);
          tile.soilMesh.scale.y = 0.6;
        } else {
          tile.soilMesh.scale.y = 1;
          sMat.color.setHex(slot.watered ? 0x3e2715 : 0x6f4726);
        }

        // Reconstrói visual da planta
        while (tile.plantGroup.children.length > 0) {
          tile.plantGroup.remove(tile.plantGroup.children[0]);
        }

        if (slot.state === 'tilled') {
          // Sulcos da terra arado
          for (let r = -1; r <= 1; r++) {
            const ridge = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 0.16), new THREE.MeshStandardMaterial({ color: slot.watered ? 0x2c1a0c : 0x56361c }));
            ridge.position.set(0, 0.07, r * 0.44);
            tile.plantGroup.add(ridge);
          }
          tile.barSprite.visible = false;
        } else if (slot.state === 'planted' && prog) {
          const matFrac = Math.max(0.12, prog.maturityPct / 100);
          const vType = slot.plantVisualType || 'plant';
          const isSpoiling = prog.isSpoiling;
          const isRipe = prog.canHarvest && !isSpoiling;
          const foliageColor = isSpoiling ? 0x855e28 : (prog.maturityPct < 50 ? 0x4ade80 : 0x22c55e);
          const fMat = new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.85 });

          if (vType === 'tree') {
            const sc = 0.35 + matFrac * 0.75;
            const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.18 * sc, 0.85 * sc, 0.18 * sc), new THREE.MeshStandardMaterial({ color: 0x6b4423 }));
            trunk.position.y = 0.42 * sc;
            const crown = new THREE.Mesh(new THREE.BoxGeometry(0.85 * sc, 0.72 * sc, 0.85 * sc), fMat);
            crown.position.y = 0.98 * sc;
            crown.castShadow = true;
            tile.plantGroup.add(trunk, crown);
          } else if (vType === 'flower') {
            const sc = 0.3 + matFrac * 0.7;
            const stem = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55 * sc, 0.08), fMat);
            stem.position.y = 0.28 * sc;
            const leaves = new THREE.Mesh(new THREE.BoxGeometry(0.38 * sc, 0.08, 0.38 * sc), fMat);
            leaves.position.y = 0.2 * sc;
            tile.plantGroup.add(stem, leaves);
          } else {
            // 'plant'
            const sc = 0.3 + matFrac * 0.85;
            [[-0.22, -0.18], [0.2, 0.18], [-0.15, 0.22], [0.22, -0.16]].forEach(([px, pz]) => {
              const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.12 * sc, 0.55 * sc, 0.12 * sc), fMat);
              stalk.position.set(px * 0.8, 0.28 * sc, pz * 0.8);
              tile.plantGroup.add(stalk);
            });
          }

          // Ícone do próprio alimento crescendo de pequenino/verde até o tamanho/cor original!
          const iconTex = slot.imageUrl ? getCropIconTex(slot.imageUrl) : null;
          if (iconTex) {
            const fruitColor = isSpoiling ? 0x92400e : isRipe ? 0xffffff : 0x86efac;
            const fruitSize = 0.18 + matFrac * 0.36;
            const positions = vType === 'tree'
              ? [[-0.28, 0.88, 0.44], [0.28, 0.95, 0.44], [0, 1.05, -0.44]]
              : vType === 'flower'
                ? [[0, 0.55 + matFrac * 0.2, 0]]
                : [[-0.2, 0.45 * matFrac + 0.15, 0.18], [0.22, 0.5 * matFrac + 0.15, -0.14]];
            positions.forEach(([fx, fy, fz]) => {
              const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex, color: fruitColor, transparent: true }));
              sp.scale.set(fruitSize, fruitSize, 1);
              sp.position.set(fx, fy, fz);
              tile.plantGroup.add(sp);
            });
          }

          tile.barSprite.visible = true;
          tile.barSprite.position.y = vType === 'tree' ? 1.65 : 1.15;
          (tile.barSprite.material as THREE.SpriteMaterial).map?.dispose();
          (tile.barSprite.material as THREE.SpriteMaterial).map = drawCropBarTex(prog.maturityPct, prog.healthPct, prog.canHarvest, prog.isSpoiling);
          (tile.barSprite.material as THREE.SpriteMaterial).needsUpdate = true;
        } else {
          tile.barSprite.visible = false;
        }
      }
    };
    syncCropTileVisuals(Date.now());

    // Helper de balão compartilhado
    const setActorBubble = (actor: { bubble?: THREE.Sprite; lastBubbleKey?: string }, text: string | null, kind: 'thought' | 'speech' = 'thought') => {
      if (!actor.bubble) return;
      if (!text) {
        actor.bubble.visible = false;
        actor.lastBubbleKey = '';
        return;
      }
      const key = `${kind}:${text}`;
      if (actor.lastBubbleKey === key && actor.bubble.visible) return;
      actor.lastBubbleKey = key;
      const { tex, w, h } = drawBubbleCanvas(text, kind);
      const mat = actor.bubble.material as THREE.SpriteMaterial;
      if (mat.map) mat.map.dispose();
      mat.map = tex;
      mat.needsUpdate = true;
      const scaleH = kind === 'speech' ? 0.52 : 0.48;
      actor.bubble.scale.set((w / h) * scaleH, scaleH, 1);
      actor.bubble.visible = true;
    };

    // Pets no cercado
    type PetMode = 'graze' | 'eat' | 'drink' | 'sleep' | 'play' | 'fight' | 'mentor' | 'run' | 'pause' | 'care_hold';
    interface PetActor {
      id: string;
      name: string;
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
      sleepTickAcc?: number;
      socialTickAcc?: number;
    }
    const petGroups: PetActor[] = [];
    const loader = new GLTFLoader();
    const placeAt = () => ({ x: (Math.random() - 0.5) * 9.8, z: (Math.random() - 0.5) * 9.8 });

    const makeBubbleSprite = () => {
      const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(0, 1.55, 0);
      sp.renderOrder = 20;
      sp.visible = false;
      return sp;
    };

    const buildPetVisual = async (actor: PetActor, p: RanchPetView) => {
      while (actor.base.children.length > 0) actor.base.remove(actor.base.children[0]);
      actor.mixer = undefined; actor.clips = undefined; actor.animAction = undefined; actor.currentAnim = undefined; actor.legs = undefined;
      if (p.modelUrl && /\.(glb|gltf)/i.test(p.modelUrl)) {
        try {
          const gltf: any = await loader.loadAsync(p.modelUrl);
          if (disposed) return;
          const m = gltf.scene;
          const box = new THREE.Box3().setFromObject(m);
          const sz = new THREE.Vector3(); box.getSize(sz);
          const ctr = new THREE.Vector3(); box.getCenter(ctr);
          const maxDim = Math.max(0.001, sz.x, sz.y, sz.z);
          const sc = 1.25 / maxDim;
          m.scale.setScalar(sc);
          m.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
          m.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });
          applyTextureAnisotropy(m, renderer);
          if (p.appearance?.coatColor) applyPetCoatColor(m, p.appearance.coatColor);
          if (p.appearance) attachPetAccessories(m, p.appearance);
          actor.base.add(m);
          const anims: THREE.AnimationClip[] = gltf.animations || [];
          if (anims.length) {
            actor.mixer = new THREE.AnimationMixer(m);
            actor.clips = {
              walk: anims.find(c => /walk|run|move/i.test(c.name)) || anims[0],
              idle: anims.find(c => /idle|stand|wait/i.test(c.name)) || anims[0],
            };
          }
          if (actor.bubble) actor.bubble.position.y = Math.max(1.4, sz.y * sc + 0.52);
        } catch { /* fallback */ }
      } else {
        const po: any = new PlayerObject();
        po.skin.modelType = p.slim ? 'slim' : 'default';
        if (p.skinUrl) {
          try {
            const tl = new THREE.TextureLoader(); if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
            const tex: any = await new Promise((res, rej) => tl.load(p.skinUrl!, res, undefined, rej));
            if (tex) { tex.colorSpace = (THREE as any).SRGBColorSpace; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; po.skin.map = tex; }
          } catch { /* noop */ }
        }
        const box = new THREE.Box3().setFromObject(po);
        const sz = new THREE.Vector3(); box.getSize(sz);
        const sc = 1.3 / Math.max(0.001, sz.y);
        po.scale.setScalar(sc); po.position.y = -box.min.y * sc;
        actor.base.add(po);
        actor.legs = po;
        if (actor.bubble) actor.bubble.position.y = 1.75;
      }
      if (p.state === 'dead') actor.base.rotation.z = Math.PI / 2;
    };

    let disposed = false;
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
        let initTimer = 2.0 + Math.random() * 2.5;
        let initYaw = Math.random() * Math.PI * 2;

        if (savedP) {
          initMode = (savedP.mode as PetMode) || 'graze';
          if (initMode === 'care_hold') initMode = 'graze';
          pos = { x: savedP.x, z: savedP.z };
          initTarget = { x: savedP.tx, z: savedP.tz };
          initTimer = Math.max(0.4, savedP.modeTimer);
          initYaw = savedP.yaw;
          if (tVal < 20 && hasWater && waterLevelRef.current > 4 && initMode !== 'drink') {
            initMode = 'drink';
            initTarget = { x: 3.1 + (Math.random() - 0.5) * 0.6, z: -3.65 };
            initTimer = 4.5;
          } else if (hVal < 20 && hasFood && foodLevelRef.current > 4 && initMode !== 'eat') {
            initMode = 'eat';
            initTarget = { x: -3.3 + (Math.random() - 0.5) * 0.6, z: -3.65 };
            initTimer = 4.5;
          }
        } else {
          const roll = Math.random();
          if (tVal < 75 && hasWater && waterLevelRef.current > 5 && roll < 0.7) {
            initMode = 'drink';
            initTarget = { x: 3.1 + (Math.random() - 0.5) * 0.6, z: -3.65 };
            pos = Math.random() < 0.5 ? { ...initTarget } : placeAt();
          } else if (hVal < 75 && hasFood && foodLevelRef.current > 5 && roll < 0.7) {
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
          id: p.id, name: p.name || 'Pet', g, base, ring, modelUrl: p.modelUrl, skinUrl: p.skinUrl,
          appearanceKey: JSON.stringify(p.appearance || null),
          mode: initMode, modeTimer: initTimer,
          tx: initTarget.x, tz: initTarget.z, speed: initMode === 'graze' ? 2.1 : 2.6, curSpeed: 0, yaw: initYaw,
          angry: !!p.angry, sad: !!p.sad, dead: p.state === 'dead',
          hunger: hVal, thirst: tVal, interaction: p.interaction ?? 100, training: p.training ?? 0,
          energy: p.energy ?? 92, hygiene: p.hygiene ?? 95, bladder: p.bladder ?? 88,
          legPhase: 0, bubble,
        };
        actor.g.rotation.y = actor.yaw;
        petGroups.push(actor);
        await buildPetVisual(actor, p);
      }
      petGroups.forEach((pg, idx) => {
        if ((pg.mode === 'play' || pg.mode === 'fight') && petGroups.length >= 2) {
          const candidates = petGroups.map((_, j) => j).filter(j => j !== idx && !petGroups[j].dead);
          if (candidates.length) pg.playTargetIdx = candidates[Math.floor(Math.random() * candidates.length)];
        }
      });
    })();

    // Avatar do jogador no rancho
    type FarmerMode = 'stroll' | 'pet_interact' | 'feed' | 'fork' | 'clean_poop' | 'care_script';
    let hayMessy = savedSession?.hayMessy ?? false;
    const poopList: { x: number; z: number; mesh: THREE.Group }[] = [];
    const spawnPoop = (x: number, z: number) => {
      const pg = new THREE.Group();
      const m = new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.9 });
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.28), m); b1.position.y = 0.07;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), m); b2.position.y = 0.18;
      pg.add(b1, b2);
      pg.position.set(x, 0, z);
      scene.add(pg);
      poopList.push({ x, z, mesh: pg });
    };
    if (savedSession?.poops?.length) {
      savedSession.poops.forEach(pp => spawnPoop(pp.x, pp.z));
    }
    let farmerActor: {
      g: THREE.Group;
      po: any;
      heldItemGroup: THREE.Group;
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

    // Linha de guia/laço + partículas de banho (água/espuma)
    const leadLineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
    const leadLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const leadLine = new THREE.Line(leadLineGeo, leadLineMat);
    leadLine.visible = false;
    scene.add(leadLine);

    const sprayGroup = new THREE.Group();
    const sprayDrops: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number }[] = [];
    for (let i = 0; i < 24; i++) {
      const drop = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.08, 0.08),
        new THREE.MeshBasicMaterial({ color: i % 4 === 0 ? 0xf8fafc : 0x38bdf8, transparent: true, opacity: 0.85 })
      );
      drop.visible = false;
      sprayGroup.add(drop);
      sprayDrops.push({ mesh: drop, vx: 0, vy: 0, vz: 0, life: Math.random() });
    }
    scene.add(sprayGroup);

    // Estado da cena interativa em andamento
    let activeCare: {
      cmd: RanchCareCommand;
      phase: 'approaching' | 'offering' | 'biting' | 'leading' | 'drinking' | 'interacting' | 'bathing' | 'farming';
      elapsed: number;
      tickAcc: number;
      bitesDone: number;
      stepAccum: number;
      heldSprite?: THREE.Sprite | null;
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

        try {
          const hatGroup = new THREE.Group();
          const strawMat = new THREE.MeshStandardMaterial({ color: 0xe6c35c, roughness: 0.9 });
          const bandMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 });
          const brim = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 14), strawMat); brim.position.set(0, 8.2, 0);
          const crown = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 9), strawMat); crown.position.set(0, 9.8, 0);
          const band = new THREE.Mesh(new THREE.BoxGeometry(9.3, 1.1, 9.3), bandMat); band.position.set(0, 9.0, 0);
          hatGroup.add(brim, crown, band);
          hatGroup.visible = workOutfitRef.current;
          po.skin.head.add(hatGroup);

          const denimMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.85 });
          const apron = new THREE.Mesh(new THREE.BoxGeometry(8.4, 9.5, 4.5), denimMat); apron.position.set(0, -1.2, 0);
          apron.visible = workOutfitRef.current;
          po.skin.body.add(apron);

          const handleMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
          const ironMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.4 });
          const forkGroup = new THREE.Group();
          const pole = new THREE.Mesh(new THREE.BoxGeometry(1.1, 20, 1.1), handleMat); pole.position.set(0, -10, 4);
          const headBar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 1.1), ironMat); headBar.position.set(0, -20, 4);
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

        const heldItemGroup = new THREE.Group();
        heldItemGroup.position.set(0.38, 1.05, 0.55);
        fg.add(heldItemGroup);

        const fBubble = makeBubbleSprite();
        fBubble.position.set(0, 2.38, 0);
        fg.add(fBubble);
        scene.add(fg);
        farmerActor = {
          g: fg, po, heldItemGroup,
          mode: (sf?.mode && sf.mode !== 'care_script' ? sf.mode as FarmerMode : 'stroll'),
          timer: sf ? Math.max(0.4, sf.timer) : (1.5 + Math.random() * 2),
          tx: sf ? sf.tx : placeAt().x,
          tz: sf ? sf.tz : placeAt().z,
          yaw: sf ? sf.yaw : (Math.random() * Math.PI * 2),
          curSpeed: 0, phase: 0, bubble: fBubble,
        };
        fg.rotation.y = farmerActor.yaw;
      } catch { /* sem avatar */ }
    })();

    // Câmera com focos suaves (rancho / horta / visão geral) + órbita manual e zoom
    let camYaw = 0.25;
    let camPitch = 0.52;
    let camDist = 14.0;
    const camTarget = new THREE.Vector3(0, 0.9, 0);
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
    };
    const onMove = (e: MouseEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      camYaw -= dx * 0.007;
      camPitch = Math.max(0.22, Math.min(1.22, camPitch + dy * 0.006));
    };
    const onUp = (e: MouseEvent) => {
      dragging = false;
      if (dragMoved || Date.now() - downAt > 350) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);

      // 1) Clicou num pet?
      const petHits = raycaster.intersectObjects(petGroups.map(pg => pg.g), true);
      if (petHits.length) {
        let o: any = petHits[0].object;
        while (o && !petGroups.some(pg => pg.g === o)) o = o.parent;
        const pg = petGroups.find(x => x.g === o);
        if (pg && onSelectPetRef.current) {
          onSelectPetRef.current(pg.id);
          return;
        }
      }

      // 2) Clicou num lote da horta?
      const cropHits = raycaster.intersectObjects(cropTiles.map(ct => ct.g), true);
      if (cropHits.length) {
        let o: any = cropHits[0].object;
        while (o && o.userData?.cropSlotIndex === undefined && o.parent) o = o.parent;
        const tile = cropTiles.find(ct => ct.g === o || ct.soilMesh === o);
        if (tile && onCropSlotClickRef.current) {
          onCropSlotClickRef.current(tile.index);
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDist = Math.max(7.5, Math.min(28, camDist + e.deltaY * 0.012));
    };
    renderer.domElement.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      if (!mount || disposed) return;
      const cw = Math.max(240, mount.clientWidth);
      const ch = Math.max(200, mount.clientHeight);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
    });
    ro.observe(mount);

    let raf = 0;
    let t = 0;
    let lastCropSync = 0;

    const chooseNextBehavior = (pg: PetActor, selfIdx: number) => {
      if (activeCare && activeCare.cmd.kind !== 'farm' && activeCare.cmd.petId === pg.id) return;
      const pLive = petsRef.current.find(x => x.id === pg.id);
      if (pLive) {
        pg.angry = !!pLive.angry; pg.sad = !!pLive.sad; pg.dead = pLive.state === 'dead';
        pg.hunger = pLive.hunger ?? pg.hunger; pg.thirst = pLive.thirst ?? pg.thirst;
        pg.interaction = pLive.interaction ?? pg.interaction; pg.training = pLive.training ?? pg.training;
        pg.energy = pLive.energy ?? pg.energy; pg.hygiene = pLive.hygiene ?? pg.hygiene; pg.bladder = pLive.bladder ?? pg.bladder;
      }
      pg.playTargetIdx = undefined;
      pg.drankThisVisit = false;
      pg.ateThisVisit = false;
      pg.sleptThisVisit = false;
      pg.mentoredThisVisit = false;
      const livingOthers = petGroups.map((o, idx) => ({ o, idx })).filter(x => x.idx !== selfIdx && !x.o.dead);
      const curWL = waterLevelRef.current;
      const curFL = foodLevelRef.current;

      if (pg.bladder < 25 && poopList.length < 3 && Math.abs(pg.g.position.x) < 5 && Math.abs(pg.g.position.z) < 5) {
        spawnPoop(pg.g.position.x, pg.g.position.z);
        onPetPoopRef.current?.(pg.id);
      }

      if (pg.energy < 35 && hasHay) {
        pg.mode = 'sleep'; pg.tx = 4.1 + (Math.random() - 0.5) * 0.9; pg.tz = 4.0 + (Math.random() - 0.5) * 0.9; pg.speed = 2.4; pg.modeTimer = 6.0 + Math.random() * 2.5;
        hayMessy = true; return;
      }

      const thirstChance = pg.thirst < 20 ? 1.0 : pg.thirst < 50 ? 0.68 : pg.thirst < 80 ? 0.35 : 0;
      const hungerChance = pg.hunger < 20 ? 1.0 : pg.hunger < 50 ? 0.68 : pg.hunger < 80 ? 0.35 : 0;

      if (thirstChance > 0 && hasWater && curWL > 4 && (pg.thirst <= pg.hunger || hungerChance === 0) && Math.random() < thirstChance) {
        pg.mode = 'drink'; pg.tx = 3.1 + (Math.random() - 0.5) * 0.7; pg.tz = -3.65; pg.speed = pg.thirst < 20 ? 3.8 : 2.8; pg.modeTimer = 5 + Math.random() * 2; return;
      }
      if (hungerChance > 0 && hasFood && curFL > 4 && Math.random() < hungerChance) {
        pg.mode = 'eat'; pg.tx = -3.3 + (Math.random() - 0.5) * 0.7; pg.tz = -3.65; pg.speed = pg.hunger < 20 ? 3.8 : 2.8; pg.modeTimer = 5 + Math.random() * 2; return;
      }

      const trainee = livingOthers.find(x => pg.training >= 30 && x.o.training < 90);
      if (trainee && Math.random() < 0.22) {
        pg.mode = 'mentor'; pg.playTargetIdx = trainee.idx;
        pg.tx = trainee.o.g.position.x; pg.tz = trainee.o.g.position.z;
        pg.speed = 2.8; pg.modeTimer = 5.5; return;
      }

      const r = Math.random();
      if (r < 0.18 && hasHay) {
        pg.mode = 'sleep'; pg.tx = 4.1 + (Math.random() - 0.5) * 0.9; pg.tz = 4.0 + (Math.random() - 0.5) * 0.9; pg.speed = 2.3; pg.modeTimer = 5.5 + Math.random() * 3.0;
        hayMessy = true;
      } else if (r < 0.28 && livingOthers.length > 0 && (pg.angry || livingOthers.some(x => x.o.angry) || Math.random() < 0.3)) {
        const rival = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'fight'; pg.playTargetIdx = rival.idx; pg.tx = rival.o.g.position.x; pg.tz = rival.o.g.position.z; pg.speed = 3.6; pg.modeTimer = 4.0;
      } else if (r < 0.48 && livingOthers.length > 0) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'play'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x; pg.tz = mate.o.g.position.z; pg.speed = 3.5; pg.modeTimer = 4.8 + Math.random() * 2.2;
      } else if (r < 0.68 && !pg.sad) {
        const p = placeAt(); pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 4.1; pg.modeTimer = 3.2 + Math.random() * 1.8;
      } else if (r < 0.78) {
        pg.mode = 'pause'; pg.tx = pg.g.position.x; pg.tz = pg.g.position.z; pg.speed = 0; pg.modeTimer = 1.8 + Math.random() * 1.5;
      } else {
        const p = placeAt(); pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = pg.sad ? 1.4 : 2.2; pg.modeTimer = 4.0 + Math.random() * 2.5;
      }
    };

    const cleanupCareScene = () => {
      leadLine.visible = false;
      sprayDrops.forEach(d => { d.mesh.visible = false; });
      if (farmerActor) {
        while (farmerActor.heldItemGroup.children.length > 0) {
          farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
        }
        farmerActor.mode = 'stroll';
        farmerActor.timer = 1.0;
        farmerActor.speechLine = undefined;
      }
      if (activeCare && activeCare.cmd.kind !== 'farm') {
        const pet = petGroups.find(p => p.id === (activeCare!.cmd as any).petId);
        if (pet && pet.mode === 'care_hold') {
          pet.mode = 'pause';
          pet.modeTimer = 1.5;
          pet.base.rotation.x = 0;
        }
      }
      activeCare = null;
    };

    const loop = () => {
      const dt = 0.016;
      t += dt;

      // Alvo suave da câmera por foco selecionado
      const focus = cameraFocusRef.current;
      const wantTarget = focus === 'crops'
        ? new THREE.Vector3(-9.7, 0.65, 0)
        : focus === 'overview'
          ? new THREE.Vector3(-4.2, 0.75, 0)
          : new THREE.Vector3(0, 0.9, 0);
      camTarget.lerp(wantTarget, 0.08);

      const horiz = Math.cos(camPitch) * camDist;
      camera.position.set(
        camTarget.x + Math.sin(camYaw) * horiz,
        camTarget.y + Math.sin(camPitch) * camDist,
        camTarget.z + Math.cos(camYaw) * horiz
      );
      camera.lookAt(camTarget);

      // Atualiza nível 3D da água + comida + badges %
      const curWL = Math.max(0, Math.min(100, waterLevelRef.current)) / 100;
      if (waterMesh) {
        const targetH = Math.max(0.03, 0.36 * curWL);
        const curScaleY = waterMesh.scale.y || 1;
        const baseH = (waterMesh.geometry as THREE.BoxGeometry).parameters.height || 0.36;
        const nextScaleY = THREE.MathUtils.lerp(curScaleY, targetH / Math.max(0.01, baseH), 0.1);
        waterMesh.scale.y = nextScaleY;
        waterMesh.position.y = 0.14 + (baseH * nextScaleY) / 2;
        (waterMesh.material as THREE.MeshStandardMaterial).opacity = curWL > 0.02 ? 0.82 : 0.15;
        if (curWL > 0.02) (waterMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 + Math.sin(t * 6) * 0.1;
      }
      if (waterBadge) {
        const wPct = Math.round(waterLevelRef.current);
        if (wPct !== lastWaterBadgePct) {
          lastWaterBadgePct = wPct;
          const m = waterBadge.material as THREE.SpriteMaterial;
          m.map?.dispose();
          m.map = drawBadgeCanvas(`💧 ${wPct}%`, wPct < 20 ? '#ef4444' : '#38bdf8');
          m.needsUpdate = true;
        }
      }

      const curFL = Math.max(0, Math.min(100, foodLevelRef.current)) / 100;
      if (foodMound) {
        const targetFY = Math.max(0.05, curFL);
        foodMound.scale.y = THREE.MathUtils.lerp(foodMound.scale.y || 1, targetFY, 0.1);
        foodMound.visible = curFL > 0.02;
        foodMound.position.y = 0.33 + 0.11 * foodMound.scale.y;
      }
      if (foodBadge) {
        const fPct = Math.round(foodLevelRef.current);
        if (fPct !== lastFoodBadgePct) {
          lastFoodBadgePct = fPct;
          const m = foodBadge.material as THREE.SpriteMaterial;
          m.map?.dispose();
          m.map = drawBadgeCanvas(`🍽️ ${fPct}%`, fPct < 20 ? '#ef4444' : '#f59e0b');
          m.needsUpdate = true;
        }
      }

      // Sincroniza visual da horta externa a cada ~1s
      if (Date.now() - lastCropSync > 900) {
        lastCropSync = Date.now();
        syncCropTileVisuals(lastCropSync);
      }

      // Inicia cena interativa se houver comando pendente
      if (!activeCare && pendingCareRef.current && farmerActor) {
        const cmd = pendingCareRef.current;
        pendingCareRef.current = null;
        if (cmd.kind === 'farm') {
          activeCare = { cmd, phase: 'approaching', elapsed: 0, tickAcc: 0, bitesDone: 0, stepAccum: 0 };
          farmerActor.mode = 'care_script';
        } else {
          const pet = petGroups.find(p => p.id === cmd.petId);
          if (pet && !pet.dead) {
            pet.mode = 'care_hold';
            pet.modeTimer = 30;
            activeCare = { cmd, phase: 'approaching', elapsed: 0, tickAcc: 0, bitesDone: 0, stepAccum: 0 };
            farmerActor.mode = 'care_script';
            if (cmd.kind === 'feed') {
              const tx = cmd.foodImageUrl ? getCropIconTex(cmd.foodImageUrl) : null;
              if (tx) {
                const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true }));
                sp.scale.set(0.42, 0.42, 1);
                farmerActor.heldItemGroup.add(sp);
                activeCare.heldSprite = sp;
              } else {
                const treat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.26), new THREE.MeshStandardMaterial({ color: 0xf59e0b }));
                farmerActor.heldItemGroup.add(treat);
              }
            }
          } else {
            onCareCompleteRef.current?.(cmd);
          }
        }
      }

      // Sincroniza pets
      petGroups.forEach((pg, idx) => {
        if (pg.dead) return;
        const pLive = petsRef.current.find(x => x.id === pg.id);
        if (pg.ring && pLive) pg.ring.visible = !!pLive.selected;
        if (pLive) {
          pg.name = pLive.name || pg.name;
          pg.hunger = pLive.hunger ?? pg.hunger;
          pg.thirst = pLive.thirst ?? pg.thirst;
          pg.interaction = pLive.interaction ?? pg.interaction;
          pg.energy = pLive.energy ?? pg.energy;
          pg.hygiene = pLive.hygiene ?? pg.hygiene;
          pg.bladder = pLive.bladder ?? pg.bladder;
          const nextAppKey = JSON.stringify(pLive.appearance || null);
          if (pg.appearanceKey !== nextAppKey) {
            pg.appearanceKey = nextAppKey;
            buildPetVisual(pg, pLive);
          }
        }

        if (pg.mode === 'care_hold') {
          // Controlado pela cena interativa do farmerActor abaixo
          if (pg.mixer && pg.clips) {
            try { pg.mixer.update(dt); } catch {}
          }
          return;
        }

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
          pg.curSpeed = THREE.MathUtils.lerp(pg.curSpeed, pg.speed, 0.16);
          let vx = dx / dist;
          let vz = dz / dist;
          const isCloseMode = pg.mode === 'play' || pg.mode === 'fight' || pg.mode === 'mentor';
          const minEntityDist = isCloseMode ? 0.92 : 1.35;
          for (let j = 0; j < petGroups.length; j++) {
            if (j === idx || petGroups[j].dead) continue;
            const ox = pg.g.position.x - petGroups[j].g.position.x;
            const oz = pg.g.position.z - petGroups[j].g.position.z;
            const od = Math.hypot(ox, oz);
            if (od > 0.001 && od < minEntityDist) {
              const push = (minEntityDist - od) / minEntityDist;
              vx += (ox / od) * push * 1.4 - (oz / od) * push * 0.85;
              vz += (oz / od) * push * 1.4 + (ox / od) * push * 0.85;
              if (!isCloseMode && od < 0.85 && pg.mode === 'graze') {
                const np = placeAt(); pg.tx = np.x; pg.tz = np.z;
              }
            }
          }
          if (farmerActor && farmerActor.mode !== 'care_script') {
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
          pg.yaw = lerpAngle(pg.yaw, wantYaw, 0.16);
          pg.g.rotation.y = pg.yaw;
          pg.base.rotation.x = THREE.MathUtils.lerp(pg.base.rotation.x, 0, 0.18);
          pg.base.position.y = THREE.MathUtils.lerp(pg.base.position.y, 0, 0.18);
          if (!pg.legs) pg.g.position.y = Math.abs(Math.sin(t * (pg.mode === 'run' || pg.mode === 'play' ? 18 : 14))) * (pg.mode === 'run' ? 0.09 : 0.05);

          const nearPoop = poopList.some(pp => Math.hypot(pp.x - pg.g.position.x, pp.z - pg.g.position.z) < 1.8);
          const thought = pg.angry ? '😠💢'
            : nearPoop ? '🤢💨'
            : pg.thirst < 20 && pg.mode === 'drink' ? '‼️💧'
            : pg.hunger < 20 && pg.mode === 'eat' ? '‼️🌾'
            : pg.thirst < 80 && pg.mode === 'drink' ? '💧🥣'
            : pg.hunger < 80 && pg.mode === 'eat' ? '🌾🍽️'
            : pg.mode === 'play' ? '💛🐾'
            : pg.mode === 'run' ? '⚡✨'
            : null;
          setActorBubble(pg, thought, 'thought');
        } else {
          pg.curSpeed = THREE.MathUtils.lerp(pg.curSpeed, 0, 0.2);
          if (pg.mode === 'eat') {
            pg.yaw = lerpAngle(pg.yaw, Math.PI, 0.14);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.22 + Math.sin(t * 9) * 0.08;
            pg.g.position.y = 0;
            setActorBubble(pg, '🌾😋', 'thought');
            if (!pg.ateThisVisit) {
              pg.ateThisVisit = true;
              onPetEatRef.current?.(pg.id);
            }
          } else if (pg.mode === 'drink') {
            pg.yaw = lerpAngle(pg.yaw, Math.PI, 0.14);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.25 + Math.sin(t * 8) * 0.07;
            pg.g.position.y = 0;
            setActorBubble(pg, '💧💧', 'thought');
            if (!pg.drankThisVisit) {
              pg.drankThisVisit = true;
              onPetDrinkRef.current?.(pg.id);
            }
          } else if (pg.mode === 'sleep') {
            pg.base.rotation.x = 0.05;
            pg.base.position.y = -0.18 + Math.sin(t * 2.2) * 0.02;
            pg.g.position.y = 0;
            setActorBubble(pg, '💤', 'thought');
            if (!pg.sleptThisVisit) {
              pg.sleptThisVisit = true;
              onPetSleepRef.current?.(pg.id);
            }
            pg.sleepTickAcc = (pg.sleepTickAcc || 0) + dt;
            if (pg.sleepTickAcc >= 0.85) {
              pg.sleepTickAcc = 0;
              onPetSleepTickRef.current?.(pg.id, 3.5);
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
            pg.g.position.y = Math.abs(Math.sin(t * 11)) * 0.14;
            setActorBubble(pg, '💛', 'thought');
            pg.socialTickAcc = (pg.socialTickAcc || 0) + dt;
            if (pg.socialTickAcc >= 0.85) {
              pg.socialTickAcc = 0;
              onPetSocialTickRef.current?.(pg.id, 3.5);
            }
          } else if (pg.mode === 'pause') {
            pg.base.rotation.x = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            const mood = pg.angry ? '😠💢' : pg.sad ? '😢💔' : pg.thirst < 65 ? '💧🥣' : pg.hunger < 65 ? '🌾🍽️' : '❤️';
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
        if (pg.legs) {
          if (moving) { pg.legPhase += dt * (pg.mode === 'run' ? 14 : 10); const a = Math.sin(pg.legPhase) * 0.72; pg.legs.skin.leftLeg.rotation.x = a; pg.legs.skin.rightLeg.rotation.x = -a; pg.legs.skin.leftArm.rotation.x = -a * 0.85; pg.legs.skin.rightArm.rotation.x = a * 0.85; }
          else if (pg.legPhase) { pg.legPhase = 0; try { pg.legs.skin.resetJoints(); } catch { /* noop */ } }
        }
      });

      // Atualiza o avatar do JOGADOR + cenas interativas scriptadas
      if (farmerActor) {
        if (activeCare) {
          const ac = activeCare;
          ac.elapsed += dt;
          const cmd = ac.cmd;

          if (cmd.kind === 'farm') {
            const wp = cropSlotWorldPos(cmd.slotIndex);
            // Passa pelo portão se estiver dentro do cercado
            const needGate = farmerActor.g.position.x > -6.5 && wp.x < -6.5 && Math.abs(farmerActor.g.position.z) > 1.4;
            const goalX = needGate ? -6.7 : wp.x + 0.9;
            const goalZ = needGate ? 0 : wp.z;
            const dx = goalX - farmerActor.g.position.x;
            const dz = goalZ - farmerActor.g.position.z;
            const dist = Math.hypot(dx, dz);

            if (ac.phase === 'approaching') {
              if (dist > 0.3) {
                const spd = 4.2;
                farmerActor.g.position.x += (dx / dist) * Math.min(dist, spd * dt);
                farmerActor.g.position.z += (dz / dist) * Math.min(dist, spd * dt);
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(dx, dz), 0.18);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.phase += dt * 12;
                const a = Math.sin(farmerActor.phase) * 0.7;
                farmerActor.po.skin.leftLeg.rotation.x = a;
                farmerActor.po.skin.rightLeg.rotation.x = -a;
                farmerActor.po.skin.leftArm.rotation.x = -a * 0.8;
                farmerActor.po.skin.rightArm.rotation.x = a * 0.8;
                setActorBubble(farmerActor, '🌱', 'thought');
              } else if (!needGate) {
                ac.phase = 'farming';
                ac.elapsed = 0;
                try { farmerActor.po.skin.resetJoints(); } catch {}
              }
            } else if (ac.phase === 'farming') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(wp.x - farmerActor.g.position.x, wp.z - farmerActor.g.position.z), 0.2);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.75 + Math.sin(t * 11) * 0.55;
              const label = cmd.farmAction === 'till' ? 'Arando a terra! ⛏️' : cmd.farmAction === 'plant' ? 'Plantando semente! 🌱' : cmd.farmAction === 'water' ? 'Regando a planta! 💧' : 'Colhendo! 🧺';
              setActorBubble(farmerActor, label, 'speech');
              if (cmd.farmAction === 'water') {
                sprayDrops.forEach((d, di) => {
                  d.mesh.visible = true;
                  const ph = (t * 2.5 + di * 0.13) % 1;
                  d.mesh.position.set(
                    wp.x + Math.sin(di * 1.9) * 0.35 * ph,
                    1.05 - ph * 0.95,
                    wp.z + Math.cos(di * 2.3) * 0.35 * ph
                  );
                });
              }
              if (ac.elapsed >= 1.25) {
                const finished = cmd;
                cleanupCareScene();
                onCareCompleteRef.current?.(finished);
              }
            }
          } else {
            const pet = petGroups.find(p => p.id === cmd.petId);
            if (!pet || pet.dead) {
              cleanupCareScene();
            } else {
              const walkFarmerTo = (gx: number, gz: number, spd = 3.8) => {
                const dx = gx - farmerActor!.g.position.x;
                const dz = gz - farmerActor!.g.position.z;
                const dist = Math.hypot(dx, dz);
                if (dist > 0.28) {
                  farmerActor!.g.position.x = Math.max(-5.8, Math.min(5.8, farmerActor!.g.position.x + (dx / dist) * Math.min(dist, spd * dt)));
                  farmerActor!.g.position.z = Math.max(-5.8, Math.min(5.8, farmerActor!.g.position.z + (dz / dist) * Math.min(dist, spd * dt)));
                  farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(dx, dz), 0.18);
                  farmerActor!.g.rotation.y = farmerActor!.yaw;
                  farmerActor!.phase += dt * 11;
                  const a = Math.sin(farmerActor!.phase) * 0.68;
                  farmerActor!.po.skin.leftLeg.rotation.x = a;
                  farmerActor!.po.skin.rightLeg.rotation.x = -a;
                  farmerActor!.po.skin.leftArm.rotation.x = -a * 0.8;
                  farmerActor!.po.skin.rightArm.rotation.x = a * 0.8;
                  return false;
                }
                try { farmerActor!.po.skin.resetJoints(); } catch {}
                return true;
              };

              const faceEachOther = () => {
                farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(pet.g.position.x - farmerActor!.g.position.x, pet.g.position.z - farmerActor!.g.position.z), 0.18);
                farmerActor!.g.rotation.y = farmerActor!.yaw;
                pet.yaw = lerpAngle(pet.yaw, Math.atan2(farmerActor!.g.position.x - pet.g.position.x, farmerActor!.g.position.z - pet.g.position.z), 0.18);
                pet.g.rotation.y = pet.yaw;
              };

              if (cmd.kind === 'feed') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, `Trouxe ${cmd.foodTitle}! 🍽️`, 'speech');
                  setActorBubble(pet, '👀', 'thought');
                  if (walkFarmerTo(pet.g.position.x + 1.15, pet.g.position.z + 0.35, 3.8)) {
                    ac.phase = 'offering';
                    ac.elapsed = 0;
                  }
                } else if (ac.phase === 'offering') {
                  faceEachOther();
                  farmerActor.po.skin.rightArm.rotation.x = -0.95;
                  pet.base.rotation.x = 0.18 + Math.sin(t * 10) * 0.06; // cheirando
                  setActorBubble(farmerActor, `Cheira aqui, ${pet.name}!`, 'speech');
                  setActorBubble(pet, '👃✨', 'thought');
                  if (ac.elapsed >= 1.25) {
                    ac.phase = 'biting';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                  }
                } else if (ac.phase === 'biting') {
                  faceEachOther();
                  farmerActor.po.skin.rightArm.rotation.x = -0.9;
                  pet.base.rotation.x = 0.24 + Math.sin(t * 14) * 0.1;
                  setActorBubble(farmerActor, `Comendo devagar... (${ac.bitesDone}/4)`, 'speech');
                  setActorBubble(pet, '😋🍽️', 'thought');
                  ac.tickAcc += dt;
                  if (ac.tickAcc >= 0.78) {
                    ac.tickAcc = 0;
                    ac.bitesDone += 1;
                    const rem = Math.max(0.15, 1 - ac.bitesDone * 0.25);
                    if (activeCare.heldSprite) activeCare.heldSprite.scale.setScalar(0.42 * rem);
                    else if (farmerActor.heldItemGroup.children[0]) farmerActor.heldItemGroup.children[0].scale.setScalar(rem);
                    onCareStepRef.current?.(pet.id, 'hunger', 7);
                    if (ac.bitesDone >= 4) {
                      const finished = cmd;
                      cleanupCareScene();
                      onCareCompleteRef.current?.(finished);
                    }
                  }
                }
              } else if (cmd.kind === 'water') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, 'Vamos beber água! 💧', 'speech');
                  setActorBubble(pet, '💧', 'thought');
                  if (walkFarmerTo(pet.g.position.x + 1.05, pet.g.position.z + 0.35, 3.8)) {
                    ac.phase = 'leading';
                    ac.elapsed = 0;
                  }
                } else if (ac.phase === 'leading') {
                  setActorBubble(farmerActor, 'Vem comigo pro bebedouro!', 'speech');
                  setActorBubble(pet, '🐾💧', 'thought');
                  const arrivedF = walkFarmerTo(2.1, -3.5, 3.4);
                  // Pet segue o fazendeiro com corda/guia visível
                  const px = 3.1, pz = -3.65;
                  const pdx = px - pet.g.position.x, pdz = pz - pet.g.position.z;
                  const pdist = Math.hypot(pdx, pdz);
                  let arrivedP = true;
                  if (pdist > 0.28) {
                    arrivedP = false;
                    pet.g.position.x += (pdx / pdist) * Math.min(pdist, 3.2 * dt);
                    pet.g.position.z += (pdz / pdist) * Math.min(pdist, 3.2 * dt);
                    pet.yaw = lerpAngle(pet.yaw, Math.atan2(pdx, pdz), 0.18);
                    pet.g.rotation.y = pet.yaw;
                    if (!pet.legs) pet.g.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
                  }
                  leadLine.visible = true;
                  const posAttr = leadLine.geometry.getAttribute('position') as THREE.BufferAttribute;
                  posAttr.setXYZ(0, farmerActor.g.position.x, 1.0, farmerActor.g.position.z);
                  posAttr.setXYZ(1, pet.g.position.x, 0.72, pet.g.position.z);
                  posAttr.needsUpdate = true;

                  if (arrivedF && arrivedP) {
                    leadLine.visible = false;
                    ac.phase = 'drinking';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                  }
                } else if (ac.phase === 'drinking') {
                  pet.yaw = lerpAngle(pet.yaw, Math.PI, 0.16);
                  pet.g.rotation.y = pet.yaw;
                  pet.base.rotation.x = 0.28 + Math.sin(t * 9) * 0.08;
                  faceEachOther();
                  setActorBubble(farmerActor, 'Bebe à vontade! 💧', 'speech');
                  setActorBubble(pet, '💧😋', 'thought');
                  ac.tickAcc += dt;
                  if (ac.tickAcc >= 0.5) {
                    ac.tickAcc = 0;
                    ac.stepAccum += 18;
                    onCareStepRef.current?.(pet.id, 'thirst', 18);
                    if (pet.thirst >= 99 || ac.stepAccum >= 100 || waterLevelRef.current <= 1) {
                      const finished = cmd;
                      cleanupCareScene();
                      onCareCompleteRef.current?.(finished);
                    }
                  }
                }
              } else if (cmd.kind === 'interact') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, `Oi, ${pet.name}! 💬`, 'speech');
                  if (walkFarmerTo(pet.g.position.x + 1.1, pet.g.position.z + 0.35, 3.8)) {
                    ac.phase = 'interacting';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                  }
                } else if (ac.phase === 'interacting') {
                  faceEachOther();
                  farmerActor.po.skin.rightArm.rotation.x = -0.85 + Math.sin(t * 10) * 0.32;
                  pet.g.position.y = Math.abs(Math.sin(t * 10)) * 0.14;
                  const lines = [`Conversando com ${pet.name} 💬`, 'Fazendo carinho! ❤️', 'Brincando juntos! 🐾'];
                  setActorBubble(farmerActor, lines[Math.min(2, Math.floor(ac.elapsed / 1.1))], 'speech');
                  setActorBubble(pet, '❤️🐾', 'thought');
                  ac.tickAcc += dt;
                  if (ac.tickAcc >= 0.55) {
                    ac.tickAcc = 0;
                    ac.stepAccum += 20;
                    onCareStepRef.current?.(pet.id, 'interaction', 20);
                    if (pet.interaction >= 99 || ac.stepAccum >= 100) {
                      const finished = cmd;
                      cleanupCareScene();
                      onCareCompleteRef.current?.(finished);
                    }
                  }
                }
              } else if (cmd.kind === 'bath') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, 'Hora do banho! 🛁', 'speech');
                  if (walkFarmerTo(pet.g.position.x + 1.05, pet.g.position.z + 0.35, 3.8)) {
                    ac.phase = 'leading';
                    ac.elapsed = 0;
                  }
                } else if (ac.phase === 'leading') {
                  setActorBubble(farmerActor, 'Vamos pro banho! 🚿', 'speech');
                  setActorBubble(pet, '🛁', 'thought');
                  const arrivedF = walkFarmerTo(bathPos.x - 1.1, bathPos.z + 0.15, 3.4);
                  const pdx = bathPos.x + 0.25 - pet.g.position.x;
                  const pdz = bathPos.z - pet.g.position.z;
                  const pdist = Math.hypot(pdx, pdz);
                  let arrivedP = true;
                  if (pdist > 0.26) {
                    arrivedP = false;
                    pet.g.position.x += (pdx / pdist) * Math.min(pdist, 3.2 * dt);
                    pet.g.position.z += (pdz / pdist) * Math.min(pdist, 3.2 * dt);
                    pet.yaw = lerpAngle(pet.yaw, Math.atan2(pdx, pdz), 0.18);
                    pet.g.rotation.y = pet.yaw;
                    if (!pet.legs) pet.g.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
                  }
                  leadLine.visible = true;
                  const posAttr = leadLine.geometry.getAttribute('position') as THREE.BufferAttribute;
                  posAttr.setXYZ(0, farmerActor.g.position.x, 1.0, farmerActor.g.position.z);
                  posAttr.setXYZ(1, pet.g.position.x, 0.72, pet.g.position.z);
                  posAttr.needsUpdate = true;

                  if (arrivedF && arrivedP) {
                    leadLine.visible = false;
                    ac.phase = 'bathing';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                  }
                } else if (ac.phase === 'bathing') {
                  faceEachOther();
                  farmerActor.po.skin.rightArm.rotation.x = -0.85 + Math.sin(t * 12) * 0.3;
                  farmerActor.po.skin.leftArm.rotation.x = -0.65 + Math.cos(t * 11) * 0.25;
                  setActorBubble(farmerActor, 'Lavando com a mangueira! 💦🧼', 'speech');
                  setActorBubble(pet, '🛁💦', 'thought');
                  // Jato de água e espuma da mangueira molhando o pet
                  sprayDrops.forEach((d, di) => {
                    d.mesh.visible = true;
                    const ph = (t * 2.8 + di * 0.09) % 1;
                    const sx = farmerActor!.g.position.x + (pet.g.position.x - farmerActor!.g.position.x) * ph;
                    const sz = farmerActor!.g.position.z + (pet.g.position.z - farmerActor!.g.position.z) * ph;
                    const sy = 1.05 - ph * 0.55 + Math.sin(ph * Math.PI) * 0.45 + (Math.sin(di * 3.1) * 0.16 * ph);
                    d.mesh.position.set(sx + Math.cos(di * 2.1) * 0.16 * ph, sy, sz + Math.sin(di * 1.7) * 0.16 * ph);
                  });

                  ac.tickAcc += dt;
                  if (ac.tickAcc >= 0.55) {
                    ac.tickAcc = 0;
                    ac.stepAccum += 16;
                    onCareStepRef.current?.(pet.id, 'hygiene', 16);
                    if (pet.hygiene >= 99 || ac.stepAccum >= 100) {
                      const finished = cmd;
                      cleanupCareScene();
                      onCareCompleteRef.current?.(finished);
                    }
                  }
                }
              }
            }
          }
        } else {
          // Modo autônomo normal do fazendeiro (caminhada natural e animada)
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
              farmerActor.timer = 4.5;
              farmerActor.speechLine = ['Hora de limpar! 🧹', 'Deixando tudo limpinho!'][Math.floor(Math.random() * 2)];
            } else if (hayMessy && hasHay) {
              farmerActor.mode = 'fork';
              farmerActor.tx = 2.6 + (Math.random() - 0.5) * 0.6;
              farmerActor.tz = 3.5 + (Math.random() - 0.5) * 0.6;
              farmerActor.timer = 4.2;
              farmerActor.speechLine = ['Arrumando a palha! 🌾', 'Cama fofinha de novo!'][Math.floor(Math.random() * 2)];
            } else if (lonelyPet) {
              farmerActor.mode = 'pet_interact';
              farmerActor.tx = Math.max(-5.4, Math.min(5.4, lonelyPet.g.position.x + (Math.random() > 0.5 ? 1.1 : -1.1)));
              farmerActor.tz = Math.max(-5.4, Math.min(5.4, lonelyPet.g.position.z + 0.35));
              farmerActor.timer = 4.2;
              farmerActor.speechLine = ['Carinho pra você! 💚', 'Estou aqui, amiguinho!'][Math.floor(Math.random() * 2)];
            } else if (hungryPet && hasFood && foodLevelRef.current > 5) {
              farmerActor.mode = 'feed';
              farmerActor.tx = -3.4;
              farmerActor.tz = -3.5;
              farmerActor.timer = 3.8;
              farmerActor.speechLine = ['Repondo a ração! 🥣', 'Comida fresquinha!'][Math.floor(Math.random() * 2)];
            } else if (living.length > 0 && Math.random() < 0.55) {
              const targetPet = living[Math.floor(Math.random() * living.length)];
              farmerActor.mode = 'pet_interact';
              farmerActor.tx = Math.max(-5.4, Math.min(5.4, targetPet.g.position.x + (Math.random() > 0.5 ? 1.15 : -1.15)));
              farmerActor.tz = Math.max(-5.4, Math.min(5.4, targetPet.g.position.z + 0.35));
              farmerActor.timer = 3.8 + Math.random() * 1.5;
              farmerActor.speechLine = visitorNameRef.current
                ? [`Bem-vindo, ${visitorNameRef.current}! 🤠`, 'Olha como ele é esperto!', 'Fique à vontade no rancho! 💚'][Math.floor(Math.random() * 3)]
                : ['Que fofura! 💚', 'Tudo em ordem por aqui!', 'Você é demais! 🐾'][Math.floor(Math.random() * 3)];
            } else {
              const p = placeAt();
              farmerActor.mode = 'stroll'; farmerActor.tx = p.x; farmerActor.tz = p.z; farmerActor.timer = 3.2 + Math.random() * 2.0;
              farmerActor.speechLine = undefined;
            }
          }
          const fdx = farmerActor.tx - farmerActor.g.position.x;
          const fdz = farmerActor.tz - farmerActor.g.position.z;
          const fdist = Math.hypot(fdx, fdz);
          const fMoving = fdist > 0.25;
          if (fMoving) {
            farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 3.1, 0.16);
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
            farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(fvx, fvz), 0.16);
            farmerActor.g.rotation.y = farmerActor.yaw;
            farmerActor.phase += dt * 10;
            const a = Math.sin(farmerActor.phase) * 0.65;
            farmerActor.po.skin.leftLeg.rotation.x = a;
            farmerActor.po.skin.rightLeg.rotation.x = -a;
            farmerActor.po.skin.leftArm.rotation.x = -a * 0.78;
            farmerActor.po.skin.rightArm.rotation.x = a * 0.78;
            setActorBubble(farmerActor, farmerActor.mode === 'clean_poop' ? '🧹' : farmerActor.mode === 'fork' ? '🌾' : farmerActor.mode === 'feed' ? '🥣' : null, 'thought');
          } else {
            farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 0, 0.2);
            try { farmerActor.po.skin.resetJoints(); } catch { /* noop */ }
            if (farmerActor.mode === 'clean_poop') {
              farmerActor.po.skin.rightArm.rotation.x = -0.65 + Math.sin(t * 10) * 0.55;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Limpeza feita! 🧹', 'speech');
              if (farmerActor.targetPoop) {
                const idxP = poopList.indexOf(farmerActor.targetPoop);
                if (idxP !== -1 && farmerActor.timer < 3.0) {
                  scene.remove(farmerActor.targetPoop.mesh);
                  poopList.splice(idxP, 1);
                  farmerActor.targetPoop = null;
                  onPetCleanRef.current?.();
                }
              }
            } else if (farmerActor.mode === 'fork') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(4.2 - farmerActor.g.position.x, 4.1 - farmerActor.g.position.z), 0.14);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.7 + Math.sin(t * 9) * 0.5;
              farmerActor.po.skin.leftArm.rotation.x = -0.45 + Math.sin(t * 9) * 0.35;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Arrumando a palha! 🌾', 'speech');
              if (farmerActor.timer < 2.6) hayMessy = false;
            } else if (farmerActor.mode === 'feed') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.PI, 0.14);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.6 + Math.sin(t * 8) * 0.35;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Ração fresquinha! 🥣', 'speech');
            } else if (farmerActor.mode === 'pet_interact') {
              farmerActor.po.skin.rightArm.rotation.x = -0.8 + Math.sin(t * 9) * 0.25;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Que fofura! 💚', 'speech');
            } else {
              setActorBubble(farmerActor, Math.sin(t * 0.6) > 0.3 ? '🦋' : '👀', 'thought');
            }
          }
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      ro.disconnect();
      if (sessionOwnerId) {
        const petsSnap: Record<string, any> = {};
        for (const pg of petGroups) {
          petsSnap[pg.id] = {
            id: pg.id,
            x: pg.g.position.x,
            z: pg.g.position.z,
            yaw: pg.yaw,
            mode: pg.mode === 'care_hold' ? 'pause' : pg.mode,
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
            mode: farmerActor.mode === 'care_script' ? 'stroll' : farmerActor.mode,
            timer: farmerActor.timer,
            tx: farmerActor.tx,
            tz: farmerActor.tz,
          } : null,
          poops: poopList.map(pp => ({ x: pp.x, z: pp.z })),
          hayMessy,
        });
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      renderer.domElement.removeEventListener('mousedown', onDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(raf);
      try { renderer.dispose(); } catch { /* noop */ }
      try { mount.removeChild(renderer.domElement); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petIdsKey, hasFood, hasWater, hasHay, playerCfgKey]);

  return (
    <div
      ref={mountRef}
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        borderRadius: 12,
        overflow: 'hidden',
        border: '1px solid var(--border-glass)',
      }}
    />
  );
}
