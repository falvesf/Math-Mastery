import { useEffect, useRef, type MutableRefObject } from 'react';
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
import { getCaretakerWorkStatus, isCaretakerIntroduced, resolveWorkingCaretakerNpc, type RanchCaretakerNpc } from '../lib/ranchCaretakers';
import {
  petGenderTerms, pickCaretakerMorningLine, pickCaretakerNightLine,
  pickCaretakerTaskLine, pickFarmerAffectionLine, pickFarmerGreeting, pickFarmerWatchPhrase,
} from '../lib/ranchSpeech';
import { playSound } from '../lib/audioBank';
import { getSafeUrl } from '../lib/utils';

export interface RanchPetView {
  id: string;
  name: string;
  hasCustomName?: boolean;
  gender?: 'male' | 'female';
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
  canHerd?: boolean; // Animal de pastoreio (cão pastor)
  isNeighborStray?: boolean; // Animal perdido de outro rancho vagando fora do cercado
  strayOwnerName?: string;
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

export interface RanchLiveBridge {
  ownerOnline: boolean;
  remotePeers: Array<{ uid: string; name: string; role: 'owner' | 'visitor'; avatarConfig?: any }>;
  hostSnapshot: any | null;
  visitorStates: Record<string, { x: number; z: number; yaw: number; moving: boolean; actionText?: string; ts: number }>;
  leavingUids: Set<string>;
  chatBubbles: Array<{ senderUid: string; role: 'owner' | 'visitor'; text: string; expiresAt: number }>;
  onEmitHostState?: (snapshot: any) => void;
  onEmitVisitorState?: (state: { x: number; z: number; yaw: number; moving: boolean; actionText?: string }) => void;
}
export type RanchCareCommand =
  | { id: string; kind: 'feed'; petId: string; foodTitle: string; foodImageUrl?: string; feedHours: number; isFavorite?: boolean; userItemId: string; fromStock?: boolean }
  | { id: string; kind: 'bottle_feed'; petId: string }
  | { id: string; kind: 'water'; petId: string }
  | { id: string; kind: 'interact'; petId: string }
  | { id: string; kind: 'bath'; petId: string }
  | { id: string; kind: 'refuse'; petId: string; reason: string; dropsRel?: boolean }
  | { id: string; kind: 'refill_water'; via: 'pump' | 'item'; waterTitle?: string; userItemId?: string }
  | { id: string; kind: 'farm'; slotIndex: number; farmAction: 'till' | 'plant' | 'water' | 'fertilize' | 'harvest' | 'clear_spoiled'; seedTitle?: string; seedImageUrl?: string; plantVisualType?: PlantVisualType };

interface Ranch3DProps {
  pets: RanchPetView[];
  waterLevel: number; // 0..100
  foodLevel?: number; // 0..100
  hayFreshness?: number; // 0..100 conforto/estado da palha
  activeCaretaker?: RanchCaretakerNpc | null;
  hasFood?: boolean;
  hasWater?: boolean;
  hasWaterPump?: boolean;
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
  visitorMode?: boolean;
  visitorSelf?: { uid: string; name: string; avatarConfig?: any } | null;
  leavingSelf?: boolean;
  liveBridgeRef?: MutableRefObject<RanchLiveBridge>;
  visitorName?: string | null;
  sessionOwnerId?: string | null;
  cropSlots?: CropPlotSlot[];
  farmingLevel?: number;
  harvestStockCount?: number;
  compostCount?: number;
  fertilizerCount?: number;
  gateOpen?: boolean;
  herdTriggerId?: string | null;
  cameraFocus?: 'ranch' | 'crops' | 'overview';
  careCommand?: RanchCareCommand | null;
  onSelectPet?: (id: string) => void;
  onGateStateChange?: (open: boolean) => void;
  onToggleGateClick?: () => void;
  onCropEatenByPet?: (slotIndex: number, petId: string) => void;
  onPetDrink?: (petId: string) => void;
  onPetEat?: (petId: string) => void;
  onPetSleep?: (petId: string) => void;
  onPetSleepTick?: (petId: string, deltaEnergy: number) => void;
  onPetSocialTick?: (petId: string, deltaInteraction: number) => void;
  onPetNurseTick?: (babyId: string, motherId: string) => void;
  onHayTidied?: () => void;
  onCaretakerAction?: (action: {
    kind: 'feed_pet' | 'water_pet' | 'interact_pet' | 'bath_pet' | 'bottle_orphan' | 'refill_food' | 'refill_water' | 'clean_poop' | 'tidy_hay' | 'water_crop' | 'harvest_crop' | 'clear_spoiled';
    petId?: string;
    slotIndex?: number;
    bonusMult: number;
    bittenByAnimal?: string;
  }) => void;
  onCaretakerIntroduced?: () => void;
  onAutoOutfitChange?: (workOutfit: boolean) => void;
  onPetPoop?: (petId: string) => void;
  onPetClean?: () => void;
  onCompostDeposit?: (kind: 'poop' | 'spoiled', qty: number) => void;
  onPetMentored?: (mentorId: string, pupilId: string) => void;
  onCareStep?: (petId: string, stat: 'hunger' | 'thirst' | 'interaction' | 'hygiene', delta: number) => void;
  onCareComplete?: (cmd: RanchCareCommand) => void;
  onCropSlotClick?: (slotIndex: number) => void;
  onWaterActionClick?: (kind: 'water_pump' | 'water_trough') => void;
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
  const isEmojiOnly = Array.from(text).length <= 3 && !/[a-zA-Z0-9]/.test(text);
  const font = isEmojiOnly ? 34 : 19;
  const fontSpec = `bold ${font}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  ctx0.font = fontSpec;

  const maxLineW = 260;
  const lines: string[] = [];
  if (isEmojiOnly || ctx0.measureText(text).width <= maxLineW) {
    lines.push(text);
  } else {
    const words = text.split(/\s+/);
    let cur = '';
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (ctx0.measureText(cand).width <= maxLineW) {
        cur = cand;
      } else {
        if (cur) lines.push(cur);
        cur = w;
        if (lines.length >= 2) { cur = `${cur}…`; break; }
      }
    }
    if (cur && lines.length < 3) lines.push(cur);
  }

  const maxMeasured = Math.max(...lines.map(l => Math.ceil(ctx0.measureText(l).width)), 36);
  const padX = isEmojiOnly ? 18 : 20;
  const lineH = font + 6;
  const bw = Math.max(isEmojiOnly ? 68 : 112, Math.min(300, maxMeasured + padX * 2));
  const bh = isEmojiOnly ? 52 : Math.max(42, lines.length * lineH + 18);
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

  ctx.font = fontSpec;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const startY = y + bh / 2 - ((lines.length - 1) * lineH) / 2 + 1;
  lines.forEach((ln, i) => ctx.fillText(ln, x + bw / 2, startY + i * lineH));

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
  hasWaterPump = false,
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
  visitorMode = false,
  visitorSelf = null,
  leavingSelf = false,
  liveBridgeRef,
  visitorName = null,
  sessionOwnerId = null,
  cropSlots = [],
  farmingLevel = 1,
  harvestStockCount = 0,
  compostCount = 0,
  fertilizerCount = 0,
  gateOpen = false,
  herdTriggerId = null,
  cameraFocus = 'ranch',
  careCommand = null,
  onSelectPet,
  onGateStateChange,
  onToggleGateClick,
  onCropEatenByPet,
  onPetDrink,
  onPetEat,
  onPetSleep,
  onPetSleepTick,
  onPetSocialTick,
  onPetNurseTick,
  onHayTidied,
  onCaretakerAction,
  onCaretakerIntroduced,
  onAutoOutfitChange,
  onPetPoop,
  onPetClean,
  onCompostDeposit,
  onPetMentored,
  onCareStep,
  onCareComplete,
  onCropSlotClick,
  onWaterActionClick,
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
  const visitorModeRef = useRef(visitorMode);
  visitorModeRef.current = visitorMode;
  const visitorSelfRef = useRef(visitorSelf);
  visitorSelfRef.current = visitorSelf;
  const leavingSelfRef = useRef(leavingSelf);
  leavingSelfRef.current = leavingSelf;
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
  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;
  const herdActiveRef = useRef<{ active: boolean; closeOnDone: boolean }>({ active: false, closeOnDone: false });
  const lastHerdTriggerRef = useRef<string | null>(null);
  useEffect(() => {
    if (herdTriggerId && herdTriggerId !== lastHerdTriggerRef.current) {
      lastHerdTriggerRef.current = herdTriggerId;
      herdActiveRef.current = { active: true, closeOnDone: true };
    }
  }, [herdTriggerId]);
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
  const onGateStateChangeRef = useRef(onGateStateChange); onGateStateChangeRef.current = onGateStateChange;
  const onToggleGateClickRef = useRef(onToggleGateClick); onToggleGateClickRef.current = onToggleGateClick;
  const onCropEatenByPetRef = useRef(onCropEatenByPet); onCropEatenByPetRef.current = onCropEatenByPet;
  const onPetDrinkRef = useRef(onPetDrink); onPetDrinkRef.current = onPetDrink;
  const onPetEatRef = useRef(onPetEat); onPetEatRef.current = onPetEat;
  const onPetSleepRef = useRef(onPetSleep); onPetSleepRef.current = onPetSleep;
  const onPetSleepTickRef = useRef(onPetSleepTick); onPetSleepTickRef.current = onPetSleepTick;
  const onPetSocialTickRef = useRef(onPetSocialTick); onPetSocialTickRef.current = onPetSocialTick;
  const onPetNurseTickRef = useRef(onPetNurseTick); onPetNurseTickRef.current = onPetNurseTick;
  const onHayTidiedRef = useRef(onHayTidied); onHayTidiedRef.current = onHayTidied;
  const onCaretakerActionRef = useRef(onCaretakerAction); onCaretakerActionRef.current = onCaretakerAction;
  const onCaretakerIntroducedRef = useRef(onCaretakerIntroduced); onCaretakerIntroducedRef.current = onCaretakerIntroduced;
  const onAutoOutfitChangeRef = useRef(onAutoOutfitChange); onAutoOutfitChangeRef.current = onAutoOutfitChange;
  const hasWaterPumpRef = useRef(hasWaterPump);
  hasWaterPumpRef.current = hasWaterPump;
  const onPetPoopRef = useRef(onPetPoop); onPetPoopRef.current = onPetPoop;
  const onPetCleanRef = useRef(onPetClean); onPetCleanRef.current = onPetClean;
  const onCompostDepositRef = useRef(onCompostDeposit); onCompostDepositRef.current = onCompostDeposit;
  const onPetMentoredRef = useRef(onPetMentored); onPetMentoredRef.current = onPetMentored;
  const onCareStepRef = useRef(onCareStep); onCareStepRef.current = onCareStep;
  const onCareCompleteRef = useRef(onCareComplete); onCareCompleteRef.current = onCareComplete;
  const onCropSlotClickRef = useRef(onCropSlotClick); onCropSlotClickRef.current = onCropSlotClick;
  const onWaterActionClickRef = useRef(onWaterActionClick); onWaterActionClickRef.current = onWaterActionClick;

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

    let penGatePivot: THREE.Group | null = null;
    let penGateObj: THREE.Group | null = null;
    let gateAnimFrac = gateOpenRef.current ? 1 : 0;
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

      // Porteira articulada em z = -1.35 (abre suavemente quando aberta ou ao passar!)
      const gateWoodMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xb8763a, roughness: 0.82 });
      const gateLatchMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.55, roughness: 0.38 });
      penGatePivot = new THREE.Group();
      penGatePivot.position.set(-half, 0, -1.35);
      const gTop = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 2.66), gateWoodMat);
      gTop.position.set(0, 0.9, 1.33); gTop.castShadow = true;
      const gMid = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 2.66), gateWoodMat);
      gMid.position.set(0, 0.48, 1.33); gMid.castShadow = true;
      const gDiag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 2.68), gateWoodMat);
      gDiag.position.set(0, 0.69, 1.33); gDiag.rotation.x = 0.16; gDiag.castShadow = true;
      const gEnd = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.98, 0.12), gateWoodMat);
      gEnd.position.set(0, 0.52, 2.58); gEnd.castShadow = true;
      const gLatch = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.22), gateLatchMat);
      gLatch.position.set(0, 0.88, 2.54);
      const gHit = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, 2.7), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      gHit.position.set(0, 0.62, 1.35);
      penGatePivot.add(gTop, gMid, gDiag, gEnd, gLatch, gHit);
      penGatePivot.rotation.y = gateAnimFrac * Math.PI * 0.56;
      penGateObj = penGatePivot;
      scene.add(penGatePivot);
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
    let waterGroupObj: THREE.Group | null = null;
    let lastWaterBadgePct = -1;
    if (hasWater) {
      const waterGroup = new THREE.Group();
      waterGroupObj = waterGroup;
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

    // BOMBA D'ÁGUA (quando instalada no rancho — permite encher baldes de água diretamente no rancho!)
    const pumpPos = { x: 3.65, z: barnZ + 1.35 };
    let pumpLeverPivot: THREE.Group | null = null;
    let pumpGroupObj: THREE.Group | null = null;
    let pumpRestBucket: THREE.Mesh | null = null;
    if (hasWaterPump) {
      const pumpGroup = new THREE.Group();
      pumpGroupObj = pumpGroup;
      const slabMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x64748b, roughness: 0.85 });
      const ironMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.45, metalness: 0.45 });
      const metalDark = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 1.15), slabMat);
      slab.position.y = 0.07; slab.receiveShadow = true; slab.castShadow = true;
      const bodyCol = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 1.05, 10), ironMat);
      bodyCol.position.y = 0.64; bodyCol.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.14, 10), metalDark);
      cap.position.y = 1.22;
      const spoutPipe = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.1), metalDark);
      spoutPipe.position.set(-0.28, 0.82, 0);
      spoutPipe.rotation.z = 0.18;
      pumpLeverPivot = new THREE.Group();
      pumpLeverPivot.position.set(0.12, 1.14, 0);
      const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.08), metalDark);
      leverArm.position.set(0.28, 0.04, 0);
      pumpLeverPivot.add(leverArm);
      const restBucket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.15, 0.32, 10),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.35 })
      );
      restBucket.position.set(-0.34, 0.29, 0.12);
      restBucket.castShadow = true;
      pumpRestBucket = restBucket;
      pumpGroup.add(slab, bodyCol, cap, spoutPipe, pumpLeverPivot, restBucket);
      pumpGroup.position.set(pumpPos.x, 0, pumpPos.z);
      scene.add(pumpGroup);

      const pb = drawBadgeCanvas('🚰 Bomba d\'Água', '#22d3ee');
      const pSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: pb.tex, transparent: true, depthTest: false }));
      pSpr.scale.set((pb.w / pb.h) * 0.36, 0.36, 1);
      pSpr.position.set(pumpPos.x, 1.72, pumpPos.z);
      pSpr.renderOrder = 25;
      scene.add(pSpr);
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
    const isInsideObjectFloorPad = (x: number, z: number) => {
      if (hasHay && Math.hypot(x - hayPos.x, z - hayPos.z) < 1.65 * Math.max(0.7, obsScale)) return true;
      if (hasBath && Math.abs(x - bathPos.x) < 1.38 && Math.abs(z - bathPos.z) < 1.28) return true;
      if (hasBreeding && Math.hypot(x - breedPos.x, z - breedPos.z) < 1.42) return true;
      if (hasFood && Math.abs(x - foodPos.x) < 1.22 && Math.abs(z - foodPos.z) < 0.75) return true;
      if (hasWater && Math.abs(x - waterPos.x) < 1.24 && Math.abs(z - waterPos.z) < 0.78) return true;
      if (hasStock && Math.abs(x - stockPos.x) < 1.3 && Math.abs(z - stockPos.z) < 0.95) return true;
      if (hasCompost && Math.abs(x - compostPos.x) < 1.15 && Math.abs(z - compostPos.z) < 0.9) return true;
      if (hasHorta && x >= -half - 6.2 && x <= -half - 0.05 && z >= -4.5 && z <= 4.5) return true;
      if (Math.abs(x) < 2.6 && Math.abs(z - barnZ) < 1.9) return true;
      return false;
    };
    const resolveStaticCollision = (
      x: number,
      z: number,
      radius: number,
      allowOutsidePen: boolean,
      ignoreTag?: string,
      customPenLimit?: number,
      prevX?: number,
      prevZ?: number
    ): { x: number; z: number } => {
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
        nx = Math.max(-half - 8.5, Math.min(half + 4.5, nx));
        nz = Math.max(-half - 4.2, Math.min(half + 5.6, nz));
        const refX = prevX ?? nx;
        const refZ = prevZ ?? nz;
        const wasInside = refX > -half + 0.05 && refX < half - 0.05 && Math.abs(refZ) < half - 0.05;
        if (wasInside) {
          nx = Math.min(activeLimit, nx);
          nz = Math.max(-activeLimit, Math.min(activeLimit, nz));
          if (nx < -activeLimit && Math.abs(nz) >= 1.02) {
            nx = -activeLimit;
          }
        } else {
          const pad = radius + 0.24;
          if (nx > -half - pad && nx < half + pad && Math.abs(nz) < half + pad) {
            const inGateBand = Math.abs(nz) < 1.02 && nx < -half + 0.85 && refX < -half + 0.45;
            if (!inGateBand) {
              const dL = Math.abs(nx - (-half - pad));
              const dR = Math.abs(nx - (half + pad));
              const dT = Math.abs(nz - (-half - pad));
              const dB = Math.abs(nz - (half + pad));
              const m = Math.min(dL, dR, dT, dB);
              if (m === dL) nx = -half - pad;
              else if (m === dR) nx = half + pad;
              else if (m === dT) nz = -half - pad;
              else nz = half + pad;
            }
          }
        }
      }
      return { x: nx, z: nz };
    };

    // Waypoint compartilhado entre dono, visitante e cuidador para sair/entrar pelo portão e contornar a cerca até a Bomba/Celeiro sem atravessar paredes
    const computeRouteGoal = (curX: number, curZ: number, gx: number, gz: number): { x: number; z: number } => {
      if (!hasPen) return { x: gx, z: gz };
      const cornerX = -half - 1.08;
      const cornerZ = -half - 0.62;
      const gateOutX = -half - 0.98;
      const gateInX = -half + 0.98;
      const inPen = curX > -half + 0.05 && curX < half - 0.05 && curZ > -half + 0.05 && curZ < half - 0.05;
      const destInPen = gx > -half + 0.05 && gx < half - 0.05 && gz > -half + 0.05 && gz < half - 0.05;
      const behindTop = curZ < -half - 0.05 && curX > -half - 0.55;
      const destBehindTop = gz < -half - 0.05 && gx > -half - 0.55;

      if (inPen && !destInPen) {
        if (Math.abs(curZ) > 0.72) return { x: gateInX, z: 0 };
        return { x: gateOutX, z: 0 };
      }
      if (!inPen && destInPen) {
        if (behindTop) return { x: cornerX, z: cornerZ };
        if (curZ < -half - 0.2 && curX <= -half - 0.55) return { x: gateOutX, z: 0 };
        if (Math.abs(curZ) > 0.78) return { x: gateOutX, z: 0 };
        return { x: gateInX, z: 0 };
      }
      if (!inPen && !destInPen) {
        if (!behindTop && destBehindTop && curZ > -half - 0.35) {
          return { x: cornerX, z: cornerZ };
        }
        if (behindTop && !destBehindTop) {
          return { x: cornerX, z: cornerZ };
        }
      }
      return { x: gx, z: gz };
    };

    const findClearSpotNear = (gx: number, gz: number, radius = 0.48, ignoreTag?: string, customLimit?: number, allowOutside = false): { x: number; z: number } => {
      const direct = resolveStaticCollision(gx, gz, radius, allowOutside, ignoreTag, customLimit);
      if (Math.hypot(direct.x - gx, direct.z - gz) < 0.15) return direct;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const cx = gx + Math.cos(ang) * 1.05;
        const cz = gz + Math.sin(ang) * 1.05;
        const cand = resolveStaticCollision(cx, cz, radius, allowOutside, ignoreTag, customLimit);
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
      try { (tx as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { }
      tx.magFilter = THREE.NearestFilter;
      tx.minFilter = THREE.NearestFilter;
      cropIconTexCache.set(safe, tx);
      return tx;
    };

    const drawCropBarTex = (
      pct: number,
      health: number,
      canHarvest: boolean,
      spoiling: boolean,
      fertilized?: boolean,
      isMature?: boolean,
      windowRemHours?: number,
      windowRemPct?: number,
      isSpoiled?: boolean
    ): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 156; c.height = 38;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath(); ctx.roundRect(2, 2, 152, 34, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(10, 22, 136, 8);
      const barVal = isSpoiled ? 100 : spoiling ? health : (isMature && windowRemPct !== undefined ? windowRemPct : pct);
      const fillRatio = Math.max(0, Math.min(1, barVal / 100));
      ctx.fillStyle = isSpoiled ? '#7f1d1d' : spoiling ? '#ef4444' : canHarvest ? '#facc15' : '#4ade80';
      ctx.fillRect(10, 22, Math.round(136 * fillRatio), 8);
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = isSpoiled ? '#fca5a5' : spoiling ? '#fca5a5' : canHarvest ? '#fde047' : '#e2e8f0';
      ctx.textAlign = 'center';
      const prefix = fertilized ? '♻️ ' : '';
      ctx.fillText(
        isSpoiled
          ? '🥀 Apodreceu! Limpar'
          : spoiling
            ? `${prefix}Estragando ${Math.round(health)}%`
            : isMature && windowRemHours !== undefined
              ? `${prefix}Colher! (${Math.ceil(windowRemHours)}h)`
              : canHarvest
                ? `${prefix}Colher! ${Math.round(pct)}%`
                : `${prefix}${Math.round(pct)}%`,
        78,
        15
      );
      const tx = new THREE.CanvasTexture(c);
      try { (tx as any).colorSpace = (THREE as any).SRGBColorSpace; } catch { }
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
        const wExact = prog ? Math.round(prog.windowRemainingPct) : 100;
        const sig = `${slot.state}|${slot.watered ? 1 : 0}|${slot.fertilized ? 1 : 0}|${slot.treeEstablished ? 1 : 0}|${slot.itemId || ''}|${slot.plantVisualType || 'plant'}|${mExact}|${hExact}|${wExact}|${prog?.isSpoiled ? 1 : 0}|${prog?.isSpoiling ? 1 : 0}|${prog?.canHarvest ? 1 : 0}`;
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
          const isSpoiled = prog.isSpoiled;
          const isSpoiling = prog.isSpoiling;
          const isRipe = prog.canHarvest && !isSpoiling;
          const foliageColor = isSpoiled ? 0x44403c : isSpoiling ? 0x855e28 : (prog.maturityPct < 50 ? 0x4ade80 : 0x22c55e);
          const fMat = new THREE.MeshStandardMaterial({ color: foliageColor, roughness: isSpoiled ? 0.98 : 0.85 });

          if (vType === 'tree') {
            const sc = (slot.treeEstablished ? 1.05 : (0.35 + matFrac * 0.75)) * (isSpoiled ? 0.86 : 1);
            const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.18 * sc, 0.85 * sc, 0.18 * sc), new THREE.MeshStandardMaterial({ color: isSpoiled ? 0x3f2e21 : 0x6b4423 }));
            trunk.position.y = 0.42 * sc;
            const crown = new THREE.Mesh(new THREE.BoxGeometry(0.85 * sc, 0.72 * sc, 0.85 * sc), fMat);
            crown.position.y = 0.98 * sc;
            crown.castShadow = true;
            tile.plantGroup.add(trunk, crown);
          } else if (vType === 'flower') {
            const sc = (0.3 + matFrac * 0.7) * (isSpoiled ? 0.7 : 1);
            const stem = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55 * sc, 0.08), fMat);
            stem.position.y = 0.28 * sc;
            if (isSpoiled) stem.rotation.z = 0.35;
            const leaves = new THREE.Mesh(new THREE.BoxGeometry(0.38 * sc, 0.08, 0.38 * sc), fMat);
            leaves.position.y = 0.2 * sc;
            tile.plantGroup.add(stem, leaves);
          } else {
            const sc = (0.3 + matFrac * 0.85) * (isSpoiled ? 0.68 : 1);
            [[-0.22, -0.18], [0.2, 0.18], [-0.15, 0.22], [0.22, -0.16]].forEach(([px, pz], idx) => {
              const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.12 * sc, 0.55 * sc, 0.12 * sc), fMat);
              stalk.position.set(px * 0.8, 0.28 * sc, pz * 0.8);
              if (isSpoiled) stalk.rotation.z = (idx % 2 === 0 ? 0.42 : -0.42);
              tile.plantGroup.add(stalk);
            });
          }

          const iconTex = slot.imageUrl ? getCropIconTex(slot.imageUrl) : null;
          if (iconTex && (!slot.treeEstablished || prog.maturityPct >= 20)) {
            const fruitColor = isSpoiled ? 0x57534e : isSpoiling ? 0x92400e : isRipe ? 0xffffff : 0x86efac;
            const fruitSize = (0.18 + matFrac * 0.36) * (isSpoiled ? 0.72 : 1);
            const positions = vType === 'tree'
              ? [[-0.28, 0.88, 0.44], [0.28, 0.95, 0.44], [0, 1.05, -0.44]]
              : vType === 'flower'
                ? [[0, 0.55 + matFrac * 0.2, 0]]
                : [[-0.2, 0.45 * matFrac + 0.15, 0.18], [0.22, 0.5 * matFrac + 0.15, -0.14]];
            positions.forEach(([fx, fy, fz]) => {
              const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex, color: fruitColor, transparent: true }));
              sp.scale.set(fruitSize, fruitSize, 1);
              sp.position.set(fx, isSpoiled ? 0.16 : fy, fz);
              tile.plantGroup.add(sp);
            });
          }

          tile.barSprite.visible = true;
          tile.barSprite.position.y = vType === 'tree' ? 1.65 : 1.15;
          (tile.barSprite.material as THREE.SpriteMaterial).map?.dispose();
          (tile.barSprite.material as THREE.SpriteMaterial).map = drawCropBarTex(
            prog.maturityPct,
            prog.healthPct,
            prog.canHarvest,
            prog.isSpoiling,
            slot.fertilized,
            prog.isMature,
            prog.windowRemainingHours,
            prog.windowRemainingPct,
            prog.isSpoiled
          );
          (tile.barSprite.material as THREE.SpriteMaterial).needsUpdate = true;
        } else {
          tile.barSprite.visible = false;
        }
      }
    };
    syncCropTileVisuals(getRealUtcMs());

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

    // Pets no cercado e pasto externo
    type PetMode = 'graze' | 'eat' | 'drink' | 'sleep' | 'play' | 'fight' | 'mentor' | 'run' | 'pause' | 'rooster_crow' | 'care_hold' | 'nurse' | 'herd' | 'herd_return' | 'crop_raid';
    interface PetActor {
      id: string;
      name: string;
      hasCustomName?: boolean;
      gender?: 'male' | 'female';
      canHerd?: boolean;
      isNeighborStray?: boolean;
      targetCropIdx?: number;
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
    const placeAt = () => {
      for (let tries = 0; tries < 14; tries++) {
        const rx = (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.65);
        const rz = (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.65);
        const cand = resolveStaticCollision(rx, rz, 0.48, false, undefined, petPenLimit);
        if (!isInsideObjectFloorPad(cand.x, cand.z)) return cand;
      }
      return resolveStaticCollision(0, 0, 0.48, false, undefined, petPenLimit);
    };
    const placeOutsidePasture = () => {
      for (let tries = 0; tries < 18; tries++) {
        const southGrass = !hasHorta || Math.random() < 0.68;
        const gx = southGrass
          ? (-half - 2.2 + Math.random() * (half * 2 + 3.2))
          : (-half - 7.8 + Math.random() * 1.4);
        const gz = southGrass
          ? (half + 1.35 + Math.random() * 3.1)
          : (-3.8 + Math.random() * 7.8);
        if (!isInsideObjectFloorPad(gx, gz) && !(hasPen && gx > -half - 0.7 && gx < half + 0.7 && Math.abs(gz) < half + 0.7)) {
          return { x: gx, z: gz };
        }
      }
      return { x: -half - 1.9, z: half + 2.0 };
    };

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
        if (po.cape) { po.cape.visible = false; po.remove(po.cape); }
        if (po.elytra) { po.elytra.visible = false; po.remove(po.elytra); }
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
        let initMode: PetMode = !hasPen ? 'graze' : 'pause';
        let pos = p.isNeighborStray ? placeOutsidePasture() : placeAt();
        let initTarget = p.isNeighborStray ? placeOutsidePasture() : placeAt();
        let initTimer = 2.0 + Math.random() * 2.5;
        let initYaw = Math.random() * Math.PI * 2;

        if (p.isNeighborStray) {
          initMode = 'graze';
        } else if (savedP) {
          initMode = (savedP.mode as PetMode) || (!hasPen ? 'graze' : 'pause');
          if (initMode === 'care_hold' || initMode === 'herd' || initMode === 'herd_return' || initMode === 'crop_raid') {
            initMode = !hasPen ? 'graze' : 'pause';
          }
          if (initMode === 'graze' && hasPen && !gateOpenRef.current && savedP.x > -half + 0.1) {
            initMode = 'pause';
          }
          pos = resolveStaticCollision(savedP.x, savedP.z, 0.55, !hasPen || gateOpenRef.current || savedP.x < -half);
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
            pos = Math.random() < 0.5 ? { ...initTarget } : placeAt();
          } else if (hVal < 75 && hasFood && foodLevelRef.current > 5 && roll < 0.7) {
            initMode = 'eat';
            initTarget = { ...fSlot };
            pos = Math.random() < 0.5 ? { ...initTarget } : placeAt();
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
          } else if ((!hasPen || gateOpenRef.current) && !p.isDependentBaby && !p.isNursingMother) {
            initMode = 'graze';
            initTarget = hasPen ? placeOutsidePasture() : placeAt();
          } else {
            initMode = 'pause';
            initTarget = { ...pos };
          }
        }

        g.position.set(pos.x, 0, pos.z); g.add(base); scene.add(g);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 28), new THREE.MeshBasicMaterial({ color: p.isNeighborStray ? 0x38bdf8 : 0xffd34d, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = !!p.selected || !!p.isNeighborStray;
        g.add(ring);
        const bubble = makeBubbleSprite();
        g.add(bubble);

        const isRooster = /galo|rooster/i.test(`${p.speciesName || ''} ${p.name || ''}`);
        const actor: PetActor = {
          id: p.id, name: p.name || 'Pet', isRooster, g, base, ring, modelUrl: p.modelUrl, skinUrl: p.skinUrl,
          hasCustomName: p.hasCustomName, gender: p.gender, canHerd: !!p.canHerd, isNeighborStray: !!p.isNeighborStray,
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
      | 'observe_watch'
      | 'observe_coffee'
      | 'observe_book'
      | 'observe_exercise'
      | 'greet_caretaker'
      | 'going_home'
      | 'inside_house'
      | 'exiting_home';
    type HousePhase = 'outside' | 'walking_to_door' | 'entering_door' | 'changing_inside' | 'inside' | 'exiting_door';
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

    const createHeldBucketMesh = (contents: 'empty' | 'water' | 'poop') => {
      const g = new THREE.Group();
      const bkt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.12, 0.26, 12),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.4 })
      );
      bkt.position.y = -0.14;
      bkt.castShadow = true;
      const handle = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.015, 6, 12, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 })
      );
      handle.position.y = -0.01;
      g.add(bkt, handle);
      if (contents === 'water') {
        const wTop = new THREE.Mesh(
          new THREE.CylinderGeometry(0.142, 0.142, 0.05, 12),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.35 })
        );
        wTop.position.y = -0.04;
        g.add(wTop);
      } else if (contents === 'poop') {
        const pDark = new THREE.Mesh(
          new THREE.CylinderGeometry(0.138, 0.13, 0.06, 10),
          new THREE.MeshStandardMaterial({ color: 0x5c3a1a, roughness: 0.95 })
        );
        const pMound = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.08, 0.14),
          new THREE.MeshStandardMaterial({ color: 0x452811, roughness: 0.95 })
        );
        pDark.position.y = -0.04;
        pMound.position.y = 0.01;
        g.add(pDark, pMound);
      } else {
        const darkIn = new THREE.Mesh(
          new THREE.CylinderGeometry(0.142, 0.142, 0.02, 12),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
        );
        darkIn.position.y = -0.025;
        g.add(darkIn);
      }
      return g;
    };

    const hidePlayerCape = (po: any) => {
      try {
        if (!po) return;
        if (po.cape) { po.cape.visible = false; po.remove(po.cape); }
        if (po.elytra) { po.elytra.visible = false; po.remove(po.elytra); }
        if (po.skin?.cape) po.skin.cape.visible = false;
        if ('backEquipment' in po) po.backEquipment = 'none';
      } catch { /* noop */ }
    };

    const attachHeldToHand = (po: any, poScale: number, cfg: any) => {
      hidePlayerCape(po);
      const isLeft = cfg?.handedness === 'left';
      const domArm = isLeft ? po.skin.leftArm : po.skin.rightArm;
      const offArm = isLeft ? po.skin.rightArm : po.skin.leftArm;
      const held = new THREE.Group();
      held.position.set(0, -10.5, 2.2);
      held.scale.setScalar(1 / Math.max(0.001, poScale));
      domArm.add(held);
      return { held, domArm, offArm, isLeft };
    };

    const applyWalkArmPose = (
      actor: { po: any; domArm: any; offArm: any; heldItemGroup: THREE.Group },
      swingAngle: number,
      isOwnerFarmer = false
    ) => {
      actor.po.skin.leftLeg.rotation.x = swingAngle;
      actor.po.skin.rightLeg.rotation.x = -swingAngle;
      actor.domArm.rotation.y = 0;
      actor.domArm.rotation.z = 0;
      actor.offArm.rotation.y = 0;
      actor.offArm.rotation.z = 0;
      const hasHeld = actor.heldItemGroup.children.length > 0;
      if (isOwnerFarmer && workOutfitGroupRef.current) {
        workOutfitGroupRef.current.fork.visible = workOutfitRef.current && !hasHeld;
      }
      if (hasHeld) {
        actor.domArm.rotation.x = -0.34 + swingAngle * 0.14;
        actor.offArm.rotation.x = -swingAngle * 0.78;
        actor.heldItemGroup.rotation.x = -actor.domArm.rotation.x * 0.9;
      } else if (isOwnerFarmer && workOutfitRef.current) {
        actor.domArm.rotation.x = -0.22 + swingAngle * 0.22;
        actor.offArm.rotation.x = -swingAngle * 0.78;
        actor.heldItemGroup.rotation.x = 0;
      } else {
        actor.domArm.rotation.x = swingAngle * 0.78;
        actor.offArm.rotation.x = -swingAngle * 0.78;
        actor.heldItemGroup.rotation.x = 0;
      }
    };

    let farmerActor: {
      g: THREE.Group;
      po: any;
      domArm: any;
      offArm: any;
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
      changingToCasual?: 'to_casual' | 'to_work';
      autoSwappedCasual?: boolean;
      targetPetId?: string;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      speechLine?: string;
      targetPoop?: { x: number; z: number; mesh: THREE.Group } | null;
    } | null = null;

    interface VisitorAvatarActor {
      uid: string;
      name: string;
      g: THREE.Group;
      po: any;
      domArm: any;
      offArm: any;
      heldItemGroup: THREE.Group;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      speechLine?: string;
      morningProp?: string;
      mode: string;
      timer: number;
      tx: number;
      tz: number;
      yaw: number;
      curSpeed: number;
      phase: number;
      stuckTime: number;
      stuckSide: number;
      careStuckTime: number;
      careLastDist?: number;
      arrivedAtRanch: boolean;
      leaving: boolean;
    }
    let selfVisitorActor: VisitorAvatarActor | null = null;
    const remoteVisitorActors = new Map<string, VisitorAvatarActor>();
    const loadingRemoteVisitors = new Set<string>();
    let lastEmitHostAt = 0;
    let lastEmitVisitorAt = 0;

    const buildVisitorActor = async (
      vUid: string,
      vName: string,
      vCfg: any,
      startX: number,
      startZ: number,
      badgeColor: string
    ): Promise<VisitorAvatarActor | null> => {
      try {
        const vPo: any = new PlayerObject();
        hidePlayerCape(vPo);
        vPo.skin.modelType = vCfg?.gender === 'female' ? 'slim' : 'default';
        const rawSk = vCfg?.customSkinUrl || await generateMinecraftSkinUrl(vCfg || {});
        const skUrl = rawSk && !/^(https?:|data:|blob:)/i.test(rawSk) ? `https://${rawSk}` : rawSk;
        if (skUrl) {
          const tl = new THREE.TextureLoader(); if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
          const tex: any = await new Promise((res, rej) => tl.load(skUrl, res, undefined, rej));
          if (tex && !disposed) {
            tex.colorSpace = (THREE as any).SRGBColorSpace;
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            vPo.skin.map = tex;
          }
        }
        if (disposed) return null;
        const vb = new THREE.Box3().setFromObject(vPo);
        const vs = new THREE.Vector3(); vb.getSize(vs);
        const vsc = 1.88 / Math.max(0.001, vs.y);
        vPo.scale.setScalar(vsc);
        vPo.position.y = -vb.min.y * vsc;
        vPo.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });

        const vg = new THREE.Group();
        vg.add(vPo);
        const vHand = attachHeldToHand(vPo, vsc, vCfg);
        const held = vHand.held;

        const nb = drawBadgeCanvas(`🚶 ${vName}`, badgeColor);
        const nSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: nb.tex, transparent: true, depthTest: false }));
        nSpr.scale.set((nb.w / nb.h) * 0.34, 0.34, 1);
        nSpr.position.set(0, 2.24, 0);
        nSpr.renderOrder = 26;
        vg.add(nSpr);

        const vBubble = makeBubbleSprite();
        vBubble.position.set(0, 2.7, 0);
        vg.add(vBubble);

        vg.position.set(startX, 0, startZ);
        vg.rotation.y = Math.PI;
        scene.add(vg);
        return {
          uid: vUid,
          name: vName,
          g: vg,
          po: vPo,
          domArm: vHand.domArm,
          offArm: vHand.offArm,
          heldItemGroup: held,
          bubble: vBubble,
          mode: 'arriving',
          timer: 1.5,
          tx: hasPen ? -half - 1.2 : -1.2,
          tz: 3.6,
          yaw: Math.PI,
          curSpeed: 0,
          phase: 0,
          stuckTime: 0,
          stuckSide: 1,
          careStuckTime: 0,
          arrivedAtRanch: false,
          leaving: false,
        };
      } catch {
        return null;
      }
    };

    if (visitorModeRef.current && visitorSelfRef.current) {
      const vs = visitorSelfRef.current;
      const sx = hasPen ? -half - 1.5 : -1.5;
      const sz = penLimit + 21;
      buildVisitorActor(vs.uid, vs.name, vs.avatarConfig, sx, sz, '#38bdf8').then(actor => {
        if (actor && !disposed) {
          actor.speechLine = 'Chegando ao rancho! 🚶🏡';
          selfVisitorActor = actor;
        }
      });
    }

    let caretakerActor: {
      id: string;
      injuriesKey: string;
      g: THREE.Group;
      po: any;
      domArm: any;
      offArm: any;
      heldItemGroup: THREE.Group;
      heldProp?: string;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      tx: number;
      tz: number;
      yaw: number;
      phase: number;
      taskTimer: number;
      taskKind: string;
      onboardPhase: 'horizon_approach' | 'greeting_player' | 'introducing_pets' | 'planning_start' | 'done';
      onboardTimer: number;
      onboardPetIds: string[];
      onboardPetIdx: number;
      pumpTimer: number;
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
      phase: 'approaching' | 'offering' | 'biting' | 'leading' | 'drinking' | 'interacting' | 'bathing' | 'refusing' | 'farming' | 'fetching_compost' | 'carrying_to_stock' | 'carrying_to_compost' | 'walking_pump' | 'pumping' | 'carrying_to_trough' | 'pouring';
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
        hidePlayerCape(po);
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
          const pole = new THREE.Mesh(new THREE.BoxGeometry(1.05, 21, 1.05), handleMat);
          pole.position.set(0, 3.5, 0);
          const headBar = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.05, 1.05), ironMat);
          headBar.position.set(0, 14.3, 0);
          [-2.0, 0, 2.0].forEach(px => {
            const prong = new THREE.Mesh(new THREE.BoxGeometry(0.75, 4.4, 0.9), ironMat);
            prong.position.set(px, 16.6, 0);
            forkGroup.add(prong);
          });
          forkGroup.add(pole, headBar);
          // Posicionado na palma da mão dominante e inclinado para frente (+Z), nunca para trás
          forkGroup.position.set(0, -9.5, 1.4);
          forkGroup.rotation.x = Math.PI * 0.44;
          forkGroup.visible = workOutfitRef.current;
          const fDom = playerAvatarConfig?.handedness === 'left' ? po.skin.leftArm : po.skin.rightArm;
          fDom.add(forkGroup);
          workOutfitGroupRef.current = { hat: hatGroup, apron, fork: forkGroup };
        } catch { /* noop */ }

        const initHasRooster = petsRef.current.some(x => /galo|rooster/i.test(`${x.speciesName || ''} ${x.name || ''}`));
        const initRoutine = getFarmerRoutineState(initHasRooster, sessionOwnerId, 0, getRealUtcMs());
        const sf = savedSession?.farmer;
        const sfUsable = sf && !['inside_house', 'going_home', 'exiting_home'].includes(String(sf.mode || ''));
        // Se já apagou a luz ou já entrou na casa antes (savedSession = inside_house) ou é madrugada, começa dormindo lá dentro;
        // Entre 20h00 e a hora de apagar a luz (enquanto ainda estava fora), executa a animação dele caminhando, abrindo a porta e entrando!
        const startAlreadySleeping =
          initRoutine.shouldBeInHouse && (
            sf?.mode === 'inside_house' ||
            initRoutine.minuteOfDay >= initRoutine.lightsOffMinute ||
            initRoutine.minuteOfDay < 12 * 60
          );
        const startPos = startAlreadySleeping
          ? { x: 0, z: barnZ + 0.4 }
          : (initRoutine.isMorningChill || initRoutine.isLunchBreak)
            ? { x: 0, z: barnZ + 2.15 }
            : (sfUsable ? { x: sf.x, z: sf.z } : placeAt());
        const fg = new THREE.Group();
        fg.position.set(startPos.x, 0, startPos.z);
        fg.visible = !startAlreadySleeping;
        fg.add(po);

        const fHand = attachHeldToHand(po, s, playerAvatarConfig);
        const heldItemGroup = fHand.held;

        const fBubble = makeBubbleSprite();
        fBubble.position.set(0, 2.38, 0);
        fg.add(fBubble);
        scene.add(fg);
        farmerActor = {
          g: fg, po, domArm: fHand.domArm, offArm: fHand.offArm, heldItemGroup,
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

    // Câmera com focos suaves (rancho / horta / visão geral) + chegada gradual do visitante pelo horizonte + órbita manual e zoom
    let camYaw = 0.25;
    let camPitch = visitorModeRef.current ? 0.42 : 0.52;
    let camDist = visitorModeRef.current ? 17.5 : 14.0;
    const camTarget = visitorModeRef.current
      ? new THREE.Vector3(hasPen ? -half * 0.45 : -0.6, 1.1, penLimit + 13)
      : new THREE.Vector3(0, 0.9, 0);
    let userMovedCamera = false;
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
      if (Math.abs(dx) + Math.abs(dy) > 3) { dragMoved = true; userMovedCamera = true; }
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
          return;
        }
      }

      // 3) Clicou na Bomba d'Água ou no Bebedouro?
      if (pumpGroupObj && raycaster.intersectObject(pumpGroupObj, true).length > 0) {
        onWaterActionClickRef.current?.('water_pump');
        return;
      }
      if (waterGroupObj && raycaster.intersectObject(waterGroupObj, true).length > 0) {
        onWaterActionClickRef.current?.('water_trough');
        return;
      }

      // 4) Clicou na Porteira do Cercado?
      if (penGateObj && !visitorModeRef.current && raycaster.intersectObject(penGateObj, true).length > 0) {
        onToggleGateClickRef.current?.();
        return;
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
    let caretakerSupervisingGraze = false;
    let caretakerGrazeTimer = 0;
    let caretakerDidCheckOpenGate = false;
    let cropRaidCooldown = 8;

    const getLivingRanchPetRefs = () =>
      petGroups.filter(x => !x.dead && !x.isNeighborStray).map(x => ({ name: x.name, hasCustomName: x.hasCustomName, gender: x.gender }));

    const chooseNextBehavior = (pg: PetActor, selfIdx: number) => {
      if (pg.isNeighborStray) {
        pg.playTargetIdx = undefined;
        if (pg.mode === 'graze') {
          pg.mode = 'pause';
          pg.tx = pg.g.position.x;
          pg.tz = pg.g.position.z;
          pg.speed = 0;
          pg.modeTimer = 2.4 + Math.random() * 2.0;
        } else {
          const outSpot = placeOutsidePasture();
          pg.mode = 'graze';
          pg.tx = outSpot.x;
          pg.tz = outSpot.z;
          pg.speed = 1.45 * (pg.paceMult || 1);
          pg.modeTimer = 5.5 + Math.random() * 3.0;
        }
        return;
      }
      if (herdActiveRef.current.active && hasPen && (pg.mode === 'herd' || pg.mode === 'herd_return')) return;
      if (activeCare && activeCare.cmd.kind !== 'farm' && activeCare.cmd.kind !== 'refill_water' && activeCare.cmd.petId === pg.id) return;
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
        pg.canHerd = !!pLive.canHerd;
        pg.hasCustomName = pLive.hasCustomName;
        pg.gender = pLive.gender;
        pg.hunger = pLive.hunger ?? pg.hunger; pg.thirst = pLive.thirst ?? pg.thirst;
        pg.interaction = pLive.interaction ?? pg.interaction; pg.training = pLive.training ?? pg.training;
        pg.energy = pLive.energy ?? pg.energy; pg.hygiene = pLive.hygiene ?? pg.hygiene; pg.bladder = pLive.bladder ?? pg.bladder;
      }
      pg.playTargetIdx = undefined;
      pg.targetCropIdx = undefined;
      pg.drankThisVisit = false;
      pg.ateThisVisit = false;
      pg.sleptThisVisit = false;
      pg.mentoredThisVisit = false;
      const livingOthers = petGroups.map((o, idx) => ({ o, idx })).filter(x => x.idx !== selfIdx && !x.o.dead && !x.o.isNeighborStray);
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
          pg.speed = 2.0;
          pg.modeTimer = 5.5 + Math.random() * 2.5;
          if (Math.random() < 0.6) playPetSound(pg, 'grunt', 0.36, 7500);
          return;
        }
        if (pg.isOrphan && (pg.hunger < 80 || pg.thirst < 80)) {
          const sp = hasHay ? sleepSpot(selfIdx) : resolveStaticCollision(pg.g.position.x, pg.g.position.z, 0.35, false);
          pg.mode = 'pause';
          pg.tx = sp.x;
          pg.tz = sp.z;
          pg.speed = 1.4;
          pg.modeTimer = 4.2;
          playPetSound(pg, 'hurt', 0.38, 7000);
          return;
        }
      }

      if (nightRestMode) {
        // Período noturno (19h30 às 05h00, ou até o galo cantar às 04h30): volta para o cercado se estiver fora e atende necessidades básicas ou dorme!
        if (!pg.isDependentBaby && pg.thirst < 50 && hasWater && curWL > 4) {
          const slot = WATER_SLOTS[selfIdx % WATER_SLOTS.length];
          pg.mode = 'drink'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = 1.8; pg.modeTimer = 4.5;
          playPetSound(pg, pg.thirst < 20 ? 'hurt' : 'grunt', 0.42, 7000);
          return;
        }
        if (!pg.isDependentBaby && pg.hunger < 50 && hasFood && curFL > 4) {
          const slot = FOOD_SLOTS[selfIdx % FOOD_SLOTS.length];
          pg.mode = 'eat'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = 1.8; pg.modeTimer = 4.5;
          playPetSound(pg, pg.hunger < 20 ? 'hurt' : 'grunt', 0.42, 7000);
          return;
        }
        const sp = hasHay ? sleepSpot(selfIdx) : placeAt();
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 1.5; pg.modeTimer = 8.0 + Math.random() * 4.0;
        return;
      }

      const canGrazeOutside = (!hasPen || gateOpenRef.current || caretakerSupervisingGraze) && !pg.isDependentBaby && !pg.isNursingMother;
      const isOutsideNow = hasPen && (pg.g.position.x < -half - 0.1 || pg.g.position.x > half + 0.1 || Math.abs(pg.g.position.z) > half + 0.1);

      // Fêmea com filhotes não sai do cercado! Se por acaso estiver fora, retorna imediatamente para junto da cria dentro do cercado
      if (hasPen && pg.isNursingMother && isOutsideNow) {
        const spIn = placeAt();
        pg.mode = 'herd_return';
        pg.tx = spIn.x;
        pg.tz = spIn.z;
        pg.speed = 2.1 * (pg.paceMult || 1);
        pg.modeTimer = 8.0;
        return;
      }

      // Se está solto fora do cercado SEM cuidador nem dono perto e há planta madura na horta, pode comer a colheita!
      if (isOutsideNow && hasHorta && !pg.isDependentBaby && !pg.isNursingMother && !caretakerSupervisingGraze && pg.hunger < 84 && cropRaidCooldown <= 0) {
        const ownerFar = !farmerActor || farmerActor.houseState === 'inside' || farmerActor.mode !== 'stroll' || Math.hypot(farmerActor.g.position.x - pg.g.position.x, farmerActor.g.position.z - pg.g.position.z) > 6.5;
        const caretakerBusyFar = !caretakerActor || !caretakerActor.g.visible || Math.hypot(caretakerActor.g.position.x - pg.g.position.x, caretakerActor.g.position.z - pg.g.position.z) > 7.5;
        if (ownerFar && caretakerBusyFar && Math.random() < 0.32) {
          const ripe = (cropSlotsRef.current || []).filter((s, idx) => idx < activeHortaCount && s.state === 'planted' && computeCropProgress(s, farmingLevelRef.current, getRealUtcMs()).canHarvest);
          if (ripe.length > 0) {
            const targetCrop = ripe[Math.floor(Math.random() * ripe.length)];
            const wp = slotWorld(targetCrop.index);
            cropRaidCooldown = 14;
            pg.mode = 'crop_raid';
            pg.targetCropIdx = targetCrop.index;
            pg.tx = wp.x;
            pg.tz = wp.z + 0.45;
            pg.speed = 2.15 * (pg.paceMult || 1);
            pg.modeTimer = 8.0;
            return;
          }
        }
      }

      if (pg.energy < (pg.isElder ? 48 : 35) && hasHay) {
        const sp = sleepSpot(selfIdx);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 1.8 * (pg.paceMult || 1); pg.modeTimer = (pg.isElder ? 8.5 : 6.0) + Math.random() * 2.5;
        hayMessy = true; return;
      }

      const thirstChance = pg.isDependentBaby ? 0 : (pg.thirst < 20 ? 1.0 : pg.thirst < 50 ? 0.68 : pg.thirst < 80 ? 0.35 : 0);
      const hungerChance = pg.isDependentBaby ? 0 : (pg.hunger < 20 ? 1.0 : pg.hunger < 50 ? 0.68 : pg.hunger < 80 ? 0.35 : 0);

      if (thirstChance > 0 && hasWater && curWL > 4 && (pg.thirst <= pg.hunger || hungerChance === 0) && Math.random() < thirstChance) {
        const slot = WATER_SLOTS[selfIdx % WATER_SLOTS.length];
        pg.mode = 'drink'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = pg.thirst < 20 ? 2.6 : 2.0; pg.modeTimer = 5 + Math.random() * 2;
        playPetSound(pg, pg.thirst < 20 ? 'hurt' : 'grunt', 0.48, 6000);
        return;
      }
      if (hungerChance > 0 && hasFood && curFL > 4 && Math.random() < hungerChance) {
        const slot = FOOD_SLOTS[selfIdx % FOOD_SLOTS.length];
        pg.mode = 'eat'; pg.tx = slot.x; pg.tz = slot.z; pg.speed = pg.hunger < 20 ? 2.6 : 2.0; pg.modeTimer = 5 + Math.random() * 2;
        playPetSound(pg, pg.hunger < 20 ? 'hurt' : 'grunt', 0.48, 6000);
        return;
      }

      const trainee = livingOthers.find(x => pg.training >= 30 && x.o.training < 90);
      if (trainee && Math.random() < 0.22) {
        pg.mode = 'mentor'; pg.playTargetIdx = trainee.idx;
        pg.tx = trainee.o.g.position.x; pg.tz = trainee.o.g.position.z;
        pg.speed = 2.0; pg.modeTimer = 5.5;
        playPetSound(pg, 'grunt', 0.45, 7000);
        return;
      }

      const r = Math.random();
      if (r < 0.18 && hasHay) {
        const sp = sleepSpot(selfIdx);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 1.7; pg.modeTimer = 5.5 + Math.random() * 3.0;
        hayMessy = true;
      } else if (r < 0.28 && livingOthers.length > 0 && (pg.angry || livingOthers.some(x => x.o.angry) || Math.random() < 0.3)) {
        const rival = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'fight'; pg.playTargetIdx = rival.idx; pg.tx = rival.o.g.position.x; pg.tz = rival.o.g.position.z; pg.speed = 2.5; pg.modeTimer = 4.0;
        playPetSound(pg, 'attack', 0.58, 4000);
      } else if (r < 0.48 && livingOthers.length > 0) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'play'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x; pg.tz = mate.o.g.position.z; pg.speed = 2.4; pg.modeTimer = 4.8 + Math.random() * 2.2;
        if (Math.random() < 0.55) playPetSound(pg, 'grunt', 0.48, 8000);
      } else if (r < 0.68 && !pg.sad) {
        const p = placeAt(); pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 2.8; pg.modeTimer = 3.2 + Math.random() * 1.8;
        if (Math.random() < 0.45) playPetSound(pg, 'grunt', 0.45, 9000);
      } else if (r < 0.72) {
        pg.mode = 'pause'; pg.tx = pg.g.position.x; pg.tz = pg.g.position.z; pg.speed = 0; pg.modeTimer = 2.0 + Math.random() * 1.5;
        if (Math.random() < 0.4) playPetSound(pg, pg.sad ? 'hurt' : 'grunt', 0.42, 9500);
      } else if (canGrazeOutside) {
        // Pastar acontece SOMENTE no gramado verde (fora do cercado de terra batida, ou no campo aberto se ainda sem cercado)!
        const p = hasPen ? placeOutsidePasture() : placeAt();
        pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = pg.sad ? 1.2 : 1.75; pg.modeTimer = 5.5 + Math.random() * 3.0;
        if (Math.random() < 0.45) playPetSound(pg, 'grunt', 0.44, 9000);
      } else {
        const p = placeAt();
        pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 1.85; pg.modeTimer = 3.2 + Math.random() * 1.8;
        if (Math.random() < 0.4) playPetSound(pg, 'grunt', 0.42, 9500);
      }
    };

    const cleanupCareScene = () => {
      leadLine.visible = false;
      sprayDrops.forEach(d => { d.mesh.visible = false; });
      if (pumpRestBucket) pumpRestBucket.visible = true;
      const activeHuman = visitorModeRef.current ? selfVisitorActor : farmerActor;
      if (activeHuman) {
        while (activeHuman.heldItemGroup.children.length > 0) {
          activeHuman.heldItemGroup.remove(activeHuman.heldItemGroup.children[0]);
        }
        activeHuman.heldItemGroup.rotation.x = 0;
        if (activeHuman === farmerActor && workOutfitGroupRef.current) {
          workOutfitGroupRef.current.fork.visible = workOutfitRef.current;
        }
        activeHuman.mode = 'stroll';
        activeHuman.timer = 1.0;
        activeHuman.speechLine = undefined;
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

    let lastFrameMs = performance.now();
    const loop = () => {
      const nowFrameMs = performance.now();
      const dt = Math.max(0.001, Math.min(0.05, (nowFrameMs - lastFrameMs) / 1000));
      lastFrameMs = nowFrameMs;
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

      if (cropRaidCooldown > 0) cropRaidCooldown = Math.max(0, cropRaidCooldown - dt);

      // Animação da Porteira do Cercado: abre quando deixada aberta, em pastoreio supervisionado ou quando alguém está passando pelo vão!
      if (penGatePivot) {
        const someoneNearGate = (x: number, z: number) => Math.abs(x - (-half)) < 1.35 && Math.abs(z) < 1.45;
        const anyAtGate = Boolean(
          (farmerActor && someoneNearGate(farmerActor.g.position.x, farmerActor.g.position.z)) ||
          (caretakerActor && caretakerActor.g.visible && someoneNearGate(caretakerActor.g.position.x, caretakerActor.g.position.z)) ||
          (selfVisitorActor && someoneNearGate(selfVisitorActor.g.position.x, selfVisitorActor.g.position.z)) ||
          petGroups.some(pg => !pg.dead && someoneNearGate(pg.g.position.x, pg.g.position.z))
        );
        const wantPenGateOpen = gateOpenRef.current || caretakerSupervisingGraze || herdActiveRef.current.active || anyAtGate ? 1 : 0;
        gateAnimFrac = THREE.MathUtils.lerp(gateAnimFrac, wantPenGateOpen, 0.14);
        penGatePivot.rotation.y = gateAnimFrac * Math.PI * 0.56;
      }

      // Pastoreio / Recolhimento do rebanho de volta para dentro do cercado (com auxílio de Cão Pastor se existir!)
      if (herdActiveRef.current.active && hasPen) {
        const outLivestock = petGroups.filter(
          pg => !pg.dead && !pg.isNeighborStray && !pg.canHerd && (pg.g.position.x < -half + 0.35 || pg.g.position.x > half - 0.1 || Math.abs(pg.g.position.z) > half - 0.1)
        );
        const herdDogs = petGroups.filter(pg => !pg.dead && !pg.isNeighborStray && pg.canHerd);
        const outDogs = herdDogs.filter(pg => pg.g.position.x < -half + 0.35 || pg.g.position.x > half - 0.1 || Math.abs(pg.g.position.z) > half - 0.1);

        if (outLivestock.length === 0 && outDogs.length === 0) {
          herdActiveRef.current.active = false;
          herdDogs.forEach(d => {
            if (d.mode === 'herd') { d.mode = 'pause'; d.modeTimer = 1.6; }
          });
          if (herdActiveRef.current.closeOnDone) {
            herdActiveRef.current.closeOnDone = false;
            if (gateOpenRef.current) onGateStateChangeRef.current?.(false);
          }
        } else {
          const targetOut = outLivestock[0];
          const primaryDog = herdDogs[0];
          if (targetOut && primaryDog) {
            primaryDog.mode = 'herd';
            primaryDog.speed = 3.5;
            primaryDog.modeTimer = 2.0;
            const dToGateX = targetOut.g.position.x - (-half - 1.15);
            const dToGateZ = targetOut.g.position.z;
            const norm = Math.hypot(dToGateX, dToGateZ) || 1;
            primaryDog.tx = targetOut.g.position.x + (dToGateX / norm) * 1.45;
            primaryDog.tz = targetOut.g.position.z + (dToGateZ / norm) * 1.45;
            const dogDist = Math.hypot(primaryDog.g.position.x - targetOut.g.position.x, primaryDog.g.position.z - targetOut.g.position.z);
            if (dogDist < 3.0) {
              playPetSound(primaryDog, 'attack', 0.52, 2400);
              if (targetOut.mode !== 'herd_return') {
                const insideSpot = placeAt();
                targetOut.mode = 'herd_return';
                targetOut.tx = insideSpot.x;
                targetOut.tz = insideSpot.z;
                targetOut.speed = 2.45 * (targetOut.paceMult || 1);
                targetOut.modeTimer = 12.0;
              }
            }
          } else if (targetOut && !primaryDog) {
            if (targetOut.mode !== 'herd_return') {
              const insideSpot = placeAt();
              targetOut.mode = 'herd_return';
              targetOut.tx = insideSpot.x;
              targetOut.tz = insideSpot.z;
              targetOut.speed = 2.15 * (targetOut.paceMult || 1);
              targetOut.modeTimer = 12.0;
            }
          } else if (outDogs.length > 0) {
            outDogs.forEach(d => {
              if (d.mode !== 'herd_return') {
                const insideSpot = placeAt();
                d.mode = 'herd_return';
                d.tx = insideSpot.x;
                d.tz = insideSpot.z;
                d.speed = 2.9;
                d.modeTimer = 10.0;
              }
            });
          }
        }
      }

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

      // Alvo suave da câmera por foco selecionado (visitante aproxima a câmera gradualmente do horizonte até o rancho!)
      const focus = cameraFocusRef.current;
      const isVisitorEntry = visitorModeRef.current && selfVisitorActor && !selfVisitorActor.arrivedAtRanch && !userMovedCamera;
      const isVisitorLeaving = visitorModeRef.current && selfVisitorActor && selfVisitorActor.leaving;
      const wantTarget = isVisitorEntry
        ? new THREE.Vector3(selfVisitorActor!.g.position.x * 0.45, 0.95, Math.max(0, selfVisitorActor!.g.position.z * 0.55))
        : isVisitorLeaving
          ? new THREE.Vector3(selfVisitorActor!.g.position.x * 0.5, 0.95, Math.max(0, selfVisitorActor!.g.position.z * 0.6))
          : focus === 'crops'
            ? new THREE.Vector3(hortaCenterX, 0.65, 0)
            : focus === 'overview'
              ? new THREE.Vector3(hasHorta ? hortaCenterX * 0.42 : 0, 0.75, 0)
              : new THREE.Vector3(0, 0.9, 0);
      camTarget.lerp(wantTarget, isVisitorEntry ? 0.045 : 0.08);
      if (isVisitorEntry) {
        camDist = THREE.MathUtils.lerp(camDist, 14.0, 0.025);
        camPitch = THREE.MathUtils.lerp(camPitch, 0.52, 0.03);
      }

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

      // Inicia cena interativa apenas durante o horário de expediente do dono (ou livre para visitante!)
      const careActorStart = visitorModeRef.current ? selfVisitorActor : farmerActor;
      const canRunCareNow = visitorModeRef.current ? Boolean(careActorStart && !leavingSelfRef.current) : Boolean(careActorStart && farmerRoutine.isWorkingHours);
      if (!activeCare && pendingCareRef.current && careActorStart && canRunCareNow) {
        const cmd = pendingCareRef.current;
        pendingCareRef.current = null;
        while (careActorStart.heldItemGroup.children.length > 0) {
          careActorStart.heldItemGroup.remove(careActorStart.heldItemGroup.children[0]);
        }
        careActorStart.morningProp = undefined;
        if (cmd.kind === 'farm') {
          const initPhase = cmd.farmAction === 'fertilize' ? 'fetching_compost' : 'approaching';
          activeCare = { cmd, phase: initPhase, elapsed: 0, tickAcc: 0, bitesDone: 0, stepAccum: 0 };
          careActorStart.mode = 'care_script';
          if (cmd.farmAction === 'plant') {
            const seedMesh = buildSeedPouchMesh(cmd.seedTitle || 'Semente', cmd.plantVisualType || 'plant');
            careActorStart.heldItemGroup.add(seedMesh);
          } else if (cmd.farmAction === 'harvest' || cmd.farmAction === 'clear_spoiled') {
            // Caixa de madeira vazia nas mãos para colher ou recolher restos podres
            const crate = new THREE.Group();
            const cm = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc28a49, roughness: 0.85 });
            const cBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.36), cm);
            crate.add(cBase);
            careActorStart.heldItemGroup.add(crate);
          }
        } else if (cmd.kind === 'refill_water') {
          if (cmd.via === 'item') {
            careActorStart.heldItemGroup.add(createHeldBucketMesh('water'));
          }
          // Se via === 'pump', avatar caminha de mãos vazias até a bomba e pega o balde vazio lá!
          activeCare = {
            cmd,
            phase: cmd.via === 'pump' ? 'walking_pump' : 'carrying_to_trough',
            elapsed: 0,
            tickAcc: 0,
            bitesDone: 0,
            stepAccum: 0,
          };
          careActorStart.mode = 'care_script';
        } else {
          const pet = petGroups.find(p => p.id === cmd.petId);
          if (pet && !pet.dead) {
            pet.mode = 'care_hold';
            pet.modeTimer = 30;
            activeCare = { cmd, phase: 'approaching', elapsed: 0, tickAcc: 0, bitesDone: 0, stepAccum: 0 };
            careActorStart.mode = 'care_script';
            if (cmd.kind === 'feed') {
              const tx = cmd.foodImageUrl ? getCropIconTex(cmd.foodImageUrl) : null;
              if (tx) {
                const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true }));
                sp.scale.set(0.42, 0.42, 1);
                careActorStart.heldItemGroup.add(sp);
                activeCare.heldSprite = sp;
              } else {
                const treat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.26), new THREE.MeshStandardMaterial({ color: 0xf59e0b }));
                careActorStart.heldItemGroup.add(treat);
              }
            } else if (cmd.kind === 'bottle_feed') {
              const bottle = new THREE.Group();
              const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.28, 12), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
              const tipM = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.09, 10), new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.5 }));
              tipM.position.y = 0.18;
              bottle.add(bodyM, tipM);
              careActorStart.heldItemGroup.add(bottle);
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
            try { pg.mixer.update(dt); } catch { }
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

        const goalPet = hasPen && !pg.isNeighborStray
          ? computeRouteGoal(pg.g.position.x, pg.g.position.z, pg.tx, pg.tz)
          : { x: pg.tx, z: pg.tz };
        const dx = goalPet.x - pg.g.position.x;
        const dz = goalPet.z - pg.g.position.z;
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
          const allowOutsidePet = Boolean(
            pg.isNeighborStray ||
            !hasPen ||
            (!pg.isNursingMother && !pg.isDependentBaby && (gateOpenRef.current || caretakerSupervisingGraze || pg.mode === 'graze' || pg.mode === 'crop_raid' || pg.mode === 'herd')) ||
            herdActiveRef.current.active ||
            pg.mode === 'herd_return' ||
            prevPX < -half - 0.05 ||
            prevPX > half + 0.05 ||
            Math.abs(prevPZ) > half + 0.05
          );
          const resolvedP = resolveStaticCollision(
            prevPX + vx * step,
            prevPZ + vz * step,
            0.46,
            allowOutsidePet,
            ignoreObs,
            petPenLimit,
            prevPX,
            prevPZ
          );
          const movedP = Math.hypot(resolvedP.x - prevPX, resolvedP.z - prevPZ);
          if (step > 0.005 && movedP < step * 0.25) {
            pg.stuckTime = (pg.stuckTime || 0) + dt;
            if ((pg.stuckTime || 0) > 1.0) {
              pg.stuckTime = 0;
              pg.stuckSide = -(pg.stuckSide || 1);
              if (pg.mode === 'sleep') {
                pg.tx = resolvedP.x; pg.tz = resolvedP.z;
              } else if (pg.isNeighborStray) {
                const op = placeOutsidePasture(); pg.tx = op.x; pg.tz = op.z; pg.modeTimer = 2.4;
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
          if (!pg.legs) pg.g.position.y = Math.abs(Math.sin(t * (pg.mode === 'run' || pg.mode === 'play' || pg.mode === 'herd' ? 11 : 8))) * (pg.mode === 'run' || pg.mode === 'herd' ? 0.08 : 0.045);

          const nearPoop = poopList.some(pp => Math.hypot(pp.x - pg.g.position.x, pp.z - pg.g.position.z) < 1.8);
          const thought = pg.isNeighborStray ? '🥺🔎 Perdido'
            : pg.mode === 'herd' ? '🐕📣 Pastoreando!'
              : pg.mode === 'herd_return' ? '🐾🏡'
                : pg.mode === 'crop_raid' ? '🌾👀'
                  : pg.angry ? '😠💢'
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
            if (foodLevelRef.current <= 1) {
              pg.mode = 'pause';
              pg.modeTimer = 1.2;
              setActorBubble(pg, '‼️🌾', 'thought');
              return;
            }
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
            if (waterLevelRef.current <= 1) {
              pg.mode = 'pause';
              pg.modeTimer = 1.2;
              setActorBubble(pg, '‼️💧', 'thought');
              return;
            }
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
          } else if (pg.mode === 'crop_raid') {
            pg.base.rotation.x = 0.24 + Math.sin(t * 9) * 0.08;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, '🌾😋', 'thought');
            if (typeof pg.targetCropIdx === 'number') {
              const sIdx = pg.targetCropIdx;
              pg.targetCropIdx = undefined;
              pg.hunger = Math.min(100, pg.hunger + 28);
              playPetSound(pg, 'grunt', 0.55, 2500, true);
              onCropEatenByPetRef.current?.(sIdx, pg.id);
            }
            pg.mode = 'graze';
            const op = placeOutsidePasture();
            pg.tx = op.x; pg.tz = op.z; pg.modeTimer = 3.5;
          } else if (pg.mode === 'herd' || pg.mode === 'herd_return') {
            pg.base.rotation.x = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, pg.mode === 'herd' ? '🐕✅' : '🏡', 'thought');
            if (pg.mode === 'herd_return' && (!hasPen || pg.g.position.x > -half + 0.45)) {
              pg.mode = 'pause';
              pg.modeTimer = 2.0;
            }
          } else if (pg.mode === 'pause') {
            pg.base.rotation.x = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            const mood = pg.isNeighborStray
              ? '🥺🏡'
              : (pg.isOrphan && (pg.hunger < 80 || pg.thirst < 80))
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
            setActorBubble(pg, pg.isNeighborStray ? '🔎🌿' : pg.sad ? '😢' : pg.angry ? '💢' : '🌿', 'thought');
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
          if (moving) { pg.legPhase += dt * (pg.mode === 'run' ? 10 : 7); const a = Math.sin(pg.legPhase) * 0.7; pg.legs.skin.leftLeg.rotation.x = a; pg.legs.skin.rightLeg.rotation.x = -a; pg.legs.skin.leftArm.rotation.x = -a * 0.85; pg.legs.skin.rightArm.rotation.x = a * 0.85; }
          else if (pg.legPhase) { pg.legPhase = 0; try { pg.legs.skin.resetJoints(); } catch { /* noop */ } }
        }
      });

      // 1) Execução de cenas interativas (pelo Dono em modo normal, ou pelo Visitante em visitorMode)
      const careActor = visitorModeRef.current ? selfVisitorActor : farmerActor;
      if (activeCare && careActor) {
        const ac = activeCare;
        ac.elapsed += dt;
        const cmd = ac.cmd;

        if (cmd.kind === 'farm') {
          const wp = slotWorld(cmd.slotIndex);
          const moveActorOutside = (gx: number, gz: number, bubbleText: string, spd = 3.0) => {
            const curX = careActor.g.position.x;
            const curZ = careActor.g.position.z;
            const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
            const targetX = wpGoal.x;
            const targetZ = wpGoal.z;

            const dx = targetX - curX;
            const dz = targetZ - curZ;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.28 || targetX !== gx || targetZ !== gz) {
              if (dist > 0.05) {
                careActor.g.position.x += (dx / dist) * Math.min(dist, spd * dt);
                careActor.g.position.z += (dz / dist) * Math.min(dist, spd * dt);
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(dx, dz), 0.18);
                careActor.g.rotation.y = careActor.yaw;
                careActor.phase += dt * 7.5;
                const a = Math.sin(careActor.phase) * 0.7;
                applyWalkArmPose(careActor, a, careActor === farmerActor);
              }
              setActorBubble(careActor, bubbleText, 'thought');
              return false;
            }
            return true;
          };

          if (ac.phase === 'fetching_compost') {
            if (moveActorOutside(compostPos.x, compostPos.z + 1.15, '♻️ Pegando adubo')) {
              const bag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.24), new THREE.MeshStandardMaterial({ color: 0x3f2e18 }));
              careActor.heldItemGroup.add(bag);
              ac.phase = 'approaching';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'approaching') {
            if (moveActorOutside(wp.x + 0.9, wp.z, cmd.farmAction === 'harvest' ? '🧺 Indo colher' : cmd.farmAction === 'clear_spoiled' ? '🧹 Indo limpar planta podre' : '🌱')) {
              ac.phase = 'farming';
              ac.elapsed = 0;
              try { careActor.po.skin.resetJoints(); } catch {}
            }
          } else if (ac.phase === 'farming') {
            careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(wp.x - careActor.g.position.x, wp.z - careActor.g.position.z), 0.2);
            careActor.g.rotation.y = careActor.yaw;
            if (cmd.farmAction === 'till') {
              if (careActor === farmerActor && workOutfitGroupRef.current) {
                workOutfitGroupRef.current.fork.visible = careActor.heldItemGroup.children.length === 0;
              }
              const thrust = Math.sin(t * 10);
              const armSign = careActor.domArm === careActor.po?.skin?.leftArm ? -1 : 1;
              careActor.domArm.rotation.x = -0.68 + thrust * 0.42;
              careActor.domArm.rotation.z = 0.32 * armSign;
              careActor.domArm.rotation.y = -0.35 * armSign;
              careActor.offArm.rotation.x = -0.48 + thrust * 0.34;
              careActor.offArm.rotation.z = -0.45 * armSign;
            } else {
              careActor.domArm.rotation.x = -0.75 + Math.sin(t * 11) * 0.55;
            }
            const label =
              cmd.farmAction === 'till' ? 'Arando a terra! ⛏️'
              : cmd.farmAction === 'plant' ? `Jogando ${cmd.seedTitle || 'sementes'}! 🌱`
              : cmd.farmAction === 'water' ? 'Regando a planta! 💧'
              : cmd.farmAction === 'fertilize' ? 'Adubando a terra! ♻️'
              : cmd.farmAction === 'clear_spoiled' ? 'Recolhendo restos podres! 🥀'
              : 'Colhendo na caixa! 🧺';
            careActor.speechLine = label;
            setActorBubble(careActor, label, 'speech');
            if (cmd.farmAction === 'water') {
              sprayDrops.forEach((d, di) => {
                d.mesh.visible = true;
                const ph = (t * 2.5 + di * 0.13) % 1;
                d.mesh.position.set(wp.x + Math.sin(di * 1.9) * 0.35 * ph, 1.05 - ph * 0.95, wp.z + Math.cos(di * 2.3) * 0.35 * ph);
              });
            }
            if (ac.elapsed >= 1.2) {
              if (cmd.farmAction === 'harvest') {
                const tx = cmd.seedImageUrl ? getCropIconTex(cmd.seedImageUrl) : null;
                if (tx) {
                  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true }));
                  sp.scale.set(0.36, 0.36, 1);
                  sp.position.y = 0.22;
                  careActor.heldItemGroup.add(sp);
                }
                ac.phase = 'carrying_to_stock';
                ac.elapsed = 0;
              } else if (cmd.farmAction === 'clear_spoiled' && hasCompost) {
                while (careActor.heldItemGroup.children.length > 0) {
                  careActor.heldItemGroup.remove(careActor.heldItemGroup.children[0]);
                }
                careActor.heldItemGroup.add(createHeldBucketMesh('poop'));
                ac.phase = 'carrying_to_compost';
                ac.elapsed = 0;
              } else {
                const finished = cmd;
                cleanupCareScene();
                onCareCompleteRef.current?.(finished);
              }
            }
          } else if (ac.phase === 'carrying_to_stock') {
            if (moveActorOutside(stockPos.x, stockPos.z + 1.18, '📦 Levando ao Estoque!')) {
              setActorBubble(careActor, '📦 Guardado no Estoque!', 'speech');
              const finished = cmd;
              cleanupCareScene();
              onCareCompleteRef.current?.(finished);
            }
          } else if (ac.phase === 'carrying_to_compost') {
            if (moveActorOutside(compostPos.x, compostPos.z + 1.15, '♻️ Levando à Composteira!')) {
              setActorBubble(careActor, '♻️ Depositado na Composteira!', 'speech');
              const finished = cmd;
              cleanupCareScene();
              onCareCompleteRef.current?.(finished);
            }
          }
        } else if (cmd.kind === 'refill_water') {
          const moveActorWater = (gx: number, gz: number, bubbleText: string, spd = 2.8, ignoreTag?: string) => {
            const curX = careActor.g.position.x;
            const curZ = careActor.g.position.z;
            const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
            const targetX = wpGoal.x;
            const targetZ = wpGoal.z;
            const dx = targetX - curX;
            const dz = targetZ - curZ;
            const dist = Math.hypot(dx, dz);
            const inPenNow = hasPen && curX > -half + 0.05 && curX < half - 0.05 && curZ > -half + 0.05 && curZ < half - 0.05;
            const destInPen = hasPen && gx > -half + 0.05 && gx < half - 0.05 && gz > -half + 0.05 && gz < half - 0.05;
            if (dist > 0.32 || targetX !== gx || targetZ !== gz) {
              if (dist > 0.04) {
                const step = Math.min(dist, spd * dt);
                const rawNextX = curX + (dx / dist) * step;
                const rawNextZ = curZ + (dz / dist) * step;
                // Usa colisão de obstáculos internos apenas quando já está no destino final dentro do cercado (nunca trava fora ou no portão!)
                const nx = targetX === gx && inPenNow && destInPen
                  ? resolveStaticCollision(rawNextX, rawNextZ, 0.38, false, ignoreTag)
                  : { x: rawNextX, z: rawNextZ };
                careActor.g.position.x = nx.x;
                careActor.g.position.z = nx.z;
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(dx, dz), 0.18);
                careActor.g.rotation.y = careActor.yaw;
                careActor.phase += dt * 7.5;
                const a = Math.sin(careActor.phase) * 0.68;
                applyWalkArmPose(careActor, a, careActor === farmerActor);
              }
              setActorBubble(careActor, bubbleText, 'speech');
              return false;
            }
            try { careActor.po.skin.resetJoints(); } catch {}
            return true;
          };

          if (ac.phase === 'walking_pump') {
            if (moveActorWater(pumpPos.x - 0.68, pumpPos.z + 0.65, '🚰 Indo à Bomba d\'Água!')) {
              // Chegou na bomba: pega o balde vazio metálico na mão dominante (sem água ainda!)
              if (pumpRestBucket) pumpRestBucket.visible = false;
              while (careActor.heldItemGroup.children.length > 0) {
                careActor.heldItemGroup.remove(careActor.heldItemGroup.children[0]);
              }
              careActor.heldItemGroup.add(createHeldBucketMesh('empty'));
              ac.phase = 'pumping';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'pumping') {
            careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(pumpPos.x - careActor.g.position.x, pumpPos.z - careActor.g.position.z), 0.2);
            careActor.g.rotation.y = careActor.yaw;
            careActor.domArm.rotation.x = -0.58 + Math.sin(t * 10) * 0.18;
            careActor.heldItemGroup.rotation.x = -careActor.domArm.rotation.x * 0.85;
            careActor.offArm.rotation.x = -0.82 + Math.sin(t * 10) * 0.35;
            if (pumpLeverPivot) pumpLeverPivot.rotation.z = Math.sin(t * 10) * 0.5;
            setActorBubble(careActor, '🚰 Bombeando água pro balde...', 'speech');
            sprayDrops.forEach((d, di) => {
              d.mesh.visible = true;
              const ph = (t * 2.5 + di * 0.12) % 1;
              d.mesh.position.set(pumpPos.x - 0.34, 0.78 - ph * 0.45, pumpPos.z + 0.08 + Math.sin(di) * 0.06);
            });
            if (ac.elapsed >= 1.8) {
              if (pumpLeverPivot) pumpLeverPivot.rotation.z = 0;
              sprayDrops.forEach(d => { d.mesh.visible = false; });
              while (careActor.heldItemGroup.children.length > 0) {
                careActor.heldItemGroup.remove(careActor.heldItemGroup.children[0]);
              }
              careActor.heldItemGroup.add(createHeldBucketMesh('water'));
              ac.phase = 'carrying_to_trough';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'carrying_to_trough') {
            if (moveActorWater(waterPos.x - 0.8, waterPos.z + 0.92, '💧 Levando água pro Bebedouro!', 2.8, 'water')) {
              ac.phase = 'pouring';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'pouring') {
            careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(waterPos.x - careActor.g.position.x, waterPos.z - careActor.g.position.z), 0.22);
            careActor.g.rotation.y = careActor.yaw;
            careActor.domArm.rotation.x = -0.95 + Math.sin(t * 9) * 0.22;
            careActor.heldItemGroup.rotation.x = 0.75;
            setActorBubble(careActor, '💧 Enchendo o Bebedouro!', 'speech');
            sprayDrops.forEach((d, di) => {
              d.mesh.visible = true;
              const ph = (t * 2.6 + di * 0.11) % 1;
              d.mesh.position.set(waterPos.x - 0.2 + Math.sin(di) * 0.25, 0.95 - ph * 0.55, waterPos.z + Math.cos(di) * 0.18);
            });
            if (ac.elapsed >= 1.15) {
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
            const walkCareActorTo = (gx: number, gz: number, spd = 2.7, ignoreTag?: string) => {
              const curX = careActor.g.position.x;
              const curZ = careActor.g.position.z;
              const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
              if (wpGoal.x !== gx || wpGoal.z !== gz) {
                const wdx = wpGoal.x - curX;
                const wdz = wpGoal.z - curZ;
                const wdist = Math.hypot(wdx, wdz);
                if (wdist > 0.04) {
                  const step = Math.min(wdist, spd * dt);
                  careActor.g.position.x += (wdx / wdist) * step;
                  careActor.g.position.z += (wdz / wdist) * step;
                  careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(wdx, wdz), 0.18);
                  careActor.g.rotation.y = careActor.yaw;
                  careActor.phase += dt * 7.5;
                  const a = Math.sin(careActor.phase) * 0.68;
                  applyWalkArmPose(careActor, a, careActor === farmerActor);
                }
                return false;
              }
              const dx = gx - curX;
              const dz = gz - curZ;
              const dist = Math.hypot(dx, dz);
              if (dist > 0.34) {
                let vx = dx / dist;
                let vz = dz / dist;
                if (careActor.careStuckTime > 0.28) {
                  const side = careActor.stuckSide;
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
                  curX < -half || gx < -half,
                  careActor.careStuckTime > 0.2 ? 'hay' : ignoreTag,
                  undefined,
                  curX,
                  curZ
                );
                const nextDist = Math.hypot(gx - next.x, gz - next.z);
                const distImproved = (careActor.careLastDist ?? 999) - nextDist;
                if (step > 0.005 && distImproved < step * 0.2) {
                  careActor.careStuckTime += dt;
                  if (careActor.careStuckTime > 1.0) {
                    careActor.careStuckTime = 0;
                    careActor.careLastDist = undefined;
                    careActor.stuckSide = -careActor.stuckSide;
                    try { careActor.po.skin.resetJoints(); } catch {}
                    return true;
                  }
                } else {
                  careActor.careStuckTime = Math.max(0, careActor.careStuckTime - dt * 1.5);
                  careActor.careLastDist = nextDist;
                }
                careActor.g.position.x = next.x;
                careActor.g.position.z = next.z;
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(vx, vz), 0.18);
                careActor.g.rotation.y = careActor.yaw;
                careActor.phase += dt * 7.5;
                const a = Math.sin(careActor.phase) * 0.68;
                applyWalkArmPose(careActor, a, careActor === farmerActor);
                return false;
              }
              careActor.careStuckTime = 0;
              careActor.careLastDist = undefined;
              try { careActor.po.skin.resetJoints(); } catch {}
              return true;
            };

            const walkNearPet = (spd = 2.7) => {
              const dToPet = Math.hypot(pet.g.position.x - careActor.g.position.x, pet.g.position.z - careActor.g.position.z);
              if (dToPet <= 1.42 || ac.elapsed > 3.6) {
                careActor.careStuckTime = 0;
                careActor.careLastDist = undefined;
                try { careActor.po.skin.resetJoints(); } catch {}
                return true;
              }
              const petOut = hasPen && (pet.g.position.x < -half || Math.abs(pet.g.position.z) > half);
              const spot = findClearSpotNear(pet.g.position.x, pet.g.position.z, 0.45, 'hay', undefined, petOut);
              return walkCareActorTo(spot.x, spot.z, spd, 'hay');
            };

            const petRef = petGenderTerms(pet);

            const faceEachOther = () => {
              careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(pet.g.position.x - careActor.g.position.x, pet.g.position.z - careActor.g.position.z), 0.18);
              careActor.g.rotation.y = careActor.yaw;
              pet.yaw = lerpAngle(pet.yaw, Math.atan2(careActor.g.position.x - pet.g.position.x, careActor.g.position.z - pet.g.position.z), 0.18);
              pet.g.rotation.y = pet.yaw;
            };

            if (cmd.kind === 'refuse') {
              if (ac.phase === 'approaching') {
                setActorBubble(careActor, `Vem cá, ${petRef.callName}...`, 'speech');
                if (walkNearPet(2.7)) {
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
                setActorBubble(careActor, cmd.reason, 'speech');
                if (ac.elapsed >= 1.55) {
                  const finished = cmd;
                  cleanupCareScene();
                  onCareCompleteRef.current?.(finished);
                }
              }
            } else if (cmd.kind === 'feed') {
              if (ac.phase === 'approaching') {
                careActor.speechLine = `Trouxe ${cmd.foodTitle}! 🍽️`;
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '👀', 'thought');
                if (walkNearPet(2.7)) {
                  ac.phase = 'offering';
                  ac.elapsed = 0;
                  playPetSound(pet, 'grunt', 0.55, 1500, true);
                }
              } else if (ac.phase === 'offering') {
                faceEachOther();
                careActor.domArm.rotation.x = -0.95;
                careActor.heldItemGroup.rotation.x = 0.45;
                pet.base.rotation.x = 0.18 + Math.sin(t * 10) * 0.06;
                careActor.speechLine = `Cheira aqui, ${petRef.callName}!`;
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '👃✨', 'thought');
                if (ac.elapsed >= 1.25) {
                  ac.phase = 'biting';
                  ac.elapsed = 0;
                  ac.tickAcc = 0;
                }
              } else if (ac.phase === 'biting') {
                faceEachOther();
                careActor.domArm.rotation.x = -0.9;
                careActor.heldItemGroup.rotation.x = 0.45;
                pet.base.rotation.x = 0.24 + Math.sin(t * 14) * 0.1;
                careActor.speechLine = `Comendo devagar... (${ac.bitesDone}/4)`;
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '😋🍽️', 'thought');
                ac.tickAcc += dt;
                if (ac.tickAcc >= 0.78) {
                  ac.tickAcc = 0;
                  ac.bitesDone += 1;
                  const rem = Math.max(0.15, 1 - ac.bitesDone * 0.25);
                  if (activeCare.heldSprite) activeCare.heldSprite.scale.setScalar(0.42 * rem);
                  else if (careActor.heldItemGroup.children[0]) careActor.heldItemGroup.children[0].scale.setScalar(rem);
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
                setActorBubble(careActor, `Trouxe leitinho, ${petRef.callName}! 🍼`, 'speech');
                setActorBubble(pet, '🍼👀', 'thought');
                if (walkNearPet(2.7)) {
                  ac.phase = 'biting';
                  ac.elapsed = 0;
                  ac.tickAcc = 0;
                  playPetSound(pet, 'grunt', 0.48, 1200, true);
                }
              } else {
                faceEachOther();
                careActor.domArm.rotation.x = -1.0;
                careActor.heldItemGroup.rotation.x = 0.55;
                pet.base.rotation.x = 0.20 + Math.sin(t * 11) * 0.08;
                setActorBubble(careActor, `Calma, ${petRef.littleAdj}... (${ac.bitesDone}/4)`, 'speech');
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
                careActor.speechLine = 'Vamos beber água! 💧';
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '💧', 'thought');
                if (walkNearPet(2.7)) {
                  ac.phase = 'leading';
                  ac.elapsed = 0;
                }
              } else if (ac.phase === 'leading') {
                careActor.speechLine = 'Vem comigo pro bebedouro!';
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '🐾💧', 'thought');
                const slotW = WATER_SLOTS[0];
                const arrivedF = walkCareActorTo(slotW.x - 1.1, slotW.z + 0.15, 2.6, 'water');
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
                posAttr.setXYZ(0, careActor.g.position.x, 1.0, careActor.g.position.z);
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
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(pet.g.position.x - careActor.g.position.x, pet.g.position.z - careActor.g.position.z), 0.16);
                careActor.g.rotation.y = careActor.yaw;
                careActor.speechLine = 'Bebe à vontade! 💧';
                setActorBubble(careActor, careActor.speechLine, 'speech');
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
                careActor.speechLine = `Oi, ${petRef.callName}! 💬`;
                setActorBubble(careActor, careActor.speechLine, 'speech');
                if (walkNearPet(2.7)) {
                  ac.phase = 'interacting';
                  ac.elapsed = 0;
                  ac.tickAcc = 0;
                  playPetSound(pet, 'grunt', 0.58, 1500, true);
                }
              } else if (ac.phase === 'interacting') {
                faceEachOther();
                careActor.domArm.rotation.x = -0.85 + Math.sin(t * 10) * 0.32;
                pet.g.position.y = Math.abs(Math.sin(t * 10)) * 0.14;
                const lines = [`Conversando com ${petRef.subjectWithArticle} 💬`, `Fazendo carinho ${petRef.isFemale ? 'nela' : 'nele'}! ❤️`, `Brincando com ${petRef.callName}! 🐾`];
                careActor.speechLine = lines[Math.min(2, Math.floor(ac.elapsed / 1.1))];
                setActorBubble(careActor, careActor.speechLine, 'speech');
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
                careActor.speechLine = 'Hora do banho! 🛁';
                setActorBubble(careActor, careActor.speechLine, 'speech');
                if (walkNearPet(2.7)) {
                  ac.phase = 'leading';
                  ac.elapsed = 0;
                }
              } else if (ac.phase === 'leading') {
                careActor.speechLine = 'Vamos pro banho! 🚿';
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '🛁', 'thought');
                const arrivedF = walkCareActorTo(bathPos.x + 1.32, bathPos.z, 2.7, 'bath_post');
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
                posAttr.setXYZ(0, careActor.g.position.x, 1.0, careActor.g.position.z);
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
                careActor.domArm.rotation.x = -0.85 + Math.sin(t * 12) * 0.3;
                careActor.offArm.rotation.x = -0.65 + Math.cos(t * 11) * 0.25;
                careActor.speechLine = 'Lavando com a mangueira! 💦🧼';
                setActorBubble(careActor, careActor.speechLine, 'speech');
                setActorBubble(pet, '🛁💦', 'thought');
                sprayDrops.forEach((d, di) => {
                  d.mesh.visible = true;
                  const ph = (t * 2.8 + di * 0.09) % 1;
                  const sx = careActor.g.position.x + (pet.g.position.x - careActor.g.position.x) * ph;
                  const sz = careActor.g.position.z + (pet.g.position.z - careActor.g.position.z) * ph;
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
      }

      // 2) Atualiza o avatar do DONO (autônomo no modo dono, ou espelhado ao vivo do servidor no modo visitante!)
      if (farmerActor && (visitorModeRef.current || !activeCare)) {
        if (visitorModeRef.current) {
          const bridgeV = liveBridgeRef?.current;
          const hs = bridgeV?.hostSnapshot;
          if (!bridgeV?.ownerOnline || !hs?.farmer || hs.farmer.visible === false) {
            farmerActor.g.visible = false;
            setActorBubble(farmerActor, null, 'thought');
          } else {
            const hf = hs.farmer;
            farmerActor.g.visible = true;
            const prevX = farmerActor.g.position.x;
            const prevZ = farmerActor.g.position.z;
            farmerActor.g.position.x = THREE.MathUtils.lerp(prevX, Number(hf.x || 0), 0.2);
            farmerActor.g.position.z = THREE.MathUtils.lerp(prevZ, Number(hf.z || 0), 0.2);
            farmerActor.yaw = lerpAngle(farmerActor.yaw, Number(hf.yaw || 0), 0.2);
            farmerActor.g.rotation.y = farmerActor.yaw;
            const wg = workOutfitGroupRef.current;
            if (wg && typeof hf.workOutfit === 'boolean') {
              wg.hat.visible = hf.workOutfit;
              wg.apron.visible = hf.workOutfit;
              wg.fork.visible = hf.workOutfit;
            }
            const movedDist = Math.hypot(farmerActor.g.position.x - prevX, farmerActor.g.position.z - prevZ);
            if (movedDist > 0.015 || hf.moving) {
              farmerActor.phase += dt * 7.5;
              const fa = Math.sin(farmerActor.phase) * 0.6;
              farmerActor.po.skin.leftLeg.rotation.x = fa;
              farmerActor.po.skin.rightLeg.rotation.x = -fa;
              farmerActor.po.skin.leftArm.rotation.x = -fa * 0.75;
              farmerActor.po.skin.rightArm.rotation.x = fa * 0.75;
            } else {
              try { farmerActor.po.skin.resetJoints(); } catch {}
            }
            setActorBubble(farmerActor, hf.bubbleText || null, hf.bubbleText ? 'speech' : 'thought');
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

          const setFarmerOutfitVis = (isWork: boolean) => {
            workOutfitRef.current = isWork;
            const wg = workOutfitGroupRef.current;
            if (wg) {
              wg.hat.visible = isWork;
              wg.apron.visible = isWork;
              wg.fork.visible = isWork;
            }
            onAutoOutfitChangeRef.current?.(isWork);
          };

          const walkAlongBarnRoute = (gx: number, gz: number, spd = 2.5) => {
            const curX = farmerActor!.g.position.x;
            const curZ = farmerActor!.g.position.z;
            const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
            const goalX = wpGoal.x;
            const goalZ = wpGoal.z;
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
                farmerActor!.phase += dt * 7.5;
                const a = Math.sin(farmerActor!.phase) * 0.65;
                applyWalkArmPose(farmerActor!, a, true);
              }
              return false;
            }
            try { farmerActor!.po.skin.resetJoints(); } catch { }
            return true;
          };

          const primaryC = activeCaretakerRef.current;
          const workingC = resolveWorkingCaretakerNpc(primaryC);
          const careStNow = workingC ? getCaretakerWorkStatus(primaryC || workingC, realNowMs) : null;
          const onboardingCaretaker = Boolean(
            !visitorNameRef.current &&
            caretakerActor &&
            workingC &&
            careStNow?.onDuty &&
            caretakerActor.onboardPhase !== 'done'
          );
          const caretakerSupervising = Boolean(
            !visitorNameRef.current &&
            caretakerActor &&
            workingC &&
            careStNow?.onDuty &&
            caretakerActor.onboardPhase === 'done' &&
            farmerRoutine.isWorkingHours &&
            !farmerRoutine.shouldBeInHouse &&
            !farmerRoutine.isMorningChill &&
            !farmerRoutine.isLunchBreak
          );

          // Dispara ida para a casinha depois das 20h00
          if (farmerRoutine.shouldBeInHouse && farmerActor.houseState === 'outside') {
            clearHeldProps();
            farmerActor.changingToCasual = undefined;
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
            setActorBubble(farmerActor, farmerActor.speechLine || 'Indo para casa... 🏡', 'speech');
            if (walkAlongBarnRoute(porchX, porchZ, 2.6)) {
              farmerActor.houseState = 'entering_door';
              farmerActor.doorTimer = 0;
            }
          } else if (farmerActor.houseState === 'entering_door') {
            farmerActor.doorTimer += dt;
            setActorBubble(farmerActor, farmerActor.changingToCasual === 'to_casual' ? 'Vou vestir roupa comum! 👕' : farmerActor.changingToCasual === 'to_work' ? 'Vestindo roupa da roça! 🧑‍🌾' : 'Boa noite! 🌙', 'speech');
            if (farmerActor.doorTimer > 0.45) {
              if (walkAlongBarnRoute(0, doorInZ, 2.6) || farmerActor.doorTimer > 2.2) {
                if (farmerActor.changingToCasual) {
                  farmerActor.houseState = 'changing_inside';
                  farmerActor.doorTimer = 0;
                  farmerActor.g.visible = false;
                  setActorBubble(farmerActor, null, 'thought');
                } else {
                  farmerActor.houseState = 'inside';
                  farmerActor.mode = 'inside_house';
                  farmerActor.g.visible = false;
                  setActorBubble(farmerActor, null, 'thought');
                }
              }
            }
          } else if (farmerActor.houseState === 'changing_inside') {
            farmerActor.doorTimer += dt;
            farmerActor.g.visible = false;
            setBarnBubble('👕 Trocando de roupa...');
            if (farmerActor.doorTimer >= 1.15) {
              const toCasual = farmerActor.changingToCasual === 'to_casual';
              setFarmerOutfitVis(!toCasual);
              farmerActor.autoSwappedCasual = toCasual;
              farmerActor.changingToCasual = undefined;
              farmerActor.houseState = 'exiting_door';
              farmerActor.mode = 'exiting_home';
              farmerActor.doorTimer = 0;
              farmerActor.g.visible = true;
              farmerActor.g.position.set(0, 0, doorInZ);
              farmerActor.speechLine = toCasual ? 'Bem mais à vontade! 😎👕' : 'Pronto pra lida! 💪🧑‍🌾';
            }
          } else if (farmerActor.houseState === 'exiting_door') {
            farmerActor.doorTimer += dt;
            setActorBubble(farmerActor, farmerActor.speechLine || pickFarmerGreeting(getLivingRanchPetRefs(), hasRoosterLive, true), 'speech');
            if (farmerActor.doorTimer > 0.45) {
              if (walkAlongBarnRoute(porchX, porchZ + 0.35, 2.8) || farmerActor.doorTimer > 2.2) {
                farmerActor.houseState = 'outside';
                farmerActor.mode = caretakerSupervising ? 'observe_watch' : farmerRoutine.isMorningChill ? 'morning_coffee' : 'stroll';
                farmerActor.timer = 0.2;
                farmerActor.tx = caretakerSupervising ? (-half - 2.1) : 0.8;
                farmerActor.tz = caretakerSupervising ? 0.8 : (porchZ + 0.6);
                farmerActor.speechLine = undefined;
              }
            }
          } else if (onboardingCaretaker && caretakerActor) {
            // Recepção e apresentações com o cuidador recém-chegado!
            clearHeldProps();
            farmerActor.g.position.y = 0;
            farmerActor.mode = 'greet_caretaker';
            const op = caretakerActor.onboardPhase;
            if (op === 'horizon_approach') {
              const wx = hasPen ? -half - 1.3 : -1.4;
              const wz = 2.1;
              const arrivedW = walkAlongBarnRoute(wx, wz, 2.5);
              if (arrivedW) {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(caretakerActor.g.position.x - farmerActor.g.position.x, caretakerActor.g.position.z - farmerActor.g.position.z), 0.16);
                farmerActor.g.rotation.y = farmerActor.yaw;
              }
              setActorBubble(farmerActor, 'Chegou o(a) novo(a) cuidador(a)! 👋', 'speech');
            } else if (op === 'greeting_player') {
              const txG = caretakerActor.g.position.x - 1.25;
              const tzG = caretakerActor.g.position.z;
              walkAlongBarnRoute(txG, tzG, 2.8);
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(caretakerActor.g.position.x - farmerActor.g.position.x, caretakerActor.g.position.z - farmerActor.g.position.z), 0.2);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.domArm.rotation.x = -0.8 + Math.sin(t * 6) * 0.28;
              setActorBubble(
                farmerActor,
                caretakerActor.onboardTimer < 2.6
                  ? `Prazer! Cuide bem da turma! 🤝`
                  : `Vem comigo, vou apresentar os bichos! 🐾`,
                'speech'
              );
            } else if (op === 'introducing_pets') {
              const pid = caretakerActor.onboardPetIds[caretakerActor.onboardPetIdx];
              const targetPet = petGroups.find(p => p.id === pid && !p.dead);
              if (targetPet) {
                const pSpot = findClearSpotNear(targetPet.g.position.x - 0.9, targetPet.g.position.z + 0.65, 0.45, 'hay');
                const arrivedP = walkAlongBarnRoute(pSpot.x, pSpot.z, 2.5);
                if (arrivedP) {
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(targetPet.g.position.x - farmerActor.g.position.x, targetPet.g.position.z - farmerActor.g.position.z), 0.18);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                  farmerActor.domArm.rotation.x = -0.95 + Math.sin(t * 5) * 0.2;
                  setActorBubble(farmerActor, `Esse(a) é ${targetPet.name}! ❤️`, 'speech');
                } else {
                  setActorBubble(farmerActor, `Olha ali ${targetPet.name}! 🐾`, 'speech');
                }
              } else {
                setActorBubble(farmerActor, 'Olha o rancho! 🏡', 'speech');
              }
            } else if (op === 'planning_start') {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(caretakerActor.g.position.x - farmerActor.g.position.x, caretakerActor.g.position.z - farmerActor.g.position.z), 0.16);
              farmerActor.g.rotation.y = farmerActor.yaw;
              setActorBubble(farmerActor, 'Fique à vontade para começar! 👍', 'speech');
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
                farmerActor.domArm.rotation.x = -0.85 + Math.sin(t * 2.5) * 0.35;
                farmerActor.heldItemGroup.rotation.x = -farmerActor.domArm.rotation.x * 0.85;
                setActorBubble(farmerActor, 'Café da manhã! ☕🥐', 'speech');
              } else if (farmerActor.mode === 'morning_reading') {
                farmerActor.domArm.rotation.x = -0.95;
                farmerActor.offArm.rotation.x = -0.85;
                farmerActor.heldItemGroup.rotation.x = 0.75;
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
                farmerActor.domArm.rotation.x = -0.85 + Math.sin(t * 3.4) * 0.35;
                farmerActor.heldItemGroup.rotation.x = 0.7;
                setActorBubble(farmerActor, 'Hora do almoço! 🍽️😋', 'speech');
              } else {
                farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.4) * 0.15;
                setActorBubble(farmerActor, 'Descansando após o almoço 😌🌳', 'speech');
              }
            }
          } else if (caretakerSupervising) {
            // Cuidador trabalhando: dono vai à casa vestir roupa comum (se ainda estiver de roça) e fica fora do curral observando / relaxando!
            if (workOutfitRef.current) {
              clearHeldProps();
              farmerActor.g.position.y = 0;
              farmerActor.changingToCasual = 'to_casual';
              farmerActor.houseState = 'walking_to_door';
              farmerActor.mode = 'going_home';
              farmerActor.doorTimer = 0;
              farmerActor.speechLine = 'O cuidador assumiu! Vou ficar à vontade 👕';
            } else {
              farmerActor.timer -= dt;
              const obsModes: FarmerMode[] = ['observe_watch', 'observe_coffee', 'observe_book', 'observe_exercise'];
              const insideNow = hasPen && farmerActor.g.position.x > -half - 0.5 && farmerActor.g.position.x < half + 0.5 && farmerActor.g.position.z > -half - 0.5 && farmerActor.g.position.z < half + 0.5;
              if (farmerActor.timer <= 0 || !obsModes.includes(farmerActor.mode) || insideNow) {
                clearHeldProps();
                const nextObs = obsModes[Math.floor(Math.random() * obsModes.length)];
                farmerActor.mode = nextObs;
                farmerActor.timer = 6.5 + Math.random() * 4.5;
                if (hasPen) {
                  // Fica do lado de fora da cerca observando o curral sem interferir
                  const southSpot = Math.random() < 0.45;
                  farmerActor.tx = southSpot ? (-half * 0.4 + Math.random() * half * 0.9) : (-half - 1.65 - Math.random() * 1.35);
                  farmerActor.tz = southSpot ? (half + 1.55 + Math.random() * 0.9) : (-2.0 + Math.random() * 5.0);
                } else {
                  farmerActor.tx = -2.4 + Math.random() * 4.8;
                  farmerActor.tz = barnZ + 2.5 + Math.random() * 1.6;
                }
                if (nextObs === 'observe_coffee') {
                  const mug = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }));
                  farmerActor.heldItemGroup.add(mug);
                  farmerActor.morningProp = 'coffee';
                } else if (nextObs === 'observe_book') {
                  const book = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: 0x3b82f6 }));
                  farmerActor.heldItemGroup.add(book);
                  farmerActor.morningProp = 'book';
                }
              }
              const arrivedObs = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 3.0);
              if (!arrivedObs) {
                setActorBubble(farmerActor, 'Indo observar lá fora... 🌿', 'thought');
              } else {
                const lookTargetX = caretakerActor ? caretakerActor.g.position.x : 0;
                const lookTargetZ = caretakerActor ? caretakerActor.g.position.z : 0;
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(lookTargetX - farmerActor.g.position.x, lookTargetZ - farmerActor.g.position.z), 0.12);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.g.position.y = 0;
                if (farmerActor.mode === 'observe_coffee') {
                  farmerActor.domArm.rotation.x = -0.85 + Math.sin(t * 2.4) * 0.35;
                  farmerActor.heldItemGroup.rotation.x = -farmerActor.domArm.rotation.x * 0.85;
                  setActorBubble(farmerActor, pickFarmerWatchPhrase(getLivingRanchPetRefs()), 'speech');
                } else if (farmerActor.mode === 'observe_book') {
                  farmerActor.domArm.rotation.x = -0.95;
                  farmerActor.offArm.rotation.x = -0.85;
                  farmerActor.heldItemGroup.rotation.x = 0.75;
                  farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.6) * 0.16;
                  setActorBubble(farmerActor, 'Lendo um livro de fora 📖😌', 'speech');
                } else if (farmerActor.mode === 'observe_exercise') {
                  const ex = Math.sin(t * 6.5);
                  farmerActor.po.skin.rightArm.rotation.z = -0.55 - Math.abs(ex) * 1.6;
                  farmerActor.po.skin.leftArm.rotation.z = 0.55 + Math.abs(ex) * 1.6;
                  farmerActor.g.position.y = Math.abs(ex) * 0.12;
                  setActorBubble(farmerActor, 'Exercícios ao ar livre 💪🌿', 'speech');
                } else {
                  farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.2) * 0.25;
                  setActorBubble(farmerActor, `Observando ${workingC?.name || 'o rancho'} trabalhar 👀✨`, 'speech');
                }
              }
            }
          } else if (farmerActor.autoSwappedCasual && !workOutfitRef.current && !visitorNameRef.current) {
            clearHeldProps();
            farmerActor.g.position.y = 0;
            farmerActor.changingToCasual = 'to_work';
            farmerActor.houseState = 'walking_to_door';
            farmerActor.mode = 'going_home';
            farmerActor.doorTimer = 0;
            farmerActor.speechLine = 'Cuidador saiu! Voltando pra lida 🧑‍🌾';
          } else {
            if (farmerActor.morningProp) clearHeldProps();
            farmerActor.g.position.y = 0;
            // Modo autônomo normal do fazendeiro (caminhada natural e animada)
            farmerActor.timer -= dt;
            if (farmerActor.timer <= 0 && farmerActor.mode !== 'carry_poop_compost' && (!hasPen || farmerActor.g.position.x > -half + 0.35)) {
              const living = petGroups.filter(x => !x.dead && !x.isNeighborStray);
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
                const lTerms = petGenderTerms(lonelyPet);
                const lOut = hasPen && (lonelyPet.g.position.x < -half || Math.abs(lonelyPet.g.position.z) > half);
                const petSpot = findClearSpotNear(lonelyPet.g.position.x, lonelyPet.g.position.z, 0.45, 'hay', undefined, lOut);
                farmerActor.mode = 'pet_interact';
                farmerActor.targetPetId = lonelyPet.id;
                farmerActor.tx = petSpot.x;
                farmerActor.tz = petSpot.z;
                farmerActor.timer = 4.2;
                farmerActor.speechLine = [
                  `Carinho ${lTerms.toTarget}! 💚`,
                  `Estou aqui, ${lTerms.callName}!`,
                ][Math.floor(Math.random() * 2)];
              } else if (hungryPet && hasFood && foodLevelRef.current > 5) {
                const feedSpot = findClearSpotNear(foodPos.x, foodPos.z + 1.05 * obsScale, 0.45);
                farmerActor.mode = 'feed';
                farmerActor.tx = feedSpot.x;
                farmerActor.tz = feedSpot.z;
                farmerActor.timer = 3.8;
                farmerActor.speechLine = ['Repondo a ração! 🥣', 'Comida fresquinha!'][Math.floor(Math.random() * 2)];
              } else if (living.length > 0 && Math.random() < 0.55) {
                const targetPet = living[Math.floor(Math.random() * living.length)];
                const tOut = hasPen && (targetPet.g.position.x < -half || Math.abs(targetPet.g.position.z) > half);
                const petSpot = findClearSpotNear(targetPet.g.position.x, targetPet.g.position.z, 0.45, 'hay', undefined, tOut);
                farmerActor.mode = 'pet_interact';
                farmerActor.targetPetId = targetPet.id;
                farmerActor.tx = petSpot.x;
                farmerActor.tz = petSpot.z;
                farmerActor.timer = 3.8 + Math.random() * 1.5;
                farmerActor.speechLine = pickFarmerAffectionLine(targetPet, Boolean(dayNightRef.current?.isSleepingHours), visitorNameRef.current);
              } else {
                const p = placeAt();
                farmerActor.mode = 'stroll'; farmerActor.tx = p.x; farmerActor.tz = p.z; farmerActor.timer = 3.2 + Math.random() * 2.0;
                farmerActor.speechLine = undefined;
              }
            }
            const isCompostTrip = farmerActor.mode === 'carry_poop_compost';
            const autoGoal = computeRouteGoal(farmerActor.g.position.x, farmerActor.g.position.z, farmerActor.tx, farmerActor.tz);
            const autoGoalX = autoGoal.x;
            const autoGoalZ = autoGoal.z;
            const crossingGate = autoGoalX !== farmerActor.tx || autoGoalZ !== farmerActor.tz;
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
              farmerActor.phase += dt * 7.5;
              const a = Math.sin(farmerActor.phase) * 0.65;
              applyWalkArmPose(farmerActor, a, true);
              setActorBubble(farmerActor, isCompostTrip ? '♻️🪣' : farmerActor.mode === 'clean_poop' ? '🧹' : farmerActor.mode === 'fork' ? '🌾' : farmerActor.mode === 'feed' ? '🥣' : null, 'thought');
            } else {
              farmerActor.stuckTime = 0;
              farmerActor.lastGoalDist = undefined;
              farmerActor.actionElapsed += dt;
              farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 0, 0.2);
              try { farmerActor.po.skin.resetJoints(); } catch { /* noop */ }
              if (workOutfitGroupRef.current) {
                workOutfitGroupRef.current.fork.visible = workOutfitRef.current && farmerActor.heldItemGroup.children.length === 0;
              }
              if (farmerActor.mode === 'clean_poop') {
                farmerActor.domArm.rotation.x = -0.65 + Math.sin(t * 10) * 0.55;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Recolhendo no balde! 🧹', 'speech');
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
                      while (farmerActor.heldItemGroup.children.length > 0) {
                        farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
                      }
                      farmerActor.heldItemGroup.add(createHeldBucketMesh('poop'));
                      if (workOutfitGroupRef.current) workOutfitGroupRef.current.fork.visible = false;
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
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(compostPos.x - farmerActor.g.position.x, compostPos.z - farmerActor.g.position.z), 0.2);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.domArm.rotation.x = -0.95 + Math.sin(t * 9) * 0.2;
                farmerActor.heldItemGroup.rotation.x = 0.75;
                setActorBubble(farmerActor, 'Despejando na Composteira! ♻️', 'speech');
                if (farmerActor.actionElapsed >= 0.65) {
                  while (farmerActor.heldItemGroup.children.length > 0) {
                    farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
                  }
                  farmerActor.heldItemGroup.rotation.x = 0;
                  if (workOutfitGroupRef.current) workOutfitGroupRef.current.fork.visible = workOutfitRef.current;
                  onCompostDepositRef.current?.('poop', 1);
                  farmerActor.mode = 'stroll';
                  farmerActor.tx = Math.max(-penLimit + 1, -2.5);
                  farmerActor.tz = 0;
                  farmerActor.timer = 2.0;
                }
              } else if (farmerActor.mode === 'fork') {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(hayPos.x - farmerActor.g.position.x, hayPos.z - farmerActor.g.position.z), 0.14);
                farmerActor.g.rotation.y = farmerActor.yaw;
                if (workOutfitGroupRef.current) {
                  workOutfitGroupRef.current.fork.visible = farmerActor.heldItemGroup.children.length === 0;
                }
                const thrust = Math.sin(t * 9);
                const armSign = farmerActor.domArm === farmerActor.po?.skin?.leftArm ? -1 : 1;
                farmerActor.domArm.rotation.x = -0.68 + thrust * 0.42;
                farmerActor.domArm.rotation.z = 0.32 * armSign;
                farmerActor.domArm.rotation.y = -0.35 * armSign;
                farmerActor.offArm.rotation.x = -0.48 + thrust * 0.34;
                farmerActor.offArm.rotation.z = -0.45 * armSign;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Arrumando a palha! 🌾', 'speech');
                if (hayMessy && farmerActor.timer < 2.6) {
                  hayMessy = false;
                  onHayTidiedRef.current?.();
                }
              } else if (farmerActor.mode === 'feed') {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(foodPos.x - farmerActor.g.position.x, foodPos.z - farmerActor.g.position.z), 0.14);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.domArm.rotation.x = -0.6 + Math.sin(t * 8) * 0.35;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Ração fresquinha! 🥣', 'speech');
              } else if (farmerActor.mode === 'pet_interact') {
                if (interactPet) {
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(interactPet.g.position.x - farmerActor.g.position.x, interactPet.g.position.z - farmerActor.g.position.z), 0.16);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                }
                farmerActor.domArm.rotation.x = -0.8 + Math.sin(t * 9) * 0.25;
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
      const curCareInjKey = `${JSON.stringify(curCaretaker?.injuries || [])}|${curCaretaker?.personality || ''}`;
      if (curCaretaker && !caretakerLoading && (!caretakerActor || caretakerActor.id !== curCaretaker.id || caretakerActor.injuriesKey !== curCareInjKey)) {
        caretakerLoading = true;
        if (caretakerActor) {
          try { scene.remove(caretakerActor.g); } catch { }
          caretakerActor = null;
        }
        (async () => {
          try {
            const cPo: any = new PlayerObject();
            hidePlayerCape(cPo);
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
            const cHand = attachHeldToHand(cPo, sc, curCaretaker.avatarConfig);
            const cHeld = cHand.held;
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

            const needsIntro = !isCaretakerIntroduced(primaryCaretaker);
            const st0 = getCaretakerWorkStatus(primaryCaretaker || curCaretaker, getRealUtcMs());
            const spawnZ = (st0.onDuty && !needsIntro) ? 1.5 : (penLimit + 22);
            const spawnX = (st0.onDuty && !needsIntro) ? 2.4 : (hasPen ? -half - 1.5 : -1.5);
            cg.position.set(spawnX, 0, spawnZ);
            cg.visible = st0.onDuty;
            scene.add(cg);

            caretakerActor = {
              id: curCaretaker.id,
              injuriesKey: curCareInjKey,
              g: cg,
              po: cPo,
              domArm: cHand.domArm,
              offArm: cHand.offArm,
              heldItemGroup: cHeld,
              bubble: cBubble,
              onboardPhase: needsIntro ? 'horizon_approach' : 'done',
              onboardTimer: 0,
              onboardPetIds: [],
              onboardPetIdx: 0,
              pumpTimer: 0,
              tx: needsIntro ? (hasPen ? -half - 1.3 : -1.4) : 1.5,
              tz: needsIntro ? 4.2 : 1.2,
              yaw: Math.PI,
              phase: 0,
              taskTimer: 1.5,
              taskKind: needsIntro ? 'onboarding' : 'idle',
              speechLine: needsIntro ? `Chegando do horizonte... 🚶` : (st0.onDuty ? 'Estou cuidando de tudo! 💪' : undefined),
              wasOnDuty: st0.onDuty,
            };
          } catch { /* noop */ }
          caretakerLoading = false;
        })();
      } else if (!curCaretaker && caretakerActor) {
        try { scene.remove(caretakerActor.g); } catch { }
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

        if (pumpLeverPivot && (!caretakerActor || caretakerActor.taskKind !== 'fetch_water_pump') && !(activeCare?.cmd.kind === 'refill_water' && activeCare?.phase === 'pumping')) {
          pumpLeverPivot.rotation.z = THREE.MathUtils.lerp(pumpLeverPivot.rotation.z, 0, 0.15);
        }

        const setCaretakerProp = (kind: 'none' | 'crate' | 'bucket_empty' | 'bucket_full' | 'bucket_poop') => {
          if (!caretakerActor || caretakerActor.heldProp === kind) return;
          caretakerActor.heldProp = kind;
          while (caretakerActor.heldItemGroup.children.length > 0) {
            caretakerActor.heldItemGroup.remove(caretakerActor.heldItemGroup.children[0]);
          }
          caretakerActor.heldItemGroup.rotation.x = 0;
          if (kind === 'crate') {
            const box = new THREE.Mesh(
              new THREE.BoxGeometry(0.32, 0.24, 0.28),
              new THREE.MeshStandardMaterial({ map: woodTex, color: 0xc28a49, roughness: 0.85 })
            );
            const hayTop = new THREE.Mesh(
              new THREE.BoxGeometry(0.28, 0.08, 0.24),
              new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.9 })
            );
            hayTop.position.y = 0.14;
            caretakerActor.heldItemGroup.add(box, hayTop);
          } else if (kind === 'bucket_empty' || kind === 'bucket_full' || kind === 'bucket_poop') {
            const contents = kind === 'bucket_full' ? 'water' : kind === 'bucket_poop' ? 'poop' : 'empty';
            caretakerActor.heldItemGroup.add(createHeldBucketMesh(contents));
          }
        };

        const stepCaretakerAlongRoute = (gx: number, gz: number, spd: number) => {
          if (!caretakerActor) return true;
          const curX = caretakerActor.g.position.x;
          const curZ = caretakerActor.g.position.z;
          const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
          const goalX = wpGoal.x;
          const goalZ = wpGoal.z;
          const dx = goalX - curX;
          const dz = goalZ - curZ;
          const d = Math.hypot(dx, dz);
          const cPers = cSt.personality;
          if (d > 0.42 || goalX !== gx || goalZ !== gz) {
            if (d > 0.04) {
              const stepC = Math.min(d, spd * dt);
              caretakerActor.g.position.x += (dx / d) * stepC;
              caretakerActor.g.position.z += (dz / d) * stepC;
              caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(dx, dz), 0.16);
              caretakerActor.g.rotation.y = caretakerActor.yaw;
              caretakerActor.g.rotation.z = cSt.hasMissingLeg ? Math.sin(t * 7.5) * 0.08 : THREE.MathUtils.lerp(caretakerActor.g.rotation.z, 0, 0.2);
              // Jeito de andar distinto conforme a personalidade do cuidador
              caretakerActor.g.position.y = cPers === 'alegre'
                ? Math.abs(Math.sin(t * 9.5)) * 0.055
                : THREE.MathUtils.lerp(caretakerActor.g.position.y, 0, 0.25);
              const armMult = cPers === 'recatado' ? 0.62 : cPers === 'alegre' ? 1.18 : cPers === 'resmungao' ? 0.78 : 1.0;
              caretakerActor.phase += dt * 7.5 * (spd / 2.4);
              const ca = Math.sin(caretakerActor.phase) * 0.6 * armMult;
              applyWalkArmPose(caretakerActor, ca, false);
              try {
                const hd = caretakerActor.po.skin.head;
                if (hd) {
                  hd.rotation.x = cPers === 'resmungao' ? 0.14 : cPers === 'recatado' ? 0.08 : cPers === 'culto' ? -0.05 : 0;
                  hd.rotation.z = cPers === 'piadista' ? Math.sin(t * 5.2) * 0.1 : 0;
                }
              } catch { }
            }
            return false;
          }
          try { caretakerActor.po.skin.resetJoints(); } catch { }
          caretakerActor.g.position.y = THREE.MathUtils.lerp(caretakerActor.g.position.y, 0, 0.25);
          caretakerActor.g.rotation.z = THREE.MathUtils.lerp(caretakerActor.g.rotation.z, 0, 0.2);
          return true;
        };

        if (cSt.onDuty) {
          if (!caretakerActor.wasOnDuty) {
            caretakerActor.wasOnDuty = true;
            caretakerActor.g.visible = true;
            const needsIntro = !isCaretakerIntroduced(primaryCaretaker);
            caretakerActor.g.position.set(hasPen ? -half - 1.5 : -1.5, 0, needsIntro ? penLimit + 22 : penLimit + 10);
            if (needsIntro) {
              caretakerActor.onboardPhase = 'horizon_approach';
              caretakerActor.onboardTimer = 0;
              caretakerActor.onboardPetIds = [];
              caretakerActor.onboardPetIdx = 0;
              caretakerActor.taskKind = 'onboarding';
              caretakerActor.speechLine = pickCaretakerTaskLine('arriving_horizon', cSt.personality, '', curCaretaker.gender);
            } else {
              caretakerActor.tx = 1.2;
              caretakerActor.tz = 1.0;
              caretakerActor.taskKind = 'arriving';
              caretakerActor.taskTimer = 2.6;
              caretakerActor.speechLine = pickCaretakerMorningLine(getLivingRanchPetRefs(), cSt.isLateType, cSt.personality, curCaretaker.gender);
            }
          }
          caretakerActor.g.visible = true;

          // Se a porteira foi deixada aberta pelo jogador sem pastoreio supervisionado, cuidador recolhe e fecha!
          if (!caretakerDidCheckOpenGate && caretakerActor.onboardPhase === 'done' && hasPen) {
            caretakerDidCheckOpenGate = true;
            if (gateOpenRef.current) {
              const outsideRanchPets = petGroups.filter(pg => !pg.dead && !pg.isNeighborStray && pg.g.position.x < -half + 0.1);
              if (outsideRanchPets.length > 0) {
                herdActiveRef.current = { active: true, closeOnDone: true };
                caretakerActor.speechLine = `Recolhendo ${outsideRanchPets.length === 1 ? petGenderTerms(outsideRanchPets[0]).subjectWithArticle : 'os animais'} e fechando a porteira! 🚪`;
              } else {
                onGateStateChangeRef.current?.(false);
                caretakerActor.speechLine = 'Porteira estava aberta! Já fechei pra ninguém fugir 🚪✅';
              }
            } else if (!isWetWeather && !dayNightRef.current?.isSleepingHours && cSt.hasPositiveMajority && !cSt.isLazy && petGroups.some(pg => !pg.dead && !pg.isNeighborStray && !pg.isDependentBaby && !pg.isNursingMother) && Math.random() < 0.28) {
              caretakerSupervisingGraze = true;
              caretakerGrazeTimer = 26 + Math.random() * 14;
              const liveRefs = getLivingRanchPetRefs();
              caretakerActor.speechLine = liveRefs.length === 1
                ? `Hora de pastar lá fora comigo olhando, ${petGenderTerms(liveRefs[0]).callName}! 🌿👀`
                : 'Trouxe os bichos pra pastar fora sob minha supervisão! 🌿👀';
              petGroups.forEach(pg => {
                if (!pg.dead && !pg.isNeighborStray && !pg.isDependentBaby && !pg.isNursingMother && pg.mode !== 'care_hold') {
                  const p = placeOutsidePasture();
                  pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = 1.9; pg.modeTimer = 8.5;
                }
              });
            }
          }

          if (caretakerSupervisingGraze) {
            caretakerGrazeTimer -= dt;
            if (caretakerGrazeTimer <= 0 || isWetWeather || dayNightRef.current?.isSleepingHours) {
              caretakerSupervisingGraze = false;
              herdActiveRef.current = { active: true, closeOnDone: true };
              const liveRefs = getLivingRanchPetRefs();
              caretakerActor.speechLine = liveRefs.length === 1
                ? `Pasto encerrado! Vamos voltar pro cercado, ${petGenderTerms(liveRefs[0]).callName} 🚪`
                : 'Pasto encerrado! Recolhendo o rebanho pro cercado 🚪';
            }
          }

          // ETAPA DE CHEGADA E APRESENTAÇÕES (antes de iniciar o trabalho!)
          if (caretakerActor.onboardPhase !== 'done') {
            setCaretakerProp('none');
            const op = caretakerActor.onboardPhase;
            if (op === 'horizon_approach') {
              const meetX = farmerActor && farmerActor.houseState === 'outside' ? farmerActor.g.position.x + 1.05 : (hasPen ? -half - 1.2 : -1.2);
              const meetZ = farmerActor && farmerActor.houseState === 'outside' ? farmerActor.g.position.z + 1.05 : 3.4;
              const arrivedMeet = stepCaretakerAlongRoute(meetX, meetZ, 2.5 * cSt.walkPaceMult);
              setCBubble(pickCaretakerTaskLine('arriving_horizon', cSt.personality, '', curCaretaker.gender), 'speech');
              if (arrivedMeet || caretakerActor.g.position.z <= 4.3) {
                caretakerActor.onboardPhase = 'greeting_player';
                caretakerActor.onboardTimer = 0;
              }
            } else if (op === 'greeting_player') {
              caretakerActor.onboardTimer += dt;
              if (farmerActor) {
                caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(farmerActor.g.position.x - caretakerActor.g.position.x, farmerActor.g.position.z - caretakerActor.g.position.z), 0.18);
                caretakerActor.g.rotation.y = caretakerActor.yaw;
              }
              try { caretakerActor.po.skin.resetJoints(); } catch { }
              caretakerActor.domArm.rotation.x = -0.85 + Math.sin(t * 6.5) * 0.3;
              setCBubble(
                caretakerActor.onboardTimer < 2.7
                  ? pickCaretakerTaskLine('greet', cSt.personality, curCaretaker.name, curCaretaker.gender)
                  : (cSt.personality === 'simples'
                      ? 'Vamo lá vê os bichinho du rancho! 🐾'
                      : cSt.personality === 'culto'
                        ? 'Permita-me apresentar-me aos exemplares do plantel! 🐾'
                        : cSt.personality === 'resmungao'
                          ? 'Vamos logo ver esses bichos aí... 🐾'
                          : 'Vamos lá conhecer os seus animais! 🐾'),
                'speech'
              );
              if (caretakerActor.onboardTimer >= 5.2) {
                const livingIds = petGroups.filter(p => !p.dead).map(p => p.id);
                caretakerActor.onboardPetIds = livingIds;
                caretakerActor.onboardPetIdx = 0;
                caretakerActor.onboardTimer = 0;
                caretakerActor.onboardPhase = livingIds.length > 0 ? 'introducing_pets' : 'planning_start';
              }
            } else if (op === 'introducing_pets') {
              const pid = caretakerActor.onboardPetIds[caretakerActor.onboardPetIdx];
              const targetPet = petGroups.find(p => p.id === pid && !p.dead);
              if (!targetPet) {
                caretakerActor.onboardPetIdx += 1;
                caretakerActor.onboardTimer = 0;
                if (caretakerActor.onboardPetIdx >= caretakerActor.onboardPetIds.length) {
                  caretakerActor.onboardPhase = 'planning_start';
                }
              } else {
                const pSpot = findClearSpotNear(targetPet.g.position.x + 0.9, targetPet.g.position.z + 0.55, 0.45, 'hay');
                const arrivedPet = stepCaretakerAlongRoute(pSpot.x, pSpot.z, 2.4);
                if (!arrivedPet) {
                  setCBubble(`Indo conhecer ${targetPet.name}... 🐾`, 'speech');
                } else {
                  caretakerActor.onboardTimer += dt;
                  caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(targetPet.g.position.x - caretakerActor.g.position.x, targetPet.g.position.z - caretakerActor.g.position.z), 0.18);
                  caretakerActor.g.rotation.y = caretakerActor.yaw;
                  caretakerActor.domArm.rotation.x = -0.75 + Math.sin(t * 7) * 0.25;
                  setCBubble(`Oi ${targetPet.name}, muito prazer! 🤗`, 'speech');
                  setActorBubble(targetPet, '❤️✨', 'thought');
                  if (caretakerActor.onboardTimer < 0.2) {
                    playPetSound(targetPet, 'grunt', 0.45, 2500, true);
                  }
                  if (caretakerActor.onboardTimer >= 2.8) {
                    caretakerActor.onboardPetIdx += 1;
                    caretakerActor.onboardTimer = 0;
                    if (caretakerActor.onboardPetIdx >= caretakerActor.onboardPetIds.length) {
                      caretakerActor.onboardPhase = 'planning_start';
                    }
                  }
                }
              }
            } else if (op === 'planning_start') {
              caretakerActor.onboardTimer += dt;
              try { caretakerActor.po.skin.resetJoints(); } catch { }
              const firstUrgent = poopList.length > 0
                ? 'limpar o curral! 🧹'
                : (hasWater && waterLevelRef.current < 50)
                  ? 'encher o bebedouro! 💧'
                  : (hasFood && foodLevelRef.current < 50)
                    ? 'abastecer a comida! 🍽️'
                    : petGroups.find(p => !p.dead && (p.hunger < 70 || p.thirst < 70))
                      ? `cuidar de ${petGroups.find(p => !p.dead && (p.hunger < 70 || p.thirst < 70))!.name}! 💚`
                      : (hasHorta && (cropSlotsRef.current || []).some((s, idx) => idx < hortaSlotsCount && s.state === 'planted' && !s.watered))
                        ? 'regar a horta! 🌱'
                        : 'conferir todo o rancho! ✅';
              setCBubble(`Vou começar indo ${firstUrgent}`, 'speech');
              if (caretakerActor.onboardTimer >= 2.8) {
                caretakerActor.onboardPhase = 'done';
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = 0.25;
                onCaretakerIntroducedRef.current?.();
              }
            }
          } else {
            // CUIDADOR EM SERVIÇO ATIVO
            const multiStepBusy = ['fetch_water_pump', 'fetch_water_store', 'deliver_water_bucket', 'fetch_food_stock', 'deliver_food_trough', 'harvest_crop', 'deliver_harvest_stock', 'clear_spoiled_crop', 'deliver_spoiled_compost', 'deliver_poop_compost'].includes(caretakerActor.taskKind);
            if (!multiStepBusy) caretakerActor.taskTimer -= dt;
            if (!multiStepBusy && caretakerActor.taskTimer <= 0) {
              setCaretakerProp('none');
              const forgot = Math.random() < cSt.skipChance;
              if (cSt.isLazy && Math.random() < 0.42) {
                caretakerActor.taskKind = 'slack';
                caretakerActor.taskTimer = 4.2 + Math.random() * 2.5;
                caretakerActor.tx = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                caretakerActor.tz = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                caretakerActor.speechLine = Math.random() < 0.5
                  ? pickCaretakerTaskLine('idle', cSt.personality, '', curCaretaker.gender)
                  : '☕ Fazendo uma pausa...';
              } else if (!forgot) {
                const bns = cSt.needThresholdBonus || 0;
                const hungerTh = Math.min(84, 65 + bns);
                const thirstTh = Math.min(84, 65 + bns);
                const hygieneTh = Math.min(78, 58 + bns);
                const socialTh = Math.min(82, 68 + bns);
                const foodTh = Math.min(68, 48 + bns * 0.7);
                const waterTh = hasWaterPumpRef.current ? Math.min(65, 45 + bns * 0.7) : 12;

                const orphan = petGroups.find(p => !p.dead && !p.isNeighborStray && p.isOrphan && (p.hunger < 80 || p.thirst < 80));
                const hungryPet = petGroups.find(p => !p.dead && !p.isNeighborStray && !p.isDependentBaby && p.hunger < hungerTh);
                const thirstyPet = petGroups.find(p => !p.dead && !p.isNeighborStray && !p.isDependentBaby && p.thirst < thirstTh);
                const dirtyPet = petGroups.find(p => !p.dead && !p.isNeighborStray && p.hygiene < hygieneTh);
                const lonelyPet = petGroups.find(p => !p.dead && !p.isNeighborStray && (p.interaction < socialTh || p.sad));
                const slotsNow = cropSlotsRef.current || [];
                const harvestCandidates = hasHorta
                  ? slotsNow
                      .filter((s, idx) => idx < hortaSlotsCount && s.state === 'planted')
                      .map(s => ({
                        slot: s,
                        prog: computeCropProgress(
                          weatherCondRef.current === 'rain' || weatherCondRef.current === 'drizzle' || weatherCondRef.current === 'storm'
                            ? { ...s, watered: true }
                            : s,
                          farmingLevelRef.current,
                          realNowMs
                        ),
                      }))
                      .filter(item => item.prog.canHarvest)
                      .sort((a, b) => (b.prog.isSpoiling ? 1 : 0) - (a.prog.isSpoiling ? 1 : 0) || b.prog.maturityPct - a.prog.maturityPct)
                  : [];
                const harvestableCrop = harvestCandidates[0]?.slot;
                const spoiledCrop = hasHorta
                  ? slotsNow.find((s, idx) => idx < hortaSlotsCount && s.state === 'planted' && computeCropProgress(s, farmingLevelRef.current, realNowMs).isSpoiled)
                  : undefined;
                const unwateredCrop = slotsNow.find((s, idx) => hasHorta && idx < hortaSlotsCount && s.state === 'planted' && !s.watered);

                if (orphan) {
                  caretakerActor.taskKind = 'bottle_orphan';
                  caretakerActor.targetPetId = orphan.id;
                  caretakerActor.tx = orphan.g.position.x + 0.7;
                  caretakerActor.tz = orphan.g.position.z + 0.5;
                  caretakerActor.taskTimer = 5.5;
                  caretakerActor.speechLine = `🍼 Cuidando ${petGenderTerms(orphan).ofTarget}!`;
                } else if (caretakerSupervisingGraze) {
                  const grazingOut = petGroups.find(p => !p.dead && !p.isNeighborStray && p.g.position.x < -half - 0.5);
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.tx = grazingOut ? grazingOut.g.position.x + 1.5 : (-half - 2.4);
                  caretakerActor.tz = grazingOut ? grazingOut.g.position.z + 0.8 : (half + 2.2);
                  caretakerActor.taskTimer = 4.5;
                  caretakerActor.speechLine = '👀 Supervisionando o pasto lá fora! 🌿';
                } else if (poopList.length > 0) {
                  const pp = poopList[0];
                  caretakerActor.taskKind = 'clean_poop';
                  caretakerActor.tx = pp.x;
                  caretakerActor.tz = pp.z;
                  caretakerActor.taskTimer = 5.0;
                  caretakerActor.speechLine = pickCaretakerTaskLine('clean_poop', cSt.personality, '', curCaretaker.gender);
                } else if (hasFood && foodLevelRef.current < foodTh) {
                  if (hasStock && harvestStockCountRef.current > 0) {
                    caretakerActor.taskKind = 'fetch_food_stock';
                    caretakerActor.tx = stockPos.x;
                    caretakerActor.tz = stockPos.z + 1.15;
                    caretakerActor.taskTimer = 14.0;
                    caretakerActor.speechLine = pickCaretakerTaskLine('refill_food', cSt.personality, '', curCaretaker.gender);
                  } else {
                    caretakerActor.taskKind = 'deliver_food_trough';
                    caretakerActor.tx = foodPos.x;
                    caretakerActor.tz = foodPos.z + 0.9;
                    caretakerActor.taskTimer = 8.0;
                    setCaretakerProp('crate');
                    caretakerActor.speechLine = pickCaretakerTaskLine('refill_food', cSt.personality, '', curCaretaker.gender);
                  }
                } else if (hasWater && waterLevelRef.current <= waterTh) {
                  if (hasWaterPumpRef.current) {
                    caretakerActor.taskKind = 'fetch_water_pump';
                    caretakerActor.pumpTimer = 0;
                    caretakerActor.tx = pumpPos.x - 0.62;
                    caretakerActor.tz = pumpPos.z + 0.65;
                    caretakerActor.taskTimer = 14.0;
                    setCaretakerProp('none');
                    caretakerActor.speechLine = pickCaretakerTaskLine('fetch_water_pump', cSt.personality, '', curCaretaker.gender);
                  } else {
                    caretakerActor.taskKind = 'fetch_water_store';
                    caretakerActor.tx = hasPen ? -half - 1.8 : -1.8;
                    caretakerActor.tz = penLimit + 9.5;
                    caretakerActor.taskTimer = 16.0;
                    setCaretakerProp('bucket_empty');
                    caretakerActor.speechLine = pickCaretakerTaskLine('fetch_water_store', cSt.personality, '', curCaretaker.gender);
                  }
                } else if (hungryPet) {
                  caretakerActor.taskKind = 'feed_pet';
                  caretakerActor.targetPetId = hungryPet.id;
                  caretakerActor.tx = hungryPet.g.position.x + 0.8;
                  caretakerActor.tz = hungryPet.g.position.z + 0.5;
                  caretakerActor.taskTimer = 5.0;
                  caretakerActor.speechLine = pickCaretakerTaskLine('feed_pet', cSt.personality, petGenderTerms(hungryPet).subjectWithArticle, curCaretaker.gender);
                } else if (thirstyPet) {
                  caretakerActor.taskKind = 'water_pet';
                  caretakerActor.targetPetId = thirstyPet.id;
                  caretakerActor.tx = thirstyPet.g.position.x + 0.8;
                  caretakerActor.tz = thirstyPet.g.position.z + 0.5;
                  caretakerActor.taskTimer = 5.0;
                  caretakerActor.speechLine = pickCaretakerTaskLine('water_pet', cSt.personality, petGenderTerms(thirstyPet).toTarget, curCaretaker.gender);
                } else if (dirtyPet && hasBath) {
                  caretakerActor.taskKind = 'bath_pet';
                  caretakerActor.targetPetId = dirtyPet.id;
                  caretakerActor.tx = dirtyPet.g.position.x + 0.8;
                  caretakerActor.tz = dirtyPet.g.position.z + 0.5;
                  caretakerActor.taskTimer = 5.2;
                  caretakerActor.speechLine = pickCaretakerTaskLine('bath_pet', cSt.personality, petGenderTerms(dirtyPet).subjectWithArticle, curCaretaker.gender);
                } else if (lonelyPet) {
                  caretakerActor.taskKind = 'interact_pet';
                  caretakerActor.targetPetId = lonelyPet.id;
                  caretakerActor.tx = lonelyPet.g.position.x + 0.8;
                  caretakerActor.tz = lonelyPet.g.position.z + 0.5;
                  caretakerActor.taskTimer = 4.8;
                  caretakerActor.speechLine = pickCaretakerTaskLine('interact_pet', cSt.personality, petGenderTerms(lonelyPet).subjectWithArticle, curCaretaker.gender);
                } else if (harvestableCrop) {
                  const hp = slotWorld(harvestableCrop.index);
                  caretakerActor.taskKind = 'harvest_crop';
                  caretakerActor.targetSlotIndex = harvestableCrop.index;
                  caretakerActor.tx = hp.x + 0.85;
                  caretakerActor.tz = hp.z;
                  caretakerActor.taskTimer = 14.0;
                  setCaretakerProp('crate');
                  caretakerActor.speechLine = pickCaretakerTaskLine('harvest_crop', cSt.personality, harvestableCrop.itemTitle || `lote #${harvestableCrop.index + 1}`, curCaretaker.gender);
                } else if (spoiledCrop) {
                  const sp = slotWorld(spoiledCrop.index);
                  caretakerActor.taskKind = 'clear_spoiled_crop';
                  caretakerActor.targetSlotIndex = spoiledCrop.index;
                  caretakerActor.tx = sp.x + 0.85;
                  caretakerActor.tz = sp.z;
                  caretakerActor.taskTimer = 14.0;
                  setCaretakerProp('crate');
                  caretakerActor.speechLine = pickCaretakerTaskLine('clear_spoiled', cSt.personality, `#${spoiledCrop.index + 1}`, curCaretaker.gender);
                } else if (hayMessy && hasHay) {
                  caretakerActor.taskKind = 'tidy_hay';
                  caretakerActor.tx = hayPos.x - 0.9;
                  caretakerActor.tz = hayPos.z + 0.6;
                  caretakerActor.taskTimer = 4.5;
                  caretakerActor.speechLine = pickCaretakerTaskLine('tidy_hay', cSt.personality, '', curCaretaker.gender);
                } else if (unwateredCrop) {
                  const wp = slotWorld(unwateredCrop.index);
                  caretakerActor.taskKind = 'water_crop';
                  caretakerActor.targetSlotIndex = unwateredCrop.index;
                  caretakerActor.tx = wp.x;
                  caretakerActor.tz = wp.z + 0.7;
                  caretakerActor.taskTimer = 6.5;
                  setCaretakerProp('bucket_full');
                  caretakerActor.speechLine = pickCaretakerTaskLine('water_crop', cSt.personality, `#${unwateredCrop.index + 1}`, curCaretaker.gender);
                } else {
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.tx = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                  caretakerActor.tz = (Math.random() - 0.5) * Math.max(2, penLimit * 1.1);
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.4 : 4.0;
                  caretakerActor.speechLine = pickCaretakerTaskLine('idle', cSt.personality, '', curCaretaker.gender);
                }
              } else {
                caretakerActor.taskKind = 'idle';
                caretakerActor.tx = (Math.random() - 0.5) * 3;
                caretakerActor.tz = (Math.random() - 0.5) * 3;
                caretakerActor.taskTimer = 4.5;
                caretakerActor.speechLine = pickCaretakerTaskLine('forgot', cSt.personality, '', curCaretaker.gender);
              }
            }

            const arrivedCare = stepCaretakerAlongRoute(caretakerActor.tx, caretakerActor.tz, 2.4 * cSt.speedMult);
            setCBubble(caretakerActor.speechLine || null, 'speech');

            if (arrivedCare) {
              caretakerActor.domArm.rotation.x = -0.7 + Math.sin(t * 9) * 0.35;
              const tk = caretakerActor.taskKind;
              if (tk === 'fetch_food_stock') {
                setCaretakerProp('crate');
                caretakerActor.taskKind = 'deliver_food_trough';
                caretakerActor.tx = foodPos.x;
                caretakerActor.tz = foodPos.z + 0.9;
                caretakerActor.speechLine = '🥣 Levando alimento do Estoque pro cocho!';
              } else if (tk === 'deliver_food_trough') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'refill_food', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
              } else if (tk === 'fetch_water_pump') {
                setCaretakerProp('bucket_empty');
                caretakerActor.pumpTimer += dt;
                caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(pumpPos.x - caretakerActor.g.position.x, pumpPos.z - caretakerActor.g.position.z), 0.18);
                caretakerActor.g.rotation.y = caretakerActor.yaw;
                caretakerActor.domArm.rotation.x = -0.58 + Math.sin(t * 10) * 0.18;
                caretakerActor.heldItemGroup.rotation.x = -caretakerActor.domArm.rotation.x * 0.85;
                caretakerActor.offArm.rotation.x = -0.82 + Math.sin(t * 10) * 0.35;
                if (pumpLeverPivot) pumpLeverPivot.rotation.z = Math.sin(t * 10) * 0.48;
                setCBubble('🚰 Enchendo balde na bomba...', 'speech');
                if (caretakerActor.pumpTimer >= 1.85) {
                  if (pumpLeverPivot) pumpLeverPivot.rotation.z = 0;
                  setCaretakerProp('bucket_full');
                  caretakerActor.taskKind = 'deliver_water_bucket';
                  caretakerActor.tx = waterPos.x;
                  caretakerActor.tz = waterPos.z + 0.9;
                  caretakerActor.speechLine = '💧 Levando água da bomba pro bebedouro!';
                }
              } else if (tk === 'fetch_water_store') {
                setCaretakerProp('bucket_full');
                caretakerActor.taskKind = 'deliver_water_bucket';
                caretakerActor.tx = waterPos.x;
                caretakerActor.tz = waterPos.z + 0.9;
                caretakerActor.speechLine = '💧 Trazendo água da Loja Oficial!';
              } else if (tk === 'deliver_water_bucket') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'refill_water', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
              } else if (tk === 'harvest_crop') {
                if (hasStock) {
                  setCaretakerProp('crate');
                  caretakerActor.taskKind = 'deliver_harvest_stock';
                  caretakerActor.tx = stockPos.x;
                  caretakerActor.tz = stockPos.z + 1.18;
                  caretakerActor.speechLine = '📦 Guardando colheita no Armazém!';
                } else {
                  setCaretakerProp('none');
                  onCaretakerActionRef.current?.({
                    kind: 'harvest_crop',
                    slotIndex: caretakerActor.targetSlotIndex,
                    bonusMult: cSt.careBonusMult,
                  });
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 1.0 : 1.9;
                }
              } else if (tk === 'deliver_harvest_stock') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({
                  kind: 'harvest_crop',
                  slotIndex: caretakerActor.targetSlotIndex,
                  bonusMult: cSt.careBonusMult,
                });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
              } else if (tk === 'clear_spoiled_crop') {
                if (hasCompost) {
                  setCaretakerProp('crate');
                  caretakerActor.taskKind = 'deliver_spoiled_compost';
                  caretakerActor.tx = compostPos.x;
                  caretakerActor.tz = compostPos.z + 1.15;
                  caretakerActor.speechLine = '♻️ Levando restos à Composteira!';
                } else {
                  setCaretakerProp('none');
                  onCaretakerActionRef.current?.({
                    kind: 'clear_spoiled',
                    slotIndex: caretakerActor.targetSlotIndex,
                    bonusMult: cSt.careBonusMult,
                  });
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 1.0 : 1.9;
                }
              } else if (tk === 'deliver_spoiled_compost') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({
                  kind: 'clear_spoiled',
                  slotIndex: caretakerActor.targetSlotIndex,
                  bonusMult: cSt.careBonusMult,
                });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
              } else if (tk === 'deliver_poop_compost') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'clean_poop', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
              } else if (tk && tk !== 'idle' && tk !== 'slack' && tk !== 'arriving' && tk !== 'leaving') {
                if (tk === 'clean_poop' && poopList.length > 0) {
                  const rm = poopList.shift();
                  if (rm) scene.remove(rm.mesh);
                  onPetCleanRef.current?.();
                  if (hasCompost) {
                    setCaretakerProp('bucket_poop');
                    caretakerActor.taskKind = 'deliver_poop_compost';
                    caretakerActor.tx = compostPos.x;
                    caretakerActor.tz = compostPos.z + 1.15;
                    caretakerActor.taskTimer = 14.0;
                    caretakerActor.speechLine = '🪣 Levando balde à Composteira!';
                    return;
                  }
                  setCaretakerProp('none');
                  onCaretakerActionRef.current?.({ kind: 'clean_poop', bonusMult: cSt.careBonusMult });
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 0.9 : 1.8;
                  return;
                }
                setCaretakerProp('none');
                if (tk === 'tidy_hay') {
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
                caretakerActor.taskTimer = cSt.isLazy ? 3.5 : (cSt.hasPositiveMajority ? 0.9 : 1.6);
              }
            }
          }
        } else {
          // Fora do expediente: recolhe animais se pastando fora e vai embora quando dormirem (ou sai cedo se menos eficiente)
          if (caretakerSupervisingGraze) {
            caretakerSupervisingGraze = false;
            herdActiveRef.current = { active: true, closeOnDone: true };
          }
          if (caretakerActor.g.visible) {
            setCaretakerProp('none');
            caretakerActor.speechLine = pickCaretakerNightLine(getLivingRanchPetRefs(), cSt.isLateType, cSt.personality, curCaretaker.gender);
            setCBubble(caretakerActor.speechLine, 'speech');
            const exitX = hasPen ? -half - 1.5 : -1.5;
            const exitZ = penLimit + 18;
            if (stepCaretakerAlongRoute(exitX, exitZ, 2.2 * cSt.walkPaceMult)) {
              caretakerActor.g.visible = false;
              caretakerActor.wasOnDuty = false;
            }
          }
        }
      }

      // ---- MULTIPLAYER AO VIVO NO RANCHO: VISITANTES, SINCRONIA DO DONO/CARETAKER E BALÕES DE CHAT ----
      const bridge = liveBridgeRef?.current;
      const nowPerf = performance.now();
      if (bridge) {
        bridge.chatBubbles = bridge.chatBubbles.filter(cb => cb.expiresAt > nowPerf);
      }

      // Espelhamento suave de Pets & Cuidador pelo snapshot do Dono quando dono & visitante estão juntos
      if (visitorModeRef.current && bridge?.ownerOnline && bridge.hostSnapshot) {
        const hs = bridge.hostSnapshot;
        if (Array.isArray(hs.pets)) {
          for (const hp of hs.pets) {
            const pg = petGroups.find(p => p.id === hp.id);
            if (!pg || pg.dead || pg.mode === 'care_hold') continue;
            const prevPX = pg.g.position.x;
            const prevPZ = pg.g.position.z;
            pg.g.position.x = THREE.MathUtils.lerp(prevPX, Number(hp.x || 0), 0.16);
            pg.g.position.z = THREE.MathUtils.lerp(prevPZ, Number(hp.z || 0), 0.16);
            pg.yaw = lerpAngle(pg.yaw, Number(hp.yaw || 0), 0.16);
            pg.g.rotation.y = pg.yaw;
            if (typeof hp.mode === 'string') pg.mode = hp.mode as any;
          }
        }
        if (caretakerActor && hs.caretaker) {
          const hc = hs.caretaker;
          caretakerActor.g.visible = hc.visible !== false;
          if (caretakerActor.g.visible) {
            const px = caretakerActor.g.position.x;
            const pz = caretakerActor.g.position.z;
            caretakerActor.g.position.x = THREE.MathUtils.lerp(px, Number(hc.x || 0), 0.18);
            caretakerActor.g.position.z = THREE.MathUtils.lerp(pz, Number(hc.z || 0), 0.18);
            caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Number(hc.yaw || 0), 0.18);
            caretakerActor.g.rotation.y = caretakerActor.yaw;
            if (typeof hc.speech === 'string') caretakerActor.speechLine = hc.speech;
          }
        }
      }

      // Balão de chat ao vivo sobre a cabeça do DONO (prioridade máxima quando fala!)
      if (farmerActor && bridge) {
        const ownerChat = [...bridge.chatBubbles].reverse().find(cb => cb.role === 'owner');
        if (ownerChat && farmerActor.g.visible) {
          setActorBubble(farmerActor, ownerChat.text, 'speech');
        }
      }

      // Avatar local do VISITANTE (entrada gradual do horizonte + passeio + saída ao clicar Ir Embora)
      const stepVisitorRoute = (va: VisitorAvatarActor, gx: number, gz: number, spd: number) => {
        const curX = va.g.position.x;
        const curZ = va.g.position.z;
        const wpGoal = computeRouteGoal(curX, curZ, gx, gz);
        const goalX = wpGoal.x;
        const goalZ = wpGoal.z;
        const dx = goalX - curX;
        const dz = goalZ - curZ;
        const d = Math.hypot(dx, dz);
        if (d > 0.32 || goalX !== gx || goalZ !== gz) {
          if (d > 0.04) {
            const st = Math.min(d, spd * dt);
            va.g.position.x += (dx / d) * st;
            va.g.position.z += (dz / d) * st;
            va.yaw = lerpAngle(va.yaw, Math.atan2(dx, dz), 0.16);
            va.g.rotation.y = va.yaw;
            va.phase += dt * 7.5;
            const a = Math.sin(va.phase) * 0.62;
            applyWalkArmPose(va, a, false);
          }
          return false;
        }
        try { va.po.skin.resetJoints(); } catch {}
        return true;
      };

      const renderActorBubbleCustom = (va: VisitorAvatarActor, text: string | null, kind: 'thought' | 'speech' = 'speech') => {
        if (!text) { va.bubble.visible = false; va.lastBubbleKey = undefined; return; }
        const key = `${kind}:${text}`;
        if (va.lastBubbleKey === key) { va.bubble.visible = true; return; }
        va.lastBubbleKey = key;
        const { tex, w, h } = drawBubbleCanvas(text, kind);
        const m = va.bubble.material as THREE.SpriteMaterial;
        m.map?.dispose();
        m.map = tex; m.needsUpdate = true;
        va.bubble.scale.set((w / h) * (kind === 'thought' ? 0.54 : 0.48), kind === 'thought' ? 0.54 : 0.48, 1);
        va.bubble.visible = true;
      };

      if (selfVisitorActor) {
        if (leavingSelfRef.current) {
          selfVisitorActor.leaving = true;
          if (activeCare) cleanupCareScene();
        }
        if (selfVisitorActor.leaving) {
          const ex = hasPen ? -half - 1.6 : -1.6;
          const ez = penLimit + 24;
          stepVisitorRoute(selfVisitorActor, ex, ez, 4.4);
          renderActorBubbleCustom(selfVisitorActor, 'Até logo! 👋', 'speech');
        } else if (!activeCare) {
          if (!selfVisitorActor.arrivedAtRanch) {
            const arrived = stepVisitorRoute(selfVisitorActor, selfVisitorActor.tx, selfVisitorActor.tz, 4.2);
            renderActorBubbleCustom(selfVisitorActor, 'Chegando ao rancho! 🚶🏡', 'speech');
            if (arrived || selfVisitorActor.g.position.z <= 4.1) {
              selfVisitorActor.arrivedAtRanch = true;
              selfVisitorActor.mode = 'stroll';
              selfVisitorActor.timer = 1.6;
              selfVisitorActor.tx = hasPen ? -half - 1.2 : -1.2;
              selfVisitorActor.tz = 1.2;
            }
          } else {
            selfVisitorActor.timer -= dt;
            if (selfVisitorActor.timer <= 0) {
              selfVisitorActor.timer = 3.5 + Math.random() * 2.5;
              const pSpot = hasPen
                ? (Math.random() < 0.65 ? placeAt() : { x: -half - 1.4 - Math.random() * 0.8, z: -1.5 + Math.random() * 4.5 })
                : placeAt();
              selfVisitorActor.tx = pSpot.x;
              selfVisitorActor.tz = pSpot.z;
            }
            const arrivedStroll = stepVisitorRoute(selfVisitorActor, selfVisitorActor.tx, selfVisitorActor.tz, 2.7);
            const myChat = bridge ? [...bridge.chatBubbles].reverse().find(cb => cb.senderUid === selfVisitorActor!.uid) : null;
            if (myChat) {
              renderActorBubbleCustom(selfVisitorActor, myChat.text, 'speech');
            } else if (!arrivedStroll) {
              renderActorBubbleCustom(selfVisitorActor, 'Observando o rancho... 👀', 'thought');
            } else {
              renderActorBubbleCustom(selfVisitorActor, Math.sin(t * 0.7) > 0.25 ? '💚' : null, 'thought');
            }
          }
        } else {
          const myChat = bridge ? [...bridge.chatBubbles].reverse().find(cb => cb.senderUid === selfVisitorActor!.uid) : null;
          if (myChat) renderActorBubbleCustom(selfVisitorActor, myChat.text, 'speech');
        }

        // Emite posição + ação do visitante em tempo real (~120ms)
        if (bridge?.onEmitVisitorState && nowPerf - lastEmitVisitorAt > 120) {
          lastEmitVisitorAt = nowPerf;
          const activeMyChat = bridge.chatBubbles.find(cb => cb.senderUid === selfVisitorActor!.uid);
          bridge.onEmitVisitorState({
            x: Number(selfVisitorActor.g.position.x.toFixed(2)),
            z: Number(selfVisitorActor.g.position.z.toFixed(2)),
            yaw: Number(selfVisitorActor.yaw.toFixed(2)),
            moving: !selfVisitorActor.arrivedAtRanch || Boolean(activeCare) || selfVisitorActor.leaving || Math.hypot(selfVisitorActor.tx - selfVisitorActor.g.position.x, selfVisitorActor.tz - selfVisitorActor.g.position.z) > 0.4,
            actionText: !activeMyChat ? (selfVisitorActor.speechLine || undefined) : undefined,
          });
        }
      }

      // Emite snapshot completo do rancho pelo Dono quando há visitantes presentes (~300ms)
      if (!visitorModeRef.current && bridge?.onEmitHostState && bridge.remotePeers.length > 0 && nowPerf - lastEmitHostAt > 300) {
        lastEmitHostAt = nowPerf;
        bridge.onEmitHostState({
          farmer: farmerActor ? {
            x: Number(farmerActor.g.position.x.toFixed(2)),
            z: Number(farmerActor.g.position.z.toFixed(2)),
            yaw: Number(farmerActor.yaw.toFixed(2)),
            visible: farmerActor.g.visible,
            moving: farmerActor.curSpeed > 0.2,
            workOutfit: workOutfitRef.current,
            bubbleText: farmerActor.speechLine || null,
          } : null,
          caretaker: caretakerActor ? {
            id: caretakerActor.id,
            x: Number(caretakerActor.g.position.x.toFixed(2)),
            z: Number(caretakerActor.g.position.z.toFixed(2)),
            yaw: Number(caretakerActor.yaw.toFixed(2)),
            visible: caretakerActor.g.visible,
            speech: caretakerActor.speechLine || null,
          } : null,
          caretakerObj: activeCaretakerRef.current,
          pets: petGroups.map(p => ({
            id: p.id,
            x: Number(p.g.position.x.toFixed(2)),
            z: Number(p.g.position.z.toFixed(2)),
            yaw: Number(p.yaw.toFixed(2)),
            mode: p.mode,
          })),
          petStats: petsRef.current.map(p => ({
            id: p.id,
            hunger: p.hunger,
            thirst: p.thirst,
            interaction: p.interaction,
          })),
          waterLevel: waterLevelRef.current,
          foodLevel: foodLevelRef.current,
          hayFreshness: hayFreshnessRef.current,
          slots: cropSlotsRef.current,
        });
      }

      // Visitantes remotos vistos pelo Dono (ou por outros visitantes): chegada gradual pelo horizonte + sincronização + saída pelo horizonte!
      if (bridge) {
        const currentVisitorPeers = bridge.remotePeers.filter(p => p.role === 'visitor' && p.uid !== visitorSelfRef.current?.uid);
        const currentVisitorSet = new Set(currentVisitorPeers.map(p => p.uid));

        for (const vp of currentVisitorPeers) {
          if (!remoteVisitorActors.has(vp.uid) && !loadingRemoteVisitors.has(vp.uid) && !bridge.leavingUids.has(vp.uid)) {
            loadingRemoteVisitors.add(vp.uid);
            const sx = hasPen ? -half - 1.5 : -1.5;
            const sz = penLimit + 23;
            buildVisitorActor(vp.uid, vp.name, vp.avatarConfig, sx, sz, '#10b981').then(actor => {
              loadingRemoteVisitors.delete(vp.uid);
              if (actor && !disposed) {
                actor.speechLine = 'Chegando para visitar! 👋';
                remoteVisitorActors.set(vp.uid, actor);
              }
            });
          }
        }

        for (const [vUid, va] of Array.from(remoteVisitorActors.entries())) {
          if (bridge.leavingUids.has(vUid) || !currentVisitorSet.has(vUid)) {
            va.leaving = true;
          }
          if (va.leaving) {
            const ex = hasPen ? -half - 1.6 : -1.6;
            const ez = penLimit + 25;
            const gone = stepVisitorRoute(va, ex, ez, 4.0);
            renderActorBubbleCustom(va, 'Até mais! 👋', 'speech');
            if (gone || va.g.position.z >= penLimit + 23.5) {
              try { scene.remove(va.g); } catch {}
              remoteVisitorActors.delete(vUid);
              bridge.leavingUids.delete(vUid);
            }
          } else {
            const st = bridge.visitorStates[vUid];
            if (!va.arrivedAtRanch) {
              const goalX = st ? st.x : (hasPen ? -half - 1.2 : -1.2);
              const goalZ = st ? Math.min(4.2, Math.max(-penLimit + 1, st.z)) : 3.6;
              const arrived = stepVisitorRoute(va, goalX, goalZ, 4.0);
              renderActorBubbleCustom(va, 'Chegando para visitar! 👋', 'speech');
              if (arrived || va.g.position.z <= 4.3) {
                va.arrivedAtRanch = true;
              }
            } else if (st) {
              const px = va.g.position.x;
              const pz = va.g.position.z;
              va.g.position.x = THREE.MathUtils.lerp(px, Number(st.x || px), 0.22);
              va.g.position.z = THREE.MathUtils.lerp(pz, Number(st.z || pz), 0.22);
              va.yaw = lerpAngle(va.yaw, Number(st.yaw || va.yaw), 0.2);
              va.g.rotation.y = va.yaw;
              const moved = Math.hypot(va.g.position.x - px, va.g.position.z - pz) > 0.015 || st.moving;
              if (moved) {
                va.phase += dt * 7.5;
                const a = Math.sin(va.phase) * 0.62;
                applyWalkArmPose(va, a, false);
              } else {
                try { va.po.skin.resetJoints(); } catch {}
              }
              const rChat = [...bridge.chatBubbles].reverse().find(cb => cb.senderUid === vUid);
              if (rChat) {
                renderActorBubbleCustom(va, rChat.text, 'speech');
              } else if (st.actionText) {
                renderActorBubbleCustom(va, st.actionText, 'speech');
              } else {
                renderActorBubbleCustom(va, null, 'thought');
              }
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
      if (sessionOwnerId && !visitorModeRef.current) {
        const petsSnap: Record<string, any> = {};
        for (const pg of petGroups) {
          if (pg.isNeighborStray) continue;
          petsSnap[pg.id] = {
            id: pg.id,
            x: pg.g.position.x,
            z: pg.g.position.z,
            yaw: pg.yaw,
            mode: (pg.mode === 'care_hold' || pg.mode === 'herd' || pg.mode === 'herd_return' || pg.mode === 'crop_raid') ? 'pause' : pg.mode,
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
  }, [petIdsKey, hasFood, hasWater, hasWaterPump, hasHay, penLevel, hasBath, hasHorta, hortaSlotsCount, hasStock, hasCompost, hasBreeding, seasonId, weatherCondition, playerCfgKey, visitorMode, visitorSelf?.uid]);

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
