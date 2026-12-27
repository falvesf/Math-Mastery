import { useEffect, useRef } from 'react';
// @ts-ignore - Three do skinview3d (mesma instância usada pelos avatares/monstros)
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { PlayerObject } from 'skinview3d';
import { applyTextureAnisotropy } from '../lib/studioEnv';
import { generateMinecraftSkinUrl } from '../lib/SkinGenerator';
import { applyPetCoatColor, attachHumanInjuries, attachPetAccessories, type PetAppearance } from '../lib/petCustomization';
import { getRanchSession, saveRanchSession } from '../lib/ranchSession';
import { computeCropProgress, type CropPlotSlot, type PlantVisualType } from '../lib/ranchCrops';
import { buildSeedPouchMesh } from '../lib/seedDesigner';
import type { SeasonId, WeatherCondition } from '../lib/ranchWeather';
import { getFarmerRoutineState, getRealUtcMs, type RanchDayNightState } from '../lib/serverTime';
import { getCaretakerWorkStatus, resolveWorkingCaretakerNpc, type RanchCaretakerNpc } from '../lib/ranchCaretakers';
import { playSound } from '../lib/audioBank';
import { getSafeUrl } from '../lib/utils';

export interface RanchPetView {
  id: string;
  name: string;
  speciesName?: string;
  modelUrl?: string;
  skinUrl?: string;
  slim?: boolean;
  faceOffset?: number;
  renderScale?: number;
  visualScale?: number; // tamanho genético * crescimento por idade
  paceMult?: number; // multiplicador de disposição/velocidade (idade + patas)
  isElder?: boolean;
  hasMissingLeg?: boolean;
  isDependentBaby?: boolean;
  isOrphan?: boolean;
  motherPetId?: string | null;
  isNursingMother?: boolean;
  sounds?: { grunt?: string; attack?: string; hurt?: string };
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
  | { id: string; kind: 'feed'; petId: string; foodTitle: string; foodImageUrl?: string; feedHours: number; isFavorite?: boolean; userItemId: string; fromStock?: boolean }
  | { id: string; kind: 'bottle_feed'; petId: string }
  | { id: string; kind: 'water'; petId: string }
  | { id: string; kind: 'interact'; petId: string }
  | { id: string; kind: 'bath'; petId: string }
  | { id: string; kind: 'refuse'; petId: string; reason: string; dropsRel?: boolean }
  | { id: string; kind: 'farm'; slotIndex: number; farmAction: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest'; seedTitle?: string; seedImageUrl?: string; plantVisualType?: PlantVisualType };

interface Ranch3DProps {
  pets: RanchPetView[];
  waterLevel: number; // 0..100
  foodLevel?: number; // 0..100
  hayFreshness?: number; // 0..100 conforto/estado da palha
  activeCaretaker?: RanchCaretakerNpc | null;
  hasFood?: boolean;
  hasWater?: boolean;
  hasHay?: boolean;
  penLevel?: number; // 0 = sem cercado (só casa/gramado), 1 = pequeno, 2 = médio, 3+ = grande
  hasBath?: boolean;
  hasHorta?: boolean;
  hortaSlotsCount?: number; // 0, 4, 8, 12
  hasStock?: boolean;
  hasCompost?: boolean;
  hasBreeding?: boolean;
  seasonId?: SeasonId;
  weatherCondition?: WeatherCondition;
  dayNight?: RanchDayNightState;
  playerAvatarConfig?: any;
  workOutfit?: boolean;
  visitorName?: string | null;
  sessionOwnerId?: string | null;
  cropSlots?: CropPlotSlot[];
  farmingLevel?: number;
  harvestStockCount?: number;
  compostCount?: number;
  fertilizerCount?: number;
  cameraFocus?: 'ranch' | 'crops' | 'overview';
  careCommand?: RanchCareCommand | null;
  onSelectPet?: (id: string) => void;
  onPetDrink?: (petId: string) => void;
  onPetEat?: (petId: string) => void;
  onPetSleep?: (petId: string) => void;
  onPetSleepTick?: (petId: string, deltaEnergy: number) => void;
  onPetSocialTick?: (petId: string, deltaInteraction: number) => void;
  onPetNurseTick?: (babyId: string, motherId: string) => void;
  onHayTidied?: () => void;
  onCaretakerAction?: (action: {
    kind: 'feed_pet' | 'water_pet' | 'interact_pet' | 'bath_pet' | 'bottle_orphan' | 'refill_food' | 'refill_water' | 'clean_poop' | 'tidy_hay' | 'water_crop';
    petId?: string;
    slotIndex?: number;
    bonusMult: number;
    bittenByAnimal?: string;
  }) => void;
  onPetPoop?: (petId: string) => void;
  onPetClean?: () => void;
  onCompostDeposit?: (kind: 'poop' | 'spoiled', qty: number) => void;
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

function drawBadgeCanvas(label: string, accentColor: string): { tex: THREE.CanvasTexture; w: number; h: number } {
  const c = document.createElement('canvas');
  const ctx0 = c.getContext('2d')!;
  ctx0.font = 'bold 21px "Segoe UI Emoji", "Segoe UI", sans-serif';
  const tw = Math.ceil(ctx0.measureText(label).width);
  const w = Math.max(150, tw + 40);
  const h = 46;
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 12);
  ctx.fill();
  ctx.stroke();
  ctx.font = 'bold 21px "Segoe UI Emoji", "Segoe UI", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
  return { tex, w, h };
}

/**
 * Rancho 3D completo: cercado + cochos com % visual + estação de banho com mangueira +
 * ações interativas em tempo real + horta externa no estilo RimWorld.
 */
export default function Ranch3D({
  pets,
  waterLevel,
  foodLevel = 100,
  hayFreshness = 100,
  activeCaretaker = null,
  hasFood = true,
  hasWater = true,
  hasHay = true,
  penLevel = 0,
  hasBath = false,
  hasHorta = false,
  hortaSlotsCount = 0,
  hasStock = false,
  hasCompost = false,
  hasBreeding = false,
  seasonId = 'summer',
  weatherCondition = 'clear',
  dayNight,
  playerAvatarConfig,
  workOutfit = true,
  visitorName = null,
  sessionOwnerId = null,
  cropSlots = [],
  farmingLevel = 1,
  harvestStockCount = 0,
  compostCount = 0,
  fertilizerCount = 0,
  cameraFocus = 'ranch',
  careCommand = null,
  onSelectPet,
  onPetDrink,
  onPetEat,
  onPetSleep,
  onPetSleepTick,
  onPetSocialTick,
  onPetNurseTick,
  onHayTidied,
  onCaretakerAction,
  onPetPoop,
  onPetClean,
  onCompostDeposit,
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
  const hayFreshnessRef = useRef(hayFreshness);
  hayFreshnessRef.current = hayFreshness;
  const activeCaretakerRef = useRef(activeCaretaker);
  activeCaretakerRef.current = activeCaretaker;
  const workOutfitRef = useRef(workOutfit);
  workOutfitRef.current = workOutfit;
  const visitorNameRef = useRef(visitorName);
  visitorNameRef.current = visitorName;
  const cropSlotsRef = useRef(cropSlots);
  cropSlotsRef.current = cropSlots;
  const farmingLevelRef = useRef(farmingLevel);
  farmingLevelRef.current = farmingLevel;
  const cropDirtyRef = useRef(true);
  useEffect(() => {
    cropDirtyRef.current = true;
  }, [cropSlots, farmingLevel]);
  const harvestStockCountRef = useRef(harvestStockCount);
  harvestStockCountRef.current = harvestStockCount;
  const compostCountRef = useRef(compostCount);
  compostCountRef.current = compostCount;
  const fertilizerCountRef = useRef(fertilizerCount);
  fertilizerCountRef.current = fertilizerCount;
  const seasonIdRef = useRef(seasonId);
  seasonIdRef.current = seasonId;
  const weatherCondRef = useRef(weatherCondition);
  weatherCondRef.current = weatherCondition;
  const dayNightRef = useRef(dayNight);
  dayNightRef.current = dayNight;
  const cameraFocusRef = useRef(cameraFocus);
  cameraFocusRef.current = cameraFocus;
  const workOutfitGroupRef = useRef<{ hat: THREE.Group; apron: THREE.Mesh; fork: THREE.Group } | null>(null);

  const onSelectPetRef = useRef(onSelectPet); onSelectPetRef.current = onSelectPet;
  const onPetDrinkRef = useRef(onPetDrink); onPetDrinkRef.current = onPetDrink;
  const onPetEatRef = useRef(onPetEat); onPetEatRef.current = onPetEat;
  const onPetSleepRef = useRef(onPetSleep); onPetSleepRef.current = onPetSleep;
  const onPetSleepTickRef = useRef(onPetSleepTick); onPetSleepTickRef.current = onPetSleepTick;
  const onPetSocialTickRef = useRef(onPetSocialTick); onPetSocialTickRef.current = onPetSocialTick;
  const onPetNurseTickRef = useRef(onPetNurseTick); onPetNurseTickRef.current = onPetNurseTick;
  const onHayTidiedRef = useRef(onHayTidied); onHayTidiedRef.current = onHayTidied;
  const onCaretakerActionRef = useRef(onCaretakerAction); onCaretakerActionRef.current = onCaretakerAction;
  const onPetPoopRef = useRef(onPetPoop); onPetPoopRef.current = onPetPoop;
  const onPetCleanRef = useRef(onPetClean); onPetCleanRef.current = onPetClean;
  const onCompostDepositRef = useRef(onCompostDeposit); onCompostDepositRef.current = onCompostDeposit;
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

    const isWetWeather = weatherCondition === 'drizzle' || weatherCondition === 'rain' || weatherCondition === 'storm';
    const skyColor =
      weatherCondition === 'storm' ? 0x334155
      : weatherCondition === 'rain' || weatherCondition === 'drizzle' ? 0x64748b
      : weatherCondition === 'drought' ? 0xf59e0b
      : seasonId === 'winter' ? 0xcbd5e1
      : seasonId === 'autumn' ? 0xfcd34d
      : 0x87ceeb;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.Fog(skyColor, 26, 70);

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

    // Iluminação adaptada à estação do ano, clima e fluxo real Dia / Noite
    const hemiSkyHex = seasonId === 'winter' ? 0xe2e8f0 : seasonId === 'autumn' ? 0xfde68a : 0xfef9c3;
    const hemiGroundHex = seasonId === 'winter' ? 0x64748b : seasonId === 'autumn' ? 0x854d0e : 0x3b6b28;
    const hemiLight = new THREE.HemisphereLight(hemiSkyHex, hemiGroundHex, isWetWeather ? 0.65 : 0.88);
    scene.add(hemiLight);
    const sunColor = seasonId === 'autumn' ? 0xfdba74 : seasonId === 'winter' ? 0xe0f2fe : weatherCondition === 'drought' ? 0xfef08a : 0xfff5d6;
    const sun = new THREE.DirectionalLight(sunColor, weatherCondition === 'storm' ? 0.75 : weatherCondition === 'rain' ? 0.9 : 1.35);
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

    const moonLight = new THREE.DirectionalLight(0x93c5fd, 0);
    moonLight.position.set(-10, 16, -8);
    scene.add(moonLight);

    const flashLight = new THREE.AmbientLight(0xe0f2fe, 0);
    scene.add(flashLight);

    // Lua e estrelas para o período noturno (19h30 às 05h00)
    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    moonMesh.position.set(-16, 20, -24);
    moonMesh.visible = false;
    scene.add(moonMesh);

    const starMat = new THREE.PointsMaterial({ color: 0xf8fafc, size: 0.24, transparent: true, opacity: 0 });
    const starPts: number[] = [];
    for (let i = 0; i < 110; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 26 + Math.random() * 18;
      starPts.push(Math.cos(ang) * dist, 12 + Math.random() * 20, Math.sin(ang) * dist);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPts, 3));
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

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

    const grassPalette =
      seasonId === 'winter' ? ['#8fa89b', '#9cb4a6', '#7e998c', '#adc2b5']
      : seasonId === 'autumn' ? ['#6e8f2a', '#7c9a30', '#8b8324', '#638028']
      : weatherCondition === 'drought' ? ['#7c8a2c', '#8b9130', '#6d7c24', '#9a9b39']
      : ['#4c9a2a', '#55a630', '#448d24', '#63b339'];
    const grassTex = makePixelTex((ctx, s) => {
      for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
        ctx.fillStyle = grassPalette[Math.floor(Math.random() * grassPalette.length)];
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

    // Chão verde amplo
    const outerGrass = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 })
    );
    outerGrass.rotation.x = -Math.PI / 2;
    outerGrass.position.y = -0.02;
    outerGrass.receiveShadow = true;
    scene.add(outerGrass);

    // Flores da Primavera no gramado ao redor
    if (seasonId === 'spring') {
      const flColors = [0xf472b6, 0xfacc15, 0xa855f7, 0xffffff];
      for (let i = 0; i < 26; i++) {
        const fx = (Math.sin(i * 12.7) * 14);
        const fz = (Math.cos(i * 9.3) * 14);
        if (Math.abs(fx) < 7 && Math.abs(fz) < 7) continue;
        const fl = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.14, 0.18),
          new THREE.MeshStandardMaterial({ color: flColors[i % flColors.length] })
        );
        fl.position.set(fx, 0.06, fz);
        scene.add(fl);
      }
    }

    // CERCADO PROGRESSIVO (Nv.0 = sem cercado, só a casa! Nv.1 = 3.9, Nv.2 = 5.3, Nv.3+ = 6.7)
    const hasPen = penLevel > 0;
    const half = !hasPen ? 5.2 : penLevel === 1 ? 3.9 : penLevel === 2 ? 5.3 : 6.7;
    const penScale = hasPen ? half / 6.7 : 0.78;
    const postMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x8b5a2b, roughness: 0.85 });
    const postCapMat = new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.9 });
    const railMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xa06b38, roughness: 0.85 });

    if (hasPen) {
      const penFloor = new THREE.Mesh(
        new THREE.BoxGeometry(half * 2, 0.06, half * 2),
        new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.95 })
      );
      penFloor.position.y = -0.01;
      penFloor.receiveShadow = true;
      scene.add(penFloor);

      const postCoords: [number, number][] = [];
      for (let i = -3; i <= 3; i++) {
        const v = (i / 3) * half;
        postCoords.push([v, -half], [v, half]);
        if (i !== -3 && i !== 3) {
          postCoords.push([half, v]);
          if (Math.abs(v) > 1.25) postCoords.push([-half, v]);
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
        if (len <= 0.1) return;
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
      const sideSegLen = Math.max(0.4, half - 1.35);
      addFenceRails(-half, -(1.35 + sideSegLen / 2), sideSegLen, false);
      addFenceRails(-half, 1.35 + sideSegLen / 2, sideSegLen, false);
      [-1.35, 1.35].forEach(gz => {
        const gp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.35, 0.28), postCapMat);
        gp.position.set(-half, 0.67, gz);
        gp.castShadow = true;
        scene.add(gp);
      });
    }

    // Celeiro / Casa ao fundo (sempre visível desde o início, com porta articulada + balão ZzzzZzz!)
    const barn = new THREE.Group();
    const barnZ = -Math.max(6.8, half + 2.4);
    const barnBody = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 2.8), new THREE.MeshStandardMaterial({ color: 0xb93829, roughness: 0.85 }));
    barnBody.position.y = 1.3; barnBody.castShadow = true; barnBody.receiveShadow = true;
    const barnRoof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.7, 4), new THREE.MeshStandardMaterial({ color: seasonId === 'winter' ? 0xdbeafe : 0x5a3419, roughness: 0.9 }));
    barnRoof.position.y = 3.45; barnRoof.rotation.y = Math.PI / 4; barnRoof.castShadow = true;
    const barnInteriorDark = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.82, 0.08), new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 1 }));
    barnInteriorDark.position.set(0, 0.94, 1.39);
    const barnDoorPivot = new THREE.Group();
    barnDoorPivot.position.set(-0.675, 0, 1.42);
    const barnDoor = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.85, 0.12), new THREE.MeshStandardMaterial({ color: 0x4b2b12 }));
    barnDoor.position.set(0.675, 0.95, 0);
    const cross1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: 0xf1f5f9 }));
    cross1.position.set(0.675, 1.0, 0.02); cross1.rotation.z = 0.55;
    const cross2 = cross1.clone(); cross2.rotation.z = -0.55;
    barnDoorPivot.add(barnDoor, cross1, cross2);
    const barnWindowMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfbbf24, emissiveIntensity: 0.1 });
    const barnWindowL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.08), barnWindowMat);
    barnWindowL.position.set(-1.35, 1.65, 1.41);
    const barnWindowR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.08), barnWindowMat);
    barnWindowR.position.set(1.35, 1.65, 1.41);
    const lanternLight = new THREE.PointLight(0xfbbf24, 0, 7.5, 1.8);
    lanternLight.position.set(0, 2.35, 1.75);
    const barnBubbleMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    const barnBubble = new THREE.Sprite(barnBubbleMat);
    barnBubble.position.set(0, 4.75, 0.4);
    barnBubble.renderOrder = 26;
    barnBubble.visible = false;
    let lastBarnBubbleKey = '';
    const setBarnBubble = (text: string | null) => {
      if (!text) { barnBubble.visible = false; lastBarnBubbleKey = ''; return; }
      if (lastBarnBubbleKey === text && barnBubble.visible) return;
      lastBarnBubbleKey = text;
      const { tex, w, h } = drawBubbleCanvas(text, 'thought');
      if (barnBubbleMat.map) barnBubbleMat.map.dispose();
      barnBubbleMat.map = tex;
      barnBubbleMat.needsUpdate = true;
      barnBubble.scale.set((w / h) * 0.62, 0.62, 1);
      barnBubble.visible = true;
    };
    barn.add(barnBody, barnRoof, barnInteriorDark, barnDoorPivot, barnWindowL, barnWindowR, lanternLight, barnBubble);
    barn.position.set(0, 0, barnZ);
    scene.add(barn);

    // Árvores ao redor (cores mudam conforme a estação do ano)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    const leafHex = seasonId === 'autumn' ? 0xd97706 : seasonId === 'winter' ? 0x94a3b8 : seasonId === 'spring' ? 0x4ade80 : 0x2f7d32;
    const leafMat = new THREE.MeshStandardMaterial({ color: leafHex, roughness: 0.85 });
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

    // Posições proporcionais dentro do cercado conforme penScale
    const foodPos = { x: -3.2 * penScale, z: -4.4 * penScale };
    const waterPos = { x: 3.1 * penScale, z: -4.4 * penScale };
    const hayPos = { x: 4.0 * penScale, z: 3.9 * penScale };
    const bathPos = { x: -4.0 * penScale, z: 3.7 * penScale };
    const breedPos = { x: 0, z: 4.3 * penScale };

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
      foodTrough.position.set(foodPos.x, 0, foodPos.z);
      foodTrough.rotation.y = 0.12;
      scene.add(foodTrough);

      const fPct = Math.round(foodLevelRef.current);
      lastFoodBadgePct = fPct;
      const fb = drawBadgeCanvas(`🍽️ ${fPct}%`, '#f59e0b');
      foodBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: fb.tex, transparent: true, depthTest: false }));
      foodBadge.scale.set((fb.w / fb.h) * 0.43, 0.43, 1);
      foodBadge.position.set(foodPos.x, 1.35, foodPos.z);
      foodBadge.renderOrder = 25;
      scene.add(foodBadge);
    }

    // PALHA (cama dos animais) — envelhece, seca e diminui volume conforme os dias de uso e arrumação
    let hayMatRef: THREE.MeshStandardMaterial | null = null;
    let hayBeddingRef: THREE.Mesh | null = null;
    const hayBalesRef: THREE.Group[] = [];
    let hayBadge: THREE.Sprite | null = null;
    let lastHayBadgePct = -1;
    const freshHayCol = new THREE.Color(0xf0cc4b);
    const midHayCol = new THREE.Color(0xc2a866);
    const dryHayCol = new THREE.Color(0x78633d);
    if (hasHay) {
      const hayGroup = new THREE.Group();
      hayMatRef = new THREE.MeshStandardMaterial({ map: hayTex, color: 0xf0cc4b, roughness: 0.95 });
      const twineMat = new THREE.MeshStandardMaterial({ color: 0x8c5321, roughness: 0.9 });
      hayBeddingRef = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.08, 14), hayMatRef);
      hayBeddingRef.position.y = 0.04; hayBeddingRef.receiveShadow = true;
      hayGroup.add(hayBeddingRef);
      const addBale = (bx: number, by: number, bz: number, ry = 0) => {
        const bg = new THREE.Group();
        const bale = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 0.62), hayMatRef!);
        bale.castShadow = true; bale.receiveShadow = true;
        const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.64), twineMat); t1.position.x = -0.28;
        const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.64), twineMat); t2.position.x = 0.28;
        bg.add(bale, t1, t2);
        bg.position.set(bx, by, bz); bg.rotation.y = ry;
        hayGroup.add(bg);
        hayBalesRef.push(bg);
      };
      addBale(-0.32, 0.3, 0.22, 0.15);
      addBale(0.6, 0.3, -0.18, -0.4);
      addBale(0.05, 0.82, 0.08, 0.55);
      hayGroup.position.set(hayPos.x, 0, hayPos.z);
      scene.add(hayGroup);

      const hp0 = Math.round(hayFreshnessRef.current ?? 100);
      lastHayBadgePct = hp0;
      const hb = drawBadgeCanvas(`🌾 ${hp0}%`, hp0 < 25 ? '#ef4444' : hp0 < 55 ? '#f59e0b' : '#eab308');
      hayBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: hb.tex, transparent: true, depthTest: false }));
      hayBadge.scale.set((hb.w / hb.h) * 0.4, 0.4, 1);
      hayBadge.position.set(hayPos.x, 1.55, hayPos.z);
      hayBadge.renderOrder = 25;
      scene.add(hayBadge);
    }

    // BEBEDOURO com nível visual de água + placa flutuante de %
    let waterMesh: THREE.Mesh | null = null;
    let waterBadge: THREE.Sprite | null = null;
    let lastWaterBadgePct = -1;
    if (hasWater) {
      const waterGroup = new THREE.Group();
      const basinMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x868e96, roughness: 0.8 });
      const baseW = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 1.1), basinMat);
      baseW.position.y = 0.07; baseW.castShadow = true; baseW.receiveShadow = true;
      const wF = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 0.12), basinMat); wF.position.set(0, 0.34, 0.49); wF.castShadow = true;
      const wB = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 0.12), basinMat); wB.position.set(0, 0.34, -0.49); wB.castShadow = true;
      const wL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.88), basinMat); wL.position.set(-0.99, 0.34, 0); wL.castShadow = true;
      const wR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.88), basinMat); wR.position.set(0.99, 0.34, 0); wR.castShadow = true;
      const pumpPost = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.05, 0.2), postCapMat); pumpPost.position.set(-1.22, 0.525, 0); pumpPost.castShadow = true;
      const spout = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.1), basinMat); spout.position.set(-1.0, 0.82, 0);
      waterGroup.add(baseW, wF, wB, wL, wR, pumpPost, spout);

      const wl = Math.max(0, Math.min(100, waterLevel)) / 100;
      const hgt = Math.max(0.04, 0.36 * wl);
      waterMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.86, hgt, 0.84),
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
      waterGroup.position.set(waterPos.x, 0, waterPos.z);
      waterGroup.rotation.y = -0.12;
      scene.add(waterGroup);

      const wPct = Math.round(waterLevelRef.current);
      lastWaterBadgePct = wPct;
      const wb = drawBadgeCanvas(`💧 ${wPct}%`, '#38bdf8');
      waterBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: wb.tex, transparent: true, depthTest: false }));
      waterBadge.scale.set((wb.w / wb.h) * 0.43, 0.43, 1);
      waterBadge.position.set(waterPos.x, 1.35, waterPos.z);
      waterBadge.renderOrder = 25;
      scene.add(waterBadge);
    }

    // ESTAÇÃO DE BANHO (só aparece quando adquirida!)
    if (hasBath) {
      const bathGroup = new THREE.Group();
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 0.07, 2.1),
        new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x94a3b8, roughness: 0.65 })
      );
      pad.position.y = 0.035; pad.receiveShadow = true;
      const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      drain.position.y = 0.04;
      const hosePost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 0.18), postCapMat);
      hosePost.position.set(-0.95, 0.72, -0.78); hosePost.castShadow = true;
      const hoseCoil = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 }));
      hoseCoil.position.set(-0.82, 0.85, -0.78); hoseCoil.rotation.y = Math.PI / 2;
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.34, 10), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }));
      bucket.position.set(-0.85, 0.18, 0.72); bucket.castShadow = true;
      const foamTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      foamTop.position.set(-0.85, 0.35, 0.72);
      bathGroup.add(pad, drain, hosePost, hoseCoil, bucket, foamTop);
      bathGroup.position.set(bathPos.x, 0, bathPos.z);
      scene.add(bathGroup);

      const bl = drawBadgeCanvas('🛁 Banho', '#22d3ee');
      const bathLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: bl.tex, transparent: true, depthTest: false }));
      bathLabel.scale.set((bl.w / bl.h) * 0.4, 0.4, 1);
      bathLabel.position.set(bathPos.x, 1.65, bathPos.z);
      bathLabel.renderOrder = 25;
      scene.add(bathLabel);
    }

    // MATERNIDADE / NINHO DE REPRODUÇÃO (só aparece quando adquirida!)
    if (hasBreeding) {
      const bg = new THREE.Group();
      const nest = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.18, 12), new THREE.MeshStandardMaterial({ map: hayTex, color: 0xfde047, roughness: 0.9 }));
      nest.position.y = 0.09;
      bg.add(nest);
      bg.position.set(breedPos.x, 0, breedPos.z);
      scene.add(bg);
      const nb = drawBadgeCanvas('💕 Maternidade', '#ec4899');
      const ns = new THREE.Sprite(new THREE.SpriteMaterial({ map: nb.tex, transparent: true, depthTest: false }));
      ns.scale.set((nb.w / nb.h) * 0.38, 0.38, 1);
      ns.position.set(breedPos.x, 1.2, breedPos.z);
      ns.renderOrder = 25;
      scene.add(ns);
    }

    // ESTOQUE DE COLHEITA (só aparece se adquirido!)
    const stockPos = { x: -half - 1.55, z: -5.6 };
    const stockCrates: THREE.Mesh[] = [];
    let stockBadge: THREE.Sprite | null = null;
    let lastStockBadge = -1;
    if (hasStock) {
      const sg = new THREE.Group();
      const rackBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.18, 1.4), new THREE.MeshStandardMaterial({ map: woodTex, color: 0x7c4a21, roughness: 0.9 }));
      rackBase.position.y = 0.09; rackBase.receiveShadow = true; rackBase.castShadow = true;
      const post1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.14), postCapMat); post1.position.set(-0.9, 0.68, -0.58);
      const post2 = post1.clone(); post2.position.set(0.9, 0.68, -0.58);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.1, 1.5), new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.85 }));
      roof.position.set(0, 1.36, -0.05); roof.rotation.x = 0.12; roof.castShadow = true;
      sg.add(rackBase, post1, post2, roof);
      const crateMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc28a49, roughness: 0.85 });
      const crateCoords: [number, number, number][] = [
        [-0.54, 0.36, 0.18], [0, 0.36, 0.18], [0.54, 0.36, 0.18],
        [-0.28, 0.72, -0.15], [0.28, 0.72, -0.15], [0, 1.04, -0.15],
      ];
      crateCoords.forEach(([cx, cy, cz]) => {
        const cm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.42), crateMat);
        cm.position.set(cx, cy, cz); cm.castShadow = true; cm.visible = false;
        sg.add(cm);
        stockCrates.push(cm);
      });
      sg.position.set(stockPos.x, 0, stockPos.z);
      scene.add(sg);

      const sb = drawBadgeCanvas(`📦 Estoque: ${harvestStockCountRef.current}`, '#f59e0b');
      lastStockBadge = harvestStockCountRef.current;
      stockBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: sb.tex, transparent: true, depthTest: false }));
      stockBadge.scale.set((sb.w / sb.h) * 0.42, 0.42, 1);
      stockBadge.position.set(stockPos.x, 1.88, stockPos.z);
      stockBadge.renderOrder = 25;
      scene.add(stockBadge);
    }

    // COMPOSTEIRA DE ADUBO (só aparece se adquirida!)
    const compostPos = { x: -half - 4.75, z: -5.6 };
    let compostMound: THREE.Mesh | null = null;
    let compostBadge: THREE.Sprite | null = null;
    let lastCompostSig = '';
    if (hasCompost) {
      const cg = new THREE.Group();
      const binMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x6b4423, roughness: 0.9 });
      const bFloor = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 1.3), binMat); bFloor.position.y = 0.05;
      const w1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 0.12), binMat); w1.position.set(0, 0.34, 0.59);
      const w2 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 0.12), binMat); w2.position.set(0, 0.34, -0.59);
      const w3 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 1.06), binMat); w3.position.set(-0.79, 0.34, 0);
      const w4 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 1.06), binMat); w4.position.set(0.79, 0.34, 0);
      compostMound = new THREE.Mesh(
        new THREE.BoxGeometry(1.42, 0.38, 1.02),
        new THREE.MeshStandardMaterial({ color: 0x3b2313, roughness: 0.95 })
      );
      compostMound.position.y = 0.28;
      cg.add(bFloor, w1, w2, w3, w4, compostMound);
      cg.position.set(compostPos.x, 0, compostPos.z);
      scene.add(cg);

      const csig = `${compostCountRef.current}|${fertilizerCountRef.current}`;
      lastCompostSig = csig;
      const cb = drawBadgeCanvas(`♻️ Composto: ${compostCountRef.current} | Adubo: ${fertilizerCountRef.current}`, '#84cc16');
      compostBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: cb.tex, transparent: true, depthTest: false }));
      compostBadge.scale.set((cb.w / cb.h) * 0.4, 0.4, 1);
      compostBadge.position.set(compostPos.x, 1.5, compostPos.z);
      compostBadge.renderOrder = 25;
      scene.add(compostBadge);
    }

    // HORTA EXTERNA (só aparece se adquirida! Lotes progressivos: 4, 8 ou 12)
    const activeHortaCount = hasHorta ? Math.max(4, Math.min(12, hortaSlotsCount || 4)) : 0;
    const hortaCenterX = -half - 3.1;
    const slotWorld = (idx: number) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      return {
        x: hortaCenterX - 1.9 + col * 1.9,
        z: -3.1 + row * 2.05,
      };
    };
    if (hasHorta) {
      const fs = drawBadgeCanvas('🌱 Horta / Colheita', '#22c55e');
      const farmSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: fs.tex, transparent: true, depthTest: false }));
      farmSign.scale.set((fs.w / fs.h) * 0.45, 0.45, 1);
      farmSign.position.set(hortaCenterX, 1.85, -4.4);
      farmSign.renderOrder = 25;
      scene.add(farmSign);

      const farmBorderMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
      [
        [hortaCenterX - 3.1, 0, 0.15, 8.8],
        [hortaCenterX, -4.4, 6.4, 0.15],
        [hortaCenterX, 4.4, 6.4, 0.15],
      ].forEach(([bx, bz, bw, bd]) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.22, bd), farmBorderMat);
        b.position.set(bx, 0.11, bz);
        scene.add(b);
      });
    }

    // Obstáculos com FÍSICA SÓLIDA escalados pelo tamanho do cercado (nunca travam o avatar no nível 1!)
    const obsScale = Math.min(1, Math.max(0.58, penScale * 1.08));
    const STATIC_OBSTACLES: { x: number; z: number; rx: number; rz: number; tag: string }[] = [
      ...(hasFood ? [{ x: foodPos.x, z: foodPos.z, rx: 1.04 * obsScale, rz: 0.54 * obsScale, tag: 'food' }] : []),
      ...(hasWater ? [{ x: waterPos.x, z: waterPos.z, rx: 1.08 * obsScale, rz: 0.58 * obsScale, tag: 'water' }] : []),
      // Apenas o cantinho dos fardos empilhados é sólido; a cama de palha é transitável para dormir e interagir!
      ...(hasHay ? [{ x: hayPos.x + 0.44 * obsScale, z: hayPos.z + 0.36 * obsScale, rx: 0.44 * obsScale, rz: 0.44 * obsScale, tag: 'hay' }] : []),
      ...(hasBath ? [
        { x: bathPos.x - 0.88 * obsScale, z: bathPos.z - 0.68 * obsScale, rx: 0.32 * obsScale, rz: 0.32 * obsScale, tag: 'bath_post' },
        { x: bathPos.x - 0.82 * obsScale, z: bathPos.z + 0.68 * obsScale, rx: 0.28 * obsScale, rz: 0.28 * obsScale, tag: 'bath_post' },
      ] : []),
      ...(hasStock ? [{ x: stockPos.x, z: stockPos.z, rx: 1.05 * obsScale, rz: 0.72 * obsScale, tag: 'stock' }] : []),
      ...(hasCompost ? [{ x: compostPos.x, z: compostPos.z, rx: 0.9 * obsScale, rz: 0.68 * obsScale, tag: 'compost' }] : []),
    ];

    const penLimit = half - 0.46;
    const petPenLimit = half - 0.72;
    const resolveStaticCollision = (x: number, z: number, radius: number, allowOutsidePen: boolean, ignoreTag?: string, customPenLimit?: number): { x: number; z: number } => {
      let nx = x;
      let nz = z;
      const activeLimit = customPenLimit ?? penLimit;
      for (const ob of STATIC_OBSTACLES) {
        if (ob.tag === ignoreTag) continue;
        const dx = nx - ob.x;
        const dz = nz - ob.z;
        const minX = ob.rx + radius;
        const minZ = ob.rz + radius;
        if (Math.abs(dx) < minX && Math.abs(dz) < minZ) {
          const penX = minX - Math.abs(dx);
          const penZ = minZ - Math.abs(dz);
          if (penX < penZ) nx += (dx >= 0 ? penX : -penX);
          else nz += (dz >= 0 ? penZ : -penZ);
        }
      }
      if (!hasPen) {
        // Sem cercado: mantém dentro da área visível perto da casa
        nx = Math.max(-7.5, Math.min(7.5, nx));
        nz = Math.max(-5.5, Math.min(6.5, nz));
        return { x: nx, z: nz };
      }
      if (!allowOutsidePen) {
        nx = Math.max(-activeLimit, Math.min(activeLimit, nx));
        nz = Math.max(-activeLimit, Math.min(activeLimit, nz));
      } else {
        nx = Math.max(hortaCenterX - 3.6, Math.min(activeLimit, nx));
        if (nx > -half) nz = Math.max(-activeLimit, Math.min(activeLimit, nz));
        else nz = Math.max(-6.9, Math.min(5.2, nz));
      }
      return { x: nx, z: nz };
    };

    const findClearSpotNear = (gx: number, gz: number, radius = 0.48, ignoreTag?: string, customLimit?: number): { x: number; z: number } => {
      const direct = resolveStaticCollision(gx, gz, radius, false, ignoreTag, customLimit);
      if (Math.hypot(direct.x - gx, direct.z - gz) < 0.15) return direct;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const cx = gx + Math.cos(ang) * 1.05;
        const cz = gz + Math.sin(ang) * 1.05;
        const cand = resolveStaticCollision(cx, cz, radius, false, ignoreTag, customLimit);
        if (Math.hypot(cand.x - cx, cand.z - cz) < 0.25) return cand;
      }
      return direct;
    };

    const sleepSpot = (idx: number) => ({
      x: Math.max(-penLimit + 0.2, Math.min(penLimit - 0.2, hayPos.x + (idx % 2 === 0 ? -0.45 : 0.1) * obsScale)),
      z: Math.max(-penLimit + 0.2, Math.min(penLimit - 0.2, hayPos.z + (Math.floor(idx / 2) === 0 ? -0.42 : 0.12) * obsScale)),
    });

    const FOOD_SLOTS: { x: number; z: number }[] = [
      { x: foodPos.x - 0.65 * obsScale, z: foodPos.z + 0.92 * obsScale },
      { x: foodPos.x - 0.2 * obsScale, z: foodPos.z + 0.92 * obsScale },
      { x: foodPos.x + 0.22 * obsScale, z: foodPos.z + 0.92 * obsScale },
      { x: foodPos.x + 0.65 * obsScale, z: foodPos.z + 0.92 * obsScale },
    ];
    const WATER_SLOTS: { x: number; z: number }[] = [
      { x: waterPos.x - 0.65 * obsScale, z: waterPos.z + 0.94 * obsScale },
      { x: waterPos.x - 0.2 * obsScale, z: waterPos.z + 0.94 * obsScale },
      { x: waterPos.x + 0.22 * obsScale, z: waterPos.z + 0.94 * obsScale },
      { x: waterPos.x + 0.65 * obsScale, z: waterPos.z + 0.94 * obsScale },
    ];

    // Partículas de clima (gotas de chuva / tempestade / folhas de outono / flocos de inverno)
    const weatherParticles: { mesh: THREE.Mesh; vx: number; vy: number; vz: number }[] = [];
    const weatherParticleCount = isWetWeather ? (weatherCondition === 'storm' ? 90 : weatherCondition === 'rain' ? 65 : 32) : (seasonId === 'autumn' || seasonId === 'winter' ? 28 : 0);
    for (let i = 0; i < weatherParticleCount; i++) {
      const mat = isWetWeather
        ? new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.7 })
        : seasonId === 'autumn'
          ? new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xf59e0b : 0xea580c })
          : new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 });
      const geo = isWetWeather
        ? new THREE.BoxGeometry(0.03, weatherCondition === 'storm' ? 0.55 : 0.38, 0.03)
        : new THREE.BoxGeometry(0.11, 0.04, 0.11);
      const pm = new THREE.Mesh(geo, mat);
      pm.position.set((Math.random() - 0.5) * 26, 2 + Math.random() * 11, (Math.random() - 0.5) * 22);
      scene.add(pm);
      weatherParticles.push({
        mesh: pm,
        vx: weatherCondition === 'storm' ? -2.2 : isWetWeather ? -0.4 : 0.45,
        vy: weatherCondition === 'storm' ? -18 : isWetWeather ? -12 : -1.4,
        vz: isWetWeather ? 0.2 : 0.35,
      });
    }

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

    const drawCropBarTex = (pct: number, health: number, canHarvest: boolean, spoiling: boolean, fertilized?: boolean): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 148; c.height = 38;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath(); ctx.roundRect(2, 2, 144, 34, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(10, 22, 128, 8);
      const fillRatio = Math.max(0, Math.min(1, (spoiling ? health : pct) / 100));
      ctx.fillStyle = spoiling ? '#ef4444' : canHarvest ? '#facc15' : '#4ade80';
      ctx.fillRect(10, 22, Math.round(128 * fillRatio), 8);
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = spoiling ? '#fca5a5' : canHarvest ? '#fde047' : '#e2e8f0';
      ctx.textAlign = 'center';
      const prefix = fertilized ? '♻️ ' : '';
      ctx.fillText(
        spoiling
          ? `${prefix}Estragando ${Math.round(health)}%`
          : canHarvest
            ? `${prefix}Colher! ${Math.round(pct)}%`
            : `${prefix}${Math.round(pct)}%`,
        74,
        15
      );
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
    for (let i = 0; i < activeHortaCount; i++) {
      const wp = slotWorld(i);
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
        const mExact = prog ? Math.round(prog.maturityPct) : 0;
        const hExact = prog ? Math.round(prog.healthPct) : 0;
        const sig = `${slot.state}|${slot.watered ? 1 : 0}|${slot.fertilized ? 1 : 0}|${slot.itemId || ''}|${slot.plantVisualType || 'plant'}|${mExact}|${hExact}|${prog?.isSpoiling ? 1 : 0}|${prog?.canHarvest ? 1 : 0}`;
        if (sig === tile.lastSig) continue;
        tile.lastSig = sig;

        // Solo visual: bruto (grama), arado (marrom claro), regado/adubado (terra rica escura)
        const sMat = tile.soilMesh.material as THREE.MeshStandardMaterial;
        if (slot.state === 'raw') {
          sMat.color.setHex(0x55a630);
          tile.soilMesh.scale.y = 0.6;
        } else {
          tile.soilMesh.scale.y = 1;
          sMat.color.setHex(slot.fertilized ? (slot.watered ? 0x26150a : 0x3b2212) : (slot.watered ? 0x452a16 : 0x6f4726));
        }

        // Reconstrói visual da planta
        while (tile.plantGroup.children.length > 0) {
          tile.plantGroup.remove(tile.plantGroup.children[0]);
        }

        if (slot.state === 'tilled') {
          for (let r = -1; r <= 1; r++) {
            const ridge = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 0.16), new THREE.MeshStandardMaterial({ color: slot.fertilized ? 0x1e1107 : slot.watered ? 0x2c1a0c : 0x56361c }));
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
            const sc = 0.3 + matFrac * 0.85;
            [[-0.22, -0.18], [0.2, 0.18], [-0.15, 0.22], [0.22, -0.16]].forEach(([px, pz]) => {
              const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.12 * sc, 0.55 * sc, 0.12 * sc), fMat);
              stalk.position.set(px * 0.8, 0.28 * sc, pz * 0.8);
              tile.plantGroup.add(stalk);
            });
          }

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
          (tile.barSprite.material as THREE.SpriteMaterial).map = drawCropBarTex(prog.maturityPct, prog.healthPct, prog.canHarvest, prog.isSpoiling, slot.fertilized);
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
    type PetMode = 'graze' | 'eat' | 'drink' | 'sleep' | 'play' | 'fight' | 'mentor' | 'run' | 'pause' | 'rooster_crow' | 'care_hold' | 'nurse';
    interface PetActor {
      id: string;
      name: string;
      isRooster?: boolean;
      g: THREE.Group;
      base: THREE.Group;
      ring?: THREE.Mesh;
      modelUrl?: string;
      skinUrl?: string;
      appearanceKey?: string;
      paceMult?: number;
      isElder?: boolean;
      hasMissingLeg?: boolean;
      isDependentBaby?: boolean;
      isOrphan?: boolean;
      motherPetId?: string | null;
      isNursingMother?: boolean;
      nurseTickAcc?: number;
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
      sounds?: { grunt?: string; attack?: string; hurt?: string };
      nextSoundAt?: number;
      hunger: number;
      thirst: number;
      interaction: number;
      training: number;
      energy: number;
      hygiene: number;
      bladder: number;
      legPhase: number;
      stuckTime?: number;
      stuckSide?: number;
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
    let lastAnyPetSoundAt = 0;
    const playPetSound = (pg: PetActor, kind: 'grunt' | 'attack' | 'hurt', vol = 0.5, cooldownMs = 5500, force = false) => {
      if (pg.dead) return;
      const now = performance.now();
      if (!force) {
        if (now < (pg.nextSoundAt || 0)) return;
        if (now - lastAnyPetSoundAt < 1800) return;
      }
      const url = kind === 'attack'
        ? (pg.sounds?.attack || pg.sounds?.grunt)
        : kind === 'hurt'
          ? (pg.sounds?.hurt || pg.sounds?.grunt)
          : (pg.sounds?.grunt || pg.sounds?.attack || pg.sounds?.hurt);
      if (!url) return;
      pg.nextSoundAt = now + cooldownMs;
      lastAnyPetSoundAt = now;
      const scaleVol = dayNightRef.current?.isSleepingHours ? vol * 0.55 : vol;
      playSound(url, scaleVol);
    };
    const loader = new GLTFLoader();
    const placeAt = () => resolveStaticCollision(
      (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.55),
      (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.55),
      0.48,
      false,
      undefined,
      petPenLimit
    );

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
          const faceRot = p.faceOffset || 0;
          m.rotation.y = faceRot;
          m.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(m);
          const sz = new THREE.Vector3(); box.getSize(sz);
          const ctr = new THREE.Vector3(); box.getCenter(ctr);
          const maxDim = Math.max(0.001, sz.x, sz.y, sz.z);
          const sc = (1.25 / maxDim) * Math.max(0.20, Math.min(3.2, (Number(p.renderScale) || 1) * (Number(p.visualScale) || 1)));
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
        const sc = (1.3 / Math.max(0.001, sz.y)) * Math.max(0.32, Math.min(1.6, Number(p.visualScale) || 1));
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
      for (let pIdx = 0; pIdx < totalPets; pIdx++) {
        const p = petsRef.current[pIdx];
        if (disposed) return;
        const g = new THREE.Group(); const base = new THREE.Group();
        const savedP = savedSession?.pets?.[p.id];
        const hVal = p.hunger ?? 100;
        const tVal = p.thirst ?? 100;
        const dSlot = WATER_SLOTS[pIdx % WATER_SLOTS.length];
        const fSlot = FOOD_SLOTS[pIdx % FOOD_SLOTS.length];
        let initMode: PetMode = 'graze';
        let pos = resolveStaticCollision(placeAt().x, placeAt().z, 0.55, false);
        let initTarget = placeAt();
        let initTimer = 2.0 + Math.random() * 2.5;
        let initYaw = Math.random() * Math.PI * 2;

        if (savedP) {
          initMode = (savedP.mode as PetMode) || 'graze';
          if (initMode === 'care_hold') initMode = 'graze';
          pos = resolveStaticCollision(savedP.x, savedP.z, 0.55, false);
          initTarget = { x: savedP.tx, z: savedP.tz };
          initTimer = Math.max(0.4, savedP.modeTimer);
          initYaw = savedP.yaw;
          if (tVal < 20 && hasWater && waterLevelRef.current > 4 && initMode !== 'drink') {
            initMode = 'drink';
            initTarget = { ...dSlot };
            initTimer = 4.5;
          } else if (hVal < 20 && hasFood && foodLevelRef.current > 4 && initMode !== 'eat') {
            initMode = 'eat';
            initTarget = { ...fSlot };
            initTimer = 4.5;
          }
        } else {
          const roll = Math.random();
          if (tVal < 75 && hasWater && waterLevelRef.current > 5 && roll < 0.7) {
            initMode = 'drink';
            initTarget = { ...dSlot };
            pos = Math.random() < 0.5 ? { ...initTarget } : resolveStaticCollision(placeAt().x, placeAt().z, 0.55, false);
          } else if (hVal < 75 && hasFood && foodLevelRef.current > 5 && roll < 0.7) {
            initMode = 'eat';
            initTarget = { ...fSlot };
            pos = Math.random() < 0.5 ? { ...initTarget } : resolveStaticCollision(placeAt().x, placeAt().z, 0.55, false);
          } else if (hasHay && roll < 0.28) {
            initMode = 'sleep';
            initTarget = sleepSpot(pIdx);
            pos = { ...initTarget };
          } else if (dayNightRef.current?.isSleepingHours) {
            initMode = 'sleep';
            initTarget = hasHay ? sleepSpot(pIdx) : { ...pos };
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

        const isRooster = /galo|rooster/i.test(`${p.speciesName || ''} ${p.name || ''}`);
        const actor: PetActor = {
          id: p.id, name: p.name || 'Pet', isRooster, g, base, ring, modelUrl: p.modelUrl, skinUrl: p.skinUrl,
          appearanceKey: `${JSON.stringify(p.appearance || null)}|${(p.visualScale ?? 1).toFixed(3)}`,
          paceMult: p.paceMult ?? 1,
          isElder: !!p.isElder,
          hasMissingLeg: !!p.hasMissingLeg,
          isDependentBaby: !!p.isDependentBaby,
          isOrphan: !!p.isOrphan,
          motherPetId: p.motherPetId || null,
          isNursingMother: !!p.isNursingMother,
          mode: initMode, modeTimer: initTimer,
          tx: initTarget.x, tz: initTarget.z, speed: (initMode === 'graze' ? 2.1 : 2.6) * (p.paceMult ?? 1), curSpeed: 0, yaw: initYaw,
          angry: !!p.angry, sad: !!p.sad, dead: p.state === 'dead',
          sounds: p.sounds,
          nextSoundAt: performance.now() + 2000 + Math.random() * 5000,
          hunger: hVal, thirst: tVal, interaction: p.interaction ?? 100, training: p.training ?? 0,
          energy: p.energy ?? 92, hygiene: p.hygiene ?? 95, bladder: p.bladder ?? 88,
          legPhase: 0, stuckTime: 0, stuckSide: pIdx % 2 === 0 ? 1 : -1, bubble,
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
    type FarmerMode =
      | 'stroll'
      | 'pet_interact'
      | 'feed'
      | 'fork'
      | 'clean_poop'
      | 'carry_poop_compost'
      | 'care_script'
      | 'morning_coffee'
      | 'morning_reading'
      | 'morning_exercise'
      | 'lunch_eat'
      | 'lunch_relax'
      | 'going_home'
      | 'inside_house'
      | 'exiting_home';
    type HousePhase = 'outside' | 'walking_to_door' | 'entering_door' | 'inside' | 'exiting_door';
    let hayMessy = savedSession?.hayMessy ?? false;
    let roosterCrowsHeard = 0;
    let lastRoosterTickAcc = 0;
    let barnDoorOpenFrac = 0;
    const poopList: { x: number; z: number; mesh: THREE.Group }[] = [];
    const spawnPoop = (x: number, z: number) => {
      const cleanPos = findClearSpotNear(x, z, 0.65, undefined, Math.max(1.2, petPenLimit - 0.2));
      const pg = new THREE.Group();
      const m = new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.9 });
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.28), m); b1.position.y = 0.07;
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), m); b2.position.y = 0.18;
      pg.add(b1, b2);
      pg.position.set(cleanPos.x, 0, cleanPos.z);
      scene.add(pg);
      poopList.push({ x: cleanPos.x, z: cleanPos.z, mesh: pg });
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
      stuckTime: number;
      stuckSide: number;
      lastGoalDist?: number;
      actionElapsed: number;
      careStuckTime: number;
      careLastDist?: number;
      houseState: HousePhase;
      doorTimer: number;
      morningProp?: string;
      targetPetId?: string;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      speechLine?: string;
      targetPoop?: { x: number; z: number; mesh: THREE.Group } | null;
    } | null = null;

    let caretakerActor: {
      id: string;
      injuriesKey: string;
      g: THREE.Group;
      po: any;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      tx: number;
      tz: number;
      yaw: number;
      phase: number;
      taskTimer: number;
      taskKind: string;
      targetPetId?: string;
      targetSlotIndex?: number;
      speechLine?: string;
      wasOnDuty: boolean;
      lastBiteCheckAt?: number;
    } | null = null;
    let caretakerLoading = false;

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
      phase: 'approaching' | 'offering' | 'biting' | 'leading' | 'drinking' | 'interacting' | 'bathing' | 'refusing' | 'farming' | 'fetching_compost' | 'carrying_to_stock';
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

        const initHasRooster = petsRef.current.some(x => /galo|rooster/i.test(`${x.speciesName || ''} ${x.name || ''}`));
        const initRoutine = getFarmerRoutineState(initHasRooster, sessionOwnerId, 0, getRealUtcMs());
        const sf = savedSession?.farmer;
        const sfUsable = sf && !['inside_house', 'going_home', 'exiting_home'].includes(String(sf.mode || ''));
        // Se já passou das 20h00 (ex.: já apagou a luz) ou ainda está dormindo antes do despertar, começa dentro da casinha;
        // Se acabou de dar 20h00–20h02 e havia sessão fora, mostra ele entrando na casinha!
        const startAlreadySleeping = initRoutine.shouldBeInHouse && initRoutine.minuteOfDay > 20 * 60 + 2 || (initRoutine.shouldBeInHouse && initRoutine.minuteOfDay < 12 * 60);
        const startPos = startAlreadySleeping
          ? { x: 0, z: barnZ + 0.4 }
          : (initRoutine.isMorningChill || initRoutine.isLunchBreak)
            ? { x: 0, z: barnZ + 2.15 }
            : (sfUsable ? { x: sf.x, z: sf.z } : placeAt());
        const fg = new THREE.Group();
        fg.position.set(startPos.x, 0, startPos.z);
        fg.visible = !startAlreadySleeping;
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
          mode: startAlreadySleeping
            ? 'inside_house'
            : initRoutine.shouldBeInHouse
              ? 'going_home'
              : initRoutine.isMorningChill
                ? 'morning_coffee'
                : initRoutine.isLunchBreak
                  ? 'lunch_eat'
                  : (sfUsable && sf.mode !== 'care_script' ? sf.mode as FarmerMode : 'stroll'),
          timer: startAlreadySleeping ? 2 : (sfUsable ? Math.max(0.4, sf.timer) : (1.5 + Math.random() * 2)),
          tx: startAlreadySleeping ? 0 : (initRoutine.isMorningChill || initRoutine.isLunchBreak) ? 0.5 : (sfUsable ? sf.tx : placeAt().x),
          tz: startAlreadySleeping ? barnZ + 0.4 : (initRoutine.isMorningChill || initRoutine.isLunchBreak) ? barnZ + 2.3 : (sfUsable ? sf.tz : placeAt().z),
          yaw: sfUsable ? sf.yaw : (Math.random() * Math.PI * 2),
          curSpeed: 0, phase: 0, stuckTime: 0, stuckSide: 1, actionElapsed: 0, careStuckTime: 0,
          houseState: startAlreadySleeping ? 'inside' : initRoutine.shouldBeInHouse ? 'walking_to_door' : 'outside',
          doorTimer: 0,
          bubble: fBubble,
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
          playPetSound(pg, 'grunt', 0.55, 1800, true);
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
        pg.paceMult = pLive.paceMult ?? pg.paceMult ?? 1;
        pg.isElder = !!pLive.isElder;
        pg.hasMissingLeg = !!pLive.hasMissingLeg;
        pg.isDependentBaby = !!pLive.isDependentBaby;
        pg.isOrphan = !!pLive.isOrphan;
        pg.motherPetId = pLive.motherPetId || null;
        pg.isNursingMother = !!pLive.isNursingMother;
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

      const dn = dayNightRef.current;
      const nightRestMode = Boolean(dn?.isSleepingHours);

      if (dn?.roosterCrowing && pg.isRooster) {
        pg.mode = 'rooster_crow';
        pg.tx = pg.g.position.x;
        pg.tz = pg.g.position.z;
        pg.speed = 0;
        pg.modeTimer = 6.0;
        playPetSound(pg, 'attack', 0.65, 5000);
        return;
      }

      if (pg.bladder < (nightRestMode ? 18 : 20) && poopList.length < 2 && Math.abs(pg.g.position.x) < penLimit && Math.abs(pg.g.position.z) < penLimit) {
        pg.bladder = 100;
        spawnPoop(pg.g.position.x, pg.g.position.z);
        onPetPoopRef.current?.(pg.id);
        playPetSound(pg, 'grunt', 0.42, 4500);
      }

      // Filhote dependente NÃO come no cocho e NÃO bebe no bebedouro: é amamentado/cuidado pela mãe (ou aguarda cuidados do jogador se órfão)!
      if (pg.isDependentBaby) {
        const momIdx = pg.motherPetId ? petGroups.findIndex(x => x.id === pg.motherPetId && !x.dead) : -1;
        const mom = momIdx >= 0 ? petGroups[momIdx] : null;
        if (mom && (pg.hunger < 84 || pg.thirst < 84 || Math.random() < 0.55)) {
          pg.mode = 'nurse';
          pg.playTargetIdx = momIdx;
          pg.tx = mom.g.position.x + 0.55;
          pg.tz = mom.g.position.z + 0.55;
          pg.speed = 2.7;
          pg.modeTimer = 5.5 + Math.random() * 2.5;
          if (Math.random() < 0.6) playPetSound(pg, 'grunt', 0.36, 7500);
          return;
        }
        if (pg.isOrphan && (pg.hunger < 80 || pg.thirst < 80)) {
          const sp = hasHay ? sleepSpot(selfIdx) : resolveStaticCollision(pg.g.position.x, pg.g.position.z, 0.35, false);
          pg.mode = 'pause';
          pg.tx = sp.x;
          pg.tz = sp.z;
          pg.speed = 1.6;
          pg.modeTimer = 4.2;
          playPetSound(pg, 'hurt', 0.38, 7000);
          return;
        }
      }

      if (nightRestMode) {
        // Período noturno (19h30 às 05h00, ou até o galo cantar às 04h30): atende necessidades básicas essenciais se baixas, senão descansa/dorme!
        if (!pg.isDependentBaby && pg.thirst < 50 && hasWater && curWL > 4) {
          const slot = WATER_SLOTS[selfIdx % WATER_SLOTS.length];
          pg.mode = 'drink'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = 2.4; pg.modeTimer = 4.5;
          playPetSound(pg, pg.thirst < 20 ? 'hurt' : 'grunt', 0.42, 7000);
          return;
        }
        if (!pg.isDependentBaby && pg.hunger < 50 && hasFood && curFL > 4) {
          const slot = FOOD_SLOTS[selfIdx % FOOD_SLOTS.length];
          pg.mode = 'eat'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = 2.4; pg.modeTimer = 4.5;
          playPetSound(pg, pg.hunger < 20 ? 'hurt' : 'grunt', 0.42, 7000);
          return;
        }
        const sp = hasHay ? sleepSpot(selfIdx) : resolveStaticCollision(pg.g.position.x, pg.g.position.z, 0.48, false);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 1.9; pg.modeTimer = 8.0 + Math.random() * 4.0;
        return;
      }

      if (pg.energy < (pg.isElder ? 48 : 35) && hasHay) {
        const sp = sleepSpot(selfIdx);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 2.4 * (pg.paceMult || 1); pg.modeTimer = (pg.isElder ? 8.5 : 6.0) + Math.random() * 2.5;
        hayMessy = true; return;
      }

      const thirstChance = pg.isDependentBaby ? 0 : (pg.thirst < 20 ? 1.0 : pg.thirst < 50 ? 0.68 : pg.thirst < 80 ? 0.35 : 0);
      const hungerChance = pg.isDependentBaby ? 0 : (pg.hunger < 20 ? 1.0 : pg.hunger < 50 ? 0.68 : pg.hunger < 80 ? 0.35 : 0);

      if (thirstChance > 0 && hasWater && curWL > 4 && (pg.thirst <= pg.hunger || hungerChance === 0) && Math.random() < thirstChance) {
        const slot = WATER_SLOTS[selfIdx % WATER_SLOTS.length];
        pg.mode = 'drink'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = pg.thirst < 20 ? 3.8 : 2.8; pg.modeTimer = 5 + Math.random() * 2;
        playPetSound(pg, pg.thirst < 20 ? 'hurt' : 'grunt', 0.48, 6000);
        return;
      }
      if (hungerChance > 0 && hasFood && curFL > 4 && Math.random() < hungerChance) {
        const slot = FOOD_SLOTS[selfIdx % FOOD_SLOTS.length];
        pg.mode = 'eat'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = pg.hunger < 20 ? 3.8 : 2.8; pg.modeTimer = 5 + Math.random() * 2;
        playPetSound(pg, pg.hunger < 20 ? 'hurt' : 'grunt', 0.48, 6000);
        return;
      }

      const trainee = livingOthers.find(x => pg.training >= 30 && x.o.training < 90);
      if (trainee && Math.random() < 0.22) {
        pg.mode = 'mentor'; pg.playTargetIdx = trainee.idx;
        pg.tx = trainee.o.g.position.x; pg.tz = trainee.o.g.position.z;
        pg.speed = 2.8; pg.modeTimer = 5.5;
        playPetSound(pg, 'grunt', 0.45, 7000);
        return;
      }

      const r = Math.random();
      if (r < 0.18 && hasHay) {
        const sp = sleepSpot(selfIdx);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 2.3; pg.modeTimer = 5.5 + Math.random() * 3.0;
        hayMessy = true;
      } else if (r < 0.28 && livingOthers.length > 0 && (pg.angry || livingOthers.some(x => x.o.angry) || Math.random() < 0.3)) {
        const rival = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'fight'; pg.playTargetIdx = rival.idx; pg.tx = rival.o.g.position.x; pg.tz = rival.o.g.position.z; pg.speed = 3.6; pg.modeTimer = 4.0;
        playPetSound(pg, 'attack', 0.58, 4000);
      } else if (r < 0.48 && livingOthers.length > 0) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'play'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x; pg.tz = mate.o.g.position.z; pg.speed = 3.5; pg.modeTimer = 4.8 + Math.random() * 2.2;
        if (Math.random() < 0.55) playPetSound(pg, 'grunt', 0.48, 8000);
      } else if (r < 0.68 && !pg.sad) {
        const p = placeAt(); pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 4.1; pg.modeTimer = 3.2 + Math.random() * 1.8;
        if (Math.random() < 0.45) playPetSound(pg, 'grunt', 0.45, 9000);
      } else if (r < 0.78) {
        pg.mode = 'pause'; pg.tx = pg.g.position.x; pg.tz = pg.g.position.z; pg.speed = 0; pg.modeTimer = 1.8 + Math.random() * 1.5;
        if (Math.random() < 0.4) playPetSound(pg, pg.sad ? 'hurt' : 'grunt', 0.42, 9500);
      } else {
        const p = placeAt(); pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = pg.sad ? 1.4 : 2.2; pg.modeTimer = 4.0 + Math.random() * 2.5;
        if (Math.random() < 0.45) playPetSound(pg, 'grunt', 0.44, 9000);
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

    const daySkyCol = new THREE.Color(skyColor);
    const dawnDuskCol = new THREE.Color(0xf97316).lerp(new THREE.Color(0x4338ca), 0.35);
    const nightSkyCol = new THREE.Color(0x050918);
    const curSkyCol = new THREE.Color(skyColor);
    const dayHemiSkyCol = new THREE.Color(hemiSkyHex);
    const nightHemiSkyCol = new THREE.Color(0x1e293b);
    const dayHemiGndCol = new THREE.Color(hemiGroundHex);
    const nightHemiGndCol = new THREE.Color(0x040711);
    let lastSleepHours = dayNightRef.current?.isSleepingHours ?? false;
    let lastRoosterCrow = dayNightRef.current?.roosterCrowing ?? false;

    const loop = () => {
      const dt = 0.016;
      t += dt;

      const realNowMs = getRealUtcMs();
      const hasRoosterLive = petGroups.some(pg => !pg.dead && pg.isRooster);
      const farmerRoutine = getFarmerRoutineState(hasRoosterLive, sessionOwnerId, roosterCrowsHeard, realNowMs);

      // Fluxo real Dia e Noite sincronizado (Brasília) + controle das luzes da casinha!
      const dn = dayNightRef.current;
      const dl = dn ? dn.daylightFactor : 1;
      const phase = dn?.phase || 'day';
      if (phase === 'night') curSkyCol.copy(nightSkyCol);
      else if (phase === 'dawn' || phase === 'dusk') curSkyCol.copy(nightSkyCol).lerp(dawnDuskCol, Math.min(1, dl * 1.3)).lerp(daySkyCol, Math.max(0, (dl - 0.35) / 0.65));
      else curSkyCol.copy(daySkyCol);

      scene.background = curSkyCol;
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(curSkyCol);
        scene.fog.near = 12 + dl * 14;
        scene.fog.far = 32 + dl * 38;
      }

      const baseSunI = weatherCondRef.current === 'storm' ? 0.72 : weatherCondRef.current === 'rain' ? 0.88 : 1.35;
      const baseHemiI = isWetWeather ? 0.65 : 0.88;
      sun.intensity = dl <= 0.05 ? 0 : baseSunI * dl;
      hemiLight.color.copy(nightHemiSkyCol).lerp(dayHemiSkyCol, dl);
      hemiLight.groundColor.copy(nightHemiGndCol).lerp(dayHemiGndCol, dl);
      hemiLight.intensity = 0.14 + baseHemiI * dl;
      moonLight.intensity = (1 - dl) * 0.24;
      moonMesh.visible = dl < 0.55;
      starMat.opacity = Math.max(0, (0.65 - dl) / 0.65) * 0.9;
      starField.rotation.y += dt * 0.008;

      const houseLit = dl < 0.55 && (!farmerActor || farmerActor.houseState !== 'inside' || farmerRoutine.lightsOn);
      barnWindowMat.emissiveIntensity = houseLit ? 1.45 : (dl < 0.55 ? 0.02 : 0.08);
      barnWindowMat.color.setHex(houseLit || dl >= 0.55 ? 0xfef08a : 0x1e293b);
      lanternLight.intensity = houseLit ? (1 - dl) * 0.95 : 0;

      // Balão ZzzzZzz flutuando na casinha quando o fazendeiro dormiu e apagou a luz
      if (farmerActor?.houseState === 'inside' && farmerRoutine.showZzzBubble) {
        setBarnBubble('💤 ZzzzZzz');
      } else {
        setBarnBubble(null);
      }

      // Animação suave da porta do celeiro abrindo/fechando
      const wantDoorOpen = farmerActor && (farmerActor.houseState === 'entering_door' || farmerActor.houseState === 'exiting_door') ? 1 : 0;
      barnDoorOpenFrac = THREE.MathUtils.lerp(barnDoorOpenFrac, wantDoorOpen, 0.12);
      barnDoorPivot.rotation.y = -barnDoorOpenFrac * Math.PI * 0.52;

      // Conta os cantos do galo (a partir das 04h30) até completar 3 cantos para acordar o fazendeiro
      if (dn?.roosterCrowing && hasRoosterLive && roosterCrowsHeard < 3) {
        lastRoosterTickAcc += dt;
        if (lastRoosterTickAcc >= 4.0) {
          lastRoosterTickAcc = 0;
          roosterCrowsHeard += 1;
        }
      } else if (!dn?.roosterCrowing) {
        roosterCrowsHeard = 0;
        lastRoosterTickAcc = 0;
      }

      // Transições automáticas noite/amanhecer/galo acordando animais
      const nowSleep = Boolean(dn?.isSleepingHours);
      const nowRooster = Boolean(dn?.roosterCrowing);
      if (nowSleep && !lastSleepHours) {
        petGroups.forEach(pg => {
          if (!pg.dead && pg.mode !== 'care_hold' && pg.hunger >= 50 && pg.thirst >= 50) pg.modeTimer = Math.min(pg.modeTimer, 0.3);
        });
      }
      if ((!nowSleep && lastSleepHours) || (nowRooster && !lastRoosterCrow)) {
        petGroups.forEach(pg => {
          if (!pg.dead && pg.mode === 'sleep') pg.modeTimer = 0.1;
        });
      }
      lastSleepHours = nowSleep;
      lastRoosterCrow = nowRooster;

      // Alvo suave da câmera por foco selecionado
      const focus = cameraFocusRef.current;
      const wantTarget = focus === 'crops'
        ? new THREE.Vector3(hortaCenterX, 0.65, 0)
        : focus === 'overview'
          ? new THREE.Vector3(hasHorta ? hortaCenterX * 0.42 : 0, 0.75, 0)
          : new THREE.Vector3(0, 0.9, 0);
      camTarget.lerp(wantTarget, 0.08);

      // Partículas de clima (chuva / trovões / folhas de outono / nevasca leve)
      if (weatherParticles.length > 0) {
        weatherParticles.forEach(wp => {
          wp.mesh.position.x += wp.vx * dt;
          wp.mesh.position.y += wp.vy * dt;
          wp.mesh.position.z += wp.vz * dt;
          if (wp.mesh.position.y < 0.05) {
            wp.mesh.position.set((Math.random() - 0.5) * 26, 9 + Math.random() * 4, (Math.random() - 0.5) * 22);
          }
        });
      }
      if (weatherCondRef.current === 'storm') {
        const bolt = Math.sin(t * 2.1) * Math.sin(t * 7.3) > 0.97;
        flashLight.intensity = bolt ? 2.4 : THREE.MathUtils.lerp(flashLight.intensity, 0, 0.18);
      } else {
        flashLight.intensity = 0;
      }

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
          const wb = drawBadgeCanvas(`💧 ${wPct}%`, wPct < 20 ? '#ef4444' : '#38bdf8');
          m.map = wb.tex;
          m.needsUpdate = true;
          waterBadge.scale.set((wb.w / wb.h) * 0.43, 0.43, 1);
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
          const fb = drawBadgeCanvas(`🍽️ ${fPct}%`, fPct < 20 ? '#ef4444' : '#f59e0b');
          m.map = fb.tex;
          m.needsUpdate = true;
          foodBadge.scale.set((fb.w / fb.h) * 0.43, 0.43, 1);
        }
      }

      // Atualiza visual da PALHA (cor seca/velha + redução de volume + badge %)
      const curHF = Math.max(0, Math.min(100, hayFreshnessRef.current ?? 100));
      const hfFrac = curHF / 100;
      if (hayMatRef) {
        if (hfFrac >= 0.5) hayMatRef.color.copy(midHayCol).lerp(freshHayCol, (hfFrac - 0.5) * 2);
        else hayMatRef.color.copy(dryHayCol).lerp(midHayCol, hfFrac * 2);
      }
      if (hayBeddingRef) {
        hayBeddingRef.scale.set(0.68 + 0.32 * hfFrac, 0.35 + 0.65 * hfFrac, 0.68 + 0.32 * hfFrac);
      }
      hayBalesRef.forEach((bale, bIdx) => {
        const threshold = bIdx === 2 ? 0.65 : bIdx === 1 ? 0.35 : 0.08;
        bale.visible = hfFrac > threshold;
        if (bale.visible) {
          const bScale = Math.max(0.35, Math.min(1, (hfFrac - threshold) / (1 - threshold)));
          bale.scale.set(0.72 + 0.28 * bScale, 0.45 + 0.55 * bScale, 0.72 + 0.28 * bScale);
        }
      });
      if (hayBadge) {
        const hPct = Math.round(curHF);
        if (hPct !== lastHayBadgePct) {
          lastHayBadgePct = hPct;
          const m = hayBadge.material as THREE.SpriteMaterial;
          m.map?.dispose();
          const hb = drawBadgeCanvas(hPct < 25 ? `🌾 ${hPct}% ⚠️` : `🌾 ${hPct}%`, hPct < 25 ? '#ef4444' : hPct < 55 ? '#f59e0b' : '#eab308');
          m.map = hb.tex;
          m.needsUpdate = true;
          hayBadge.scale.set((hb.w / hb.h) * 0.4, 0.4, 1);
        }
      }

      // Atualiza caixas no Estoque e Composteira
      const scCount = Math.max(0, Math.round(harvestStockCountRef.current || 0));
      stockCrates.forEach((cm, ci) => {
        cm.visible = scCount > 0 && (ci === 0 || scCount >= ci * 2);
      });
      if (stockBadge && scCount !== lastStockBadge) {
        lastStockBadge = scCount;
        const m = stockBadge.material as THREE.SpriteMaterial;
        m.map?.dispose();
        const sb = drawBadgeCanvas(`📦 Estoque: ${scCount}`, '#f59e0b');
        m.map = sb.tex;
        m.needsUpdate = true;
        stockBadge.scale.set((sb.w / sb.h) * 0.42, 0.42, 1);
      }

      const compCnt = Math.max(0, Math.round(compostCountRef.current || 0));
      const fertCnt = Math.max(0, Math.round(fertilizerCountRef.current || 0));
      if (compostMound) {
        compostMound.visible = compCnt > 0 || fertCnt > 0;
        const frac = Math.min(1.15, 0.25 + (compCnt + fertCnt) * 0.12);
        compostMound.scale.y = THREE.MathUtils.lerp(compostMound.scale.y || 0.3, frac, 0.1);
        compostMound.position.y = 0.09 + 0.19 * compostMound.scale.y;
      }
      const compSig = `${compCnt}|${fertCnt}`;
      if (compostBadge && compSig !== lastCompostSig) {
        lastCompostSig = compSig;
        const m = compostBadge.material as THREE.SpriteMaterial;
        m.map?.dispose();
        const cb = drawBadgeCanvas(`♻️ Composto: ${compCnt} | Adubo: ${fertCnt}`, '#84cc16');
        m.map = cb.tex;
        m.needsUpdate = true;
        compostBadge.scale.set((cb.w / cb.h) * 0.4, 0.4, 1);
      }

      // Sincroniza visual da horta externa imediatamente quando muda ou a cada ~0.9s (horário real!)
      if (cropDirtyRef.current || realNowMs - lastCropSync > 900) {
        cropDirtyRef.current = false;
        lastCropSync = realNowMs;
        syncCropTileVisuals(realNowMs);
      }

      // Inicia cena interativa apenas durante o horário de expediente (fora do expediente entra em fila no RanchModal)
      if (!activeCare && pendingCareRef.current && farmerActor && farmerRoutine.isWorkingHours) {
        const cmd = pendingCareRef.current;
        pendingCareRef.current = null;
        while (farmerActor.heldItemGroup.children.length > 0) {
          farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
        }
        farmerActor.morningProp = undefined;
        if (cmd.kind === 'farm') {
          const initPhase = cmd.farmAction === 'fertilize' ? 'fetching_compost' : 'approaching';
          activeCare = { cmd, phase: initPhase, elapsed: 0, tickAcc: 0, bitesDone: 0, stepAccum: 0 };
          farmerActor.mode = 'care_script';
          if (cmd.farmAction === 'plant') {
            const seedMesh = buildSeedPouchMesh(cmd.seedTitle || 'Semente', cmd.plantVisualType || 'plant');
            farmerActor.heldItemGroup.add(seedMesh);
          } else if (cmd.farmAction === 'harvest') {
            // Caixa de madeira vazia nas mãos para ir colher
            const crate = new THREE.Group();
            const cm = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc28a49, roughness: 0.85 });
            const cBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.36), cm);
            crate.add(cBase);
            farmerActor.heldItemGroup.add(crate);
          }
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
            } else if (cmd.kind === 'bottle_feed') {
              const bottle = new THREE.Group();
              const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.28, 12), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
              const tipM = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.09, 10), new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.5 }));
              tipM.position.y = 0.18;
              bottle.add(bodyM, tipM);
              farmerActor.heldItemGroup.add(bottle);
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
          pg.paceMult = pLive.paceMult ?? pg.paceMult ?? 1;
          pg.isElder = !!pLive.isElder;
          pg.hasMissingLeg = !!pLive.hasMissingLeg;
          pg.isDependentBaby = !!pLive.isDependentBaby;
          pg.isOrphan = !!pLive.isOrphan;
          pg.motherPetId = pLive.motherPetId || null;
          pg.isNursingMother = !!pLive.isNursingMother;
          const nextAppKey = `${JSON.stringify(pLive.appearance || null)}|${(pLive.visualScale ?? 1).toFixed(3)}`;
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
        if ((pg.mode === 'play' || pg.mode === 'fight' || pg.mode === 'mentor' || pg.mode === 'nurse') && pg.playTargetIdx != null && petGroups[pg.playTargetIdx] && !petGroups[pg.playTargetIdx].dead) {
          const mate = petGroups[pg.playTargetIdx];
          if (pg.mode === 'play') {
            pg.tx = mate.g.position.x + Math.cos(t * 2.5 + idx) * 1.15;
            pg.tz = mate.g.position.z + Math.sin(t * 2.5 + idx) * 1.15;
          } else if (pg.mode === 'nurse') {
            pg.tx = mate.g.position.x + 0.58;
            pg.tz = mate.g.position.z + 0.42;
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
          const effSpeed = pg.speed * (pg.paceMult ?? 1);
          pg.curSpeed = THREE.MathUtils.lerp(pg.curSpeed, effSpeed, 0.16);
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
          if ((pg.stuckTime || 0) > 0.35) {
            const side = pg.stuckSide || 1;
            const tx = -vz * side;
            const tz = vx * side;
            vx = vx * 0.35 + tx * 0.85;
            vz = vz * 0.35 + tz * 0.85;
            const tl = Math.hypot(vx, vz) || 1;
            vx /= tl; vz /= tl;
          }
          const step = Math.min(dist, pg.curSpeed * dt);
          const ignoreObs = pg.mode === 'eat' ? 'food' : pg.mode === 'drink' ? 'water' : pg.mode === 'sleep' ? 'hay' : undefined;
          const prevPX = pg.g.position.x;
          const prevPZ = pg.g.position.z;
          const resolvedP = resolveStaticCollision(
            prevPX + vx * step,
            prevPZ + vz * step,
            0.46,
            false,
            ignoreObs,
            petPenLimit
          );
          const movedP = Math.hypot(resolvedP.x - prevPX, resolvedP.z - prevPZ);
          if (step > 0.005 && movedP < step * 0.25) {
            pg.stuckTime = (pg.stuckTime || 0) + dt;
            if ((pg.stuckTime || 0) > 1.0) {
              pg.stuckTime = 0;
              pg.stuckSide = -(pg.stuckSide || 1);
              if (pg.mode === 'sleep') {
                pg.tx = resolvedP.x; pg.tz = resolvedP.z;
              } else {
                const np = placeAt(); pg.tx = np.x; pg.tz = np.z; pg.modeTimer = 2.0;
              }
            }
          } else {
            pg.stuckTime = 0;
          }
          pg.g.position.x = resolvedP.x;
          pg.g.position.z = resolvedP.z;
          const wantYaw = Math.atan2(vx, vz);
          pg.yaw = lerpAngle(pg.yaw, wantYaw, 0.16);
          pg.g.rotation.y = pg.yaw;
          pg.base.rotation.x = THREE.MathUtils.lerp(pg.base.rotation.x, 0, 0.18);
          pg.base.rotation.z = pg.hasMissingLeg ? Math.sin(t * 7.5) * 0.14 : THREE.MathUtils.lerp(pg.base.rotation.z, 0, 0.18);
          pg.base.position.y = THREE.MathUtils.lerp(pg.base.position.y, 0, 0.18);
          if (!pg.legs) pg.g.position.y = Math.abs(Math.sin(t * (pg.mode === 'run' || pg.mode === 'play' ? 18 : 14))) * (pg.mode === 'run' ? 0.09 : 0.05);

          const nearPoop = poopList.some(pp => Math.hypot(pp.x - pg.g.position.x, pp.z - pg.g.position.z) < 1.8);
          const thought = pg.angry ? '😠💢'
            : nearPoop ? '🤢💨'
            : pg.mode === 'nurse' ? '🍼💛'
            : (pg.isOrphan && (pg.hunger < 80 || pg.thirst < 80)) ? '🍼😢'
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
            pg.yaw = lerpAngle(pg.yaw, Math.atan2(foodPos.x - pg.g.position.x, foodPos.z - pg.g.position.z), 0.18);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.22 + Math.sin(t * 9) * 0.08;
            pg.g.position.y = 0;
            setActorBubble(pg, '🌾😋', 'thought');
            if (!pg.ateThisVisit) {
              pg.ateThisVisit = true;
              onPetEatRef.current?.(pg.id);
            }
          } else if (pg.mode === 'drink') {
            pg.yaw = lerpAngle(pg.yaw, Math.atan2(waterPos.x - pg.g.position.x, waterPos.z - pg.g.position.z), 0.18);
            pg.g.rotation.y = pg.yaw;
            pg.base.rotation.x = 0.25 + Math.sin(t * 8) * 0.07;
            pg.g.position.y = 0;
            setActorBubble(pg, '💧💧', 'thought');
            if (!pg.drankThisVisit) {
              pg.drankThisVisit = true;
              onPetDrinkRef.current?.(pg.id);
            }
          } else if (pg.mode === 'sleep') {
            const curHFSleep = hasHay ? Math.max(0, Math.min(100, hayFreshnessRef.current ?? 100)) : 0;
            const uncomfortableSleep = !hasHay || curHFSleep < 30;
            pg.base.rotation.x = 0.05;
            pg.base.position.y = -0.18 + Math.sin(t * 2.2) * 0.02;
            pg.g.position.y = 0;
            setActorBubble(pg, uncomfortableSleep && pg.energy < 48 ? '😫💔' : '💤', 'thought');
            if (!pg.sleptThisVisit) {
              pg.sleptThisVisit = true;
              onPetSleepRef.current?.(pg.id);
            }
            pg.sleepTickAcc = (pg.sleepTickAcc || 0) + dt;
            if (pg.sleepTickAcc >= 0.65) {
              pg.sleepTickAcc = 0;
              const recDelta = curHFSleep >= 60 ? 9 : curHFSleep >= 25 ? 5.2 : 2.3;
              pg.energy = Math.min(100, pg.energy + recDelta);
              onPetSleepTickRef.current?.(pg.id, recDelta);
            }
            if (pg.energy < 96 && pg.modeTimer < 0.6) {
              pg.modeTimer = 2.0;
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
          } else if (pg.mode === 'rooster_crow') {
            pg.base.rotation.x = -0.22 + Math.sin(t * 14) * 0.06;
            pg.base.position.y = Math.abs(Math.sin(t * 9)) * 0.08;
            pg.g.position.y = 0;
            setActorBubble(pg, 'Cocoricóóó! 🐓🎶', 'speech');
          } else if (pg.mode === 'nurse') {
            const mom = pg.playTargetIdx != null ? petGroups[pg.playTargetIdx] : null;
            if (mom && !mom.dead) {
              pg.yaw = lerpAngle(pg.yaw, Math.atan2(mom.g.position.x - pg.g.position.x, mom.g.position.z - pg.g.position.z), 0.18);
              pg.g.rotation.y = pg.yaw;
              pg.base.rotation.x = 0.24 + Math.sin(t * 10) * 0.08;
              pg.g.position.y = 0;
              setActorBubble(pg, '🍼💛', 'thought');
              if (mom.mode !== 'sleep' && mom.mode !== 'care_hold') {
                setActorBubble(mom, '🤱💛', 'thought');
              }
              pg.nurseTickAcc = (pg.nurseTickAcc || 0) + dt;
              if (pg.nurseTickAcc >= 0.85) {
                pg.nurseTickAcc = 0;
                onPetNurseTickRef.current?.(pg.id, mom.id);
              }
            }
          } else if (pg.mode === 'pause') {
            pg.base.rotation.x = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            const mood = (pg.isOrphan && (pg.hunger < 80 || pg.thirst < 80))
              ? '🍼😢'
              : dayNightRef.current?.roosterWokeRanch
                ? '🐓⏰'
                : pg.angry
                  ? '😠💢'
                  : pg.sad
                    ? '😢💔'
                    : pg.isNursingMother
                      ? '🤱💛'
                      : (!pg.isDependentBaby && pg.thirst < 65)
                        ? '💧🥣'
                        : (!pg.isDependentBaby && pg.hunger < 65)
                          ? '🌾🍽️'
                          : '❤️';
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
            const wp = slotWorld(cmd.slotIndex);
            const moveFarmerOutside = (gx: number, gz: number, bubbleText: string, spd = 4.6) => {
              const curX = farmerActor!.g.position.x;
              const curZ = farmerActor!.g.position.z;
              const gateX = -half;
              let targetX = gx;
              let targetZ = gz;

              // Roteamento em 2 etapas pelo portão ou contornando a cerca do fundo quando sai da casinha
              if (hasPen) {
                const insidePen = curX > gateX + 0.08 && curZ > -half + 0.08 && curZ < half - 0.08 && curX < half - 0.08;
                const destInsidePen = gx > gateX + 0.08 && gz > -half + 0.08 && gz < half - 0.08 && gx < half - 0.08;
                if (insidePen && !destInsidePen) {
                  if (Math.abs(curZ) > 0.75) {
                    targetX = gateX + 1.05;
                    targetZ = 0;
                  } else {
                    targetX = gateX - 0.95;
                    targetZ = 0;
                  }
                } else if (!insidePen && destInsidePen) {
                  if (curZ < -half + 0.25 && curX > -half - 0.5) {
                    targetX = gateX - 1.05;
                    targetZ = curZ;
                  } else if (Math.abs(curZ) > 0.75) {
                    targetX = gateX - 0.95;
                    targetZ = 0;
                  } else {
                    targetX = gateX + 1.05;
                    targetZ = 0;
                  }
                } else if (!insidePen && !destInsidePen && curZ < -half + 0.25 && gz > -half && curX > -half - 0.45) {
                  targetX = gateX - 1.05;
                  targetZ = curZ;
                }
              }

              const dx = targetX - curX;
              const dz = targetZ - curZ;
              const dist = Math.hypot(dx, dz);
              if (dist > 0.28 || targetX !== gx || targetZ !== gz) {
                if (dist > 0.05) {
                  farmerActor!.g.position.x += (dx / dist) * Math.min(dist, spd * dt);
                  farmerActor!.g.position.z += (dz / dist) * Math.min(dist, spd * dt);
                  farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(dx, dz), 0.18);
                  farmerActor!.g.rotation.y = farmerActor!.yaw;
                  farmerActor!.phase += dt * 12;
                  const a = Math.sin(farmerActor!.phase) * 0.7;
                  farmerActor!.po.skin.leftLeg.rotation.x = a;
                  farmerActor!.po.skin.rightLeg.rotation.x = -a;
                  farmerActor!.po.skin.leftArm.rotation.x = -a * 0.8;
                  farmerActor!.po.skin.rightArm.rotation.x = a * 0.8;
                }
                setActorBubble(farmerActor!, bubbleText, 'thought');
                return false;
              }
              return true;
            };

            if (ac.phase === 'fetching_compost') {
              if (moveFarmerOutside(compostPos.x, compostPos.z + 1.15, '♻️ Pegando adubo')) {
                const bag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.24), new THREE.MeshStandardMaterial({ color: 0x3f2e18 }));
                farmerActor.heldItemGroup.add(bag);
                ac.phase = 'approaching';
                ac.elapsed = 0;
              }
            } else if (ac.phase === 'approaching') {
              if (moveFarmerOutside(wp.x + 0.9, wp.z, cmd.farmAction === 'harvest' ? '🧺 Indo colher' : '🌱')) {
                ac.phase = 'farming';
                ac.elapsed = 0;
                try { farmerActor.po.skin.resetJoints(); } catch {}
              }
            } else if (ac.phase === 'farming') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(wp.x - farmerActor.g.position.x, wp.z - farmerActor.g.position.z), 0.2);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.75 + Math.sin(t * 11) * 0.55;
              const label =
                cmd.farmAction === 'till' ? 'Arando a terra! ⛏️'
                : cmd.farmAction === 'plant' ? `Jogando ${cmd.seedTitle || 'sementes'}! 🌱`
                : cmd.farmAction === 'water' ? 'Regando a planta! 💧'
                : cmd.farmAction === 'fertilize' ? 'Adubando a terra! ♻️'
                : 'Colhendo na caixa! 🧺';
              setActorBubble(farmerActor, label, 'speech');
              if (cmd.farmAction === 'water') {
                sprayDrops.forEach((d, di) => {
                  d.mesh.visible = true;
                  const ph = (t * 2.5 + di * 0.13) % 1;
                  d.mesh.position.set(wp.x + Math.sin(di * 1.9) * 0.35 * ph, 1.05 - ph * 0.95, wp.z + Math.cos(di * 2.3) * 0.35 * ph);
                });
              }
              if (ac.elapsed >= 1.2) {
                if (cmd.farmAction === 'harvest') {
                  // Coloca ícone da colheita dentro da caixa e caminha até o Estoque!
                  const tx = cmd.seedImageUrl ? getCropIconTex(cmd.seedImageUrl) : null;
                  if (tx) {
                    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true }));
                    sp.scale.set(0.36, 0.36, 1);
                    sp.position.y = 0.22;
                    farmerActor.heldItemGroup.add(sp);
                  }
                  ac.phase = 'carrying_to_stock';
                  ac.elapsed = 0;
                } else {
                  const finished = cmd;
                  cleanupCareScene();
                  onCareCompleteRef.current?.(finished);
                }
              }
            } else if (ac.phase === 'carrying_to_stock') {
              if (moveFarmerOutside(stockPos.x, stockPos.z + 1.18, '📦 Levando ao Estoque!')) {
                setActorBubble(farmerActor, '📦 Guardado no Estoque!', 'speech');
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
              const walkFarmerTo = (gx: number, gz: number, spd = 3.8, ignoreTag?: string) => {
                const curX = farmerActor!.g.position.x;
                const curZ = farmerActor!.g.position.z;
                // Se o fazendeiro ainda estiver fora do cercado (ex.: na varanda após café/almoço), entra pelo portão sem atravessar a cerca!
                if (hasPen && (curZ < -half + 0.08 || curX < -half + 0.08)) {
                  const wpX = (curZ < -half + 0.25 && curX > -half - 0.5)
                    ? -half - 1.05
                    : Math.abs(curZ) > 0.75
                      ? -half - 0.95
                      : -half + 0.95;
                  const wpZ = (curZ < -half + 0.25 && curX > -half - 0.5) ? curZ : 0;
                  const wdx = wpX - curX;
                  const wdz = wpZ - curZ;
                  const wdist = Math.hypot(wdx, wdz);
                  if (wdist > 0.04) {
                    const step = Math.min(wdist, spd * dt);
                    farmerActor!.g.position.x += (wdx / wdist) * step;
                    farmerActor!.g.position.z += (wdz / wdist) * step;
                    farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(wdx, wdz), 0.18);
                    farmerActor!.g.rotation.y = farmerActor!.yaw;
                    farmerActor!.phase += dt * 11;
                    const a = Math.sin(farmerActor!.phase) * 0.68;
                    farmerActor!.po.skin.leftLeg.rotation.x = a;
                    farmerActor!.po.skin.rightLeg.rotation.x = -a;
                    farmerActor!.po.skin.leftArm.rotation.x = -a * 0.8;
                    farmerActor!.po.skin.rightArm.rotation.x = a * 0.8;
                  }
                  return false;
                }
                const dx = gx - curX;
                const dz = gz - curZ;
                const dist = Math.hypot(dx, dz);
                if (dist > 0.34) {
                  let vx = dx / dist;
                  let vz = dz / dist;
                  if (farmerActor!.careStuckTime > 0.28) {
                    const side = farmerActor!.stuckSide;
                    vx = vx * 0.35 + (-vz * side) * 0.85;
                    vz = vz * 0.35 + (vx * side) * 0.85;
                    const l = Math.hypot(vx, vz) || 1;
                    vx /= l; vz /= l;
                  }
                  const step = Math.min(dist, spd * dt);
                  const next = resolveStaticCollision(
                    curX + vx * step,
                    curZ + vz * step,
                    0.42,
                    false,
                    farmerActor!.careStuckTime > 0.2 ? 'hay' : ignoreTag
                  );
                  const nextDist = Math.hypot(gx - next.x, gz - next.z);
                  const distImproved = (farmerActor!.careLastDist ?? 999) - nextDist;
                  if (step > 0.005 && distImproved < step * 0.2) {
                    farmerActor!.careStuckTime += dt;
                    if (farmerActor!.careStuckTime > 1.0) {
                      farmerActor!.careStuckTime = 0;
                      farmerActor!.careLastDist = undefined;
                      farmerActor!.stuckSide = -farmerActor!.stuckSide;
                      try { farmerActor!.po.skin.resetJoints(); } catch {}
                      return true;
                    }
                  } else {
                    farmerActor!.careStuckTime = Math.max(0, farmerActor!.careStuckTime - dt * 1.5);
                    farmerActor!.careLastDist = nextDist;
                  }
                  farmerActor!.g.position.x = next.x;
                  farmerActor!.g.position.z = next.z;
                  farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(vx, vz), 0.18);
                  farmerActor!.g.rotation.y = farmerActor!.yaw;
                  farmerActor!.phase += dt * 11;
                  const a = Math.sin(farmerActor!.phase) * 0.68;
                  farmerActor!.po.skin.leftLeg.rotation.x = a;
                  farmerActor!.po.skin.rightLeg.rotation.x = -a;
                  farmerActor!.po.skin.leftArm.rotation.x = -a * 0.8;
                  farmerActor!.po.skin.rightArm.rotation.x = a * 0.8;
                  return false;
                }
                farmerActor!.careStuckTime = 0;
                farmerActor!.careLastDist = undefined;
                try { farmerActor!.po.skin.resetJoints(); } catch {}
                return true;
              };

              const walkFarmerNearPet = (spd = 3.8) => {
                const dToPet = Math.hypot(pet.g.position.x - farmerActor!.g.position.x, pet.g.position.z - farmerActor!.g.position.z);
                if (dToPet <= 1.42 || ac.elapsed > 3.6) {
                  farmerActor!.careStuckTime = 0;
                  farmerActor!.careLastDist = undefined;
                  try { farmerActor!.po.skin.resetJoints(); } catch {}
                  return true;
                }
                const spot = findClearSpotNear(pet.g.position.x, pet.g.position.z, 0.45, 'hay');
                return walkFarmerTo(spot.x, spot.z, spd, 'hay');
              };

              const faceEachOther = () => {
                farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(pet.g.position.x - farmerActor!.g.position.x, pet.g.position.z - farmerActor!.g.position.z), 0.18);
                farmerActor!.g.rotation.y = farmerActor!.yaw;
                pet.yaw = lerpAngle(pet.yaw, Math.atan2(farmerActor!.g.position.x - pet.g.position.x, farmerActor!.g.position.z - pet.g.position.z), 0.18);
                pet.g.rotation.y = pet.yaw;
              };

              if (cmd.kind === 'refuse') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, `Vem cá, ${pet.name}...`, 'speech');
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'refusing';
                    ac.elapsed = 0;
                    playPetSound(pet, 'hurt', 0.58, 1200, true);
                  }
                } else {
                  faceEachOther();
                  pet.yaw += Math.sin(t * 16) * 0.12;
                  pet.g.rotation.y = pet.yaw;
                  pet.base.rotation.x = -0.18;
                  setActorBubble(pet, cmd.dropsRel ? '😠🚫💔' : '😤🚫', 'thought');
                  setActorBubble(farmerActor, cmd.reason, 'speech');
                  if (ac.elapsed >= 1.55) {
                    const finished = cmd;
                    cleanupCareScene();
                    onCareCompleteRef.current?.(finished);
                  }
                }
              } else if (cmd.kind === 'feed') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, `Trouxe ${cmd.foodTitle}! 🍽️`, 'speech');
                  setActorBubble(pet, '👀', 'thought');
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'offering';
                    ac.elapsed = 0;
                    playPetSound(pet, 'grunt', 0.55, 1500, true);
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
              } else if (cmd.kind === 'bottle_feed') {
                if (ac.phase === 'approaching') {
                  setActorBubble(farmerActor, `Trouxe leitinho, ${pet.name}! 🍼`, 'speech');
                  setActorBubble(pet, '🍼👀', 'thought');
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'biting';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                    playPetSound(pet, 'grunt', 0.48, 1200, true);
                  }
                } else {
                  faceEachOther();
                  farmerActor.po.skin.rightArm.rotation.x = -1.0;
                  pet.base.rotation.x = 0.20 + Math.sin(t * 11) * 0.08;
                  setActorBubble(farmerActor, `Calma, pequenino... (${ac.bitesDone}/4)`, 'speech');
                  setActorBubble(pet, '🍼😋💛', 'thought');
                  ac.tickAcc += dt;
                  if (ac.tickAcc >= 0.8) {
                    ac.tickAcc = 0;
                    ac.bitesDone += 1;
                    onCareStepRef.current?.(pet.id, 'hunger', 12);
                    onCareStepRef.current?.(pet.id, 'thirst', 12);
                    onCareStepRef.current?.(pet.id, 'interaction', 8);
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
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'leading';
                    ac.elapsed = 0;
                  }
                } else if (ac.phase === 'leading') {
                  setActorBubble(farmerActor, 'Vem comigo pro bebedouro!', 'speech');
                  setActorBubble(pet, '🐾💧', 'thought');
                  const slotW = WATER_SLOTS[0];
                  const arrivedF = walkFarmerTo(slotW.x - 1.1, slotW.z + 0.15, 3.6, 'water');
                  const pdx = slotW.x - pet.g.position.x, pdz = slotW.z - pet.g.position.z;
                  const pdist = Math.hypot(pdx, pdz);
                  let arrivedP = true;
                  if (pdist > 0.32) {
                    arrivedP = false;
                    const pNext = resolveStaticCollision(
                      pet.g.position.x + (pdx / pdist) * Math.min(pdist, 3.4 * dt),
                      pet.g.position.z + (pdz / pdist) * Math.min(pdist, 3.4 * dt),
                      0.45,
                      false,
                      'water'
                    );
                    pet.g.position.x = pNext.x;
                    pet.g.position.z = pNext.z;
                    pet.yaw = lerpAngle(pet.yaw, Math.atan2(pdx, pdz), 0.18);
                    pet.g.rotation.y = pet.yaw;
                    if (!pet.legs) pet.g.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
                  }
                  leadLine.visible = true;
                  const posAttr = leadLine.geometry.getAttribute('position') as THREE.BufferAttribute;
                  posAttr.setXYZ(0, farmerActor.g.position.x, 1.0, farmerActor.g.position.z);
                  posAttr.setXYZ(1, pet.g.position.x, 0.72, pet.g.position.z);
                  posAttr.needsUpdate = true;

                  if ((arrivedF && arrivedP) || ac.elapsed > 5.5) {
                    leadLine.visible = false;
                    ac.phase = 'drinking';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                  }
                } else if (ac.phase === 'drinking') {
                  pet.yaw = lerpAngle(pet.yaw, Math.atan2(waterPos.x - pet.g.position.x, waterPos.z - pet.g.position.z), 0.18);
                  pet.g.rotation.y = pet.yaw;
                  pet.base.rotation.x = 0.28 + Math.sin(t * 9) * 0.08;
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(pet.g.position.x - farmerActor.g.position.x, pet.g.position.z - farmerActor.g.position.z), 0.16);
                  farmerActor.g.rotation.y = farmerActor.yaw;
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
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'interacting';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                    playPetSound(pet, 'grunt', 0.58, 1500, true);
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
                  if (walkFarmerNearPet(3.8)) {
                    ac.phase = 'leading';
                    ac.elapsed = 0;
                  }
                } else if (ac.phase === 'leading') {
                  setActorBubble(farmerActor, 'Vamos pro banho! 🚿', 'speech');
                  setActorBubble(pet, '🛁', 'thought');
                  // Fazendeiro vai para o lado livre da pedra (direita) e pet vai para o centro da pedra!
                  const arrivedF = walkFarmerTo(bathPos.x + 1.32, bathPos.z, 3.8, 'bath_post');
                  const petTargetX = bathPos.x - 0.05;
                  const petTargetZ = bathPos.z;
                  const pdx = petTargetX - pet.g.position.x;
                  const pdz = petTargetZ - pet.g.position.z;
                  const pdist = Math.hypot(pdx, pdz);
                  let arrivedP = true;
                  if (pdist > 0.32) {
                    arrivedP = false;
                    const pNext = resolveStaticCollision(
                      pet.g.position.x + (pdx / pdist) * Math.min(pdist, 3.6 * dt),
                      pet.g.position.z + (pdz / pdist) * Math.min(pdist, 3.6 * dt),
                      0.45,
                      false,
                      'bath_post'
                    );
                    pet.g.position.x = pNext.x;
                    pet.g.position.z = pNext.z;
                    pet.yaw = lerpAngle(pet.yaw, Math.atan2(pdx, pdz), 0.18);
                    pet.g.rotation.y = pet.yaw;
                    if (!pet.legs) pet.g.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
                  }
                  leadLine.visible = true;
                  const posAttr = leadLine.geometry.getAttribute('position') as THREE.BufferAttribute;
                  posAttr.setXYZ(0, farmerActor.g.position.x, 1.0, farmerActor.g.position.z);
                  posAttr.setXYZ(1, pet.g.position.x, 0.72, pet.g.position.z);
                  posAttr.needsUpdate = true;

                  if ((arrivedF && arrivedP) || ac.elapsed > 5.5) {
                    leadLine.visible = false;
                    ac.phase = 'bathing';
                    ac.elapsed = 0;
                    ac.tickAcc = 0;
                    playPetSound(pet, pet.hygiene < 40 ? 'hurt' : 'grunt', 0.52, 2000, true);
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
          // Rotina diária automática do fazendeiro (dormir às 20h, acordar 05h–06h ou após galo cantar 3x, 30m de lazer antes do batente)
          const porchX = 0;
          const porchZ = barnZ + 1.95;
          const doorInZ = barnZ + 0.35;

          const clearHeldProps = () => {
            while (farmerActor!.heldItemGroup.children.length > 0) {
              farmerActor!.heldItemGroup.remove(farmerActor!.heldItemGroup.children[0]);
            }
            farmerActor!.morningProp = undefined;
          };

          const walkAlongBarnRoute = (gx: number, gz: number, spd = 3.5) => {
            const curX = farmerActor!.g.position.x;
            const curZ = farmerActor!.g.position.z;
            let goalX = gx;
            let goalZ = gz;
            if (hasPen) {
              const inPen = curX > -half + 0.08 && curZ > -half + 0.08 && curZ < half + 0.08 && curX < half + 0.08;
              const destInPen = gx > -half + 0.08 && gz > -half + 0.08 && gz < half + 0.08 && gx < half + 0.08;
              if (inPen && !destInPen) {
                if (Math.abs(curZ) > 0.72) { goalX = -half + 0.95; goalZ = 0; }
                else { goalX = -half - 0.95; goalZ = 0; }
              } else if (!inPen && destInPen) {
                if (curZ < -half + 0.25 && curX > -half - 0.5) { goalX = -half - 1.05; goalZ = curZ; }
                else if (Math.abs(curZ) > 0.72) { goalX = -half - 0.95; goalZ = 0; }
                else { goalX = -half + 0.95; goalZ = 0; }
              } else if (!inPen && !destInPen && curZ > -half && gz < -half + 0.2 && curX > -half - 0.45) {
                goalX = -half - 1.05; goalZ = -half - 0.35;
              }
            }
            const dx = goalX - curX;
            const dz = goalZ - curZ;
            const d = Math.hypot(dx, dz);
            if (d > 0.28 || goalX !== gx || goalZ !== gz) {
              if (d > 0.04) {
                const step = Math.min(d, spd * dt);
                farmerActor!.g.position.x += (dx / d) * step;
                farmerActor!.g.position.z += (dz / d) * step;
                farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(dx, dz), 0.18);
                farmerActor!.g.rotation.y = farmerActor!.yaw;
                farmerActor!.phase += dt * 10;
                const a = Math.sin(farmerActor!.phase) * 0.65;
                farmerActor!.po.skin.leftLeg.rotation.x = a;
                farmerActor!.po.skin.rightLeg.rotation.x = -a;
                farmerActor!.po.skin.leftArm.rotation.x = -a * 0.78;
                farmerActor!.po.skin.rightArm.rotation.x = a * 0.78;
              }
              return false;
            }
            try { farmerActor!.po.skin.resetJoints(); } catch {}
            return true;
          };

          // Dispara ida para a casinha depois das 20h00
          if (farmerRoutine.shouldBeInHouse && farmerActor.houseState === 'outside') {
            clearHeldProps();
            farmerActor.houseState = 'walking_to_door';
            farmerActor.mode = 'going_home';
            farmerActor.doorTimer = 0;
            farmerActor.speechLine = 'Hora de dormir! 🥱';
          }
          // Acorda ao amanhecer (entre 05h–06h ou após o galo cantar 3x às 04h30+)
          if (!farmerRoutine.shouldBeInHouse && farmerActor.houseState === 'inside') {
            farmerActor.houseState = 'exiting_door';
            farmerActor.mode = 'exiting_home';
            farmerActor.doorTimer = 0;
            farmerActor.g.visible = true;
            farmerActor.g.position.set(0, 0, doorInZ);
          }

          if (farmerActor.houseState === 'inside') {
            farmerActor.g.visible = false;
            setActorBubble(farmerActor, null, 'thought');
          } else if (farmerActor.houseState === 'walking_to_door') {
            setActorBubble(farmerActor, farmerActor.speechLine || 'Indo dormir... 🥱', 'speech');
            if (walkAlongBarnRoute(porchX, porchZ, 3.6)) {
              farmerActor.houseState = 'entering_door';
              farmerActor.doorTimer = 0;
            }
          } else if (farmerActor.houseState === 'entering_door') {
            farmerActor.doorTimer += dt;
            setActorBubble(farmerActor, 'Boa noite! 🌙', 'speech');
            if (farmerActor.doorTimer > 0.45) {
              if (walkAlongBarnRoute(0, doorInZ, 2.6) || farmerActor.doorTimer > 2.2) {
                farmerActor.houseState = 'inside';
                farmerActor.mode = 'inside_house';
                farmerActor.g.visible = false;
                setActorBubble(farmerActor, null, 'thought');
              }
            }
          } else if (farmerActor.houseState === 'exiting_door') {
            farmerActor.doorTimer += dt;
            setActorBubble(farmerActor, hasRoosterLive ? 'Bom dia! O galo já cantou! 🐓☀️' : 'Bom dia! ☀️', 'speech');
            if (farmerActor.doorTimer > 0.45) {
              if (walkAlongBarnRoute(porchX, porchZ + 0.35, 2.8) || farmerActor.doorTimer > 2.2) {
                farmerActor.houseState = 'outside';
                farmerActor.mode = farmerRoutine.isMorningChill ? 'morning_coffee' : 'stroll';
                farmerActor.timer = 0.2;
                farmerActor.tx = 0.8;
                farmerActor.tz = porchZ + 0.6;
              }
            }
          } else if (farmerRoutine.isMorningChill) {
            // Primeiros 30 min após acordar: toma café, lê livro e faz exercícios antes de começar o batente!
            farmerActor.timer -= dt;
            if (farmerActor.timer <= 0 || !['morning_coffee', 'morning_reading', 'morning_exercise'].includes(farmerActor.mode)) {
              clearHeldProps();
              const choices: FarmerMode[] = ['morning_coffee', 'morning_reading', 'morning_exercise'];
              const nextM = choices[(Math.floor(t / 7) + Math.floor(Math.random() * 3)) % choices.length];
              farmerActor.mode = nextM;
              farmerActor.timer = 7.5 + Math.random() * 3.5;
              farmerActor.tx = (Math.random() - 0.5) * 3.4;
              farmerActor.tz = porchZ + 0.4 + Math.random() * 0.9;
              if (nextM === 'morning_coffee') {
                const mug = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }));
                farmerActor.heldItemGroup.add(mug);
                farmerActor.morningProp = 'coffee';
              } else if (nextM === 'morning_reading') {
                const book = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: 0x3b82f6 }));
                farmerActor.heldItemGroup.add(book);
                farmerActor.morningProp = 'book';
              }
            }
            const arrivedChill = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 2.4);
            if (!arrivedChill) {
              setActorBubble(farmerActor, farmerActor.mode === 'morning_coffee' ? '☕' : farmerActor.mode === 'morning_reading' ? '📖' : '💪', 'thought');
            } else {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, 0, 0.12);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.g.position.y = 0;
              if (farmerActor.mode === 'morning_coffee') {
                farmerActor.po.skin.rightArm.rotation.x = -0.85 + Math.sin(t * 2.5) * 0.35;
                setActorBubble(farmerActor, 'Café da manhã! ☕🥐', 'speech');
              } else if (farmerActor.mode === 'morning_reading') {
                farmerActor.po.skin.rightArm.rotation.x = -0.95;
                farmerActor.po.skin.leftArm.rotation.x = -0.85;
                farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.8) * 0.18;
                setActorBubble(farmerActor, 'Lendo antes do trabalho 📖', 'speech');
              } else {
                const ex = Math.sin(t * 7);
                farmerActor.po.skin.rightArm.rotation.z = -0.6 - Math.abs(ex) * 1.8;
                farmerActor.po.skin.leftArm.rotation.z = 0.6 + Math.abs(ex) * 1.8;
                farmerActor.g.position.y = Math.abs(ex) * 0.14;
                setActorBubble(farmerActor, 'Exercícios matinais! 💪🏃', 'speech');
              }
            }
          } else if (farmerRoutine.isLunchBreak) {
            // Pausa de almoço de 1h (aleatória entre 11h00 e 13h00): come algo e descansa longe do trabalho pesado
            farmerActor.timer -= dt;
            if (farmerActor.timer <= 0 || !['lunch_eat', 'lunch_relax'].includes(farmerActor.mode)) {
              clearHeldProps();
              const nextL: FarmerMode = farmerActor.mode === 'lunch_eat' ? 'lunch_relax' : 'lunch_eat';
              farmerActor.mode = nextL;
              farmerActor.timer = 8.0 + Math.random() * 4.0;
              farmerActor.tx = (Math.random() - 0.5) * 3.2;
              farmerActor.tz = porchZ + 0.45 + Math.random() * 0.9;
              if (nextL === 'lunch_eat') {
                const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.24), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }));
                const food = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.14), new THREE.MeshStandardMaterial({ color: 0xd97706 }));
                food.position.y = 0.07;
                plate.add(food);
                farmerActor.heldItemGroup.add(plate);
                farmerActor.morningProp = 'lunch';
              }
            }
            const arrivedLunch = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 2.5);
            if (!arrivedLunch) {
              setActorBubble(farmerActor, farmerActor.mode === 'lunch_eat' ? '🍽️' : '😌', 'thought');
            } else {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, 0, 0.12);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.g.position.y = 0;
              if (farmerActor.mode === 'lunch_eat') {
                farmerActor.po.skin.rightArm.rotation.x = -0.85 + Math.sin(t * 3.4) * 0.35;
                setActorBubble(farmerActor, 'Hora do almoço! 🍽️😋', 'speech');
              } else {
                farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.4) * 0.15;
                setActorBubble(farmerActor, 'Descansando após o almoço 😌🌳', 'speech');
              }
            }
          } else {
          if (farmerActor.morningProp) clearHeldProps();
          farmerActor.g.position.y = 0;
          // Modo autônomo normal do fazendeiro (caminhada natural e animada)
          farmerActor.timer -= dt;
          if (farmerActor.timer <= 0 && farmerActor.mode !== 'carry_poop_compost' && (!hasPen || farmerActor.g.position.x > -half + 0.35)) {
            const living = petGroups.filter(x => !x.dead);
            const lonelyPet = living.find(x => (x.interaction < 80 || x.sad) && x.mode !== 'sleep');
            const hungryPet = living.find(x => x.hunger < 80);
            farmerActor.stuckTime = 0;
            farmerActor.lastGoalDist = undefined;
            farmerActor.actionElapsed = 0;
            farmerActor.targetPetId = undefined;

            if (poopList.length > 0) {
              const pp = poopList[0];
              const cleanTarget = findClearSpotNear(pp.x, pp.z, 0.45, 'hay');
              farmerActor.mode = 'clean_poop';
              farmerActor.targetPoop = pp;
              farmerActor.tx = cleanTarget.x;
              farmerActor.tz = cleanTarget.z;
              farmerActor.timer = 6.0;
              farmerActor.speechLine = hasCompost
                ? ['Coletando p/ composteira! ♻️', 'Levando à composteira!'][Math.floor(Math.random() * 2)]
                : ['Limpando o cercado! 🧹', 'Deixando tudo limpo!'][Math.floor(Math.random() * 2)];
            } else if (hayMessy && hasHay) {
              const forkTarget = findClearSpotNear(hayPos.x - 0.8 * obsScale, hayPos.z - 0.6 * obsScale, 0.45, 'hay');
              farmerActor.mode = 'fork';
              farmerActor.tx = forkTarget.x;
              farmerActor.tz = forkTarget.z;
              farmerActor.timer = 4.2;
              farmerActor.speechLine = ['Arrumando a palha! 🌾', 'Cama fofinha de novo!'][Math.floor(Math.random() * 2)];
            } else if (lonelyPet) {
              const petSpot = findClearSpotNear(lonelyPet.g.position.x, lonelyPet.g.position.z, 0.45, 'hay');
              farmerActor.mode = 'pet_interact';
              farmerActor.targetPetId = lonelyPet.id;
              farmerActor.tx = petSpot.x;
              farmerActor.tz = petSpot.z;
              farmerActor.timer = 4.2;
              farmerActor.speechLine = ['Carinho pra você! 💚', 'Estou aqui, amiguinho!'][Math.floor(Math.random() * 2)];
            } else if (hungryPet && hasFood && foodLevelRef.current > 5) {
              const feedSpot = findClearSpotNear(foodPos.x, foodPos.z + 1.05 * obsScale, 0.45);
              farmerActor.mode = 'feed';
              farmerActor.tx = feedSpot.x;
              farmerActor.tz = feedSpot.z;
              farmerActor.timer = 3.8;
              farmerActor.speechLine = ['Repondo a ração! 🥣', 'Comida fresquinha!'][Math.floor(Math.random() * 2)];
            } else if (living.length > 0 && Math.random() < 0.55) {
              const targetPet = living[Math.floor(Math.random() * living.length)];
              const petSpot = findClearSpotNear(targetPet.g.position.x, targetPet.g.position.z, 0.45, 'hay');
              farmerActor.mode = 'pet_interact';
              farmerActor.targetPetId = targetPet.id;
              farmerActor.tx = petSpot.x;
              farmerActor.tz = petSpot.z;
              farmerActor.timer = 3.8 + Math.random() * 1.5;
              farmerActor.speechLine = visitorNameRef.current
                ? [`Bem-vindo, ${visitorNameRef.current}! 🤠`, 'Olha como ele é esperto!', 'Fique à vontade no rancho! 💚'][Math.floor(Math.random() * 3)]
                : (dayNightRef.current?.isSleepingHours ? ['Boa noite, amiguinhos! 🌙', 'Durmam bem! 💤'][Math.floor(Math.random() * 2)] : ['Que fofura! 💚', 'Tudo em ordem por aqui!', 'Você é demais! 🐾'][Math.floor(Math.random() * 3)]);
            } else {
              const p = placeAt();
              farmerActor.mode = 'stroll'; farmerActor.tx = p.x; farmerActor.tz = p.z; farmerActor.timer = 3.2 + Math.random() * 2.0;
              farmerActor.speechLine = undefined;
            }
          }
          const isCompostTrip = farmerActor.mode === 'carry_poop_compost';
          const gateXAuto = -half;
          let autoGoalX = farmerActor.tx;
          let autoGoalZ = farmerActor.tz;
          let crossingGate = false;
          if (hasPen) {
            const insideA = farmerActor.g.position.x > gateXAuto + 0.1;
            const destInsideA = farmerActor.tx > gateXAuto + 0.1;
            if (insideA && !destInsideA) {
              crossingGate = true;
              if (Math.abs(farmerActor.g.position.z) > 0.75) { autoGoalX = gateXAuto + 1.05; autoGoalZ = 0; }
              else { autoGoalX = gateXAuto - 0.95; autoGoalZ = 0; }
            } else if (!insideA && destInsideA) {
              crossingGate = true;
              if (Math.abs(farmerActor.g.position.z) > 0.75) { autoGoalX = gateXAuto - 0.95; autoGoalZ = 0; }
              else { autoGoalX = gateXAuto + 1.05; autoGoalZ = 0; }
            }
          }
          const fdx = autoGoalX - farmerActor.g.position.x;
          const fdz = autoGoalZ - farmerActor.g.position.z;
          const fdist = Math.hypot(fdx, fdz);
          const interactPet = farmerActor.targetPetId ? petGroups.find(p => p.id === farmerActor!.targetPetId) : null;
          const closeToTargetPet = Boolean(
            farmerActor.mode === 'pet_interact' &&
            interactPet &&
            Math.hypot(interactPet.g.position.x - farmerActor.g.position.x, interactPet.g.position.z - farmerActor.g.position.z) <= 1.48
          );
          const closeToPoop = Boolean(
            farmerActor.mode === 'clean_poop' &&
            farmerActor.targetPoop &&
            Math.hypot(farmerActor.targetPoop.x - farmerActor.g.position.x, farmerActor.targetPoop.z - farmerActor.g.position.z) <= 1.55
          );
          const fMoving = (fdist > 0.34 && !closeToTargetPet && !closeToPoop) || crossingGate;
          if (fMoving) {
            farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, isCompostTrip ? 4.0 : 3.2, 0.16);
            let fvx = fdx / Math.max(0.01, fdist);
            let fvz = fdz / Math.max(0.01, fdist);
            // Reduz repulsão de pets quando o fazendeiro está indo cumprir tarefa, e desliga se estiver tentando desviar!
            if (farmerActor.stuckTime <= 0.25) {
              const isTaskMode = farmerActor.mode !== 'stroll';
              const fMinDist = isTaskMode ? 0.68 : 1.05;
              const pushWeight = isTaskMode ? 0.35 : 0.85;
              for (const pg of petGroups) {
                if (pg.dead) continue;
                if (pg.id === farmerActor.targetPetId) continue;
                const ox = farmerActor.g.position.x - pg.g.position.x;
                const oz = farmerActor.g.position.z - pg.g.position.z;
                const od = Math.hypot(ox, oz);
                if (od > 0.001 && od < fMinDist) {
                  const push = (fMinDist - od) / fMinDist;
                  fvx += (ox / od) * push * pushWeight - (oz / od) * push * 0.45;
                  fvz += (oz / od) * push * pushWeight + (ox / od) * push * 0.45;
                }
              }
            }
            if (farmerActor.stuckTime > 0.28) {
              const side = farmerActor.stuckSide;
              const tx = -fvz * side;
              const tz = fvx * side;
              fvx = fvx * 0.35 + tx * 0.85;
              fvz = fvz * 0.35 + tz * 0.85;
            }
            const fvLen = Math.hypot(fvx, fvz) || 1;
            fvx /= fvLen; fvz /= fvLen;
            const step = Math.min(Math.max(0.05, fdist), farmerActor.curSpeed * dt);
            const rawFX = farmerActor.g.position.x + fvx * step;
            const rawFZ = farmerActor.g.position.z + fvz * step;
            const nextF = crossingGate
              ? { x: rawFX, z: rawFZ }
              : resolveStaticCollision(rawFX, rawFZ, 0.42, isCompostTrip || farmerActor.g.position.x < -half, (farmerActor.mode === 'pet_interact' || farmerActor.mode === 'clean_poop' || farmerActor.mode === 'fork' || farmerActor.stuckTime > 0.2) ? 'hay' : undefined);
            const nextDist = Math.hypot(autoGoalX - nextF.x, autoGoalZ - nextF.z);
            const distImproved = (farmerActor.lastGoalDist ?? 999) - nextDist;
            if (!crossingGate && step > 0.005 && distImproved < step * 0.18) {
              farmerActor.stuckTime += dt;
              if (farmerActor.stuckTime > 0.85) {
                farmerActor.stuckTime = 0;
                farmerActor.lastGoalDist = undefined;
                farmerActor.stuckSide = -farmerActor.stuckSide;
                if (fdist < 2.2 && (farmerActor.mode === 'pet_interact' || farmerActor.mode === 'clean_poop' || farmerActor.mode === 'fork' || farmerActor.mode === 'feed')) {
                  farmerActor.tx = nextF.x;
                  farmerActor.tz = nextF.z;
                } else if (!isCompostTrip) {
                  const np = placeAt();
                  farmerActor.mode = 'stroll';
                  farmerActor.tx = np.x;
                  farmerActor.tz = np.z;
                  farmerActor.timer = 2.0;
                }
              }
            } else {
              farmerActor.stuckTime = Math.max(0, farmerActor.stuckTime - dt * 1.5);
              farmerActor.lastGoalDist = nextDist;
            }
            farmerActor.g.position.x = nextF.x;
            farmerActor.g.position.z = nextF.z;
            farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(fvx, fvz), 0.16);
            farmerActor.g.rotation.y = farmerActor.yaw;
            farmerActor.phase += dt * 10;
            const a = Math.sin(farmerActor.phase) * 0.65;
            farmerActor.po.skin.leftLeg.rotation.x = a;
            farmerActor.po.skin.rightLeg.rotation.x = -a;
            farmerActor.po.skin.leftArm.rotation.x = -a * 0.78;
            farmerActor.po.skin.rightArm.rotation.x = a * 0.78;
            setActorBubble(farmerActor, isCompostTrip ? '♻️💩' : farmerActor.mode === 'clean_poop' ? '🧹' : farmerActor.mode === 'fork' ? '🌾' : farmerActor.mode === 'feed' ? '🥣' : null, 'thought');
          } else {
            farmerActor.stuckTime = 0;
            farmerActor.lastGoalDist = undefined;
            farmerActor.actionElapsed += dt;
            farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 0, 0.2);
            try { farmerActor.po.skin.resetJoints(); } catch { /* noop */ }
            if (farmerActor.mode === 'clean_poop') {
              farmerActor.po.skin.rightArm.rotation.x = -0.65 + Math.sin(t * 10) * 0.55;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Limpando! 🧹', 'speech');
              if (farmerActor.targetPoop) {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(farmerActor.targetPoop.x - farmerActor.g.position.x, farmerActor.targetPoop.z - farmerActor.g.position.z), 0.16);
                farmerActor.g.rotation.y = farmerActor.yaw;
                const idxP = poopList.indexOf(farmerActor.targetPoop);
                if (idxP !== -1 && farmerActor.actionElapsed >= 0.75) {
                  scene.remove(farmerActor.targetPoop.mesh);
                  poopList.splice(idxP, 1);
                  farmerActor.targetPoop = null;
                  farmerActor.actionElapsed = 0;
                  onPetCleanRef.current?.();
                  if (hasCompost) {
                    const bucketMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.26), new THREE.MeshStandardMaterial({ color: 0x5c3a1a }));
                    farmerActor.heldItemGroup.add(bucketMesh);
                    farmerActor.mode = 'carry_poop_compost';
                    farmerActor.tx = compostPos.x;
                    farmerActor.tz = compostPos.z + 1.15 * obsScale;
                    farmerActor.timer = 11.0;
                  } else {
                    farmerActor.mode = 'stroll';
                    farmerActor.timer = 2.0;
                  }
                }
              }
            } else if (farmerActor.mode === 'carry_poop_compost') {
              while (farmerActor.heldItemGroup.children.length > 0) {
                farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
              }
              onCompostDepositRef.current?.('poop', 1);
              setActorBubble(farmerActor, 'Depositado na Composteira! ♻️', 'speech');
              farmerActor.mode = 'stroll';
              farmerActor.tx = Math.max(-penLimit + 1, -2.5);
              farmerActor.tz = 0;
              farmerActor.timer = 2.0;
            } else if (farmerActor.mode === 'fork') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(hayPos.x - farmerActor.g.position.x, hayPos.z - farmerActor.g.position.z), 0.14);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.7 + Math.sin(t * 9) * 0.5;
              farmerActor.po.skin.leftArm.rotation.x = -0.45 + Math.sin(t * 9) * 0.35;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Arrumando a palha! 🌾', 'speech');
              if (hayMessy && farmerActor.timer < 2.6) {
                hayMessy = false;
                onHayTidiedRef.current?.();
              }
            } else if (farmerActor.mode === 'feed') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(foodPos.x - farmerActor.g.position.x, foodPos.z - farmerActor.g.position.z), 0.14);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.po.skin.rightArm.rotation.x = -0.6 + Math.sin(t * 8) * 0.35;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Ração fresquinha! 🥣', 'speech');
            } else if (farmerActor.mode === 'pet_interact') {
              if (interactPet) {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(interactPet.g.position.x - farmerActor.g.position.x, interactPet.g.position.z - farmerActor.g.position.z), 0.16);
                farmerActor.g.rotation.y = farmerActor.yaw;
              }
              farmerActor.po.skin.rightArm.rotation.x = -0.8 + Math.sin(t * 9) * 0.25;
              setActorBubble(farmerActor, farmerActor.speechLine || 'Que fofura! 💚', 'speech');
            } else {
              setActorBubble(farmerActor, Math.sin(t * 0.6) > 0.3 ? '🦋' : '👀', 'thought');
            }
          }
          }
        }
      }

      // ---- CUIDADOR CONTRATADO (NPC em bloco operando pelo expediente & traços; substituto entra se titular de licença!) ----
      const primaryCaretaker = activeCaretakerRef.current;
      const curCaretaker = resolveWorkingCaretakerNpc(primaryCaretaker);
      const curCareInjKey = JSON.stringify(curCaretaker?.injuries || []);
      if (curCaretaker && !caretakerLoading && (!caretakerActor || caretakerActor.id !== curCaretaker.id || caretakerActor.injuriesKey !== curCareInjKey)) {
        caretakerLoading = true;
        if (caretakerActor) {
          try { scene.remove(caretakerActor.g); } catch {}
          caretakerActor = null;
        }
        (async () => {
          try {
            const cPo: any = new PlayerObject();
            cPo.skin.modelType = curCaretaker.gender === 'female' ? 'slim' : 'default';
            const rawSk = await generateMinecraftSkinUrl(curCaretaker.avatarConfig);
            if (rawSk && !disposed) {
              const tl = new THREE.TextureLoader();
              const tex: any = await new Promise((res, rej) => tl.load(rawSk, res, undefined, rej));
              if (tex && !disposed) {
                tex.colorSpace = (THREE as any).SRGBColorSpace;
                tex.magFilter = THREE.NearestFilter;
                tex.minFilter = THREE.NearestFilter;
                cPo.skin.map = tex;
              }
            }
            if (disposed) return;
            if (curCaretaker.injuries?.length) {
              attachHumanInjuries(cPo, curCaretaker.injuries);
            }
            const bb = new THREE.Box3().setFromObject(cPo);
            const sz = new THREE.Vector3(); bb.getSize(sz);
            const sc = 1.85 / Math.max(0.001, sz.y);
            cPo.scale.setScalar(sc);
            cPo.position.y = -bb.min.y * sc;
            cPo.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });

            const cg = new THREE.Group();
            cg.add(cPo);
            const subTag = primaryCaretaker?.medicalLeave ? ` (Subst.)` : '';
            const nameBadge = drawBadgeCanvas(`🧑‍🌾 ${curCaretaker.name}${subTag}`, primaryCaretaker?.medicalLeave ? '#f59e0b' : '#10b981');
            const nameSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameBadge.tex, transparent: true, depthTest: false }));
            nameSpr.scale.set((nameBadge.w / nameBadge.h) * 0.34, 0.34, 1);
            nameSpr.position.set(0, 2.22, 0);
            nameSpr.renderOrder = 26;
            cg.add(nameSpr);

            const cBubble = makeBubbleSprite();
            cBubble.position.set(0, 2.68, 0);
            cg.add(cBubble);

            const st0 = getCaretakerWorkStatus(primaryCaretaker || curCaretaker, getRealUtcMs());
            cg.position.set(2.4, 0, st0.onDuty ? 1.5 : penLimit + 5.8);
            cg.visible = st0.onDuty;
            scene.add(cg);

            caretakerActor = {
              id: curCaretaker.id,
              injuriesKey: curCareInjKey,
              g: cg,
              po: cPo,
              bubble: cBubble,
              tx: 1.5,
              tz: 1.2,
              yaw: Math.PI,
              phase: 0,
              taskTimer: 1.5,
              taskKind: 'idle',
              speechLine: st0.onDuty ? 'Estou cuidando de tudo! 💪' : undefined,
              wasOnDuty: st0.onDuty,
            };
          } catch { /* noop */ }
          caretakerLoading = false;
        })();
      } else if (!curCaretaker && caretakerActor) {
        try { scene.remove(caretakerActor.g); } catch {}
        caretakerActor = null;
      }

      if (caretakerActor && curCaretaker) {
        const cSt = getCaretakerWorkStatus(primaryCaretaker || curCaretaker, realNowMs);
        const setCBubble = (text: string | null, kind: 'thought' | 'speech' = 'speech') => {
          if (!caretakerActor) return;
          if (!text) { caretakerActor.bubble.visible = false; caretakerActor.lastBubbleKey = undefined; return; }
          const key = `${kind}:${text}`;
          if (caretakerActor.lastBubbleKey === key) { caretakerActor.bubble.visible = true; return; }
          caretakerActor.lastBubbleKey = key;
          const { tex, w, h } = drawBubbleCanvas(text, kind);
          const m = caretakerActor.bubble.material as THREE.SpriteMaterial;
          m.map?.dispose();
          m.map = tex; m.needsUpdate = true;
          caretakerActor.bubble.scale.set((w / h) * (kind === 'thought' ? 0.54 : 0.48), kind === 'thought' ? 0.54 : 0.48, 1);
          caretakerActor.bubble.visible = true;
        };

        if (cSt.onDuty) {
          if (!caretakerActor.wasOnDuty) {
            caretakerActor.wasOnDuty = true;
            caretakerActor.g.visible = true;
            caretakerActor.g.position.set(1.8, 0, penLimit + 5.6);
            caretakerActor.tx = 1.2;
            caretakerActor.tz = 1.0;
            caretakerActor.taskKind = 'arriving';
            caretakerActor.taskTimer = 2.6;
            caretakerActor.speechLine = cSt.isLateType ? 'Opa, cheguei! 😅' : 'Bom dia! Hora de cuidar dos bichos! ☀️';
          }
          caretakerActor.g.visible = true;
          caretakerActor.taskTimer -= dt;
          if (caretakerActor.taskTimer <= 0) {
            // Decide próxima tarefa conforme traços e necessidades
            const forgot = Math.random() < cSt.skipChance;
            if (cSt.isLazy && Math.random() < 0.42) {
              caretakerActor.taskKind = 'slack';
              caretakerActor.taskTimer = 4.2 + Math.random() * 2.5;
              caretakerActor.tx = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
              caretakerActor.tz = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
              caretakerActor.speechLine = Math.random() < 0.5 ? '☕ Fazendo uma pausa...' : '🥱 Já já eu continuo...';
            } else if (!forgot) {
              const orphan = petGroups.find(p => !p.dead && p.isOrphan && (p.hunger < 76 || p.thirst < 76));
              const hungryPet = petGroups.find(p => !p.dead && !p.isDependentBaby && p.hunger < 65);
              const thirstyPet = petGroups.find(p => !p.dead && !p.isDependentBaby && p.thirst < 65);
              const dirtyPet = petGroups.find(p => !p.dead && p.hygiene < 58);
              const lonelyPet = petGroups.find(p => !p.dead && (p.interaction < 68 || p.sad));
              const unwateredCrop = (cropSlotsRef.current || []).find((s, idx) => hasHorta && idx < hortaSlotsCount && s.state === 'planted' && !s.watered);

              if (orphan) {
                caretakerActor.taskKind = 'bottle_orphan';
                caretakerActor.targetPetId = orphan.id;
                caretakerActor.tx = orphan.g.position.x + 0.7;
                caretakerActor.tz = orphan.g.position.z + 0.5;
                caretakerActor.taskTimer = 5.5;
                caretakerActor.speechLine = `🍼 Cuidando de ${orphan.name}!`;
              } else if (poopList.length > 0) {
                const pp = poopList[0];
                caretakerActor.taskKind = 'clean_poop';
                caretakerActor.tx = pp.x;
                caretakerActor.tz = pp.z;
                caretakerActor.taskTimer = 5.0;
                caretakerActor.speechLine = '🧹 Limpando o curral!';
              } else if (hasFood && foodLevelRef.current < 48) {
                caretakerActor.taskKind = 'refill_food';
                caretakerActor.tx = foodPos.x;
                caretakerActor.tz = foodPos.z + 0.9;
                caretakerActor.taskTimer = 4.8;
                caretakerActor.speechLine = '🍽️ Abastecendo o cocho!';
              } else if (hasWater && waterLevelRef.current < 48) {
                caretakerActor.taskKind = 'refill_water';
                caretakerActor.tx = waterPos.x;
                caretakerActor.tz = waterPos.z + 0.9;
                caretakerActor.taskTimer = 4.8;
                caretakerActor.speechLine = '💧 Enchendo bebedouro!';
              } else if (hungryPet) {
                caretakerActor.taskKind = 'feed_pet';
                caretakerActor.targetPetId = hungryPet.id;
                caretakerActor.tx = hungryPet.g.position.x + 0.8;
                caretakerActor.tz = hungryPet.g.position.z + 0.5;
                caretakerActor.taskTimer = 5.0;
                caretakerActor.speechLine = `🍖 Alimentando ${hungryPet.name}!`;
              } else if (thirstyPet) {
                caretakerActor.taskKind = 'water_pet';
                caretakerActor.targetPetId = thirstyPet.id;
                caretakerActor.tx = thirstyPet.g.position.x + 0.8;
                caretakerActor.tz = thirstyPet.g.position.z + 0.5;
                caretakerActor.taskTimer = 5.0;
                caretakerActor.speechLine = `💧 Dando água para ${thirstyPet.name}!`;
              } else if (dirtyPet && hasBath) {
                caretakerActor.taskKind = 'bath_pet';
                caretakerActor.targetPetId = dirtyPet.id;
                caretakerActor.tx = dirtyPet.g.position.x + 0.8;
                caretakerActor.tz = dirtyPet.g.position.z + 0.5;
                caretakerActor.taskTimer = 5.2;
                caretakerActor.speechLine = `🛁 Limpando ${dirtyPet.name}!`;
              } else if (lonelyPet) {
                caretakerActor.taskKind = 'interact_pet';
                caretakerActor.targetPetId = lonelyPet.id;
                caretakerActor.tx = lonelyPet.g.position.x + 0.8;
                caretakerActor.tz = lonelyPet.g.position.z + 0.5;
                caretakerActor.taskTimer = 4.8;
                caretakerActor.speechLine = `💛 Acalmando ${lonelyPet.name}!`;
              } else if (hayMessy && hasHay) {
                caretakerActor.taskKind = 'tidy_hay';
                caretakerActor.tx = hayPos.x - 0.9;
                caretakerActor.tz = hayPos.z + 0.6;
                caretakerActor.taskTimer = 4.5;
                caretakerActor.speechLine = '🌾 Arrumando a palha!';
              } else if (unwateredCrop) {
                const wp = slotWorld(unwateredCrop.index);
                caretakerActor.taskKind = 'water_crop';
                caretakerActor.targetSlotIndex = unwateredCrop.index;
                caretakerActor.tx = wp.x;
                caretakerActor.tz = wp.z + 0.7;
                caretakerActor.taskTimer = 5.5;
                caretakerActor.speechLine = `🌱 Regando lote #${unwateredCrop.index + 1}!`;
              } else {
                caretakerActor.taskKind = 'idle';
                caretakerActor.tx = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                caretakerActor.tz = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                caretakerActor.taskTimer = 4.0;
                caretakerActor.speechLine = 'Tudo em ordem no rancho! ✅';
              }
            } else {
              caretakerActor.taskKind = 'idle';
              caretakerActor.tx = (Math.random() - 0.5) * 3;
              caretakerActor.tz = (Math.random() - 0.5) * 3;
              caretakerActor.taskTimer = 4.5;
              caretakerActor.speechLine = '🤯 Ih, esqueci o que ia fazer...';
            }
          }

          const cdx = caretakerActor.tx - caretakerActor.g.position.x;
          const cdz = caretakerActor.tz - caretakerActor.g.position.z;
          const cdist = Math.hypot(cdx, cdz);
          if (cdist > 0.55) {
            const spd = 3.1 * cSt.speedMult;
            const cvx = cdx / cdist;
            const cvz = cdz / cdist;
            const stepC = Math.min(cdist, spd * dt);
            caretakerActor.g.position.x += cvx * stepC;
            caretakerActor.g.position.z += cvz * stepC;
            caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(cvx, cvz), 0.16);
            caretakerActor.g.rotation.y = caretakerActor.yaw;
            caretakerActor.g.rotation.z = cSt.hasMissingLeg ? Math.sin(t * 7.5) * 0.08 : THREE.MathUtils.lerp(caretakerActor.g.rotation.z, 0, 0.2);
            caretakerActor.phase += dt * 9 * cSt.speedMult;
            const ca = Math.sin(caretakerActor.phase) * 0.6;
            caretakerActor.po.skin.leftLeg.rotation.x = ca;
            caretakerActor.po.skin.rightLeg.rotation.x = -ca;
            caretakerActor.po.skin.leftArm.rotation.x = -ca * 0.75;
            caretakerActor.po.skin.rightArm.rotation.x = ca * 0.75;
            setCBubble(caretakerActor.speechLine || null, 'speech');
          } else {
            try { caretakerActor.po.skin.resetJoints(); } catch {}
            caretakerActor.po.skin.rightArm.rotation.x = -0.7 + Math.sin(t * 9) * 0.35;
            setCBubble(caretakerActor.speechLine || null, 'speech');
            // Executa o efeito da tarefa ao chegar no ponto!
            const tk = caretakerActor.taskKind;
            if (tk && tk !== 'idle' && tk !== 'slack' && tk !== 'arriving' && tk !== 'leaving') {
              if (tk === 'clean_poop' && poopList.length > 0) {
                const rm = poopList.shift();
                if (rm) scene.remove(rm.mesh);
                onPetCleanRef.current?.();
                onCaretakerActionRef.current?.({ kind: 'clean_poop', bonusMult: cSt.careBonusMult });
              } else if (tk === 'tidy_hay') {
                hayMessy = false;
                onCaretakerActionRef.current?.({ kind: 'tidy_hay', bonusMult: cSt.careBonusMult });
              } else {
                const isPetTask = ['feed_pet', 'water_pet', 'interact_pet', 'bath_pet', 'bottle_orphan'].includes(tk);
                let bittenByAnimal: string | undefined;
                if (isPetTask && caretakerActor.targetPetId && realNowMs - (caretakerActor.lastBiteCheckAt || 0) > 45000) {
                  caretakerActor.lastBiteCheckAt = realNowMs;
                  const targetPet = petGroups.find(p => p.id === caretakerActor!.targetPetId);
                  if (targetPet && !targetPet.dead) {
                    const agitated = targetPet.angry || targetPet.sad || targetPet.hunger < 25;
                    const biteProb = Math.min(0.18, 0.025 * cSt.biteRiskMult * (agitated ? 2.2 : 1.0));
                    if (Math.random() < biteProb) {
                      bittenByAnimal = targetPet.name || 'animal';
                      playPetSound(targetPet, 'attack', 0.65, 1500, true);
                      setActorBubble(targetPet, '💢🦷', 'thought');
                      caretakerActor.speechLine = 'Ai! Fui mordido(a)! 🤕';
                      setCBubble(caretakerActor.speechLine, 'speech');
                    }
                  }
                }
                onCaretakerActionRef.current?.({
                  kind: tk as any,
                  petId: caretakerActor.targetPetId,
                  slotIndex: caretakerActor.targetSlotIndex,
                  bonusMult: cSt.careBonusMult,
                  bittenByAnimal,
                });
              }
              caretakerActor.taskKind = 'idle';
              caretakerActor.taskTimer = cSt.isLazy ? 3.5 : 1.6;
            }
          }
        } else {
          // Fora do expediente: vai embora quando os bichos dormem (ou sai cedo se for menos eficiente)
          if (caretakerActor.g.visible) {
            caretakerActor.speechLine = cSt.isLateType ? 'Saindo mais cedo hoje! 👋' : 'Bichos dormindo, até amanhã! 🌙';
            setCBubble(caretakerActor.speechLine, 'speech');
            const exitX = 2.4;
            const exitZ = penLimit + 6.2;
            const edx = exitX - caretakerActor.g.position.x;
            const edz = exitZ - caretakerActor.g.position.z;
            const edist = Math.hypot(edx, edz);
            if (edist > 0.45) {
              const stepE = Math.min(edist, 3.0 * dt);
              caretakerActor.g.position.x += (edx / edist) * stepE;
              caretakerActor.g.position.z += (edz / edist) * stepE;
              caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(edx, edz), 0.16);
              caretakerActor.g.rotation.y = caretakerActor.yaw;
              caretakerActor.phase += dt * 9;
              const ca = Math.sin(caretakerActor.phase) * 0.6;
              caretakerActor.po.skin.leftLeg.rotation.x = ca;
              caretakerActor.po.skin.rightLeg.rotation.x = -ca;
            } else {
              caretakerActor.g.visible = false;
              caretakerActor.wasOnDuty = false;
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
            mode: (farmerActor.mode === 'care_script' || farmerActor.mode === 'carry_poop_compost') ? 'stroll' : farmerActor.mode,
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
  }, [petIdsKey, hasFood, hasWater, hasHay, penLevel, hasBath, hasHorta, hortaSlotsCount, hasStock, hasCompost, hasBreeding, seasonId, weatherCondition, playerCfgKey]);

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
