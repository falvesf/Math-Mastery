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
import { formatWeightGrams, type RanchDroppedMaterialNode, type RanchStagingItem, type RanchStagingKind } from '../lib/ranchMaterials';
import {
  gridToWorld, isWorldPointEnclosedByFences, RANCH_GRID_MAX, RANCH_GRID_SIZE, worldToGrid,
  type BuildToolKind, type RanchLayoutDoc,
} from '../lib/ranchBuilder';
import {
  buildBathStationMesh, buildBreedingNestMesh, buildCustomFenceGroup,
  buildCustomHouseGroup, buildFoodTroughMesh, buildHayShelterEnclosure,
  buildStockStructureMesh, buildWaterTroughMesh,
} from '../lib/ranchStructures3d';
import { buildSeedPouchMesh } from '../lib/seedDesigner';
import type { SeasonId, WeatherCondition } from '../lib/ranchWeather';
import { getFarmerRoutineState, getRealUtcMs, type RanchDayNightState } from '../lib/serverTime';
import { getNightSleepVisualState } from '../lib/playerMood';
import { getCaretakerWorkStatus, isCaretakerIntroduced, resolveWorkingCaretakerNpc, type RanchCaretakerNpc } from '../lib/ranchCaretakers';
import {
  buildMorningWakeSequence, computeCaretakerBaselineFamiliarity, isCaretakerSpeechDirectedToOwner,
  petGenderTerms, pickCaretakerBathStageLine, pickCaretakerIntroPetLine, pickCaretakerMorningLine,
  pickCaretakerNightLine, pickCaretakerTaskLine, pickFarmerAffectionLine,
  pickFarmerGreeting, pickFarmerWatchPhrase, pickOwnerHouseActivity,
  pickOwnerLandSurveyLine, pickOwnerReplyToCaretaker, prefetchAiMorningSpeech,
  prefetchAiOwnerThought, type MorningWakeStep, type OwnerGender,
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
  | { id: string; kind: 'deliver_staging'; stagingId: string; stagingKind: RanchStagingKind; title: string; weightGrams?: number; quantity?: number; hasSurplus?: boolean; destMode?: 'trough' | 'stock'; itemId?: string; imageUrl?: string }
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
  stagingItems?: RanchStagingItem[];
  scatteredCollectibles?: RanchDroppedMaterialNode[];
  entryBeacon?: { x: number; z: number } | null;
  initialCameraTarget?: { x: number; y: number; z: number } | null;
  onCameraTargetChange?: (pos: { x: number; y: number; z: number }) => void;
  onClickStagingItem?: (item: RanchStagingItem) => void;
  onClickScatteredMaterial?: (node: RanchDroppedMaterialNode) => void;
  layoutDoc?: RanchLayoutDoc | null;
  isBareStarterLand?: boolean;
  buildMode?: boolean;
  buildTool?: BuildToolKind;
  movingStructureId?: string | null;
  rotatePreviewNonce?: number;
  landGridRadius?: number;
  landHectares?: number;
  landTierName?: string;
  shooTriggerId?: number;
  knockTriggerId?: number;
  moodWorkSpeedMult?: number;
  moodScore?: number;
  structureLevels?: { food: number; water: number; hay: number; bath: number; stock: number; breeding: number };
  structureHp?: Record<string, { hp: number; maxHp: number; updatedAt: string }>;
  onGridCellClick?: (cell: { gx: number; gz: number; key: string; worldX: number; worldZ: number; rotation?: number }) => void;
  onSelectStructureMove?: (structureId: string, label: string) => void;
  onSelectStructure?: (structId: string, label: string) => void;
  onSelectFarmer?: () => void;
  onSelectCaretaker?: () => void;
  onClearFocus?: () => void;
  onStructureDamaged?: (structId: string, label: string, dmg: number, petId: string, petName: string) => void;
  onCancelMove?: () => void;
  onBlockedEdit?: (reason: string) => void;
  onHouseDoorKnock?: (isDreaming: boolean) => void;
  onFarmerSleepResumed?: () => void;
  onFarmerInsideChange?: (inside: boolean) => void;
  onToggleCustomGate?: (gateKey: string) => void;
  onOwnerFarmTend?: (kind: 'water' | 'till', slotIndex: number) => void;
  height?: number | string;
}

type FaceExpressionKind = 'neutral' | 'happy' | 'grumpy' | 'tired' | 'curious' | 'surprise';
interface AvatarFaceRig {
  group: THREE.Group;
  leftLid: THREE.Mesh;
  rightLid: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouth: THREE.Mesh;
  blinkTimer: number;
  blinkDur: number;
}

function resolveFaceExpressionFromText(text?: string | null, moodScore = 10, isTired = false): FaceExpressionKind {
  if (isTired) return 'tired';
  const s = (text || '').toLowerCase();
  if (/😠|😡|😒|💢|ai!|droga|aff|difícil|resmung|ninguém|exausto|sono já era|mordid/.test(s)) return 'grumpy';
  if (/🥱|💤|zzz|cansad|sede de madrugada|perdi o sono|cochilo/.test(s)) return 'tired';
  if (/😲|😮|!!|uau|eita|caramba|olha só|surpres/.test(s)) return 'surprise';
  if (/🤔|👀|❓|\?|será|observ|conferindo|pensando|olhando|espia|expand/.test(s)) return 'curious';
  if (/😄|😁|😊|❤️|💚|😋|🎉|✨|☀️|☕|🤝|👋|bom dia|alegre|feliz|delícia|linda|ótimo|maravilha|à vontade|pronto|caprich|sucesso|obrigad/.test(s)) return 'happy';
  if (moodScore < -1) return 'grumpy';
  if (moodScore >= 7) return 'happy';
  return 'neutral';
}

function attachAvatarFaceRig(po: any, cfg?: any): AvatarFaceRig | undefined {
  try {
    const head = po?.skin?.head;
    if (!head) return undefined;
    const rawSkinHex = typeof cfg?.skinColor === 'string' ? cfg.skinColor : '#f1c27d';
    const baseSkin = new THREE.Color(rawSkinHex);
    const lidCol = baseSkin.clone().lerp(new THREE.Color(0x000000), 0.08);
    const hairCol = new THREE.Color(typeof cfg?.hairColor === 'string' ? cfg.hairColor : '#3b2313').lerp(new THREE.Color(0x111111), 0.25);
    const mouthCol = baseSkin.clone().lerp(new THREE.Color(0x3f120d), 0.72);

    const group = new THREE.Group();
    const lidMat = new THREE.MeshStandardMaterial({ color: lidCol, roughness: 0.88 });
    const browMat = new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.9 });
    const mouthMat = new THREE.MeshStandardMaterial({ color: mouthCol, roughness: 0.85 });

    const leftLid = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.05, 0.22), lidMat);
    leftLid.position.set(-2.0, 4.1, 4.09);
    leftLid.scale.set(1, 0.01, 1);
    leftLid.visible = false;

    const rightLid = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.05, 0.22), lidMat);
    rightLid.position.set(2.0, 4.1, 4.09);
    rightLid.scale.set(1, 0.01, 1);
    rightLid.visible = false;

    const leftBrow = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.36, 0.22), browMat);
    leftBrow.position.set(-2.0, 5.1, 4.14);

    const rightBrow = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.36, 0.22), browMat);
    rightBrow.position.set(2.0, 5.1, 4.14);

    const mouth = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.36, 0.22), mouthMat);
    mouth.position.set(0, 1.55, 4.12);

    group.add(leftLid, rightLid, leftBrow, rightBrow, mouth);
    head.add(group);

    return {
      group,
      leftLid,
      rightLid,
      leftBrow,
      rightBrow,
      mouth,
      blinkTimer: 1.4 + Math.random() * 2.8,
      blinkDur: 0,
    };
  } catch {
    return undefined;
  }
}

function updateAvatarFaceRig(
  rig: AvatarFaceRig | undefined,
  dt: number,
  t: number,
  opts: {
    activeBubbleText?: string | null;
    activeBubbleKind?: 'thought' | 'speech';
    moodScore?: number;
    isTired?: boolean;
    sleeping?: boolean;
  }
) {
  if (!rig) return;
  const { activeBubbleText, activeBubbleKind, moodScore = 10, isTired = false, sleeping = false } = opts;
  rig.group.visible = !sleeping;
  if (sleeping) return;

  // Piscada natural
  rig.blinkTimer -= dt;
  if (rig.blinkTimer <= 0 && rig.blinkDur <= 0) {
    rig.blinkDur = 0.16;
    rig.blinkTimer = isTired ? (1.3 + Math.random() * 1.8) : (2.2 + Math.random() * 3.4);
  }
  let lidScaleY = isTired ? 0.56 : 0.01;
  if (rig.blinkDur > 0) {
    rig.blinkDur = Math.max(0, rig.blinkDur - dt);
    const p = 1 - Math.abs((rig.blinkDur / 0.16) * 2 - 1);
    lidScaleY = Math.max(lidScaleY, 0.98 * p);
  }
  const showLids = lidScaleY > 0.05;
  rig.leftLid.visible = showLids;
  rig.rightLid.visible = showLids;
  rig.leftLid.scale.y = Math.max(0.01, lidScaleY);
  rig.rightLid.scale.y = Math.max(0.01, lidScaleY);
  rig.leftLid.position.y = 4.1 + (0.5 - lidScaleY * 0.45);
  rig.rightLid.position.y = 4.1 + (0.5 - lidScaleY * 0.45);

  const expr = resolveFaceExpressionFromText(activeBubbleText, moodScore, isTired);
  let targetLBrowZ = 0;
  let targetRBrowZ = 0;
  let targetBrowY = 5.1;
  let targetMouthW = 0.95;
  let targetMouthH = 0.85;
  let targetMouthY = 1.55;

  if (expr === 'happy') {
    targetLBrowZ = 0.14;
    targetRBrowZ = -0.14;
    targetBrowY = 5.24;
    targetMouthW = 1.15;
    targetMouthH = 1.18;
    targetMouthY = 1.62;
  } else if (expr === 'grumpy') {
    targetLBrowZ = -0.28;
    targetRBrowZ = 0.28;
    targetBrowY = 4.92;
    targetMouthW = 0.88;
    targetMouthH = 0.82;
    targetMouthY = 1.44;
  } else if (expr === 'tired') {
    targetLBrowZ = 0.16;
    targetRBrowZ = -0.16;
    targetBrowY = 4.96;
    targetMouthW = 0.65;
    targetMouthH = 1.05;
    targetMouthY = 1.48;
  } else if (expr === 'curious') {
    targetLBrowZ = 0.2;
    targetRBrowZ = -0.05;
    targetBrowY = 5.22;
    targetMouthW = 0.72;
    targetMouthH = 0.9;
  } else if (expr === 'surprise') {
    targetLBrowZ = 0.22;
    targetRBrowZ = -0.22;
    targetBrowY = 5.36;
    targetMouthW = 0.58;
    targetMouthH = 1.85;
  }

  const isSpeaking = Boolean(activeBubbleText && activeBubbleKind === 'speech');
  if (isSpeaking) {
    const lip = 0.5 + 0.5 * Math.sin(t * 15.5);
    targetMouthH += lip * 0.95;
    targetMouthW *= 0.85 + 0.25 * (1 - lip);
  }

  const s = Math.min(1, dt * 12);
  rig.leftBrow.rotation.z = THREE.MathUtils.lerp(rig.leftBrow.rotation.z, targetLBrowZ, s);
  rig.rightBrow.rotation.z = THREE.MathUtils.lerp(rig.rightBrow.rotation.z, targetRBrowZ, s);
  rig.leftBrow.position.y = THREE.MathUtils.lerp(rig.leftBrow.position.y, targetBrowY, s);
  rig.rightBrow.position.y = THREE.MathUtils.lerp(rig.rightBrow.position.y, expr === 'curious' ? 5.05 : targetBrowY, s);
  rig.mouth.scale.x = THREE.MathUtils.lerp(rig.mouth.scale.x, targetMouthW, s);
  rig.mouth.scale.y = THREE.MathUtils.lerp(rig.mouth.scale.y, targetMouthH, s);
  rig.mouth.position.y = THREE.MathUtils.lerp(rig.mouth.position.y, targetMouthY, s);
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
  stagingItems = [],
  scatteredCollectibles = [],
  entryBeacon = null,
  initialCameraTarget = null,
  onCameraTargetChange,
  onClickStagingItem,
  onClickScatteredMaterial,
  layoutDoc = null,
  isBareStarterLand = false,
  buildMode = false,
  buildTool = 'select_move',
  movingStructureId = null,
  rotatePreviewNonce = 0,
  landGridRadius = RANCH_GRID_MAX,
  landHectares = 0.5,
  landTierName = 'Lote Inicial',
  shooTriggerId = 0,
  knockTriggerId = 0,
  moodWorkSpeedMult = 1,
  moodScore = 10,
  structureLevels = { food: 1, water: 1, hay: 1, bath: 1, stock: 1, breeding: 1 },
  structureHp = {},
  onGridCellClick,
  onSelectStructureMove,
  onSelectStructure,
  onSelectFarmer,
  onSelectCaretaker,
  onClearFocus,
  onStructureDamaged,
  onCancelMove,
  onBlockedEdit,
  onHouseDoorKnock,
  onFarmerSleepResumed,
  onFarmerInsideChange,
  onToggleCustomGate,
  onOwnerFarmTend,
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
  const workOutfitGroupRef = useRef<{
    hat: THREE.Group;
    apron: THREE.Mesh;
    fork: THREE.Group;
    pajama: THREE.Group[];
    sleepyFace: THREE.Group;
    nightPajama: boolean;
  } | null>(null);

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
  const stagingItemsRef = useRef(stagingItems);
  const stagingDirtyRef = useRef(true);
  stagingItemsRef.current = stagingItems;
  useEffect(() => { stagingDirtyRef.current = true; }, [stagingItems]);
  const scatteredRef = useRef(scatteredCollectibles);
  const scatteredDirtyRef = useRef(true);
  scatteredRef.current = scatteredCollectibles;
  useEffect(() => { scatteredDirtyRef.current = true; }, [scatteredCollectibles]);
  const entryBeaconRef = useRef(entryBeacon);
  entryBeaconRef.current = entryBeacon;
  const initialCameraTargetRef = useRef(initialCameraTarget);
  initialCameraTargetRef.current = initialCameraTarget;
  const onCameraTargetChangeRef = useRef(onCameraTargetChange); onCameraTargetChangeRef.current = onCameraTargetChange;
  const onClickStagingItemRef = useRef(onClickStagingItem); onClickStagingItemRef.current = onClickStagingItem;
  const onClickScatteredMaterialRef = useRef(onClickScatteredMaterial); onClickScatteredMaterialRef.current = onClickScatteredMaterial;
  const layoutDocRef = useRef(layoutDoc); layoutDocRef.current = layoutDoc;
  const buildModeRef = useRef(buildMode); buildModeRef.current = buildMode;
  const buildToolRef = useRef<BuildToolKind>(buildTool); buildToolRef.current = buildTool;
  const movingStructRef = useRef(movingStructureId); movingStructRef.current = movingStructureId;
  const rotatePreviewNonceRef = useRef(rotatePreviewNonce); rotatePreviewNonceRef.current = rotatePreviewNonce;
  const landGridRadiusRef = useRef(landGridRadius); landGridRadiusRef.current = landGridRadius;
  const landHectaresRef = useRef(landHectares); landHectaresRef.current = landHectares;
  const cameraViewRef = useRef<{ yaw: number; pitch: number; dist: number; tx: number; tz: number; initialized: boolean }>({
    yaw: 0.25, pitch: 0.52, dist: 14.0, tx: 0, tz: 0, initialized: false,
  });
  const shooTriggerRef = useRef(shooTriggerId); shooTriggerRef.current = shooTriggerId;
  const knockTriggerRef = useRef(knockTriggerId); knockTriggerRef.current = knockTriggerId;
  const moodWorkSpeedRef = useRef(moodWorkSpeedMult); moodWorkSpeedRef.current = moodWorkSpeedMult;
  const moodScoreRef = useRef(moodScore); moodScoreRef.current = moodScore;
  const ownerGender: OwnerGender = playerAvatarConfig?.gender === 'female' ? 'female' : 'male';
  const onGridCellClickRef = useRef(onGridCellClick); onGridCellClickRef.current = onGridCellClick;
  const onSelectStructureMoveRef = useRef(onSelectStructureMove); onSelectStructureMoveRef.current = onSelectStructureMove;
  const onSelectStructureRef = useRef(onSelectStructure); onSelectStructureRef.current = onSelectStructure;
  const onSelectFarmerRef = useRef(onSelectFarmer); onSelectFarmerRef.current = onSelectFarmer;
  const onSelectCaretakerRef = useRef(onSelectCaretaker); onSelectCaretakerRef.current = onSelectCaretaker;
  const onClearFocusRef = useRef(onClearFocus); onClearFocusRef.current = onClearFocus;
  const onStructureDamagedRef = useRef(onStructureDamaged); onStructureDamagedRef.current = onStructureDamaged;
  const structureHpRef = useRef(structureHp); structureHpRef.current = structureHp;
  const onCancelMoveRef = useRef(onCancelMove); onCancelMoveRef.current = onCancelMove;
  const onBlockedEditRef = useRef(onBlockedEdit); onBlockedEditRef.current = onBlockedEdit;
  const onHouseDoorKnockRef = useRef(onHouseDoorKnock); onHouseDoorKnockRef.current = onHouseDoorKnock;
  const onFarmerSleepResumedRef = useRef(onFarmerSleepResumed); onFarmerSleepResumedRef.current = onFarmerSleepResumed;
  const onFarmerInsideChangeRef = useRef(onFarmerInsideChange); onFarmerInsideChangeRef.current = onFarmerInsideChange;
  const onToggleCustomGateRef = useRef(onToggleCustomGate); onToggleCustomGateRef.current = onToggleCustomGate;
  const onOwnerFarmTendRef = useRef(onOwnerFarmTend); onOwnerFarmTendRef.current = onOwnerFarmTend;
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
    const np = Boolean(g.nightPajama);
    g.hat.visible = workOutfit && !np;
    g.apron.visible = workOutfit && !np;
    g.fork.visible = workOutfit && !np;
    g.pajama.forEach(pm => { pm.visible = np; });
    g.sleepyFace.visible = np;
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

    const curGridRadius = Math.max(RANCH_GRID_MAX, Math.floor(landGridRadiusRef.current || RANCH_GRID_MAX));
    const ownedHalfMeters = (curGridRadius + 0.5) * RANCH_GRID_SIZE;
    const terrainWorldSize = Math.max(110, ownedHalfMeters * 2 + 64);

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
    scene.fog = new THREE.Fog(skyColor, Math.max(36, ownedHalfMeters * 1.4), Math.max(110, ownedHalfMeters * 3.2));

    const camera = new THREE.PerspectiveCamera(42, width / initH, 0.1, Math.max(220, ownedHalfMeters * 4.5));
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

    // Lua e estrelas para o período noturno (19h30 às 05h00) — sem neblina (fog: false) para brilharem sempre no céu!
    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, fog: false })
    );
    moonMesh.position.set(-28, 38, -56);
    moonMesh.visible = false;
    scene.add(moonMesh);

    const starMat = new THREE.PointsMaterial({ color: 0xf8fafc, size: 0.55, transparent: true, opacity: 0, fog: false });
    const starPts: number[] = [];
    for (let i = 0; i < 220; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * (Math.PI * 0.42);
      const r = 75 + Math.random() * 30;
      starPts.push(
        Math.cos(theta) * Math.cos(phi) * r,
        Math.sin(phi) * r + 14,
        Math.sin(theta) * Math.cos(phi) * r
      );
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
    }, Math.max(24, Math.round(terrainWorldSize / 3.8)));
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

    // Chão verde cobrindo toda a propriedade + terras vizinhas expansíveis
    const outerGrass = new THREE.Mesh(
      new THREE.PlaneGeometry(terrainWorldSize, terrainWorldSize),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 })
    );
    outerGrass.rotation.x = -Math.PI / 2;
    outerGrass.position.y = -0.02;
    outerGrass.receiveShadow = true;
    scene.add(outerGrass);

    // Demarcação visual da extensão em hectares do terreno próprio (marcos nos cantos + linha de divisa)
    const boundaryLineMat = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.65 });
    const bPts = [
      new THREE.Vector3(-ownedHalfMeters, 0.04, -ownedHalfMeters),
      new THREE.Vector3(ownedHalfMeters, 0.04, -ownedHalfMeters),
      new THREE.Vector3(ownedHalfMeters, 0.04, ownedHalfMeters),
      new THREE.Vector3(-ownedHalfMeters, 0.04, ownedHalfMeters),
      new THREE.Vector3(-ownedHalfMeters, 0.04, -ownedHalfMeters),
    ];
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bPts), boundaryLineMat));
    const stakeMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 });
    const stakeCapMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25 });
    [
      [-ownedHalfMeters, -ownedHalfMeters],
      [ownedHalfMeters, -ownedHalfMeters],
      [ownedHalfMeters, ownedHalfMeters],
      [-ownedHalfMeters, ownedHalfMeters],
    ].forEach(([bx, bz]) => {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.0, 0.26), stakeMat);
      st.position.set(bx, 0.5, bz);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.32), stakeCapMat);
      cap.position.set(bx, 1.04, bz);
      scene.add(st, cap);
    });
    const landBadge = drawBadgeCanvas(`📐 ${landTierName} · ${landHectaresRef.current} ha`, '#facc15');
    const landSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: landBadge.tex, transparent: true, depthTest: false }));
    landSpr.scale.set((landBadge.w / landBadge.h) * 0.42, 0.42, 1);
    landSpr.position.set(-ownedHalfMeters + 0.6, 1.55, ownedHalfMeters - 0.6);
    landSpr.renderOrder = 25;
    scene.add(landSpr);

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

    // Helper de posição customizada vs posição padrão original (preserva 100% dos ranchos existentes!)
    const structOverride = (sid: string, defX: number, defZ: number): { x: number; z: number; rot: number } => {
      const found = (layoutDoc?.structures || []).find(s => s.id === sid);
      return found ? { x: found.x, z: found.z, rot: found.rotation || 0 } : { x: defX, z: defZ, rot: 0 };
    };
    const nearestPos = (list: Array<{ x: number; z: number }>, fx: number, fz: number) => {
      let best = list[0];
      let bestD = Infinity;
      for (const item of list) {
        const d = Math.hypot(item.x - fx, item.z - fz);
        if (d < bestD) { bestD = d; best = item; }
      }
      return best;
    };
    const selectableStructGroups: Array<{ id: string; label: string; group: THREE.Object3D }> = [];
    const structBadgeRegistry: Array<{ structId: string; sprite: THREE.Sprite; isAlert?: () => boolean }> = [];
    const registerStructBadge = (structId: string, sprite: THREE.Sprite, isAlert?: () => boolean) => {
      sprite.visible = false;
      structBadgeRegistry.push({ structId, sprite, isAlert });
    };
    const registerSelectableStruct = (id: string, label: string, group: THREE.Object3D) => {
      group.userData.structureId = id;
      group.userData.structureLabel = label;
      selectableStructGroups.push({ id, label, group });
    };

    // CERCADO PROGRESSIVO (Nv.0 = sem cercado, só a casa! Se o jogador desagrupou em peças, fica editável tile a tile!)
    const hasPen = penLevel > 0 && !layoutDoc?.legacyPenDissolved;
    const half = penLevel === 0 ? 5.2 : penLevel === 1 ? 3.9 : penLevel === 2 ? 5.3 : 6.7;
    const penScale = penLevel > 0 ? half / 6.7 : 0.78;
    const penOv = structOverride('primary_pen', 0, 0);
    const postMat = penLevel >= 3
      ? new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x64748b, roughness: 0.78 })
      : new THREE.MeshStandardMaterial({ map: woodTex, color: penLevel === 2 ? 0x6b4423 : 0x8b5a2b, roughness: 0.85 });
    const postCapMat = new THREE.MeshStandardMaterial({ color: penLevel >= 3 ? 0x334155 : 0x5c3a1a, roughness: 0.9 });
    const railMat = new THREE.MeshStandardMaterial({ map: woodTex, color: penLevel >= 2 ? 0x7c4a21 : 0xa06b38, roughness: 0.85 });

    let penGatePivot: THREE.Group | null = null;
    let penGateObj: THREE.Group | null = null;
    let gateAnimFrac = gateOpenRef.current ? 1 : 0;
    if (hasPen) {
      const penGroup = new THREE.Group();
      penGroup.position.set(penOv.x, 0, penOv.z);
      const penFloor = new THREE.Mesh(
        new THREE.BoxGeometry(half * 2, 0.06, half * 2),
        new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.95 })
      );
      penFloor.position.y = -0.01;
      penFloor.receiveShadow = true;
      penFloor.userData.ignoreStructureSelect = true;
      penGroup.add(penFloor);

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
        const p = new THREE.Mesh(new THREE.BoxGeometry(penLevel >= 3 ? 0.3 : 0.24, 1.15, penLevel >= 3 ? 0.3 : 0.24), postMat);
        p.position.set(px, 0.57, pz);
        p.castShadow = true; p.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.32), postCapMat);
        cap.position.set(px, 1.16, pz);
        penGroup.add(p, cap);
      });
      const addFenceRails = (x: number, z: number, len: number, horizontal: boolean) => {
        if (len <= 0.1) return;
        const rHeights = penLevel >= 2 ? [0.32, 0.62, 0.92] : [0.42, 0.86];
        rHeights.forEach(ry => {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(horizontal ? len : 0.11, 0.12, horizontal ? 0.11 : len),
            railMat
          );
          rail.position.set(x, ry, z);
          rail.castShadow = true;
          penGroup.add(rail);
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
        penGroup.add(gp);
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
      penGroup.add(penGatePivot);
      penGroup.rotation.y = penOv.rot || 0;
      registerSelectableStruct('primary_pen', 'Cercado Principal', penGroup);
      scene.add(penGroup);
    }

    // Celeiro / Casa ao fundo (preservada em ranchos existentes; em rancho recém-adquirido só com terra, aguarda construção ou é ocultada até haver casa modular!)
    const barn = new THREE.Group();
    const houseOv = structOverride('primary_house', 0, -Math.max(6.8, half + 2.4));
    const barnZ = houseOv.z;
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
    const showLegacyBarn = !isBareStarterLand && !(layoutDoc?.houseTiles && layoutDoc.houseTiles.length > 0);
    if (showLegacyBarn) {
      barn.add(barnBody, barnRoof, barnInteriorDark, barnDoorPivot, barnWindowL, barnWindowR);
      registerSelectableStruct('primary_house', 'Casa / Celeiro', barn);
    }
    barn.add(lanternLight, barnBubble);
    barn.position.set(houseOv.x, 0, barnZ);
    barn.rotation.y = houseOv.rot || 0;
    scene.add(barn);

    // Casa Modular Personalizada (desenhada no grid bloco a bloco!) & Cercas/Porteiras livres
    let customGateClickables: Array<{ key: string; mesh: THREE.Object3D }> = [];
    if (layoutDoc?.houseTiles && layoutDoc.houseTiles.length > 0) {
      const chg = buildCustomHouseGroup(layoutDoc.houseTiles, {
        woodTex,
        stoneTex,
        hayTex,
        isWinter: seasonId === 'winter',
      });
      scene.add(chg);
    }
    if (layoutDoc?.fenceTiles && layoutDoc.fenceTiles.length > 0) {
      const builtF = buildCustomFenceGroup(layoutDoc.fenceTiles, { woodTex, stoneTex });
      customGateClickables = builtF.clickableGates;
      builtF.clickableFences.forEach(cf => {
        registerSelectableStruct(`fence_${cf.key}`, cf.kind === 'gate' ? 'Porteira de Cerca' : 'Trecho de Cerca', cf.mesh);
      });
      scene.add(builtF.group);
    }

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

    // Posições proporcionais dentro do cercado conforme penScale (ou customizadas se movidas pelo jogador!)
    const foodPos = structOverride('primary_food_trough', -3.2 * penScale, -4.4 * penScale);
    const waterPos = structOverride('primary_water_trough', 3.1 * penScale, -4.4 * penScale);
    const hayPos = structOverride('primary_hay', 4.0 * penScale, 3.9 * penScale);
    const bathPos = structOverride('primary_bath', -4.0 * penScale, 3.7 * penScale);
    const breedPos = structOverride('primary_breeding', 0, 4.3 * penScale);

    // Fontes ativas múltiplas (primárias + extras colocadas pelo jogador — IA escolhe a mais próxima!)
    const allFoodPositions: Array<{ x: number; z: number }> = hasFood ? [{ x: foodPos.x, z: foodPos.z }] : [];
    const allWaterPositions: Array<{ x: number; z: number }> = hasWater ? [{ x: waterPos.x, z: waterPos.z }] : [];
    const allBathPositions: Array<{ x: number; z: number }> = hasBath ? [{ x: bathPos.x, z: bathPos.z }] : [];
    const allHayPositions: Array<{ x: number; z: number }> = hasHay ? [{ x: hayPos.x, z: hayPos.z }] : [];
    const allStockPositions: Array<{ x: number; z: number }> = [];

    // COCHO DE COMIDA com nível visual da ração + placa flutuante de %
    let foodMound: THREE.Mesh | null = null;
    let foodBadge: THREE.Sprite | null = null;
    let lastFoodBadgePct = -1;
    if (hasFood) {
      const builtFt = buildFoodTroughMesh(structureLevels?.food || 1, { woodTex, hayTex, stoneTex });
      foodMound = builtFt.mound;
      builtFt.group.position.set(foodPos.x, 0, foodPos.z);
      builtFt.group.rotation.y = foodPos.rot || 0;
      registerSelectableStruct('primary_food_trough', 'Cocho de Comida', builtFt.group);
      scene.add(builtFt.group);

      const fPct = Math.round(foodLevelRef.current);
      lastFoodBadgePct = fPct;
      const fb = drawBadgeCanvas(`🍽️ ${fPct}%`, '#f59e0b');
      foodBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: fb.tex, transparent: true, depthTest: false }));
      foodBadge.scale.set((fb.w / fb.h) * 0.43, 0.43, 1);
      foodBadge.position.set(foodPos.x, 1.45, foodPos.z);
      foodBadge.renderOrder = 25;
      scene.add(foodBadge);
      registerStructBadge('primary_food_trough', foodBadge, () => foodLevelRef.current < 25);
    }

    // PALHA (cama dos animais) — Nv.1 ao relento, Nv.2 coberta, Nv.3 abrigo fechado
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
      const shelter = buildHayShelterEnclosure(structureLevels?.hay || 1, { woodTex });
      if (shelter) hayGroup.add(shelter);
      hayGroup.position.set(hayPos.x, 0, hayPos.z);
      hayGroup.rotation.y = hayPos.rot || 0;
      registerSelectableStruct('primary_hay', 'Palha / Abrigo', hayGroup);
      scene.add(hayGroup);

      const hp0 = Math.round(hayFreshnessRef.current ?? 100);
      lastHayBadgePct = hp0;
      const hb = drawBadgeCanvas(`🌾 ${hp0}%`, hp0 < 25 ? '#ef4444' : hp0 < 55 ? '#f59e0b' : '#eab308');
      hayBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: hb.tex, transparent: true, depthTest: false }));
      hayBadge.scale.set((hb.w / hb.h) * 0.4, 0.4, 1);
      hayBadge.position.set(hayPos.x, 1.85, hayPos.z);
      hayBadge.renderOrder = 25;
      scene.add(hayBadge);
      registerStructBadge('primary_hay', hayBadge, () => (hayFreshnessRef.current ?? 100) < 30);
    }

    // BEBEDOURO com nível visual de água + evolução visual
    let waterMesh: THREE.Mesh | null = null;
    let waterBadge: THREE.Sprite | null = null;
    let lastWaterBadgePct = -1;
    if (hasWater) {
      const builtWt = buildWaterTroughMesh(structureLevels?.water || 1, waterLevel, { stoneTex, woodTex });
      waterMesh = builtWt.waterMesh;
      builtWt.group.position.set(waterPos.x, 0, waterPos.z);
      builtWt.group.rotation.y = waterPos.rot || 0;
      registerSelectableStruct('primary_water_trough', 'Bebedouro', builtWt.group);
      scene.add(builtWt.group);

      const wPct = Math.round(waterLevelRef.current);
      lastWaterBadgePct = wPct;
      const wb = drawBadgeCanvas(`💧 ${wPct}%`, '#38bdf8');
      waterBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: wb.tex, transparent: true, depthTest: false }));
      waterBadge.scale.set((wb.w / wb.h) * 0.43, 0.43, 1);
      waterBadge.position.set(waterPos.x, 1.45, waterPos.z);
      waterBadge.renderOrder = 25;
      scene.add(waterBadge);
      registerStructBadge('primary_water_trough', waterBadge, () => waterLevelRef.current < 25);
    }

    // BOMBA D'ÁGUA
    const pumpPos = structOverride('primary_pump', 3.65, barnZ + 1.35);
    let pumpLeverPivot: THREE.Group | null = null;
    let pumpRestBucket: THREE.Mesh | null = null;
    if (hasWaterPump) {
      const pumpGroup = new THREE.Group();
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
      pumpGroup.rotation.y = pumpPos.rot || 0;
      registerSelectableStruct('primary_pump', 'Bomba d\'Água', pumpGroup);
      scene.add(pumpGroup);

      const pb = drawBadgeCanvas('🚰 Bomba d\'Água', '#22d3ee');
      const pSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: pb.tex, transparent: true, depthTest: false }));
      pSpr.scale.set((pb.w / pb.h) * 0.36, 0.36, 1);
      pSpr.position.set(pumpPos.x, 1.72, pumpPos.z);
      pSpr.renderOrder = 25;
      scene.add(pSpr);
      registerStructBadge('primary_pump', pSpr);
    }

    // ESTAÇÃO DE BANHO (Nv.1 mangueira na torneira → Nv.2 ducha → Nv.3 estação coberta)
    if (hasBath) {
      const bathGroup = buildBathStationMesh(structureLevels?.bath || 1, { stoneTex, woodTex });
      bathGroup.position.set(bathPos.x, 0, bathPos.z);
      bathGroup.rotation.y = bathPos.rot || 0;
      registerSelectableStruct('primary_bath', 'Estação de Banho', bathGroup);
      scene.add(bathGroup);

      const bl = drawBadgeCanvas('🛁 Banho', '#22d3ee');
      const bathLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: bl.tex, transparent: true, depthTest: false }));
      bathLabel.scale.set((bl.w / bl.h) * 0.4, 0.4, 1);
      bathLabel.position.set(bathPos.x, 1.82, bathPos.z);
      bathLabel.renderOrder = 25;
      scene.add(bathLabel);
      registerStructBadge('primary_bath', bathLabel);
    }

    // MATERNIDADE / NINHO DE REPRODUÇÃO (Nv.1 → Nv.2 → Nv.3)
    if (hasBreeding) {
      const bg = buildBreedingNestMesh(structureLevels?.breeding || 1, { hayTex, woodTex });
      bg.position.set(breedPos.x, 0, breedPos.z);
      bg.rotation.y = breedPos.rot || 0;
      registerSelectableStruct('primary_breeding', 'Maternidade', bg);
      scene.add(bg);
      const nb = drawBadgeCanvas('💕 Maternidade', '#ec4899');
      const ns = new THREE.Sprite(new THREE.SpriteMaterial({ map: nb.tex, transparent: true, depthTest: false }));
      ns.scale.set((nb.w / nb.h) * 0.38, 0.38, 1);
      ns.position.set(breedPos.x, 1.5, breedPos.z);
      ns.renderOrder = 25;
      scene.add(ns);
      registerStructBadge('primary_breeding', ns);
    }

    // ESTOQUE / SILO DE COLHEITA (Nv.1 banquinha → Nv.2 galpão → Nv.3 celeiro + silo grande)
    const stockPos = structOverride('primary_stock', -half - 1.55, -5.6);
    const stockCrates: THREE.Mesh[] = [];
    let stockBadge: THREE.Sprite | null = null;
    let lastStockBadge = -1;
    if (hasStock) {
      allStockPositions.push({ x: stockPos.x, z: stockPos.z });
      const builtSt = buildStockStructureMesh(structureLevels?.stock || 1, { woodTex, stoneTex });
      builtSt.crates.forEach(c => stockCrates.push(c));
      builtSt.group.position.set(stockPos.x, 0, stockPos.z);
      builtSt.group.rotation.y = stockPos.rot || 0;
      registerSelectableStruct('primary_stock', 'Armazém / Silo', builtSt.group);
      scene.add(builtSt.group);

      const sb = drawBadgeCanvas(`📦 Estoque: ${harvestStockCountRef.current}`, '#f59e0b');
      lastStockBadge = harvestStockCountRef.current;
      stockBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: sb.tex, transparent: true, depthTest: false }));
      stockBadge.scale.set((sb.w / sb.h) * 0.42, 0.42, 1);
      stockBadge.position.set(stockPos.x, 2.3, stockPos.z);
      stockBadge.renderOrder = 25;
      scene.add(stockBadge);
      registerStructBadge('primary_stock', stockBadge);
    }

    // COMPOSTEIRA DE ADUBO
    const compostPos = structOverride('primary_compost', -half - 4.75, -5.6);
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
      cg.rotation.y = compostPos.rot || 0;
      registerSelectableStruct('primary_compost', 'Composteira', cg);
      scene.add(cg);

      const csig = `${compostCountRef.current}|${fertilizerCountRef.current}`;
      lastCompostSig = csig;
      const cb = drawBadgeCanvas(`♻️ Composto: ${compostCountRef.current} | Adubo: ${fertilizerCountRef.current}`, '#84cc16');
      compostBadge = new THREE.Sprite(new THREE.SpriteMaterial({ map: cb.tex, transparent: true, depthTest: false }));
      compostBadge.scale.set((cb.w / cb.h) * 0.4, 0.4, 1);
      compostBadge.position.set(compostPos.x, 1.5, compostPos.z);
      compostBadge.renderOrder = 25;
      scene.add(compostBadge);
      registerStructBadge('primary_compost', compostBadge);
    }

    // Estruturas EXTRAS independentes instaladas pelo jogador no grid (múltiplos cochos, bebedouros, banhos, palhas, ninhos)
    const extraStaticObstacles: { x: number; z: number; rx: number; rz: number; tag: string }[] = [];
    for (const ex of (layoutDoc?.structures || [])) {
      if (!ex.id.startsWith('extra_')) continue;
      if (ex.kind === 'food_trough') {
        const bf = buildFoodTroughMesh(ex.level || 1, { woodTex, hayTex, stoneTex });
        bf.group.position.set(ex.x, 0, ex.z);
        bf.group.rotation.y = ex.rotation || 0;
        registerSelectableStruct(ex.id, `Cocho Extra (Nv.${ex.level || 1})`, bf.group);
        scene.add(bf.group);
        allFoodPositions.push({ x: ex.x, z: ex.z });
        extraStaticObstacles.push({ x: ex.x, z: ex.z, rx: 1.0, rz: 0.55, tag: 'food_extra' });
      } else if (ex.kind === 'water_trough') {
        const bw = buildWaterTroughMesh(ex.level || 1, waterLevel, { stoneTex, woodTex });
        bw.group.position.set(ex.x, 0, ex.z);
        bw.group.rotation.y = ex.rotation || 0;
        registerSelectableStruct(ex.id, `Bebedouro Extra (Nv.${ex.level || 1})`, bw.group);
        scene.add(bw.group);
        allWaterPositions.push({ x: ex.x, z: ex.z });
        extraStaticObstacles.push({ x: ex.x, z: ex.z, rx: 1.0, rz: 0.55, tag: 'water_extra' });
      } else if (ex.kind === 'bath_station') {
        const bb = buildBathStationMesh(ex.level || 1, { stoneTex, woodTex });
        bb.position.set(ex.x, 0, ex.z);
        bb.rotation.y = ex.rotation || 0;
        registerSelectableStruct(ex.id, `Banho Extra (Nv.${ex.level || 1})`, bb);
        scene.add(bb);
        allBathPositions.push({ x: ex.x, z: ex.z });
      } else if (ex.kind === 'hay') {
        const hg = new THREE.Group();
        const hm = new THREE.MeshStandardMaterial({ map: hayTex, color: 0xf0cc4b, roughness: 0.95 });
        const bed = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, 0.08, 12), hm);
        bed.position.y = 0.04;
        hg.add(bed);
        const sh = buildHayShelterEnclosure(ex.level || 1, { woodTex });
        if (sh) hg.add(sh);
        hg.position.set(ex.x, 0, ex.z);
        hg.rotation.y = ex.rotation || 0;
        registerSelectableStruct(ex.id, 'Cama de Palha Extra', hg);
        scene.add(hg);
        allHayPositions.push({ x: ex.x, z: ex.z });
      } else if (ex.kind === 'breeding_nest') {
        const bn = buildBreedingNestMesh(ex.level || 1, { hayTex, woodTex });
        bn.position.set(ex.x, 0, ex.z);
        bn.rotation.y = ex.rotation || 0;
        registerSelectableStruct(ex.id, 'Maternidade Extra', bn);
        scene.add(bn);
      }
    }
    // Obstáculos das cercas/paredes customizadas desenhadas no grid
    for (const ft of (layoutDoc?.fenceTiles || [])) {
      if (ft.kind === 'fence' || (ft.kind === 'gate' && !ft.open)) {
        const wp = gridToWorld(ft.gx, ft.gz);
        extraStaticObstacles.push({ x: wp.x, z: wp.z, rx: RANCH_GRID_SIZE * 0.45, rz: RANCH_GRID_SIZE * 0.45, tag: 'custom_fence' });
      }
    }
    for (const ht of (layoutDoc?.houseTiles || [])) {
      if (ht.wall === 'wood' || ht.wall === 'stone') {
        const wp = gridToWorld(ht.gx, ht.gz);
        extraStaticObstacles.push({ x: wp.x, z: wp.z, rx: RANCH_GRID_SIZE * 0.48, rz: RANCH_GRID_SIZE * 0.48, tag: 'custom_wall' });
      }
    }

    // HORTA EXTERNA (só aparece se adquirida! Lotes progressivos: 4, 8 ou 12; pode ser movida/girada quando vazia)
    const activeHortaCount = hasHorta ? Math.max(4, Math.min(12, hortaSlotsCount || 4)) : 0;
    const hortaOv = structOverride('primary_horta', -half - 3.1, -1.1);
    const hortaCenterX = hortaOv.x;
    const hortaCenterZ = hortaOv.z;
    const hortaRot = hortaOv.rot || 0;
    const customCropStructs = (layoutDoc?.structures || []).filter(s => s.kind === 'horta_tile' && typeof s.slotIndex === 'number');
    const slotWorld = (idx: number) => {
      const customTile = customCropStructs.find(c => c.slotIndex === idx);
      if (customTile) return { x: customTile.x, z: customTile.z };
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const lx = -1.9 + col * 1.9;
      const lz = -2.0 + row * 2.05;
      const cosR = Math.cos(hortaRot);
      const sinR = Math.sin(hortaRot);
      return {
        x: hortaCenterX + lx * cosR + lz * sinR,
        z: hortaCenterZ - lx * sinR + lz * cosR,
      };
    };
    let farmSign: THREE.Sprite | null = null;
    let lastHortaBadgeSig = '';
    if (hasHorta) {
      const activeRows = Math.max(1, Math.ceil(activeHortaCount / 3));
      const maxRow = activeRows - 1;
      const zMin = -3.15;
      const zMax = -2.0 + maxRow * 2.05 + 1.15;
      const zCenter = (zMin + zMax) / 2;
      const zSpan = zMax - zMin;

      const initPlanted = (cropSlotsRef.current || []).slice(0, activeHortaCount).filter(s => s.state === 'planted').length;
      lastHortaBadgeSig = `${initPlanted}/${activeHortaCount}`;
      const fs = drawBadgeCanvas(`🌱 Horta (${lastHortaBadgeSig})`, '#22c55e');
      farmSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: fs.tex, transparent: true, depthTest: false }));
      farmSign.scale.set((fs.w / fs.h) * 0.44, 0.44, 1);
      const hCos = Math.cos(hortaRot);
      const hSin = Math.sin(hortaRot);
      farmSign.position.set(hortaCenterX + zCenter * hSin, 1.65, hortaCenterZ + zCenter * hCos);
      farmSign.renderOrder = 25;
      scene.add(farmSign);

      const hortaGroup = new THREE.Group();
      hortaGroup.position.set(hortaCenterX, 0, hortaCenterZ);
      hortaGroup.rotation.y = hortaRot;
      const farmBorderMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
      [
        [-3.1, zCenter, 0.15, zSpan],
        [3.1, zCenter, 0.15, zSpan],
        [0, zMin, 6.4, 0.15],
        [0, zMax, 6.4, 0.15],
      ].forEach(([bx, bz, bw, bd]) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.22, bd), farmBorderMat);
        b.position.set(bx, 0.11, bz);
        hortaGroup.add(b);
      });
      const hortaHitSlab = new THREE.Mesh(
        new THREE.BoxGeometry(6.4, 0.18, Math.max(2.6, zSpan)),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hortaHitSlab.position.set(0, 0.09, zCenter);
      hortaGroup.add(hortaHitSlab);
      registerSelectableStruct('primary_horta', 'Campo / Horta', hortaGroup);
      scene.add(hortaGroup);
    }

    // Obstáculos com FÍSICA SÓLIDA escalados pelo tamanho do cercado (nunca travam o avatar no nível 1!)
    const obsScale = Math.min(1, Math.max(0.58, penScale * 1.08));
    const STATIC_OBSTACLES: { x: number; z: number; rx: number; rz: number; rot?: number; tag: string }[] = [
      ...(showLegacyBarn ? [{ x: houseOv.x, z: barnZ, rx: 2.15, rz: 1.45, rot: houseOv.rot || 0, tag: 'barn' }] : []),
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
      ...[[-14.5, -9], [10.5, -9.2], [11.5, 6.5], [-14.2, 8.5], [4.5, 11.2]].map(([tx, tz]) => ({ x: tx, z: tz, rx: 0.42, rz: 0.42, tag: 'tree' })),
      ...extraStaticObstacles,
    ];

    const penLimit = half - 0.46;
    const petPenLimit = half - 0.72;

    // ---- BORDA DE ENTREGAS DO RANCHO (baldes d'água, sacos de ração em g/kg, caixotes, fardos e kits cerca) ----
    const borderBasePos = new THREE.Vector3(hasPen ? -half - 2.4 : -3.2, 0, penLimit + 4.4);
    const stagingGroup = new THREE.Group();
    const scatteredGroup = new THREE.Group();
    scene.add(stagingGroup);
    scene.add(scatteredGroup);
    let stagingMeshes: Array<{ item: RanchStagingItem; group: THREE.Group }> = [];
    let scatteredMeshes: Array<{ node: RanchDroppedMaterialNode; group: THREE.Group }> = [];

    const syncStagingVisuals = () => {
      while (stagingGroup.children.length > 0) stagingGroup.remove(stagingGroup.children[0]);
      stagingMeshes = [];
      const list = stagingItemsRef.current || [];
      if (list.length === 0) return;

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(2.6, Math.min(9.5, list.length * 0.95 + 0.8)), 0.06, 1.35),
        new THREE.MeshStandardMaterial({ color: 0x8d6e4c, roughness: 0.92 })
      );
      pad.position.set(borderBasePos.x + Math.min(4.2, list.length * 0.42), 0.03, borderBasePos.z);
      stagingGroup.add(pad);

      const signInfo = drawBadgeCanvas(`📦 Borda (${list.length})`, '#f59e0b');
      const signSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: signInfo.tex, transparent: true, depthTest: false }));
      signSpr.scale.set((signInfo.w / signInfo.h) * 0.34, 0.34, 1);
      signSpr.position.set(borderBasePos.x, 1.25, borderBasePos.z - 0.55);
      signSpr.renderOrder = 25;
      stagingGroup.add(signSpr);

      list.slice(0, 10).forEach((item, idx) => {
        const g = new THREE.Group();
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        g.position.set(borderBasePos.x + col * 0.92, 0, borderBasePos.z + row * 0.85);
        g.userData.stagingId = item.id;

        if (item.kind === 'water_bucket') {
          const bBody = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.36, 10), new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.3, roughness: 0.45 }));
          bBody.position.y = 0.18;
          const bWater = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 10), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.35 }));
          bWater.position.y = 0.34;
          g.add(bBody, bWater);
        } else if (item.kind === 'hay_bale') {
          const bale = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.38), new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.92 }));
          bale.position.y = 0.17;
          const band = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.4), new THREE.MeshStandardMaterial({ color: 0x78350f }));
          band.position.y = 0.18;
          g.add(bale, band);
        } else if (item.kind === 'fence_kit') {
          const logMat = new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.9 });
          for (let k = 0; k < 3; k++) {
            const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.58, 6), logMat);
            m.rotation.z = Math.PI / 2;
            m.position.set(0, 0.1 + (k === 2 ? 0.11 : 0), (k - 0.5) * 0.14);
            g.add(m);
          }
          const rope = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.25, 0.32), new THREE.MeshStandardMaterial({ color: 0xfbbf24 }));
          rope.position.y = 0.14;
          g.add(rope);
        } else if (item.kind === 'fruit_crate') {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.3, 0.42), new THREE.MeshStandardMaterial({ color: 0xb47b3a, roughness: 0.88 }));
          box.position.y = 0.15;
          const fr = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.32), new THREE.MeshStandardMaterial({ color: 0xef4444 }));
          fr.position.y = 0.28;
          g.add(box, fr);
        } else {
          const color = item.kind === 'structure_crate' ? 0x92400e : 0xe7d3a3;
          const sack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.32), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
          sack.position.y = 0.22;
          g.add(sack);
        }

        const tag = item.kind === 'ration_bag'
          ? formatWeightGrams(item.weightGrams || 500)
          : item.kind === 'fruit_crate'
            ? `${item.quantity}/50`
            : item.kind === 'fence_kit'
              ? `🪵 Kit (${item.quantity})`
              : item.kind === 'water_bucket'
                ? '💧 Balde'
                : item.kind === 'hay_bale'
                  ? '🌾 Fardo'
                  : '📦';
        const lbl = drawBadgeCanvas(tag, '#1e293b');
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: lbl.tex, transparent: true, depthTest: false }));
        spr.scale.set((lbl.w / lbl.h) * 0.24, 0.24, 1);
        spr.position.set(0, 0.72, 0);
        spr.renderOrder = 26;
        g.add(spr);

        stagingGroup.add(g);
        stagingMeshes.push({ item, group: g });
      });
    };

    const syncScatteredVisuals = () => {
      while (scatteredGroup.children.length > 0) scatteredGroup.remove(scatteredGroup.children[0]);
      scatteredMeshes = [];
      const list = scatteredRef.current || [];
      list.forEach(node => {
        const g = new THREE.Group();
        g.position.set(node.x, 0, node.z);
        g.userData.scatteredId = node.id;
        const bark = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
        const cut = new THREE.MeshStandardMaterial({ color: 0xd6b07c, roughness: 0.85 });
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.56, 7), [bark, cut, cut] as any);
        m.rotation.z = Math.PI / 2;
        m.rotation.y = (node.x + node.z) * 1.1;
        m.position.y = 0.11;
        g.add(m);
        scatteredGroup.add(g);
        scatteredMeshes.push({ node, group: g });
      });
    };

    // Sinalizador de ponto inicial do Rancho (onde a câmera foca ao entrar)
    let entryBeaconMesh: THREE.Group | null = null;
    if (entryBeaconRef.current) {
      entryBeaconMesh = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.35, 8), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      pole.position.y = 0.675;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.28, 0.06), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.25 }));
      flag.position.set(0.24, 1.18, 0);
      entryBeaconMesh.add(pole, flag);
      entryBeaconMesh.position.set(entryBeaconRef.current.x, 0, entryBeaconRef.current.z);
      scene.add(entryBeaconMesh);
    }
    const penRot = penOv.rot || 0;
    const penCos = Math.cos(penRot);
    const penSin = Math.sin(penRot);
    const worldToPenLocal = (wx: number, wz: number) => {
      const dx = wx - penOv.x;
      const dz = wz - penOv.z;
      return { lx: dx * penCos - dz * penSin, lz: dx * penSin + dz * penCos };
    };
    const penLocalToWorld = (lx: number, lz: number) => ({
      x: penOv.x + lx * penCos + lz * penSin,
      z: penOv.z - lx * penSin + lz * penCos,
    });
    const isInsideObjectFloorPad = (x: number, z: number) => {
      if (hasHay && Math.hypot(x - hayPos.x, z - hayPos.z) < 1.65 * Math.max(0.7, obsScale)) return true;
      if (hasBath && Math.abs(x - bathPos.x) < 1.38 && Math.abs(z - bathPos.z) < 1.28) return true;
      if (hasBreeding && Math.hypot(x - breedPos.x, z - breedPos.z) < 1.42) return true;
      if (hasFood && Math.abs(x - foodPos.x) < 1.22 && Math.abs(z - foodPos.z) < 0.75) return true;
      if (hasWater && Math.abs(x - waterPos.x) < 1.24 && Math.abs(z - waterPos.z) < 0.78) return true;
      if (hasStock && Math.abs(x - stockPos.x) < 1.3 && Math.abs(z - stockPos.z) < 0.95) return true;
      if (hasCompost && Math.abs(x - compostPos.x) < 1.15 && Math.abs(z - compostPos.z) < 0.9) return true;
      if (hasHorta) {
        const hdx = x - hortaCenterX;
        const hdz = z - hortaCenterZ;
        const hCos = Math.cos(hortaRot);
        const hSin = Math.sin(hortaRot);
        const hlx = hdx * hCos - hdz * hSin;
        const hlz = hdx * hSin + hdz * hCos;
        if (Math.abs(hlx) <= 3.3 && hlz >= -3.4 && hlz <= 4.0) return true;
      }
      if (Math.abs(x - houseOv.x) < 2.6 && Math.abs(z - barnZ) < 1.9) return true;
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
        if (ob.rot) {
          const c = Math.cos(ob.rot);
          const s = Math.sin(ob.rot);
          let lx = dx * c - dz * s;
          let lz = dx * s + dz * c;
          if (Math.abs(lx) < minX && Math.abs(lz) < minZ) {
            const penX = minX - Math.abs(lx);
            const penZ = minZ - Math.abs(lz);
            if (penX < penZ) lx += (lx >= 0 ? penX : -penX);
            else lz += (lz >= 0 ? penZ : -penZ);
            nx = ob.x + lx * c + lz * s;
            nz = ob.z - lx * s + lz * c;
          }
        } else if (Math.abs(dx) < minX && Math.abs(dz) < minZ) {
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
      const maxWalkX = Math.max(half + 8.5, ownedHalfMeters - 1.2);
      const maxWalkZ = Math.max(half + 5.6, ownedHalfMeters - 1.2);
      if (!allowOutsidePen) {
        const loc = worldToPenLocal(nx, nz);
        const clamped = penLocalToWorld(
          Math.max(-activeLimit, Math.min(activeLimit, loc.lx)),
          Math.max(-activeLimit, Math.min(activeLimit, loc.lz))
        );
        nx = clamped.x;
        nz = clamped.z;
      } else {
        nx = Math.max(-maxWalkX, Math.min(maxWalkX, nx));
        nz = Math.max(-maxWalkZ, Math.min(maxWalkZ, nz));
        const refX = prevX ?? nx;
        const refZ = prevZ ?? nz;
        const loc = worldToPenLocal(nx, nz);
        const refLoc = worldToPenLocal(refX, refZ);
        const relX = loc.lx;
        const relZ = loc.lz;
        const relRefX = refLoc.lx;
        const relRefZ = refLoc.lz;
        const gateClearHalf = 0.92;
        const wasInside = relRefX > -half + 0.05 && relRefX < half - 0.05 && Math.abs(relRefZ) < half - 0.05;
        const inGatePassage = Math.abs(relZ) < gateClearHalf && Math.abs(relRefZ) < gateClearHalf + 0.25 && relX >= -half - 1.25 && relX <= -half + 0.95;

        if (inGatePassage) {
          // Dentro do corredor livre da porteira: mantém alinhado ao vão (±0.85) sem travar na parede oeste!
          const clampedGateZ = Math.max(-0.85, Math.min(0.85, relZ));
          if (clampedGateZ !== relZ) {
            const wPos = penLocalToWorld(relX, clampedGateZ);
            nx = wPos.x;
            nz = wPos.z;
          }
        } else if (wasInside) {
          let clx = Math.min(activeLimit, relX);
          if (Math.abs(relZ) >= gateClearHalf) {
            clx = Math.max(-activeLimit, clx);
          } else if (clx < -half - 0.95) {
            clx = Math.max(-half - 1.25, clx);
          }
          const clz = Math.max(-activeLimit, Math.min(activeLimit, relZ));
          const wPos = penLocalToWorld(clx, clz);
          nx = wPos.x;
          nz = wPos.z;
        } else {
          const pad = radius + 0.16;
          if (relX > -half - pad && relX < half + pad && Math.abs(relZ) < half + pad) {
            const inGateBand = Math.abs(relZ) < gateClearHalf && relX < -half + 0.85 && relRefX < -half + 0.55;
            if (!inGateBand) {
              const dL = Math.abs(relX - (-half - pad));
              const dR = Math.abs(relX - (half + pad));
              const dT = Math.abs(relZ - (-half - pad));
              const dB = Math.abs(relZ - (half + pad));
              const m = Math.min(dL, dR, dT, dB);
              let outLx = relX;
              let outLz = relZ;
              if (m === dL) outLx = -half - pad;
              else if (m === dR) outLx = half + pad;
              else if (m === dT) outLz = -half - pad;
              else outLz = half + pad;
              const wPos = penLocalToWorld(outLx, outLz);
              nx = wPos.x;
              nz = wPos.z;
            }
          }
        }
      }
      return { x: nx, z: nz };
    };

    // Waypoint compartilhado entre dono, visitante e cuidador para sair/entrar pelo portão e contornar as 4 quinas da cerca sem ficar emperrado
    const segHitsPen = (ax: number, az: number, bx: number, bz: number, padBox = 0.42): boolean => {
      const boxMin = -half - padBox;
      const boxMax = half + padBox;
      let t0 = 0;
      let t1 = 1;
      const dx = bx - ax;
      const dz = bz - az;
      const clip = (p: number, q: number): boolean => {
        if (Math.abs(p) < 1e-6) return q >= 0;
        const r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else { if (r < t0) return false; if (r < t1) t1 = r; }
        return true;
      };
      return clip(-dx, ax - boxMin) && clip(dx, boxMax - ax) && clip(-dz, az - boxMin) && clip(dz, boxMax - az);
    };

    const computeRouteGoal = (curX: number, curZ: number, gx: number, gz: number): { x: number; z: number } => {
      if (!hasPen) return { x: gx, z: gz };
      const curLoc = worldToPenLocal(curX, curZ);
      const dstLoc = worldToPenLocal(gx, gz);
      const outL = -half - 1.22;
      const outR = half + 1.15;
      const outT = -half - 1.15;
      const outB = half + 1.15;
      // Alvos e quinas oeste (outL = -half-1.22, gateOutX = -half-1.32) ficam bem fora de inCorridor (>= -half-0.95) e longe das quinas de colisão (pad = 0.52)
      const gateOutX = -half - 1.32;
      const gateInX = -half + 1.05;
      const gateHalf = 0.72;
      const inCorridor = Math.abs(curLoc.lz) <= gateHalf && curLoc.lx >= -half - 0.95 && curLoc.lx <= -half + 0.95;
      const inPen = curLoc.lx >= -half + 0.22 && curLoc.lx <= half - 0.05 && Math.abs(curLoc.lz) <= half - 0.05;
      const destInPen = dstLoc.lx >= -half + 0.05 && dstLoc.lx <= half - 0.05 && Math.abs(dstLoc.lz) <= half - 0.05;

      const bestPerimeterCorner = (ax: number, az: number, bx: number, bz: number) => {
        const corners = [
          { x: outL, z: outT },
          { x: outL, z: outB },
          { x: outR, z: outT },
          { x: outR, z: outB },
        ];
        let best = corners[0];
        let bestCost = Infinity;
        for (const c of corners) {
          const hit1 = segHitsPen(ax, az, c.x, c.z, 0.48) ? 1 : 0;
          const hit2 = segHitsPen(c.x, c.z, bx, bz, 0.48) ? 1 : 0;
          const distCost = Math.hypot(c.x - ax, c.z - az) + Math.hypot(bx - c.x, bz - c.z);
          const cost = (hit1 + hit2) * 100 + distCost;
          if (cost < bestCost) {
            bestCost = cost;
            best = c;
          }
        }
        return penLocalToWorld(best.x, best.z);
      };

      if ((inPen || inCorridor) && !destInPen) {
        if (inCorridor || (Math.abs(curLoc.lz) <= gateHalf && curLoc.lx <= gateInX + 0.2)) {
          return penLocalToWorld(gateOutX, 0);
        }
        return penLocalToWorld(gateInX, 0);
      }
      if (!inPen && destInPen) {
        if (inCorridor || (curLoc.lx <= -half - 0.85 && curLoc.lx >= -half - 2.25 && Math.abs(curLoc.lz) <= gateHalf)) {
          return penLocalToWorld(gateInX, 0);
        }
        if (segHitsPen(curLoc.lx, curLoc.lz, gateOutX, 0, 0.56)) {
          return bestPerimeterCorner(curLoc.lx, curLoc.lz, gateOutX, 0);
        }
        return penLocalToWorld(gateOutX, 0);
      }
      if (!inPen && !inCorridor && !destInPen) {
        if (segHitsPen(curLoc.lx, curLoc.lz, dstLoc.lx, dstLoc.lz, 0.56)) {
          return bestPerimeterCorner(curLoc.lx, curLoc.lz, dstLoc.lx, dstLoc.lz);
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

    interface RouteRuntimeState {
      destX: number;
      destZ: number;
      waypoints: { x: number; z: number }[];
      traveledDist: number;
      startDistToGoal: number;
      lastRerouteAt: number;
      rerouteCount: number;
      ghostUntil?: number;
      ghostCenterX?: number;
      ghostCenterZ?: number;
    }

    const isPointBlockedForRoute = (
      wx: number,
      wz: number,
      radius = 0.36,
      ignoreTag?: string,
      dynBlockers?: Array<{ x: number; z: number; r: number }>
    ): boolean => {
      const maxR = Math.max(penLimit + 44, ownedHalfMeters + 20);
      if (Math.abs(wx) > maxR || Math.abs(wz) > maxR) return true;
      for (const ob of STATIC_OBSTACLES) {
        if (ob.tag === ignoreTag) continue;
        const dx = wx - ob.x;
        const dz = wz - ob.z;
        const minX = ob.rx + radius;
        const minZ = ob.rz + radius;
        if (ob.rot) {
          const c = Math.cos(ob.rot);
          const s = Math.sin(ob.rot);
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          if (Math.abs(lx) < minX && Math.abs(lz) < minZ) return true;
        } else if (Math.abs(dx) < minX && Math.abs(dz) < minZ) {
          return true;
        }
      }
      if (hasPen) {
        const loc = worldToPenLocal(wx, wz);
        const wallPad = radius + 0.2;
        const inZSpan = Math.abs(loc.lz) <= half + wallPad;
        const inXSpan = Math.abs(loc.lx) <= half + wallPad;
        if (Math.abs(loc.lx - half) <= wallPad && inZSpan) return true;
        if (Math.abs(loc.lz - (-half)) <= wallPad && inXSpan) return true;
        if (Math.abs(loc.lz - half) <= wallPad && inXSpan) return true;
        // Parede oeste possui o vão da porteira livre em |lz| < 0.84
        if (Math.abs(loc.lx - (-half)) <= wallPad && inZSpan && Math.abs(loc.lz) >= 0.84) return true;
      }
      if (dynBlockers && dynBlockers.length > 0) {
        for (const db of dynBlockers) {
          if (Math.hypot(wx - db.x, wz - db.z) < db.r + radius) return true;
        }
      }
      return false;
    };

    const hasClearSegmentForRoute = (
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      radius = 0.36,
      ignoreTag?: string,
      dynBlockers?: Array<{ x: number; z: number; r: number }>
    ): boolean => {
      const dist = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(2, Math.ceil(dist / 0.32));
      for (let i = 1; i < steps; i++) {
        const u = i / steps;
        if (isPointBlockedForRoute(x1 + (x2 - x1) * u, z1 + (z2 - z1) * u, radius, ignoreTag, dynBlockers)) {
          return false;
        }
      }
      return !isPointBlockedForRoute(x2, z2, radius, ignoreTag, dynBlockers);
    };

    const findSmoothGridPath = (
      sx: number,
      sz: number,
      gx: number,
      gz: number,
      ignoreTag?: string,
      dynBlockers?: Array<{ x: number; z: number; r: number }>
    ): { x: number; z: number }[] => {
      if (hasClearSegmentForRoute(sx, sz, gx, gz, 0.36, ignoreTag, dynBlockers)) {
        return [{ x: gx, z: gz }];
      }
      const cell = 0.65;
      const boundLim = Math.max(penLimit + 44, ownedHalfMeters + 20);
      const minX = Math.max(-boundLim, Math.min(sx, gx) - 6.5);
      const maxX = Math.min(boundLim, Math.max(sx, gx) + 6.5);
      const minZ = Math.max(-boundLim, Math.min(sz, gz) - 6.5);
      const maxZ = Math.min(boundLim, Math.max(sz, gz) + 6.5);
      const cols = Math.max(4, Math.min(44, Math.ceil((maxX - minX) / cell) + 1));
      const rows = Math.max(4, Math.min(44, Math.ceil((maxZ - minZ) / cell) + 1));
      const toCol = (x: number) => Math.max(0, Math.min(cols - 1, Math.round((x - minX) / cell)));
      const toRow = (z: number) => Math.max(0, Math.min(rows - 1, Math.round((z - minZ) / cell)));
      const colX = (c: number) => minX + c * cell;
      const rowZ = (r: number) => minZ + r * cell;

      const blocked = new Uint8Array(cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (isPointBlockedForRoute(colX(c), rowZ(r), 0.36, ignoreTag, dynBlockers)) {
            blocked[r * cols + c] = 1;
          }
        }
      }

      const snapNearestOpen = (c0: number, r0: number): [number, number] => {
        if (!blocked[r0 * cols + c0]) return [c0, r0];
        let best: [number, number] = [c0, r0];
        let bestD = Infinity;
        for (let dr = -3; dr <= 3; dr++) {
          for (let dc = -3; dc <= 3; dc++) {
            const nc = c0 + dc;
            const nr = r0 + dr;
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
            if (!blocked[nr * cols + nc]) {
              const d2 = dc * dc + dr * dr;
              if (d2 < bestD) { bestD = d2; best = [nc, nr]; }
            }
          }
        }
        return best;
      };

      const [sc, sr] = snapNearestOpen(toCol(sx), toRow(sz));
      const [gc, gr] = snapNearestOpen(toCol(gx), toRow(gz));
      const total = cols * rows;
      const startIdx = sr * cols + sc;
      const goalIdx = gr * cols + gc;
      blocked[startIdx] = 0;

      const gScore = new Float32Array(total).fill(1e9);
      const fScore = new Float32Array(total).fill(1e9);
      const parent = new Int32Array(total).fill(-1);
      const closed = new Uint8Array(total);
      const open: number[] = [startIdx];
      gScore[startIdx] = 0;
      fScore[startIdx] = Math.hypot(gc - sc, gr - sr);

      const dirs: [number, number, number][] = [
        [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
        [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
      ];

      let found = false;
      let iter = 0;
      while (open.length > 0 && iter < total + 200) {
        iter++;
        let bestPos = 0;
        let bestF = fScore[open[0]];
        for (let i = 1; i < open.length; i++) {
          const fi = fScore[open[i]];
          if (fi < bestF) { bestF = fi; bestPos = i; }
        }
        const cur = open[bestPos];
        open[bestPos] = open[open.length - 1];
        open.pop();

        if (cur === goalIdx) { found = true; break; }
        if (closed[cur]) continue;
        closed[cur] = 1;

        const cc = cur % cols;
        const cr = (cur / cols) | 0;
        for (const [dc, dr, cost] of dirs) {
          const nc = cc + dc;
          const nr = cr + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nIdx = nr * cols + nc;
          if (closed[nIdx] || blocked[nIdx]) continue;
          // Evita cortar quina diagonal quando um dos vizinhos ortogonais está bloqueado
          if (dc !== 0 && dr !== 0) {
            if (blocked[cr * cols + nc] || blocked[nr * cols + cc]) continue;
          }
          const tentG = gScore[cur] + cost;
          if (tentG < gScore[nIdx]) {
            gScore[nIdx] = tentG;
            fScore[nIdx] = tentG + Math.hypot(gc - nc, gr - nr);
            parent[nIdx] = cur;
            open.push(nIdx);
          }
        }
      }

      if (!found) {
        const fb = computeRouteGoal(sx, sz, gx, gz);
        return fb.x === gx && fb.z === gz ? [{ x: gx, z: gz }] : [fb, { x: gx, z: gz }];
      }

      const rawPts: { x: number; z: number }[] = [];
      let trace = goalIdx;
      while (trace !== -1 && trace !== startIdx) {
        rawPts.push({ x: colX(trace % cols), z: rowZ((trace / cols) | 0) });
        trace = parent[trace];
      }
      rawPts.reverse();
      if (rawPts.length > 0 && hasClearSegmentForRoute(rawPts[rawPts.length - 1].x, rawPts[rawPts.length - 1].z, gx, gz, 0.36, ignoreTag, dynBlockers)) {
        rawPts[rawPts.length - 1] = { x: gx, z: gz };
      } else {
        rawPts.push({ x: gx, z: gz });
      }

      // Suavização string-pulling para transformar células em linhas fluidas e naturais
      const smoothed: { x: number; z: number }[] = [];
      let anchorX = sx;
      let anchorZ = sz;
      let idx = 0;
      while (idx < rawPts.length) {
        let furthest = idx;
        for (let probe = rawPts.length - 1; probe > idx; probe--) {
          if (hasClearSegmentForRoute(anchorX, anchorZ, rawPts[probe].x, rawPts[probe].z, 0.36, ignoreTag, dynBlockers)) {
            furthest = probe;
            break;
          }
        }
        smoothed.push(rawPts[furthest]);
        anchorX = rawPts[furthest].x;
        anchorZ = rawPts[furthest].z;
        idx = furthest + 1;
      }
      return smoothed;
    };

    const advanceFluidHumanRoute = (
      actor: {
        g: THREE.Group;
        stuckTime?: number;
        stuckSide?: number;
        lastGoalDist?: number;
        routeState?: RouteRuntimeState;
      },
      gx: number,
      gz: number,
      spd: number,
      dtStep: number,
      nowT: number,
      arriveDist: number,
      ignoreTag?: string,
      otherHuman?: { x: number; z: number } | null
    ): { arrived: boolean; dx: number; dz: number } => {
      const curX = actor.g.position.x;
      const curZ = actor.g.position.z;
      let rt = actor.routeState;
      if (!rt || Math.hypot(rt.destX - gx, rt.destZ - gz) > 0.35 || rt.waypoints.length === 0) {
        const wps = findSmoothGridPath(curX, curZ, gx, gz, ignoreTag);
        const firstDist = wps.length > 0 ? Math.hypot(wps[0].x - curX, wps[0].z - curZ) : 0;
        rt = {
          destX: gx,
          destZ: gz,
          waypoints: wps,
          traveledDist: 0,
          startDistToGoal: firstDist,
          lastRerouteAt: nowT,
          rerouteCount: 0,
        };
        actor.routeState = rt;
        actor.stuckTime = 0;
        actor.lastGoalDist = undefined;
      }

      while (rt.waypoints.length > 1 && Math.hypot(rt.waypoints[0].x - curX, rt.waypoints[0].z - curZ) <= 0.44) {
        rt.waypoints.shift();
        rt.traveledDist = 0;
        rt.startDistToGoal = Math.hypot(rt.waypoints[0].x - curX, rt.waypoints[0].z - curZ);
        actor.stuckTime = 0;
        actor.lastGoalDist = undefined;
      }

      const wp = rt.waypoints[0] || { x: gx, z: gz };
      let dx = wp.x - curX;
      let dz = wp.z - curZ;
      let d = Math.hypot(dx, dz);

      if (rt.waypoints.length <= 1 && d <= arriveDist) {
        actor.stuckTime = 0;
        actor.lastGoalDist = undefined;
        return { arrived: true, dx: 0, dz: 0 };
      }

      if (d > 0.03) {
        const prevDist = actor.lastGoalDist ?? d;
        actor.lastGoalDist = d;
        const step = Math.min(d, spd * dtStep);
        if (prevDist - d < step * 0.22) actor.stuckTime = (actor.stuckTime || 0) + dtStep;
        else actor.stuckTime = Math.max(0, (actor.stuckTime || 0) - dtStep * 2);

        const overStepBudget = rt.traveledDist > Math.max(1.9, rt.startDistToGoal * 1.95 + 0.85);
        if ((overStepBudget || (actor.stuckTime || 0) > 0.2) && nowT - rt.lastRerouteAt > 0.4) {
          const dyn: Array<{ x: number; z: number; r: number }> = [];
          for (const pg of petGroups) {
            if (pg.dead) continue;
            if (Math.hypot(pg.g.position.x - curX, pg.g.position.z - curZ) < 2.2) {
              dyn.push({ x: pg.g.position.x, z: pg.g.position.z, r: 0.42 });
            }
          }
          if (otherHuman && Math.hypot(otherHuman.x - curX, otherHuman.z - curZ) < 2.2) {
            dyn.push({ x: otherHuman.x, z: otherHuman.z, r: 0.4 });
          }
          rt.rerouteCount += 1;
          rt.lastRerouteAt = nowT;
          if (rt.rerouteCount >= 2) {
            // Desativa colisão localmente ao redor do ponto de travamento (1.95m por 1.5s) para fluir sem prender!
            rt.ghostUntil = nowT + 1.5;
            rt.ghostCenterX = curX;
            rt.ghostCenterZ = curZ;
            rt.rerouteCount = 0;
            actor.stuckTime = 0;
          } else {
            const detour = findSmoothGridPath(curX, curZ, gx, gz, ignoreTag, dyn);
            if (detour.length > 0) {
              rt.waypoints = detour;
              rt.traveledDist = 0;
              rt.startDistToGoal = Math.hypot(detour[0].x - curX, detour[0].z - curZ);
              actor.stuckTime = 0;
              actor.lastGoalDist = undefined;
              dx = detour[0].x - curX;
              dz = detour[0].z - curZ;
              d = Math.hypot(dx, dz) || 0.01;
            }
          }
        }

        const dirX = dx / Math.max(0.001, d);
        const dirZ = dz / Math.max(0.001, d);
        const ghostActive = Boolean(
          rt.ghostUntil &&
          nowT < rt.ghostUntil &&
          Math.hypot(curX - (rt.ghostCenterX ?? curX), curZ - (rt.ghostCenterZ ?? curZ)) < 1.95
        );
        if (ghostActive) {
          actor.g.position.x = curX + dirX * step;
          actor.g.position.z = curZ + dirZ * step;
        } else {
          let res = resolveStaticCollision(curX + dirX * step, curZ + dirZ * step, 0.36, true, ignoreTag, undefined, curX, curZ);
          if (Math.hypot(res.x - curX, res.z - curZ) < step * 0.28) {
            const px = -dirZ;
            const pz = dirX;
            const r1 = resolveStaticCollision(curX + (dirX * 0.35 + px * 0.94) * step, curZ + (dirZ * 0.35 + pz * 0.94) * step, 0.36, true, ignoreTag, undefined, curX, curZ);
            const r2 = resolveStaticCollision(curX + (dirX * 0.35 - px * 0.94) * step, curZ + (dirZ * 0.35 - pz * 0.94) * step, 0.36, true, ignoreTag, undefined, curX, curZ);
            const m1 = Math.hypot(r1.x - curX, r1.z - curZ);
            const m2 = Math.hypot(r2.x - curX, r2.z - curZ);
            if (m1 > m2 && m1 > step * 0.25) res = r1;
            else if (m2 > step * 0.25) res = r2;
          }
          actor.g.position.x = res.x;
          actor.g.position.z = res.z;
        }
        rt.traveledDist += step;
      }
      return { arrived: false, dx, dz };
    };

    const sleepSpot = (idx: number) => ({
      x: Math.max(penOv.x - penLimit + 0.2, Math.min(penOv.x + penLimit - 0.2, hayPos.x + (idx % 2 === 0 ? -0.45 : 0.1) * obsScale)),
      z: Math.max(penOv.z - penLimit + 0.2, Math.min(penOv.z + penLimit - 0.2, hayPos.z + (Math.floor(idx / 2) === 0 ? -0.42 : 0.12) * obsScale)),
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
    const totalRenderTiles = Math.max(activeHortaCount, customCropStructs.reduce((mx, c) => Math.max(mx, (c.slotIndex || 0) + 1), 0));
    for (let i = 0; i < totalRenderTiles; i++) {
      if (i >= activeHortaCount && !customCropStructs.some(c => c.slotIndex === i)) continue;
      const wp = slotWorld(i);
      const g = new THREE.Group();
      g.position.set(wp.x, 0, wp.z);
      g.rotation.y = customCropStructs.some(c => c.slotIndex === i) ? 0 : hortaRot;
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
    const setActorBubble = (
      actor: { bubble?: THREE.Sprite; lastBubbleKey?: string; activeBubbleText?: string | null; activeBubbleKind?: 'thought' | 'speech' },
      text: string | null,
      kind: 'thought' | 'speech' = 'thought'
    ) => {
      actor.activeBubbleText = text;
      actor.activeBubbleKind = kind;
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
    type PetMode = 'graze' | 'eat' | 'drink' | 'sleep' | 'play' | 'fight' | 'mentor' | 'run' | 'pause' | 'sniff_inspect' | 'nuzzle_friend' | 'rooster_crow' | 'care_hold' | 'nurse' | 'herd' | 'herd_return' | 'crop_raid' | 'tantrum';
    interface PetActor {
      id: string;
      name: string;
      speciesName?: string;
      hasCustomName?: boolean;
      gender?: 'male' | 'female';
      canHerd?: boolean;
      isNeighborStray?: boolean;
      targetCropIdx?: number;
      tantrumTargetId?: string;
      tantrumTargetLabel?: string;
      tantrumHitsLeft?: number;
      tantrumTickAcc?: number;
      tantrumCooldownAt?: number;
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
        const rx = penOv.x + (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.65);
        const rz = penOv.z + (Math.random() - 0.5) * Math.max(2.2, petPenLimit * 1.65);
        const cand = resolveStaticCollision(rx, rz, 0.48, false, undefined, petPenLimit);
        if (!isInsideObjectFloorPad(cand.x, cand.z)) return cand;
      }
      return resolveStaticCollision(penOv.x, penOv.z, 0.48, false, undefined, petPenLimit);
    };
    const placeOutsidePasture = () => {
      for (let tries = 0; tries < 18; tries++) {
        const southGrass = !hasHorta || Math.random() < 0.68;
        const gx = southGrass
          ? (penOv.x - half - 2.2 + Math.random() * (half * 2 + 3.2))
          : (penOv.x - half - 7.8 + Math.random() * 1.4);
        const gz = southGrass
          ? (penOv.z + half + 1.35 + Math.random() * 3.1)
          : (penOv.z - 3.8 + Math.random() * 7.8);
        if (!isInsideObjectFloorPad(gx, gz) && !(hasPen && gx > penOv.x - half - 0.7 && gx < penOv.x + half + 0.7 && Math.abs(gz - penOv.z) < half + 0.7)) {
          return { x: gx, z: gz };
        }
      }
      return { x: penOv.x - half - 1.9, z: penOv.z + half + 2.0 };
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
          actor.base.add(m);
          if (p.appearance?.coatColor) applyPetCoatColor(m, p.appearance.coatColor);
          if (p.appearance) attachPetAccessories(m, p.appearance);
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
          if (initMode === 'graze' && hasPen && !gateOpenRef.current) {
            initMode = 'pause';
          }
          const allowSpawnOutside = !hasPen || gateOpenRef.current || initMode === 'graze';
          pos = resolveStaticCollision(savedP.x, savedP.z, 0.55, allowSpawnOutside, undefined, petPenLimit);
          initTarget = allowSpawnOutside
            ? { x: savedP.tx, z: savedP.tz }
            : resolveStaticCollision(savedP.tx, savedP.tz, 0.55, false, undefined, petPenLimit);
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
          } else if (totalPets >= 2 && roll < 0.44) {
            initMode = p.angry ? 'fight' : 'nuzzle_friend';
            initTarget = { ...pos };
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
          id: p.id, name: p.name || 'Pet', speciesName: p.speciesName, isRooster, g, base, ring, modelUrl: p.modelUrl, skinUrl: p.skinUrl,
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
      | 'morning_stroll'
      | 'lunch_eat'
      | 'lunch_relax'
      | 'observe_watch'
      | 'observe_stroll'
      | 'observe_coffee'
      | 'observe_book'
      | 'observe_exercise'
      | 'house_chill'
      | 'farm_tend_water'
      | 'farm_tend_till'
      | 'land_survey'
      | 'reply_caretaker'
      | 'greet_caretaker'
      | 'night_door_complaint'
      | 'going_home'
      | 'inside_house'
      | 'exiting_home';
    type HousePhase = 'outside' | 'walking_to_door' | 'entering_door' | 'changing_inside' | 'waking_inside' | 'inside' | 'exiting_door';
    let hayMessy = savedSession?.hayMessy ?? false;
    let lastHayTidyAt = 0;
    let caretakerGateHoldTimer = 0;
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
        workOutfitGroupRef.current.fork.visible = workOutfitRef.current && !hasHeld && !workOutfitGroupRef.current.nightPajama;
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
      faceRig?: AvatarFaceRig;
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
      routeState?: RouteRuntimeState;
      actionElapsed: number;
      careStuckTime: number;
      careLastDist?: number;
      houseState: HousePhase;
      doorTimer: number;
      morningProp?: string;
      changingToCasual?: 'to_casual' | 'to_work';
      autoSwappedCasual?: boolean;
      houseChillUntil?: number;
      lastHouseChillAt?: number;
      lastFarmTendAt?: number;
      lastObserveMode?: FarmerMode;
      tendSlotIndex?: number;
      replySpeechLine?: string;
      replyTargetX?: number;
      replyTargetZ?: number;
      lastCaretakerBubbleSpoken?: string;
      lastReplyAtMs?: number;
      wakeQueue?: MorningWakeStep[];
      wakeIdx?: number;
      wakeTimer?: number;
      morningDateKey?: string;
      morningDidCoffee?: boolean;
      morningDidExercise?: boolean;
      morningDidBook?: boolean;
      targetPetId?: string;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      activeBubbleText?: string | null;
      activeBubbleKind?: 'thought' | 'speech';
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
      faceRig?: AvatarFaceRig;
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      activeBubbleText?: string | null;
      activeBubbleKind?: 'thought' | 'speech';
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
        const vFaceRig = attachAvatarFaceRig(vPo, vCfg);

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
          faceRig: vFaceRig,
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
      faceRig?: AvatarFaceRig;
      heldProp?: string;
      pendingHeldProp?: 'none' | 'crate' | 'bucket_empty' | 'bucket_full' | 'bucket_poop';
      bubble: THREE.Sprite;
      lastBubbleKey?: string;
      activeBubbleText?: string | null;
      activeBubbleKind?: 'thought' | 'speech';
      tx: number;
      tz: number;
      yaw: number;
      phase: number;
      stuckTime?: number;
      stuckSide?: number;
      lastGoalDist?: number;
      routeState?: RouteRuntimeState;
      taskTimer: number;
      taskKind: string;
      onboardPhase: 'horizon_approach' | 'greeting_player' | 'introducing_pets' | 'planning_start' | 'done';
      onboardTimer: number;
      onboardPetIds: string[];
      onboardPetIdx: number;
      pumpTimer: number;
      targetPetId?: string;
      targetSlotIndex?: number;
      bathReturnAfter?: boolean;
      taskStuckElapsed?: number;
      taskLastProgressDist?: number;
      taskGhostAttempts?: number;
      speechLine?: string;
      speechDirectedToOwner?: boolean;
      wasOnDuty: boolean;
      lastBiteCheckAt?: number;
      breakDayKey?: string;
      didLunchBreak?: boolean;
      didAfternoonCoffeeBreak?: boolean;
      extraBreaksCount?: number;
      lastBreakEndAtMs?: number;
      breakActivity?: 'lunch' | 'coffee' | 'book' | 'exercise' | 'stroll';
      breakDuration?: number;
      idleSpokeFlag?: boolean;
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
      phase: 'approaching' | 'offering' | 'biting' | 'leading' | 'drinking' | 'interacting' | 'bathing' | 'refusing' | 'farming' | 'fetching_compost' | 'carrying_to_stock' | 'carrying_to_compost' | 'walking_pump' | 'pumping' | 'carrying_to_trough' | 'pouring' | 'walking_to_border' | 'carrying_to_dest' | 'applying_delivery' | 'carrying_surplus_stock' | 'walking_border_water';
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

          // Pijama noturno (sem chapéu, avental nem forcado!) e rosto sonolento/mal-humorado (olhos semicerrados + expressão séria)
          const pajamaMatTop = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.92 });
          const pajamaMatStripe = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.92 });
          const pajamaMatPants = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.92 });
          const pjGroups: THREE.Group[] = [];

          const pjBody = new THREE.Group();
          const pjTorso = new THREE.Mesh(new THREE.BoxGeometry(8.55, 12.15, 4.55), pajamaMatTop);
          const pjStripe1 = new THREE.Mesh(new THREE.BoxGeometry(8.62, 12.18, 0.9), pajamaMatStripe); pjStripe1.position.x = -2.1;
          const pjStripe2 = pjStripe1.clone(); pjStripe2.position.x = 2.1;
          pjBody.add(pjTorso, pjStripe1, pjStripe2);
          pjBody.visible = false;
          po.skin.body.add(pjBody);
          pjGroups.push(pjBody);

          [po.skin.leftArm, po.skin.rightArm].forEach(arm => {
            const pjArm = new THREE.Group();
            const slv = new THREE.Mesh(new THREE.BoxGeometry(4.35, 9.5, 4.35), pajamaMatTop);
            slv.position.y = 0.8;
            pjArm.add(slv);
            pjArm.visible = false;
            arm.add(pjArm);
            pjGroups.push(pjArm);
          });
          [po.skin.leftLeg, po.skin.rightLeg].forEach(leg => {
            const pjLeg = new THREE.Group();
            const pant = new THREE.Mesh(new THREE.BoxGeometry(4.35, 10.6, 4.35), pajamaMatPants);
            pant.position.y = 0.5;
            pjLeg.add(pant);
            pjLeg.visible = false;
            leg.add(pjLeg);
            pjGroups.push(pjLeg);
          });

          const sleepyFace = new THREE.Group();
          const lidMat = new THREE.MeshStandardMaterial({ color: 0xd9a982, roughness: 0.9 });
          const browMat = new THREE.MeshStandardMaterial({ color: 0x3b2313, roughness: 0.9 });
          const frownMat = new THREE.MeshStandardMaterial({ color: 0x5c2b22, roughness: 0.9 });
          [-2.0, 2.0].forEach((ex, ei) => {
            const lid = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.95, 0.25), lidMat);
            lid.position.set(ex, 4.1, 4.08);
            const brow = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 0.28), browMat);
            brow.position.set(ex, 5.1, 4.12);
            brow.rotation.z = ei === 0 ? -0.24 : 0.24;
            sleepyFace.add(lid, brow);
          });
          const frownMid = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 0.28), frownMat);
          frownMid.position.set(0, 1.55, 4.12);
          sleepyFace.add(frownMid);
          sleepyFace.visible = false;
          po.skin.head.add(sleepyFace);

          workOutfitGroupRef.current = {
            hat: hatGroup,
            apron,
            fork: forkGroup,
            pajama: pjGroups,
            sleepyFace,
            nightPajama: false,
          };
        } catch { /* noop */ }

        const initHasRooster = petsRef.current.some(x => /galo|rooster/i.test(`${x.speciesName || ''} ${x.name || ''}`));
        const initRoutine = getFarmerRoutineState(initHasRooster, sessionOwnerId, 0, getRealUtcMs());
        const sf = savedSession?.farmer;
        const sfUsable = sf && !['inside_house', 'going_home', 'exiting_home', 'night_door_complaint'].includes(String(sf.mode || ''));
        // Se já apagou a luz ou já entrou na casa antes (savedSession = inside_house) ou é madrugada, começa dormindo lá dentro;
        // Entre 20h00 e a hora de apagar a luz (enquanto ainda estava fora), executa a animação dele caminhando, abrindo a porta e entrando!
        const startAlreadySleeping =
          initRoutine.shouldBeInHouse && (
            sf?.mode === 'inside_house' ||
            initRoutine.minuteOfDay >= initRoutine.lightsOffMinute ||
            initRoutine.minuteOfDay < 12 * 60
          );
        const cosInitH = Math.cos(houseOv.rot || 0);
        const sinInitH = Math.sin(houseOv.rot || 0);
        const initDoorIn = { x: houseOv.x + 0.35 * sinInitH, z: barnZ + 0.35 * cosInitH };
        const initPorch = { x: houseOv.x + 2.15 * sinInitH, z: barnZ + 2.15 * cosInitH };
        const startPos = startAlreadySleeping
          ? initDoorIn
          : (initRoutine.isMorningChill || initRoutine.isLunchBreak)
            ? initPorch
            : (sfUsable ? { x: sf.x, z: sf.z } : placeAt());
        const fg = new THREE.Group();
        fg.position.set(startPos.x, 0, startPos.z);
        fg.visible = !startAlreadySleeping;
        fg.add(po);

        const fHand = attachHeldToHand(po, s, playerAvatarConfig);
        const heldItemGroup = fHand.held;
        const fFaceRig = attachAvatarFaceRig(po, playerAvatarConfig);

        const fBubble = makeBubbleSprite();
        fBubble.position.set(0, 2.38, 0);
        fg.add(fBubble);
        scene.add(fg);
        farmerActor = {
          g: fg, po, domArm: fHand.domArm, offArm: fHand.offArm, heldItemGroup,
          faceRig: fFaceRig,
          autoSwappedCasual: Boolean(savedSession?.autoSwappedCasual ?? (!initRoutine.isMorningChill && Boolean(activeCaretakerRef.current) && !workOutfitRef.current)),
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

    // Câmera com focos suaves (rancho / horta / visão geral) + chegada gradual do visitante pelo horizonte + órbita manual, WASD e zoom
    const cv = cameraViewRef.current;
    let camYaw = cv.initialized ? cv.yaw : 0.25;
    let camPitch = cv.initialized ? cv.pitch : (visitorModeRef.current ? 0.42 : 0.52);
    let camDist = cv.initialized ? cv.dist : (visitorModeRef.current ? 17.5 : 14.0);
    const savedInitCam = !visitorModeRef.current
      ? (cv.initialized
          ? new THREE.Vector3(cv.tx, 0.9, cv.tz)
          : entryBeaconRef.current
            ? new THREE.Vector3(entryBeaconRef.current.x, 0.9, entryBeaconRef.current.z)
            : initialCameraTargetRef.current
              ? new THREE.Vector3(initialCameraTargetRef.current.x, initialCameraTargetRef.current.y || 0.9, initialCameraTargetRef.current.z)
              : new THREE.Vector3(0, 0.9, 0))
      : new THREE.Vector3(hasPen ? -half * 0.45 : -0.6, 1.1, penLimit + 13);
    const camTarget = savedInitCam;
    let lastRequestedFocus: 'ranch' | 'crops' | 'overview' = cameraFocusRef.current;
    let userMovedCamera = Boolean(cv.initialized || (!visitorModeRef.current && (entryBeaconRef.current || initialCameraTargetRef.current)));
    let dragging = false;
    let dragMode: 'none' | 'orbit' | 'pan' = 'none';
    let paintingGrid = false;
    let lastPaintedKey = '';
    let dragMoved = false;
    let lastX = 0;
    let lastY = 0;

    // Overlay visual de Grid 3D cobrindo TODA a extensão de hectares do jogador
    const gridCellsSide = curGridRadius * 2 + 1;
    const gridSpanMeters = RANCH_GRID_SIZE * gridCellsSide;
    const buildGridGroup = new THREE.Group();
    const gridPlaneHit = new THREE.Mesh(
      new THREE.PlaneGeometry(gridSpanMeters, gridSpanMeters),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    gridPlaneHit.rotation.x = -Math.PI / 2;
    const gridLines = new THREE.GridHelper(gridSpanMeters, gridCellsSide, 0x38bdf8, 0x1e293b);
    gridLines.position.y = 0.025;
    (gridLines.material as THREE.Material).transparent = true;
    (gridLines.material as THREE.Material).opacity = 0.42;
    const buildCursor = new THREE.Mesh(
      new THREE.BoxGeometry(RANCH_GRID_SIZE * 0.94, 0.08, RANCH_GRID_SIZE * 0.94),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48 })
    );
    buildCursor.position.y = 0.05;

    // Sistema estilo The Sims: Sombra/Ghost 3D do objeto + grid por célula (verde = livre, vermelho = bloqueado) + seta de direção!
    const previewRoot = new THREE.Group();
    const previewTilesGroup = new THREE.Group();
    const previewGhostHolder = new THREE.Group();
    const previewDirArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 0.65, 3),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.92, depthWrite: false })
    );
    previewDirArrow.rotation.order = 'YXZ';
    previewDirArrow.rotation.x = Math.PI / 2;
    previewDirArrow.scale.set(1, 1, 0.14);
    previewDirArrow.position.y = 0.1;
    previewDirArrow.visible = false;
    previewRoot.add(previewTilesGroup, previewGhostHolder, previewDirArrow);
    previewRoot.visible = false;

    buildGridGroup.add(gridPlaneHit, gridLines, buildCursor, previewRoot);
    buildGridGroup.visible = buildModeRef.current;
    scene.add(buildGridGroup);

    type FootprintRect = { minX: number; maxX: number; minZ: number; maxZ: number };
    type FootprintSpec = { rects: FootprintRect[]; allowInsidePenFloor: boolean; label: string; isWallTile?: boolean; isHouseTile?: boolean };

    const getObjectFootprintSpec = (idOrTool: string): FootprintSpec => {
      if (idOrTool === 'primary_pen') {
        return {
          label: 'Cercado Principal',
          allowInsidePenFloor: true,
          rects: [
            { minX: -half - 0.14, maxX: half + 0.14, minZ: -half - 0.14, maxZ: -half + 0.14 },
            { minX: -half - 0.14, maxX: half + 0.14, minZ: half - 0.14, maxZ: half + 0.14 },
            { minX: half - 0.14, maxX: half + 0.14, minZ: -half, maxZ: half },
            { minX: -half - 0.14, maxX: -half + 0.14, minZ: -half, maxZ: half },
          ],
        };
      }
      if (idOrTool === 'primary_horta') {
        const activeRows = Math.max(1, Math.ceil(Math.max(4, activeHortaCount) / 3));
        const zMax = -2.0 + (activeRows - 1) * 2.05 + 1.15;
        return { label: 'Campo / Horta', allowInsidePenFloor: false, rects: [{ minX: -3.15, maxX: 3.15, minZ: -3.15, maxZ: zMax }] };
      }
      if (idOrTool === 'primary_house') {
        return { label: 'Casa / Celeiro', allowInsidePenFloor: false, rects: [{ minX: -2.15, maxX: 2.15, minZ: -1.45, maxZ: 1.45 }] };
      }
      if (idOrTool === 'primary_food_trough' || idOrTool === 'place_food_trough' || idOrTool.startsWith('extra_food_trough')) {
        const lv = structureLevels?.food || 1;
        const w = lv === 1 ? 2.0 : lv === 2 ? 2.4 : 2.85;
        const d = lv === 1 ? 1.0 : lv === 2 ? 1.15 : 1.3;
        return { label: 'Cocho de Comida', allowInsidePenFloor: true, rects: [{ minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 }] };
      }
      if (idOrTool === 'primary_water_trough' || idOrTool === 'place_water_trough' || idOrTool.startsWith('extra_water_trough')) {
        const lv = structureLevels?.water || 1;
        const w = lv === 1 ? 2.0 : lv === 2 ? 2.45 : 2.9;
        const d = lv === 1 ? 1.05 : lv === 2 ? 1.2 : 1.35;
        return { label: 'Bebedouro', allowInsidePenFloor: true, rects: [{ minX: -w / 2 - 0.15, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 }] };
      }
      if (idOrTool === 'primary_hay' || idOrTool === 'place_hay' || idOrTool.startsWith('extra_hay')) {
        const lv = structureLevels?.hay || 1;
        const r = lv === 1 ? 1.12 : 1.38;
        return { label: 'Palha / Abrigo', allowInsidePenFloor: true, rects: [{ minX: -r, maxX: r, minZ: -r, maxZ: r }] };
      }
      if (idOrTool === 'primary_bath' || idOrTool === 'place_bath_station' || idOrTool.startsWith('extra_bath_station')) {
        const lv = structureLevels?.bath || 1;
        const r = lv === 1 ? 0.78 : lv === 2 ? 1.12 : 1.28;
        return { label: 'Estação de Banho', allowInsidePenFloor: true, rects: [{ minX: -r, maxX: r, minZ: -r, maxZ: r }] };
      }
      if (idOrTool === 'primary_breeding' || idOrTool === 'place_breeding_nest' || idOrTool.startsWith('extra_breeding_nest')) {
        const lv = structureLevels?.breeding || 1;
        const r = lv === 1 ? 0.92 : 1.18;
        return { label: 'Maternidade', allowInsidePenFloor: true, rects: [{ minX: -r, maxX: r, minZ: -r, maxZ: r }] };
      }
      if (idOrTool === 'primary_stock') {
        const lv = structureLevels?.stock || 1;
        const w = lv === 1 ? 1.9 : lv === 2 ? 2.4 : 3.1;
        const d = lv === 1 ? 1.3 : lv === 2 ? 1.75 : 2.0;
        return { label: 'Armazém / Silo', allowInsidePenFloor: false, rects: [{ minX: -w / 2, maxX: w / 2 + (lv >= 3 ? 0.35 : 0), minZ: -d / 2, maxZ: d / 2 }] };
      }
      if (idOrTool === 'primary_compost') {
        return { label: 'Composteira', allowInsidePenFloor: false, rects: [{ minX: -0.78, maxX: 0.78, minZ: -0.62, maxZ: 0.62 }] };
      }
      if (idOrTool === 'primary_pump') {
        return { label: 'Bomba d\'Água', allowInsidePenFloor: false, rects: [{ minX: -0.58, maxX: 0.58, minZ: -0.58, maxZ: 0.58 }] };
      }
      if (idOrTool.startsWith('fence_') || idOrTool === 'draw_fence' || idOrTool === 'draw_gate') {
        return { label: 'Cerca / Porteira', allowInsidePenFloor: true, isWallTile: true, rects: [{ minX: -0.66, maxX: 0.66, minZ: -0.66, maxZ: 0.66 }] };
      }
      if (idOrTool.startsWith('house_')) {
        return { label: 'Bloco da Casa', allowInsidePenFloor: false, isHouseTile: true, rects: [{ minX: -0.68, maxX: 0.68, minZ: -0.68, maxZ: 0.68 }] };
      }
      return { label: 'Peça', allowInsidePenFloor: false, rects: [{ minX: -0.68, maxX: 0.68, minZ: -0.68, maxZ: 0.68 }] };
    };

    const getFootprintTiles = (spec: FootprintSpec, cx: number, cz: number, rot: number) => {
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
      for (const r of spec.rects) {
        const corners: Array<[number, number]> = [[r.minX, r.minZ], [r.maxX, r.minZ], [r.minX, r.maxZ], [r.maxX, r.maxZ]];
        for (const [lx, lz] of corners) {
          const wx = cx + lx * cosR + lz * sinR;
          const wz = cz - lx * sinR + lz * cosR;
          if (wx < wMinX) wMinX = wx;
          if (wx > wMaxX) wMaxX = wx;
          if (wz < wMinZ) wMinZ = wz;
          if (wz > wMaxZ) wMaxZ = wz;
        }
      }
      const gx0 = Math.floor((wMinX - RANCH_GRID_SIZE * 0.5) / RANCH_GRID_SIZE);
      const gx1 = Math.ceil((wMaxX + RANCH_GRID_SIZE * 0.5) / RANCH_GRID_SIZE);
      const gz0 = Math.floor((wMinZ - RANCH_GRID_SIZE * 0.5) / RANCH_GRID_SIZE);
      const gz1 = Math.ceil((wMaxZ + RANCH_GRID_SIZE * 0.5) / RANCH_GRID_SIZE);
      const tileHalf = RANCH_GRID_SIZE * 0.22;
      const out: Array<{ gx: number; gz: number; wx: number; wz: number }> = [];
      const seen = new Set<string>();
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const wx = gx * RANCH_GRID_SIZE;
          const wz = gz * RANCH_GRID_SIZE;
          const dx = wx - cx;
          const dz = wz - cz;
          const lx = dx * cosR - dz * sinR;
          const lz = dx * sinR + dz * cosR;
          const hits = spec.rects.some(r =>
            lx >= r.minX - tileHalf && lx <= r.maxX + tileHalf &&
            lz >= r.minZ - tileHalf && lz <= r.maxZ + tileHalf
          );
          if (hits) {
            const k = `${gx},${gz}`;
            if (!seen.has(k)) {
              seen.add(k);
              out.push({ gx, gz, wx, wz });
            }
          }
        }
      }
      if (out.length === 0) {
        const c = worldToGrid(cx, cz, curGridRadius);
        const cw = gridToWorld(c.gx, c.gz);
        out.push({ gx: c.gx, gz: c.gz, wx: cw.x, wz: cw.z });
      }
      return out;
    };

    const evaluatePlacement = (targetIdOrTool: string, cx: number, cz: number, rot: number): {
      valid: boolean;
      reason: string | null;
      tiles: Array<{ gx: number; gz: number; wx: number; wz: number; free: boolean }>;
      maxZLocal: number;
    } => {
      const spec = getObjectFootprintSpec(targetIdOrTool);
      const rawTiles = getFootprintTiles(spec, cx, cz, rot);
      const maxZLocal = Math.max(...spec.rects.map(r => r.maxZ), 0.7);
      const treeCoords: Array<[number, number]> = [[-14.5, -9], [10.5, -9.2], [11.5, 6.5], [-14.2, 8.5], [4.5, 11.2]];
      const houseTileSet = new Set((layoutDocRef.current?.houseTiles || []).map(h => h.key));
      const cropExtras = (layoutDocRef.current?.structures || []).filter(s => s.kind === 'horta_tile' && typeof s.slotIndex === 'number');
      const existingSelf = selectableStructGroups.find(s => s.id === targetIdOrTool);
      const rotDiffSelf = existingSelf ? Math.abs((((rot - (existingSelf.group.rotation.y || 0) + Math.PI * 3) % (Math.PI * 2)) - Math.PI)) : 99;
      const isKeepingSameSpot = Boolean(
        existingSelf &&
        Math.hypot(cx - existingSelf.group.position.x, cz - existingSelf.group.position.z) < 0.85 &&
        rotDiffSelf < 0.05
      );
      const penGateClearanceRects: FootprintRect[] = [{ minX: -half - 0.35, maxX: -half + 0.52, minZ: -0.9, maxZ: 0.9 }];

      const getObb = (ocx: number, ocz: number, orot: number, r: FootprintRect) => {
        const cosR = Math.cos(orot);
        const sinR = Math.sin(orot);
        const lcx = (r.minX + r.maxX) * 0.5;
        const lcz = (r.minZ + r.maxZ) * 0.5;
        return {
          cx: ocx + lcx * cosR + lcz * sinR,
          cz: ocz - lcx * sinR + lcz * cosR,
          uxX: cosR,
          uxZ: -sinR,
          uzX: sinR,
          uzZ: cosR,
          hx: Math.max(0.01, (r.maxX - r.minX) * 0.5),
          hz: Math.max(0.01, (r.maxZ - r.minZ) * 0.5),
        };
      };

      const obbsOverlap = (a: ReturnType<typeof getObb>, b: ReturnType<typeof getObb>, pad = 0): boolean => {
        const dx = b.cx - a.cx;
        const dz = b.cz - a.cz;
        const axes: Array<[number, number]> = [
          [a.uxX, a.uxZ],
          [a.uzX, a.uzZ],
          [b.uxX, b.uxZ],
          [b.uzX, b.uzZ],
        ];
        for (const [ax, az] of axes) {
          const dist = Math.abs(dx * ax + dz * az);
          const ra = a.hx * Math.abs(a.uxX * ax + a.uxZ * az) + a.hz * Math.abs(a.uzX * ax + a.uzZ * az);
          const rb = b.hx * Math.abs(b.uxX * ax + b.uxZ * az) + b.hz * Math.abs(b.uzX * ax + b.uzZ * az);
          if (dist >= ra + rb + pad) return false;
        }
        return true;
      };

      const myObbs = spec.rects.map(r => getObb(cx, cz, rot, r));
      const padHalf = RANCH_GRID_SIZE * 0.49;

      type BlockerEntry = { obb: ReturnType<typeof getObb>; reason: string; pad?: number; skipFenceKey?: string };
      const blockers: BlockerEntry[] = [];

      if (!isKeepingSameSpot) {
        for (const other of selectableStructGroups) {
          if (other.id === targetIdOrTool) continue;
          const oSpec = getObjectFootprintSpec(other.id);
          const ox = other.group.position.x;
          const oz = other.group.position.z;
          const orot = other.group.rotation.y || 0;
          const skipFKey = (spec.isWallTile && other.id.startsWith('fence_')) ? other.id.slice('fence_'.length) : undefined;
          for (const orRect of oSpec.rects) {
            blockers.push({ obb: getObb(ox, oz, orot, orRect), reason: `🚫 Não é possível cruzar com "${other.label}"!`, pad: 0.01, skipFenceKey: skipFKey });
          }
          if (other.id === 'primary_pen' && targetIdOrTool !== 'primary_pen') {
            blockers.push({ obb: getObb(ox, oz, orot, penGateClearanceRects[0]), reason: '🚪 Espaço reservado para abertura da porteira!', pad: 0.01 });
          }
        }
        if (!spec.isHouseTile && houseTileSet.size > 0) {
          for (const hk of houseTileSet) {
            const [hgx, hgz] = hk.split(',').map(Number);
            const hw = gridToWorld(hgx, hgz);
            blockers.push({ obb: getObb(hw.x, hw.z, 0, { minX: -0.74, maxX: 0.74, minZ: -0.74, maxZ: 0.74 }), reason: '🚫 Há uma construção modular ocupando esta célula!' });
          }
        }
        for (const cr of cropExtras) {
          if (cr.id === targetIdOrTool) continue;
          blockers.push({ obb: getObb(cr.x, cr.z, 0, { minX: -0.74, maxX: 0.74, minZ: -0.74, maxZ: 0.74 }), reason: '🌱 Há um canteiro de plantio ocupando este espaço!' });
        }
        for (const [tx, tz] of treeCoords) {
          blockers.push({ obb: getObb(tx, tz, 0, { minX: -0.92, maxX: 0.92, minZ: -0.92, maxZ: 0.92 }), reason: '🌳 Há uma árvore ocupando este local!' });
        }
        if ((stagingItemsRef.current || []).length > 0) {
          const padLen = Math.max(2.6, Math.min(9.5, (stagingItemsRef.current || []).length * 0.95 + 0.8));
          const padCx = borderBasePos.x + Math.min(4.2, (stagingItemsRef.current || []).length * 0.42);
          blockers.push({ obb: getObb(padCx, borderBasePos.z, 0, { minX: -padLen / 2, maxX: padLen / 2, minZ: -0.68, maxZ: 0.68 }), reason: '📦 A borda de entregas está ocupada aqui!' });
        }
        if (hasPen && !spec.allowInsidePenFloor && targetIdOrTool !== 'primary_pen') {
          blockers.push({ obb: getObb(penOv.x, penOv.z, penRot, { minX: -half + 0.08, maxX: half - 0.08, minZ: -half + 0.08, maxZ: half - 0.08 }), reason: '🐾 Esta estrutura não pode ficar dentro do cercado dos animais!' });
        }
        for (const pg of petGroups) {
          if (pg.dead) continue;
          blockers.push({ obb: getObb(pg.g.position.x, pg.g.position.z, 0, { minX: -0.45, maxX: 0.45, minZ: -0.45, maxZ: 0.45 }), reason: `🐾 "${pg.name}" está ocupando esta posição! Clique em "Afastar Bichos" antes.` });
        }
        if (farmerActor && farmerActor.houseState === 'outside') {
          blockers.push({ obb: getObb(farmerActor.g.position.x, farmerActor.g.position.z, 0, { minX: -0.45, maxX: 0.45, minZ: -0.45, maxZ: 0.45 }), reason: '🧑‍🌾 Seu avatar está parado neste espaço!' });
        }
        if (caretakerActor && caretakerActor.wasOnDuty && caretakerActor.g.visible) {
          blockers.push({ obb: getObb(caretakerActor.g.position.x, caretakerActor.g.position.z, 0, { minX: -0.45, maxX: 0.45, minZ: -0.45, maxZ: 0.45 }), reason: '👷 O(a) cuidador(a) está ocupando este espaço!' });
        }
      }

      // Verifica exatamente via SAT se o retângulo completo do objeto colide com algum bloqueador (zero ponto cego!)
      let globalReason: string | null = null;
      const activeColliders: BlockerEntry[] = [];
      if (!isKeepingSameSpot) {
        const landObb = getObb(0, 0, 0, { minX: -ownedHalfMeters, maxX: ownedHalfMeters, minZ: -ownedHalfMeters, maxZ: ownedHalfMeters });
        void landObb;
        for (const mo of myObbs) {
          const extentX = mo.hx * Math.abs(mo.uxX) + mo.hz * Math.abs(mo.uzX);
          const extentZ = mo.hx * Math.abs(mo.uxZ) + mo.hz * Math.abs(mo.uzZ);
          if (Math.abs(mo.cx) + extentX > ownedHalfMeters - 0.02 || Math.abs(mo.cz) + extentZ > ownedHalfMeters - 0.02) {
            if (!globalReason) globalReason = '📏 Fora dos limites do seu terreno!';
          }
          for (const bl of blockers) {
            if (obbsOverlap(mo, bl.obb, bl.pad || 0)) {
              activeColliders.push(bl);
              if (!globalReason) globalReason = bl.reason;
            }
          }
        }
      }

      let firstReason: string | null = globalReason;
      const evaluated = rawTiles.map(tile => {
        if (isKeepingSameSpot) return { ...tile, free: true };
        let free = true;
        if (Math.abs(tile.gx) > curGridRadius || Math.abs(tile.gz) > curGridRadius) {
          free = false;
          if (!firstReason) firstReason = '📏 Fora dos limites do seu terreno!';
        }
        if (free && activeColliders.length > 0) {
          // Recorta cada célula à parte realmente ocupada pelo objeto (sem sangrar conflito de borda para células vizinhas vazias!)
          const tileClips = myObbs
            .map(mo => {
              const ex = mo.hx * Math.abs(mo.uxX) + mo.hz * Math.abs(mo.uzX);
              const ez = mo.hx * Math.abs(mo.uxZ) + mo.hz * Math.abs(mo.uzZ);
              const ix0 = Math.max(tile.wx - padHalf, mo.cx - ex);
              const ix1 = Math.min(tile.wx + padHalf, mo.cx + ex);
              const iz0 = Math.max(tile.wz - padHalf, mo.cz - ez);
              const iz1 = Math.min(tile.wz + padHalf, mo.cz + ez);
              if (ix1 <= ix0 || iz1 <= iz0) return null;
              return getObb((ix0 + ix1) * 0.5, (iz0 + iz1) * 0.5, 0, {
                minX: -(ix1 - ix0) * 0.5,
                maxX: (ix1 - ix0) * 0.5,
                minZ: -(iz1 - iz0) * 0.5,
                maxZ: (iz1 - iz0) * 0.5,
              });
            })
            .filter((x): x is ReturnType<typeof getObb> => Boolean(x));
          const testObbs = tileClips.length > 0
            ? tileClips
            : [getObb(tile.wx, tile.wz, 0, { minX: -padHalf, maxX: padHalf, minZ: -padHalf, maxZ: padHalf })];
          for (const ac of activeColliders) {
            if (ac.skipFenceKey && ac.skipFenceKey === `${tile.gx},${tile.gz}`) continue;
            if (testObbs.some(to => obbsOverlap(to, ac.obb, 0.01))) {
              free = false;
              if (!firstReason) firstReason = ac.reason;
              break;
            }
          }
        }
        return { ...tile, free };
      });

      // Garante que, se o SAT global detectou colisão, pelo menos a célula mais próxima do conflito apareça vermelha
      if (!isKeepingSameSpot && globalReason && evaluated.every(t => t.free) && evaluated.length > 0 && activeColliders.length > 0) {
        let bestIdx = 0;
        let bestD = Infinity;
        const ac0 = activeColliders[0];
        evaluated.forEach((t, idx) => {
          const d = Math.hypot(t.wx - ac0.obb.cx, t.wz - ac0.obb.cz);
          if (d < bestD) { bestD = d; bestIdx = idx; }
        });
        evaluated[bestIdx] = { ...evaluated[bestIdx], free: false };
      }

      return {
        valid: isKeepingSameSpot || (!globalReason && evaluated.every(t => t.free)),
        reason: firstReason,
        tiles: evaluated,
        maxZLocal,
      };
    };

    const previewTilePool: THREE.Mesh[] = [];
    const ensureTileMesh = (idx: number): THREE.Mesh => {
      if (previewTilePool[idx]) return previewTilePool[idx];
      const mat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(RANCH_GRID_SIZE * 0.91, RANCH_GRID_SIZE * 0.91), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.068;
      const wire = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-RANCH_GRID_SIZE * 0.455, -RANCH_GRID_SIZE * 0.455, 0.004),
          new THREE.Vector3(RANCH_GRID_SIZE * 0.455, -RANCH_GRID_SIZE * 0.455, 0.004),
          new THREE.Vector3(RANCH_GRID_SIZE * 0.455, RANCH_GRID_SIZE * 0.455, 0.004),
          new THREE.Vector3(-RANCH_GRID_SIZE * 0.455, RANCH_GRID_SIZE * 0.455, 0.004),
        ]),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
      );
      m.add(wire);
      previewTilesGroup.add(m);
      previewTilePool[idx] = m;
      return m;
    };

    let activeGhostKey: string | null = null;
    let lastRotInitKey: string | null = null;
    let activeGhostRot = 0;
    let activeGhostMats: THREE.MeshStandardMaterial[] = [];
    let lastPreviewCursor: { x: number; z: number } | null = null;
    let lastRotatePreviewSync = rotatePreviewNonceRef.current;

    const clearGhostVisual = () => {
      while (previewGhostHolder.children.length > 0) {
        previewGhostHolder.remove(previewGhostHolder.children[0]);
      }
      activeGhostMats = [];
      activeGhostKey = null;
      previewTilesGroup.visible = false;
      previewDirArrow.visible = false;
      previewRoot.visible = false;
    };

    const makeGhostMaterial = (origMat: any, isSubtleFloor = false): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial({
        color: origMat?.color ? origMat.color.clone() : new THREE.Color(0x94a3b8),
        map: origMat?.map || null,
        transparent: true,
        opacity: isSubtleFloor ? 0.16 : 0.56,
        depthWrite: false,
        roughness: 0.75,
        emissive: new THREE.Color(0x16a34a),
        emissiveIntensity: isSubtleFloor ? 0.12 : 0.45,
      });
      activeGhostMats.push(m);
      return m;
    };

    const setupGhostForTarget = (targetKey: string | null) => {
      if (targetKey === activeGhostKey) return;
      clearGhostVisual();
      if (!targetKey) { lastRotInitKey = null; return; }
      activeGhostKey = targetKey;

      const existing = selectableStructGroups.find(s => s.id === targetKey);
      if (existing) {
        if (lastRotInitKey !== targetKey) {
          activeGhostRot = existing.group.rotation.y || 0;
          lastRotInitKey = targetKey;
        }
        const clone = existing.group.clone(true);
        clone.position.set(0, 0, 0);
        clone.rotation.set(0, 0, 0);
        clone.traverse((obj: any) => {
          if (obj.isLight || obj.isSprite) {
            obj.visible = false;
            return;
          }
          if (obj.isMesh) {
            if (obj.material && (obj.material as any).opacity === 0 && obj.userData?.ignoreStructureSelect !== true) {
              obj.visible = false;
              return;
            }
            const subtle = Boolean(obj.userData?.ignoreStructureSelect);
            if (Array.isArray(obj.material)) {
              obj.material = obj.material.map((mm: any) => makeGhostMaterial(mm, subtle));
            } else {
              obj.material = makeGhostMaterial(obj.material, subtle);
            }
            obj.castShadow = false;
            obj.receiveShadow = false;
          }
        });
        if (targetKey === 'primary_horta') {
          const cnt = Math.max(4, Math.min(12, hortaSlotsCount || 4));
          for (let i = 0; i < cnt; i++) {
            const col = i % 3;
            const row = Math.floor(i / 3);
            const plot = new THREE.Mesh(
              new THREE.BoxGeometry(1.52, 0.08, 1.52),
              makeGhostMaterial(new THREE.MeshStandardMaterial({ color: 0x6f4726 }), false)
            );
            plot.position.set(-1.9 + col * 1.9, 0.04, -2.0 + row * 2.05);
            clone.add(plot);
          }
        }
        previewGhostHolder.add(clone);
      } else {
        if (lastRotInitKey !== targetKey) {
          activeGhostRot = 0;
          lastRotInitKey = targetKey;
        }
        let toolGrp: THREE.Group | null = null;
        if (targetKey === 'place_food_trough') {
          toolGrp = buildFoodTroughMesh(structureLevels?.food || 1, { woodTex, hayTex, stoneTex }).group;
        } else if (targetKey === 'place_water_trough') {
          toolGrp = buildWaterTroughMesh(structureLevels?.water || 1, waterLevelRef.current, { stoneTex, woodTex }).group;
        } else if (targetKey === 'place_bath_station') {
          toolGrp = buildBathStationMesh(structureLevels?.bath || 1, { stoneTex, woodTex });
        } else if (targetKey === 'place_breeding_nest') {
          toolGrp = buildBreedingNestMesh(structureLevels?.breeding || 1, { hayTex, woodTex });
        } else if (targetKey === 'place_hay') {
          toolGrp = new THREE.Group();
          const hm = new THREE.MeshStandardMaterial({ map: hayTex, color: 0xf0cc4b });
          const bed = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, 0.1, 12), hm);
          bed.position.y = 0.05;
          toolGrp.add(bed);
        } else if (targetKey === 'draw_fence' || targetKey === 'draw_gate') {
          toolGrp = new THREE.Group();
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.24), new THREE.MeshStandardMaterial({ color: targetKey === 'draw_gate' ? 0xd97706 : 0x8b5a2b }));
          post.position.y = 0.55;
          const rail = new THREE.Mesh(new THREE.BoxGeometry(RANCH_GRID_SIZE * 0.94, 0.12, 0.12), new THREE.MeshStandardMaterial({ color: 0xa06b38 }));
          rail.position.y = 0.72;
          toolGrp.add(post, rail);
        } else if (targetKey === 'draw_crop_tile') {
          toolGrp = new THREE.Group();
          const soil = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 1.48), new THREE.MeshStandardMaterial({ color: 0x6f4726 }));
          soil.position.y = 0.05;
          toolGrp.add(soil);
        } else if (targetKey.startsWith('house_')) {
          toolGrp = new THREE.Group();
          const h = targetKey.includes('wall') || targetKey.includes('door') ? 1.3 : 0.22;
          const box = new THREE.Mesh(new THREE.BoxGeometry(1.45, h, 1.45), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
          box.position.y = h / 2;
          toolGrp.add(box);
        }
        if (toolGrp) {
          toolGrp.traverse((obj: any) => {
            if (obj.isMesh) {
              obj.material = makeGhostMaterial(obj.material, false);
              obj.castShadow = false;
              obj.receiveShadow = false;
            }
          });
          previewGhostHolder.add(toolGrp);
        }
      }
      previewRoot.visible = true;
      previewTilesGroup.visible = true;
      previewDirArrow.visible = true;
    };

    const renderGhostAt = (targetKey: string, wx: number, wz: number, rot: number) => {
      setupGhostForTarget(targetKey);
      lastPreviewCursor = { x: wx, z: wz };
      const res = evaluatePlacement(targetKey, wx, wz, rot);
      previewRoot.visible = true;
      previewTilesGroup.visible = true;
      previewGhostHolder.position.set(wx, 0, wz);
      previewGhostHolder.rotation.y = rot;

      res.tiles.forEach((tile, idx) => {
        const tm = ensureTileMesh(idx);
        tm.position.set(tile.wx, 0.068, tile.wz);
        const mat = tm.material as THREE.MeshBasicMaterial;
        mat.color.setHex(tile.free ? 0x22c55e : 0xef4444);
        mat.opacity = tile.free ? 0.56 : 0.72;
        tm.visible = true;
      });
      for (let i = res.tiles.length; i < previewTilePool.length; i++) {
        previewTilePool[i].visible = false;
      }

      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const arrDist = res.maxZLocal + 0.52;
      previewDirArrow.position.set(wx + arrDist * sinR, 0.1, wz + arrDist * cosR);
      previewDirArrow.rotation.set(Math.PI / 2, rot, 0);
      (previewDirArrow.material as THREE.MeshBasicMaterial).color.setHex(res.valid ? 0x4ade80 : 0xf87171);
      previewDirArrow.visible = true;

      for (const gm of activeGhostMats) {
        if (res.valid) {
          gm.emissive.setHex(0x16a34a);
          gm.emissiveIntensity = 0.42;
        } else {
          gm.emissive.setHex(0xef4444);
          gm.emissiveIntensity = 0.68;
        }
      }
      buildCursor.visible = false;
      return res;
    };

    // Marcador visual 3D (contorno + anel pulsante + realce de cor) quando uma estrutura está selecionada ou sob o cursor no Modo Construção
    const selectOutlineRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.15, 28),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
    );
    selectOutlineRing.rotation.x = -Math.PI / 2;
    selectOutlineRing.position.y = 0.09;
    selectOutlineRing.visible = false;
    scene.add(selectOutlineRing);

    let activeBoxHelper: THREE.BoxHelper | null = null;
    let highlightedStructId: string | null = null;
    const savedStructEmissives: Array<{ mat: THREE.MeshStandardMaterial; color: number; intensity: number }> = [];
    const clearStructVisualHighlight = () => {
      for (const entry of savedStructEmissives) {
        try {
          entry.mat.emissive?.setHex(entry.color);
          entry.mat.emissiveIntensity = entry.intensity;
        } catch { /* noop */ }
      }
      savedStructEmissives.length = 0;
      if (activeBoxHelper) {
        scene.remove(activeBoxHelper);
        try { activeBoxHelper.geometry.dispose(); } catch {}
        activeBoxHelper = null;
      }
      selectOutlineRing.visible = false;
      highlightedStructId = null;
    };
    const applyStructVisualHighlight = (structId: string | null) => {
      if (structId === highlightedStructId) return;
      clearStructVisualHighlight();
      if (!structId) return;
      const found = selectableStructGroups.find(s => s.id === structId);
      if (!found) return;
      highlightedStructId = structId;
      activeBoxHelper = new THREE.BoxHelper(found.group, 0x38bdf8);
      scene.add(activeBoxHelper);
      const box = new THREE.Box3().setFromObject(found.group);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const rScale = Math.max(1.0, Math.max(size.x, size.z) * 0.62);
      selectOutlineRing.scale.set(rScale, rScale, 1);
      selectOutlineRing.position.set(center.x, 0.09, center.z);
      selectOutlineRing.visible = true;
      found.group.traverse((obj: any) => {
        if (obj.userData?.ignoreStructureSelect) return;
        const m = obj.material;
        if (m && m.emissive && typeof m.emissive.getHex === 'function') {
          if (!savedStructEmissives.some(e => e.mat === m)) {
            savedStructEmissives.push({ mat: m, color: m.emissive.getHex(), intensity: m.emissiveIntensity ?? 0 });
            m.emissive.setHex(0x0ea5e9);
            m.emissiveIntensity = 0.55;
          }
        }
      });
    };

    // Controles de Teclado (WASD / Setas) para percorrer 100% do terreno em hectares
    const pressedKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        pressedKeys.add(k);
        if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeys.delete(e.key.toLowerCase());
    };
    const onBlurKeys = () => { pressedKeys.clear(); dragging = false; paintingGrid = false; };
    const onContextMenu = (e: MouseEvent) => { e.preventDefault(); };

    const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let downAt = 0;
    const isDraggableBuildTool = (tl: BuildToolKind) =>
      tl !== 'select_move' && !tl.startsWith('place_');

    const usesSubGrid = (idOrTool: string) =>
      !idOrTool.startsWith('fence_') &&
      idOrTool !== 'draw_fence' &&
      idOrTool !== 'draw_gate' &&
      idOrTool !== 'draw_crop_tile' &&
      !idOrTool.startsWith('house_') &&
      idOrTool !== 'erase_tile' &&
      idOrTool !== 'select_move';

    const snapTargetCell = (wx: number, wz: number, idOrTool: string) => {
      if (!usesSubGrid(idOrTool)) {
        const cell = worldToGrid(wx, wz, curGridRadius);
        const cw = gridToWorld(cell.gx, cell.gz);
        return { gx: cell.gx, gz: cell.gz, key: cell.key, worldX: cw.x, worldZ: cw.z };
      }
      const step = RANCH_GRID_SIZE * 0.5;
      const maxW = curGridRadius * RANCH_GRID_SIZE;
      const sx = Number(Math.max(-maxW, Math.min(maxW, Math.round(wx / step) * step)).toFixed(2));
      const sz = Number(Math.max(-maxW, Math.min(maxW, Math.round(wz / step) * step)).toFixed(2));
      const c = worldToGrid(sx, sz, curGridRadius);
      return { gx: c.gx, gz: c.gz, key: c.key, worldX: sx, worldZ: sz };
    };

    const pickSelectableStructure = (): { id: string; label: string; group: THREE.Object3D } | null => {
      // Prioriza construções internas / específicas antes do cercado principal para evitar que o chão do cercado capture o clique
      const ordered = [
        ...selectableStructGroups.filter(s => s.id !== 'primary_pen'),
        ...selectableStructGroups.filter(s => s.id === 'primary_pen'),
      ];
      for (const entry of ordered) {
        const hits = raycaster.intersectObject(entry.group, true);
        const validHit = hits.find((h: THREE.Intersection) => !h.object?.userData?.ignoreStructureSelect);
        if (validHit) {
          return entry;
        }
      }
      return null;
    };

    const getStructureBlockReason = (structId: string): string | null => {
      if (structId === 'primary_horta') {
        const activeCrop = (cropSlotsRef.current || []).slice(0, activeHortaCount).some(s => s.state === 'planted');
        if (activeCrop) return '🌱 Não é possível mover o campo enquanto houver plantações em andamento!';
      }
      if (structId.startsWith('extra_crop_')) {
        const ex = (layoutDocRef.current?.structures || []).find(s => s.id === structId);
        if (ex && typeof ex.slotIndex === 'number') {
          const sl = (cropSlotsRef.current || [])[ex.slotIndex];
          if (sl?.state === 'planted') return '🌱 Este canteiro possui uma plantação ativa!';
        }
      }
      if (structId === 'primary_house' && farmerActor && farmerActor.houseState !== 'outside') {
        return '🏠 O fazendeiro está dentro de casa! Saia do modo construção e bata na porta para chamá-lo antes de mover a casa.';
      }
      const structEntry = selectableStructGroups.find(s => s.id === structId);
      if (structEntry && (structId.includes('hay') || structId.includes('bath') || structId.includes('food') || structId.includes('water') || structId.includes('breed'))) {
        const sx = structEntry.group.position.x;
        const sz = structEntry.group.position.z;
        for (const pg of petGroups) {
          if (pg.dead) continue;
          const d = Math.hypot(pg.g.position.x - sx, pg.g.position.z - sz);
          const busyMode = pg.mode === 'sleep' || pg.mode === 'eat' || pg.mode === 'drink' || pg.mode === 'care_hold';
          if (d < 1.85 && busyMode) {
            return `🐾 ${pg.name} está usando "${structEntry.label}" agora! Saia do modo construção e clique em "Afastar Bichos".`;
          }
        }
        if (activeCare) {
          return `🧑‍🌾 Há uma interação em andamento em "${structEntry.label}"!`;
        }
      }
      return null;
    };

    let hoveredStructId: string | null = null;
    let normalHoverStructId: string | null = null;
    let commitLockUntilMs = 0;
    let draggingMoveStruct: { id: string; label: string; group: THREE.Object3D; origX: number; origZ: number; wasAlreadySelected?: boolean; lastCell: { gx: number; gz: number; key: string; worldX: number; worldZ: number } | null } | null = null;

    const onDown = (e: MouseEvent) => {
      downAt = Date.now();
      dragMoved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      // No Modo Construtor: botão esquerdo (0) NUNCA gira câmera — é reservado para selecionar/arrastar/desenhar no grid!
      // Botão direito (2) ou botão do meio (1) controlam a câmera (clique rápido direito cancela movimento ativo).
      if (buildModeRef.current && !visitorModeRef.current) {
        if (e.button === 0) {
          dragging = false;
          dragMode = 'none';
          if (Date.now() < commitLockUntilMs) return;
          const tl = buildToolRef.current;
          const rect = renderer.domElement.getBoundingClientRect();
          ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);

          if (movingStructRef.current) {
            const activeId = movingStructRef.current;
            const picked = pickSelectableStructure();
            if (picked && picked.id === activeId) {
              draggingMoveStruct = {
                id: picked.id,
                label: picked.label,
                group: picked.group,
                origX: picked.group.position.x,
                origZ: picked.group.position.z,
                wasAlreadySelected: true,
                lastCell: null,
              };
              setupGhostForTarget(picked.id);
              renderer.domElement.style.cursor = 'grabbing';
              return;
            }
            // Se já há uma peça selecionada e o usuário clicou no destino, aguarda o onUp (evitando disparo duplo onDown+onUp!)
            return;
          }

          if (tl === 'select_move') {
            const picked = pickSelectableStructure();
            if (picked) {
              const blockReason = getStructureBlockReason(picked.id);
              if (blockReason) {
                onBlockedEditRef.current?.(blockReason);
                return;
              }
              draggingMoveStruct = {
                id: picked.id,
                label: picked.label,
                group: picked.group,
                origX: picked.group.position.x,
                origZ: picked.group.position.z,
                lastCell: null,
              };
              hoveredStructId = picked.id;
              renderer.domElement.style.cursor = 'grabbing';
              setupGhostForTarget(picked.id);
              renderGhostAt(picked.id, picked.group.position.x, picked.group.position.z, picked.group.rotation.y || 0);
              onSelectStructureMoveRef.current?.(picked.id, picked.label);
              return;
            }
          }
          if (!movingStructRef.current && isDraggableBuildTool(tl) && onGridCellClickRef.current) {
            paintingGrid = true;
            lastPaintedKey = '';
            const gHits = raycaster.intersectObject(gridPlaneHit, false);
            if (gHits.length > 0) {
              const cell = worldToGrid(gHits[0].point.x, gHits[0].point.z, curGridRadius);
              const cw = gridToWorld(cell.gx, cell.gz);
              if (tl !== 'erase_tile') {
                const res = renderGhostAt(tl, cw.x, cw.z, 0);
                if (!res.valid) {
                  paintingGrid = false;
                  onBlockedEditRef.current?.(res.reason || '🚫 Não é possível construir aqui!');
                  return;
                }
              }
              lastPaintedKey = cell.key;
              onGridCellClickRef.current({ gx: cell.gx, gz: cell.gz, key: cell.key, worldX: cw.x, worldZ: cw.z });
            }
          }
          return;
        }
        dragging = true;
        dragMode = (e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
        return;
      }
      // Fora do Modo Construtor: esquerdo ou direito giram câmera; botão do meio ou Shift+dir movem o alvo
      dragging = true;
      dragMode = (e.button === 1 || (e.button === 2 && e.shiftKey)) ? 'pan' : 'orbit';
    };

    const onMove = (e: MouseEvent) => {
      if (buildModeRef.current && !visitorModeRef.current) {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const gHit = raycaster.intersectObject(gridPlaneHit, false);

        const activeMoveId = draggingMoveStruct?.id || movingStructRef.current;
        if (activeMoveId && gHit.length > 0) {
          const snapped = snapTargetCell(gHit[0].point.x, gHit[0].point.z, activeMoveId);
          if (draggingMoveStruct) {
            if (Math.abs(snapped.worldX - draggingMoveStruct.origX) > 0.25 || Math.abs(snapped.worldZ - draggingMoveStruct.origZ) > 0.25) {
              dragMoved = true;
            }
            draggingMoveStruct.lastCell = snapped;
          }
          const res = renderGhostAt(activeMoveId, snapped.worldX, snapped.worldZ, activeGhostRot);
          renderer.domElement.style.cursor = res.valid ? 'grabbing' : 'not-allowed';
        } else {
          const tl = buildToolRef.current;
          const hoverPicked = (!movingStructRef.current && (tl === 'select_move' || tl === 'erase_tile'))
            ? pickSelectableStructure()
            : null;
          if (hoverPicked) {
            hoveredStructId = hoverPicked.id;
            clearGhostVisual();
            buildCursor.visible = false;
            renderer.domElement.style.cursor = tl === 'select_move' ? 'grab' : 'pointer';
          } else {
            hoveredStructId = null;
            renderer.domElement.style.cursor = 'default';
            if (gHit.length > 0) {
              const snapped = snapTargetCell(gHit[0].point.x, gHit[0].point.z, tl);
              if (tl !== 'select_move' && tl !== 'erase_tile') {
                const res = renderGhostAt(tl, snapped.worldX, snapped.worldZ, activeGhostRot);
                renderer.domElement.style.cursor = res.valid ? 'crosshair' : 'not-allowed';
                if (paintingGrid && res.valid && snapped.key !== lastPaintedKey && onGridCellClickRef.current) {
                  lastPaintedKey = snapped.key;
                  onGridCellClickRef.current({ ...snapped, rotation: activeGhostRot });
                }
              } else {
                clearGhostVisual();
                buildCursor.position.set(snapped.worldX, 0.05, snapped.worldZ);
                buildCursor.visible = true;
                (buildCursor.material as THREE.MeshBasicMaterial).color.setHex(0x38bdf8);
                if (paintingGrid && snapped.key !== lastPaintedKey && onGridCellClickRef.current) {
                  lastPaintedKey = snapped.key;
                  onGridCellClickRef.current(snapped);
                }
              }
            }
          }
        }
      } else {
        hoveredStructId = null;
        clearGhostVisual();
        if (!visitorModeRef.current && !dragging) {
          const rect = renderer.domElement.getBoundingClientRect();
          ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          const hp = pickSelectableStructure();
          normalHoverStructId = hp ? hp.id : null;
          const hoverHumanOrPet =
            (farmerActor && farmerActor.houseState === 'outside' && raycaster.intersectObject(farmerActor.g, true).length > 0) ||
            (caretakerActor && caretakerActor.wasOnDuty && caretakerActor.g.visible && raycaster.intersectObject(caretakerActor.g, true).length > 0) ||
            raycaster.intersectObjects(petGroups.map(pg => pg.g), true).length > 0;
          renderer.domElement.style.cursor = (hp || hoverHumanOrPet) ? 'pointer' : 'default';
        }
      }
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) { dragMoved = true; userMovedCamera = true; }
      lastX = e.clientX;
      lastY = e.clientY;
      if (dragMode === 'pan') {
        const panScale = Math.max(0.015, camDist * 0.0018);
        const fwdX = -Math.sin(camYaw);
        const fwdZ = -Math.cos(camYaw);
        const rgtX = Math.cos(camYaw);
        const rgtZ = -Math.sin(camYaw);
        const panBound = ownedHalfMeters + 10;
        camTarget.x = Math.max(-panBound, Math.min(panBound, camTarget.x - rgtX * dx * panScale + fwdX * dy * panScale));
        camTarget.z = Math.max(-panBound, Math.min(panBound, camTarget.z - rgtZ * dx * panScale + fwdZ * dy * panScale));
      } else {
        camYaw -= dx * 0.007;
        camPitch = Math.max(0.22, Math.min(1.22, camPitch + dy * 0.006));
      }
      cameraViewRef.current = { yaw: camYaw, pitch: camPitch, dist: camDist, tx: camTarget.x, tz: camTarget.z, initialized: true };
    };
    const onUp = (e: MouseEvent) => {
      const wasPainting = paintingGrid;
      paintingGrid = false;
      dragging = false;
      dragMode = 'none';
      renderer.domElement.style.cursor = hoveredStructId ? 'grab' : 'default';

      if (e.button === 2 && !dragMoved && buildModeRef.current && movingStructRef.current) {
        draggingMoveStruct = null;
        lastRotInitKey = null;
        clearGhostVisual();
        onCancelMoveRef.current?.();
        return;
      }

      if (Date.now() < commitLockUntilMs) return;

      if (draggingMoveStruct && e.button === 0) {
        const dm = draggingMoveStruct;
        draggingMoveStruct = null;
        if (dragMoved && dm.lastCell && onGridCellClickRef.current) {
          const rotToCommit = activeGhostRot;
          const res = renderGhostAt(dm.id, dm.lastCell.worldX, dm.lastCell.worldZ, rotToCommit);
          if (!res.valid) {
            onBlockedEditRef.current?.(res.reason || '🚫 Não é possível sobrepor outro objeto, animal ou avatar!');
            return;
          }
          commitLockUntilMs = Date.now() + 300;
          lastRotInitKey = null;
          onGridCellClickRef.current({ ...dm.lastCell, rotation: rotToCommit });
          clearGhostVisual();
          return;
        }
        // Se clicou novamente sobre a própria peça já selecionada (sem arrastar): mantém no mesmo lugar (ou confirma nova rotação no lugar)!
        if (dm.wasAlreadySelected) {
          const rotChanged = Math.abs((((activeGhostRot - (dm.group.rotation.y || 0) + Math.PI * 3) % (Math.PI * 2)) - Math.PI)) >= 0.05;
          if (!rotChanged) {
            commitLockUntilMs = Date.now() + 250;
            lastRotInitKey = null;
            clearGhostVisual();
            onCancelMoveRef.current?.();
            return;
          }
          if (onGridCellClickRef.current) {
            const origCell = worldToGrid(dm.origX, dm.origZ, curGridRadius);
            const rotToCommit = activeGhostRot;
            const res = renderGhostAt(dm.id, dm.origX, dm.origZ, rotToCommit);
            if (!res.valid) {
              onBlockedEditRef.current?.(res.reason || '🚫 Não é possível girar neste local!');
              return;
            }
            commitLockUntilMs = Date.now() + 300;
            lastRotInitKey = null;
            onGridCellClickRef.current({ gx: origCell.gx, gz: origCell.gz, key: origCell.key, worldX: dm.origX, worldZ: dm.origZ, rotation: rotToCommit });
            clearGhostVisual();
            return;
          }
        }
        // Primeiro clique simples (sem arrasto): mantém selecionado com a sombra acompanhando o mouse!
        return;
      }

      if (wasPainting && e.button === 0) return;
      if (e.button !== 0 && buildModeRef.current) return;
      if (dragMoved || Date.now() - downAt > 350) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);

      // Modo Construção / Edição:
      if (buildModeRef.current && !visitorModeRef.current) {
        if (movingStructRef.current) {
          const activeId = movingStructRef.current;
          const existingSelf = selectableStructGroups.find(s => s.id === activeId);
          const gHits = raycaster.intersectObject(gridPlaneHit, false);
          if (gHits.length > 0 && onGridCellClickRef.current) {
            const snapped = snapTargetCell(gHits[0].point.x, gHits[0].point.z, activeId);
            const rotToCommit = activeGhostRot;
            if (existingSelf && Math.hypot(snapped.worldX - existingSelf.group.position.x, snapped.worldZ - existingSelf.group.position.z) < 0.85) {
              const rotChanged = Math.abs((((rotToCommit - (existingSelf.group.rotation.y || 0) + Math.PI * 3) % (Math.PI * 2)) - Math.PI)) >= 0.05;
              if (!rotChanged) {
                commitLockUntilMs = Date.now() + 250;
                lastRotInitKey = null;
                clearGhostVisual();
                onCancelMoveRef.current?.();
                return;
              }
            }
            const res = renderGhostAt(activeId, snapped.worldX, snapped.worldZ, rotToCommit);
            if (!res.valid) {
              onBlockedEditRef.current?.(res.reason || '🚫 Não é possível sobrepor outro objeto, animal ou avatar!');
              return;
            }
            commitLockUntilMs = Date.now() + 300;
            lastRotInitKey = null;
            onGridCellClickRef.current({ ...snapped, rotation: rotToCommit });
            clearGhostVisual();
            return;
          }
        }
        if (buildToolRef.current === 'erase_tile') {
          const picked = pickSelectableStructure();
          if (picked) {
            const blockReason = getStructureBlockReason(picked.id);
            if (blockReason) {
              onBlockedEditRef.current?.(blockReason);
              return;
            }
          }
        }
        const gHits = raycaster.intersectObject(gridPlaneHit, false);
        if (gHits.length > 0 && onGridCellClickRef.current) {
          const tl = buildToolRef.current;
          const snapped = snapTargetCell(gHits[0].point.x, gHits[0].point.z, tl);
          if (tl !== 'select_move' && tl !== 'erase_tile') {
            const res = renderGhostAt(tl, snapped.worldX, snapped.worldZ, activeGhostRot);
            if (!res.valid) {
              onBlockedEditRef.current?.(res.reason || '🚫 Não é possível construir sobre outro objeto, animal ou avatar!');
              return;
            }
          }
          onGridCellClickRef.current({ ...snapped, rotation: activeGhostRot });
          return;
        }
      }

      // Clicou numa porteira customizada desenhada no grid?
      if (!visitorModeRef.current && customGateClickables.length > 0) {
        const cgHits = raycaster.intersectObjects(customGateClickables.map(c => c.mesh), true);
        if (cgHits.length > 0) {
          let o: any = cgHits[0].object;
          while (o && !o.userData?.customGateKey && o.parent) o = o.parent;
          if (o?.userData?.customGateKey) {
            onToggleCustomGateRef.current?.(o.userData.customGateKey);
            return;
          }
        }
      }

      // 0) Clicou em um item na borda do rancho ou material solto no chão?
      if (!visitorModeRef.current && scatteredMeshes.length > 0) {
        const scHits = raycaster.intersectObjects(scatteredMeshes.map(s => s.group), true);
        if (scHits.length > 0) {
          let o: any = scHits[0].object;
          while (o && !o.userData?.scatteredId && o.parent) o = o.parent;
          const entry = scatteredMeshes.find(s => s.group === o);
          if (entry && onClickScatteredMaterialRef.current) {
            onClickScatteredMaterialRef.current(entry.node);
            return;
          }
        }
      }
      if (!visitorModeRef.current && stagingMeshes.length > 0) {
        const stHits = raycaster.intersectObjects(stagingMeshes.map(s => s.group), true);
        if (stHits.length > 0) {
          let o: any = stHits[0].object;
          while (o && !o.userData?.stagingId && o.parent) o = o.parent;
          const entry = stagingMeshes.find(s => s.group === o);
          if (entry && onClickStagingItemRef.current) {
            onClickStagingItemRef.current(entry.item);
            return;
          }
        }
      }

      // 0b) Clicou no Avatar do Fazendeiro (quando fora de casa) → modal exclusivo do Fazendeiro!
      if (!visitorModeRef.current && farmerActor && farmerActor.houseState === 'outside') {
        if (raycaster.intersectObject(farmerActor.g, true).length > 0) {
          onSelectFarmerRef.current?.();
          return;
        }
      }

      // 0c) Clicou no(a) Cuidador(a) → modal exclusivo do Cuidador!
      if (!visitorModeRef.current && caretakerActor && caretakerActor.wasOnDuty && caretakerActor.g.visible) {
        if (raycaster.intersectObject(caretakerActor.g, true).length > 0) {
          onSelectCaretakerRef.current?.();
          return;
        }
      }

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

      // 2) Clicou na Porteira do Cercado? (abre/fecha direto!)
      if (penGateObj && !visitorModeRef.current && raycaster.intersectObject(penGateObj, true).length > 0) {
        onToggleGateClickRef.current?.();
        return;
      }

      // 3) Clicou na casa/porta quando o fazendeiro está dentro dormindo → Bater na porta!
      if (!visitorModeRef.current && farmerActor && farmerActor.houseState === 'inside' && raycaster.intersectObject(barn, true).length > 0) {
        triggerDoorKnock();
        return;
      }

      // 4) Clicou num lote da horta?
      const cropHits = raycaster.intersectObjects(cropTiles.map(ct => ct.g), true);
      if (cropHits.length) {
        let o: any = cropHits[0].object;
        while (o && o.userData?.cropSlotIndex === undefined && o.parent) o = o.parent;
        const tile = cropTiles.find(ct => ct.g === o || ct.soilMesh === o);
        if (tile) {
          onCropSlotClickRef.current?.(tile.index);
          onSelectStructureRef.current?.('primary_horta', 'Campo / Horta');
          return;
        }
      }

      // 5) Clicou em qualquer estrutura do Rancho (Cocho, Bebedouro, Bomba, Banho, Maternidade, Palha, Estoque, Composteira, Cercado, Casa, Horta)?
      const pickedStruct = pickSelectableStructure();
      if (pickedStruct) {
        onSelectStructureRef.current?.(pickedStruct.id, pickedStruct.label);
        return;
      }

      // 6) Clicou no gramado vazio → fecha modal/foco contextual!
      onClearFocusRef.current?.();
    };
    type NightDoorStage =
      | 'sleeping'
      | 'snoring_turn'
      | 'stirring'
      | 'asked_quiet'
      | 'insisted_once'
      | 'asked_loud_lit'
      | 'getting_up'
      | 'cooling_down_lit'
      | 'cooling_down_dark';
    let nightDoorStage: NightDoorStage = 'sleeping';
    let nightDoorStageTimer = 0;
    let nightDoorLastKnockMs = 0;
    let nightDoorLightsOn = false;
    let nightDoorWasDreaming = false;
    let nightWakeUntilMs = 0;
    let lastDoorKnockSync = knockTriggerRef.current;
    let lastShooSync = shooTriggerRef.current;
    let lastFarmerInsideReported = false;
    const cosHRef = Math.cos(houseOv.rot || 0);
    const sinHRef = Math.sin(houseOv.rot || 0);
    const toBarnWorld = (lx: number, lz: number) => ({
      x: houseOv.x + lx * cosHRef + lz * sinHRef,
      z: barnZ - lx * sinHRef + lz * cosHRef,
    });

    const triggerDoorKnock = () => {
      if (!farmerActor || farmerActor.houseState !== 'inside') return;
      const nowMs = getRealUtcMs();
      nightDoorLastKnockMs = nowMs;

      if (nightDoorStage === 'sleeping' || nightDoorStage === 'snoring_turn' || nightDoorStage === 'cooling_down_dark') {
        const heavyRoll = Math.random() < 0.56;
        if (nightDoorStage === 'sleeping' && heavyRoll) {
          nightDoorStage = 'snoring_turn';
          nightDoorStageTimer = 4.2;
          setBarnBubble('😴 Rrronc... *vira pro lado*');
          onBlockedEditRef.current?.('🚪 Toc-toc... Sono pesado! O fazendeiro apenas roncou e virou para o outro lado.');
        } else {
          nightDoorStage = 'stirring';
          nightDoorStageTimer = 1.9;
          setBarnBubble('😑 ...hmmm?');
          onBlockedEditRef.current?.('🚪 Toc-toc... Ele começou a se mexer devagar na cama (luz ainda apagada)...');
        }
        return;
      }

      if (nightDoorStage === 'stirring') {
        onBlockedEditRef.current?.('⏳ Espere um instante — ele ainda está acordando e tentando entender o barulho...');
        return;
      }

      if (nightDoorStage === 'asked_quiet') {
        nightDoorStage = 'insisted_once';
        nightDoorStageTimer = 12.0;
        setBarnBubble('🗣️ Hã...? Tem alguém aí mesmo?!');
        onBlockedEditRef.current?.('🗣️ Ele perguntou sem acender a luz. Bata mais uma vez para insistir!');
        return;
      }

      if (nightDoorStage === 'insisted_once') {
        nightDoorStage = 'asked_loud_lit';
        nightDoorStageTimer = 16.0;
        nightDoorLightsOn = true;
        setBarnBubble('😠 QUEM É?!!');
        onBlockedEditRef.current?.('💡 Ele gritou "QUEM É?!!" e acendeu a luz da casa! Se insistir mais uma vez, ele vai levantar de pijama para atender.');
        return;
      }

      if (nightDoorStage === 'asked_loud_lit' || nightDoorStage === 'cooling_down_lit') {
        nightDoorStage = 'getting_up';
        nightDoorLightsOn = true;
        const nightSt = getNightSleepVisualState(sessionOwnerId, nowMs);
        nightDoorWasDreaming = nightSt.isDreaming;
        const dIn = toBarnWorld(0, 0.35);
        farmerActor.houseState = 'exiting_door';
        farmerActor.mode = 'night_door_complaint';
        farmerActor.doorTimer = 0;
        farmerActor.g.visible = true;
        farmerActor.g.position.set(dIn.x, 0, dIn.z);
        farmerActor.yaw = houseOv.rot || 0;
        farmerActor.g.rotation.y = farmerActor.yaw;
        while (farmerActor.heldItemGroup.children.length > 0) {
          farmerActor.heldItemGroup.remove(farmerActor.heldItemGroup.children[0]);
        }
        const wg = workOutfitGroupRef.current;
        if (wg) {
          wg.nightPajama = true;
          wg.hat.visible = false;
          wg.apron.visible = false;
          wg.fork.visible = false;
          wg.pajama.forEach(pm => { pm.visible = true; });
          wg.sleepyFace.visible = true;
        }
        farmerActor.speechLine = nightDoorWasDreaming
          ? '😠 Ei!! Eu estava sonhando! Quem bate assim?!'
          : '😡 Que barulheira é essa de madrugada?!';
        onHouseDoorKnockRef.current?.(nightDoorWasDreaming);
      }
    };
    const maxZoomDist = Math.max(36, ownedHalfMeters * 1.65);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDist = Math.max(7.5, Math.min(maxZoomDist, camDist + e.deltaY * 0.015));
      cameraViewRef.current.dist = camDist;
      cameraViewRef.current.initialized = true;
    };
    renderer.domElement.addEventListener('mousedown', onDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurKeys);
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

    const caretakerPetBondMap: Record<string, number> = { ...(savedSession?.caretakerPetBond || {}) };
    const getCaretakerPetFamiliarity = (
      primaryObj: RanchCaretakerNpc | null | undefined,
      workingObj: RanchCaretakerNpc | null | undefined,
      petId: string,
      nowMs = getRealUtcMs()
    ): number => {
      const traits = workingObj?.traits || primaryObj?.traits || [];
      const base = computeCaretakerBaselineFamiliarity(primaryObj?.contract?.hiredAt, traits, nowMs);
      const wid = workingObj?.id || primaryObj?.id || 'caretaker';
      const stored = caretakerPetBondMap[`${wid}:${petId}`] ?? 0;
      return Math.max(base, Math.min(1, stored));
    };
    const bumpCaretakerPetFamiliarity = (workingId: string, petId: string, delta: number, traits: string[] = []) => {
      const key = `${workingId}:${petId}`;
      const mult = (traits.includes('carinhoso') || traits.includes('paciente'))
        ? 1.35
        : (traits.includes('esquecido') || traits.includes('distraido'))
          ? 0.72
          : 1.0;
      const prev = caretakerPetBondMap[key] ?? 0;
      caretakerPetBondMap[key] = Math.min(1, Math.max(prev, prev + delta * mult));
    };
    const getCaretakerOverallFamiliarity = (
      primaryObj: RanchCaretakerNpc | null | undefined,
      workingObj: RanchCaretakerNpc | null | undefined,
      nowMs = getRealUtcMs()
    ): number => {
      const living = petGroups.filter(x => !x.dead && !x.isNeighborStray);
      if (living.length === 0) {
        return computeCaretakerBaselineFamiliarity(primaryObj?.contract?.hiredAt, workingObj?.traits || [], nowMs);
      }
      let sum = 0;
      for (const pg of living) sum += getCaretakerPetFamiliarity(primaryObj, workingObj, pg.id, nowMs);
      return sum / living.length;
    };

    const getLivingRanchPetRefs = () =>
      petGroups.filter(x => !x.dead && !x.isNeighborStray).map(x => ({
        name: x.name,
        speciesName: x.speciesName,
        hasCustomName: x.hasCustomName,
        gender: x.gender,
      }));

    const chooseNextBehavior = (pg: PetActor, selfIdx: number) => {
      if (pg.isNeighborStray) {
        const prevPetMode = pg.mode;
      if (prevPetMode === 'sleep' && hasHay && pg.sleptThisVisit) {
        hayMessy = true;
      }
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
      if (activeCare && activeCare.cmd.kind !== 'farm' && activeCare.cmd.kind !== 'refill_water' && activeCare.cmd.kind !== 'deliver_staging' && activeCare.cmd.petId === pg.id) return;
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
      const prevPetMode = pg.mode;
      if (prevPetMode === 'sleep' && hasHay && pg.sleptThisVisit) {
        hayMessy = true;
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
          const ripe = (cropSlotsRef.current || []).filter((s, idx) => {
            if (idx >= activeHortaCount && !customCropStructs.some(c => c.slotIndex === idx)) return false;
            if (s.state !== 'planted' || !computeCropProgress(s, farmingLevelRef.current, getRealUtcMs()).canHarvest) return false;
            const wp = slotWorld(s.index);
            // Se houver cercado/porteira fechada cercando esta área de cultivo, os animais NÃO conseguem entrar para comer!
            if (isWorldPointEnclosedByFences(wp.x, wp.z, layoutDocRef.current?.fenceTiles || [], { hasPen, half, gateOpen: gateOpenRef.current })) {
              return false;
            }
            return true;
          });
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
        return;
      }

      const thirstChance = pg.isDependentBaby ? 0 : (pg.thirst < 20 ? 1.0 : pg.thirst < 50 ? 0.68 : pg.thirst < 80 ? 0.35 : 0);
      const hungerChance = pg.isDependentBaby ? 0 : (pg.hunger < 20 ? 1.0 : pg.hunger < 50 ? 0.68 : pg.hunger < 80 ? 0.35 : 0);

      if (thirstChance > 0 && hasWater && curWL > 4 && (pg.thirst <= pg.hunger || hungerChance === 0) && Math.random() < thirstChance) {
        const nearW = nearestPos(allWaterPositions, pg.g.position.x, pg.g.position.z);
        const offsetX = [-0.65, -0.2, 0.22, 0.65][selfIdx % 4] * obsScale;
        pg.mode = 'drink'; pg.tx = nearW.x + offsetX; pg.tz = nearW.z + 0.94 * obsScale; pg.speed = pg.thirst < 20 ? 2.6 : 2.0; pg.modeTimer = 5 + Math.random() * 2;
        playPetSound(pg, pg.thirst < 20 ? 'hurt' : 'grunt', 0.48, 6000);
        return;
      }
      if (hungerChance > 0 && hasFood && curFL > 4 && Math.random() < hungerChance) {
        const nearF = nearestPos(allFoodPositions, pg.g.position.x, pg.g.position.z);
        const offsetX = [-0.65, -0.2, 0.22, 0.65][selfIdx % 4] * obsScale;
        pg.mode = 'eat'; pg.tx = nearF.x + offsetX; pg.tz = nearF.z + 0.92 * obsScale; pg.speed = pg.hunger < 20 ? 2.6 : 2.0; pg.modeTimer = 5 + Math.random() * 2;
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
      const severeDistress = !pg.isDependentBaby && !pg.isNeighborStray && (pg.hunger < 12 || pg.thirst < 12 || (pg.angry && pg.interaction < 15));
      if (severeDistress && !nightRestMode && performance.now() > (pg.tantrumCooldownAt || 0) && selectableStructGroups.length > 0 && r < 0.28) {
        // Surto estilo RimWorld: animal descontente/furioso investe contra cerca ou estrutura próxima!
        const candidates = selectableStructGroups.filter(s =>
          s.id === 'primary_pen' || s.id.startsWith('fence_') || s.id.includes('food') || s.id.includes('water') || s.id.includes('hay') || s.id.includes('bath')
        );
        const pool = candidates.length > 0 ? candidates : selectableStructGroups;
        let bestS = pool[0];
        let bestD = Infinity;
        for (const cand of pool) {
          const d = Math.hypot(cand.group.position.x - pg.g.position.x, cand.group.position.z - pg.g.position.z);
          if (d < bestD) { bestD = d; bestS = cand; }
        }
        pg.mode = 'tantrum';
        pg.tantrumTargetId = bestS.id;
        pg.tantrumTargetLabel = bestS.label;
        pg.tantrumHitsLeft = 2 + Math.floor(Math.random() * 2);
        pg.tantrumTickAcc = 0;
        const aimX = bestS.id === 'primary_pen' ? penOv.x - half + 0.55 : bestS.group.position.x;
        const aimZ = bestS.id === 'primary_pen' ? penOv.z : bestS.group.position.z;
        pg.tx = aimX;
        pg.tz = aimZ;
        pg.speed = 2.85 * (pg.paceMult || 1);
        pg.modeTimer = 7.5;
        playPetSound(pg, 'attack', 0.62, 3500);
        return;
      }
      if (r < 0.14 && hasHay) {
        const sp = sleepSpot(selfIdx);
        pg.mode = 'sleep'; pg.tx = sp.x; pg.tz = sp.z; pg.speed = 1.55; pg.modeTimer = 6.5 + Math.random() * 3.5;
      } else if (r < 0.22 && livingOthers.length > 0 && (pg.angry || livingOthers.some(x => x.o.angry))) {
        const rival = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'fight'; pg.playTargetIdx = rival.idx; pg.tx = rival.o.g.position.x; pg.tz = rival.o.g.position.z; pg.speed = 2.35; pg.modeTimer = 4.0;
        playPetSound(pg, 'attack', 0.58, 4000);
      } else if (r < 0.36 && livingOthers.length > 0) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'nuzzle_friend'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x + 0.85; pg.tz = mate.o.g.position.z + 0.45; pg.speed = 1.45; pg.modeTimer = 5.0 + Math.random() * 2.5;
        if (Math.random() < 0.5) playPetSound(pg, 'grunt', 0.44, 8000);
      } else if (r < 0.45 && livingOthers.length > 0 && (pg.energy ?? 100) > 55) {
        const mate = livingOthers[Math.floor(Math.random() * livingOthers.length)];
        pg.mode = 'play'; pg.playTargetIdx = mate.idx; pg.tx = mate.o.g.position.x; pg.tz = mate.o.g.position.z; pg.speed = 2.05; pg.modeTimer = 3.8 + Math.random() * 1.6;
        if (Math.random() < 0.45) playPetSound(pg, 'grunt', 0.46, 8000);
      } else if (r < 0.68) {
        const p = placeAt();
        pg.mode = 'sniff_inspect'; pg.tx = p.x; pg.tz = p.z; pg.speed = 1.25; pg.modeTimer = 4.8 + Math.random() * 2.8;
        if (Math.random() < 0.35) playPetSound(pg, 'grunt', 0.42, 9500);
      } else if (r < 0.86) {
        pg.mode = 'pause'; pg.tx = pg.g.position.x; pg.tz = pg.g.position.z; pg.speed = 0; pg.modeTimer = 4.2 + Math.random() * 3.0;
        if (Math.random() < 0.35) playPetSound(pg, pg.sad ? 'hurt' : 'grunt', 0.4, 9500);
      } else if (canGrazeOutside) {
        // Pastar acontece SOMENTE no gramado verde (fora do cercado de terra batida, ou no campo aberto se ainda sem cercado)!
        const p = hasPen ? placeOutsidePasture() : placeAt();
        pg.mode = 'graze'; pg.tx = p.x; pg.tz = p.z; pg.speed = pg.sad ? 1.2 : 1.7; pg.modeTimer = 6.0 + Math.random() * 3.2;
        if (Math.random() < 0.4) playPetSound(pg, 'grunt', 0.44, 9000);
      } else {
        const p = placeAt();
        pg.mode = 'run'; pg.tx = p.x; pg.tz = p.z; pg.speed = 1.38; pg.modeTimer = 3.4 + Math.random() * 1.8;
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
          workOutfitGroupRef.current.fork.visible = workOutfitRef.current && !workOutfitGroupRef.current.nightPajama;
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

    const persistLiveSceneSnapshot = () => {
      if (!sessionOwnerId || visitorModeRef.current) return;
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
      const prevSnap = getRanchSession(sessionOwnerId);
      const dayKeyNow = new Date(getRealUtcMs() - 3 * 3600000).toISOString().slice(0, 10);
      const caretakerSnap = caretakerActor
        ? {
            id: caretakerActor.id,
            dayKey: dayKeyNow,
            x: caretakerActor.g.position.x,
            z: caretakerActor.g.position.z,
            yaw: caretakerActor.yaw,
            taskKind: caretakerActor.taskKind,
            taskTimer: caretakerActor.taskTimer,
            tx: caretakerActor.tx,
            tz: caretakerActor.tz,
            targetPetId: caretakerActor.targetPetId,
            targetSlotIndex: caretakerActor.targetSlotIndex,
            bathReturnAfter: caretakerActor.bathReturnAfter,
            heldProp: caretakerActor.heldProp || 'none',
            speechLine: caretakerActor.speechLine,
            wasOnDuty: caretakerActor.wasOnDuty,
            onboardPhase: caretakerActor.onboardPhase,
            didCheckOpenGate: caretakerDidCheckOpenGate,
          }
        : (activeCaretakerRef.current ? prevSnap?.caretaker ?? null : null);
      saveRanchSession(sessionOwnerId, {
        pets: petsSnap,
        farmer: farmerActor ? {
          x: farmerActor.g.position.x,
          z: farmerActor.g.position.z,
          yaw: farmerActor.yaw,
          mode: (farmerActor.mode === 'care_script' || farmerActor.mode === 'carry_poop_compost' || farmerActor.mode === 'reply_caretaker' || farmerActor.mode === 'house_chill') ? 'stroll' : farmerActor.mode,
          timer: farmerActor.timer,
          tx: farmerActor.tx,
          tz: farmerActor.tz,
        } : null,
        caretaker: caretakerSnap,
        autoSwappedCasual: Boolean(farmerActor?.autoSwappedCasual),
        caretakerPetBond: caretakerPetBondMap,
        poops: poopList.map(pp => ({ x: pp.x, z: pp.z })),
        hayMessy,
      });
    };
    const onUnloadPersist = () => { persistLiveSceneSnapshot(); };
    window.addEventListener('beforeunload', onUnloadPersist);
    window.addEventListener('pagehide', onUnloadPersist);

    let lastSessionPersistPerf = performance.now();
    let lastFrameMs = performance.now();
    const loop = () => {
      try {
        const nowFrameMs = performance.now();
        const dt = Math.max(0.001, Math.min(0.05, (nowFrameMs - lastFrameMs) / 1000));
        lastFrameMs = nowFrameMs;
        t += dt;
      if (nowFrameMs - lastSessionPersistPerf >= 2500) {
        lastSessionPersistPerf = nowFrameMs;
        persistLiveSceneSnapshot();
      }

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
        // Neblina sempre distante o suficiente para permitir zoom alto sem embaçar a fazenda!
        scene.fog.near = Math.max(58, ownedHalfMeters * 1.7 + dl * 25);
        scene.fog.far = Math.max(195, ownedHalfMeters * 4.5 + dl * 65);
      }

      const baseSunI = weatherCondRef.current === 'storm' ? 0.72 : weatherCondRef.current === 'rain' ? 0.88 : 1.35;
      const baseHemiI = isWetWeather ? 0.65 : 0.88;
      sun.intensity = dl <= 0.05 ? 0 : baseSunI * dl;
      hemiLight.color.copy(nightHemiSkyCol).lerp(dayHemiSkyCol, dl);
      hemiLight.groundColor.copy(nightHemiGndCol).lerp(dayHemiGndCol, dl);
      hemiLight.intensity = 0.14 + baseHemiI * dl;
      moonLight.intensity = (1 - dl) * 0.24;
      moonMesh.visible = dl < 0.62;
      starMat.opacity = Math.max(0, (0.72 - dl) / 0.72) * 0.95;
      starField.rotation.y += dt * 0.008;

      const sleepVisualNow = getNightSleepVisualState(sessionOwnerId, realNowMs);
      // Avança a máquina realista de batidas na porta e dificuldade em voltar a dormir (inclusive fora do build mode)
      if (!buildModeRef.current && farmerActor?.houseState === 'inside' && nightDoorStage !== 'sleeping') {
        nightDoorStageTimer -= dt;
        const idleSinceKnock = (realNowMs - nightDoorLastKnockMs) / 1000;
        if (nightDoorStage === 'snoring_turn' && nightDoorStageTimer <= 0) {
          nightDoorStage = 'sleeping';
        } else if (nightDoorStage === 'stirring' && nightDoorStageTimer <= 0) {
          nightDoorStage = 'asked_quiet';
          nightDoorStageTimer = 8.0;
          setBarnBubble('🗣️ Quem tá batendo...?');
        } else if ((nightDoorStage === 'asked_quiet' || nightDoorStage === 'insisted_once') && idleSinceKnock > 7.5 && nightDoorStageTimer <= 0) {
          nightDoorStage = 'cooling_down_dark';
          nightDoorStageTimer = 22.0;
          setBarnBubble('😒 Acho que foi o vento... tentando dormir');
        } else if (nightDoorStage === 'asked_loud_lit' && idleSinceKnock > 12.0 && nightDoorStageTimer <= 0) {
          nightDoorStage = 'cooling_down_lit';
          nightDoorStageTimer = 42.0;
          setBarnBubble('😡 Que falta de respeito! Perdi o sono...');
        } else if (nightDoorStage === 'cooling_down_lit') {
          if (nightDoorStageTimer <= 22 && nightDoorStageTimer > 10) {
            setBarnBubble('😠 Ainda revirando na cama sem sono...');
          }
          if (nightDoorStageTimer <= 0) {
            nightDoorLightsOn = false;
            nightDoorStage = 'cooling_down_dark';
            nightDoorStageTimer = 20.0;
            setBarnBubble('🥱 Finalmente apagando a luz...');
          }
        } else if (nightDoorStage === 'cooling_down_dark' && nightDoorStageTimer <= 0) {
          nightDoorLightsOn = false;
          nightDoorStage = 'sleeping';
          onFarmerSleepResumedRef.current?.();
        }
      }

      const houseLit = dl < 0.55 && (nightDoorLightsOn || !farmerActor || farmerActor.houseState !== 'inside' || farmerRoutine.lightsOn);
      barnWindowMat.emissiveIntensity = (houseLit || farmerActor?.houseState === 'waking_inside') ? 1.45 : (dl < 0.55 ? 0.02 : 0.08);
      barnWindowMat.color.setHex(houseLit || farmerActor?.houseState === 'waking_inside' || dl >= 0.55 ? 0xfef08a : 0x1e293b);
      lanternLight.intensity = houseLit ? (1 - dl) * 0.95 : 0;

      // Balão ZzzzZzz ou Sonho aleatório apenas quando está realmente dormindo em paz
      if (farmerActor?.houseState === 'inside' && nightDoorStage === 'sleeping' && farmerRoutine.showZzzBubble) {
        setBarnBubble(sleepVisualNow.isDreaming && sleepVisualNow.dreamText ? sleepVisualNow.dreamText : '💤 ZzzzZzz');
      } else if (!farmerActor || (farmerActor.houseState !== 'inside' && farmerActor.houseState !== 'waking_inside')) {
        setBarnBubble(null);
      }

      // Animação suave da porta do celeiro abrindo/fechando
      const wantDoorOpen = farmerActor && (farmerActor.houseState === 'entering_door' || farmerActor.houseState === 'exiting_door') ? 1 : 0;
      barnDoorOpenFrac = THREE.MathUtils.lerp(barnDoorOpenFrac, wantDoorOpen, 0.12);
      barnDoorPivot.rotation.y = -barnDoorOpenFrac * Math.PI * 0.52;

      if (cropRaidCooldown > 0) cropRaidCooldown = Math.max(0, cropRaidCooldown - dt);
      if (caretakerGateHoldTimer > 0) caretakerGateHoldTimer = Math.max(0, caretakerGateHoldTimer - dt);

      // Animação da Porteira do Cercado: só abre quando está BEM perto da porteira (<= 1.05m) E com intenção real de atravessá-la!
      if (penGatePivot) {
        const wantsToCrossGate = (curX: number, curZ: number, gx: number, gz: number) => {
          const curLoc = worldToPenLocal(curX, curZ);
          if (Math.abs(curLoc.lx - (-half)) > 1.05 || Math.abs(curLoc.lz) > 1.05) return false;
          // Se já está literalmente atravessando a folha da porteira, mantém aberta até passar
          if (Math.abs(curLoc.lx - (-half)) < 0.62 && Math.abs(curLoc.lz) < 0.92) return true;
          const dstLoc = worldToPenLocal(gx, gz);
          const curIn = Math.abs(curLoc.lx) < half - 0.05 && Math.abs(curLoc.lz) < half - 0.05;
          const dstIn = Math.abs(dstLoc.lx) < half - 0.05 && Math.abs(dstLoc.lz) < half - 0.05;
          return curIn !== dstIn;
        };
        const petCrossingAuthorized = petGroups.some(pg => {
          if (pg.dead) return false;
          const authorized = pg.mode === 'graze' || pg.mode === 'herd' || pg.mode === 'herd_return' || pg.mode === 'care_hold';
          if (!authorized) return false;
          return wantsToCrossGate(pg.g.position.x, pg.g.position.z, pg.tx, pg.tz);
        });
        const farmerCrossing = Boolean(
          farmerActor &&
          farmerActor.houseState === 'outside' &&
          farmerActor.mode !== 'reply_caretaker' &&
          farmerActor.mode !== 'observe_watch' &&
          wantsToCrossGate(farmerActor.g.position.x, farmerActor.g.position.z, farmerActor.tx, farmerActor.tz)
        );
        const caretakerCrossing = Boolean(
          caretakerActor &&
          caretakerActor.g.visible &&
          caretakerActor.taskKind !== 'break_active' &&
          wantsToCrossGate(caretakerActor.g.position.x, caretakerActor.g.position.z, caretakerActor.tx, caretakerActor.tz)
        );
        const visitorCrossing = Boolean(
          selfVisitorActor &&
          wantsToCrossGate(selfVisitorActor.g.position.x, selfVisitorActor.g.position.z, selfVisitorActor.tx, selfVisitorActor.tz)
        );
        const caretakerGateClose = Boolean(
          caretakerGateHoldTimer > 0 &&
          caretakerActor &&
          caretakerActor.g.visible &&
          Math.abs(worldToPenLocal(caretakerActor.g.position.x, caretakerActor.g.position.z).lx - (-half)) <= 1.1 &&
          Math.abs(worldToPenLocal(caretakerActor.g.position.x, caretakerActor.g.position.z).lz) <= 1.05
        );
        const wantPenGateOpen =
          gateOpenRef.current ||
          caretakerSupervisingGraze ||
          herdActiveRef.current.active ||
          caretakerGateClose ||
          farmerCrossing ||
          caretakerCrossing ||
          visitorCrossing ||
          petCrossingAuthorized
            ? 1
            : 0;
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
      if (focus !== lastRequestedFocus) {
        lastRequestedFocus = focus;
        userMovedCamera = false;
      }
      const isVisitorEntry = visitorModeRef.current && selfVisitorActor && !selfVisitorActor.arrivedAtRanch && !userMovedCamera;
      const isVisitorLeaving = visitorModeRef.current && selfVisitorActor && selfVisitorActor.leaving;
      if (isVisitorEntry || isVisitorLeaving || !userMovedCamera) {
        const wantTarget = isVisitorEntry
          ? new THREE.Vector3(selfVisitorActor!.g.position.x * 0.45, 0.95, Math.max(0, selfVisitorActor!.g.position.z * 0.55))
          : isVisitorLeaving
            ? new THREE.Vector3(selfVisitorActor!.g.position.x * 0.5, 0.95, Math.max(0, selfVisitorActor!.g.position.z * 0.6))
            : focus === 'crops'
              ? new THREE.Vector3(hortaCenterX, 0.65, 0)
              : focus === 'overview'
                ? new THREE.Vector3(hasHorta ? hortaCenterX * 0.42 : 0, 0.75, 0)
                : (entryBeaconRef.current
                    ? new THREE.Vector3(entryBeaconRef.current.x, 0.9, entryBeaconRef.current.z)
                    : new THREE.Vector3(0, 0.9, 0));
        camTarget.lerp(wantTarget, isVisitorEntry ? 0.045 : 0.08);
      }
      if (isVisitorEntry) {
        camDist = THREE.MathUtils.lerp(camDist, 14.0, 0.025);
        camPitch = THREE.MathUtils.lerp(camPitch, 0.52, 0.03);
      } else if (!userMovedCamera && focus === 'overview') {
        camDist = THREE.MathUtils.lerp(camDist, Math.max(21, ownedHalfMeters * 1.18), 0.06);
        camPitch = THREE.MathUtils.lerp(camPitch, 0.68, 0.06);
      } else if (!userMovedCamera && (focus === 'ranch' || focus === 'crops')) {
        camDist = THREE.MathUtils.lerp(camDist, 14.0, 0.06);
        camPitch = THREE.MathUtils.lerp(camPitch, 0.52, 0.06);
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

      // Movimento contínuo da câmera pelo terreno com WASD / Setas (percorre todo o rancho em hectares!)
      const mvFwd = (pressedKeys.has('w') || pressedKeys.has('arrowup') ? 1 : 0) - (pressedKeys.has('s') || pressedKeys.has('arrowdown') ? 1 : 0);
      const mvRight = (pressedKeys.has('d') || pressedKeys.has('arrowright') ? 1 : 0) - (pressedKeys.has('a') || pressedKeys.has('arrowleft') ? 1 : 0);
      if (mvFwd !== 0 || mvRight !== 0) {
        const panSpd = (pressedKeys.has('shift') ? 26 : 14) * (1 + camDist * 0.025) * dt;
        const fwdX = -Math.sin(camYaw);
        const fwdZ = -Math.cos(camYaw);
        const rgtX = Math.cos(camYaw);
        const rgtZ = -Math.sin(camYaw);
        const panBound = ownedHalfMeters + 10;
        camTarget.x = Math.max(-panBound, Math.min(panBound, camTarget.x + (fwdX * mvFwd + rgtX * mvRight) * panSpd));
        camTarget.z = Math.max(-panBound, Math.min(panBound, camTarget.z + (fwdZ * mvFwd + rgtZ * mvRight) * panSpd));
        userMovedCamera = true;
      }

      // Destaque visual 3D + Sombra/Ghost com grid verde/vermelha em tempo real no Modo Construção!
      const activeHighlightId = buildModeRef.current && !visitorModeRef.current
        ? (movingStructRef.current || hoveredStructId || null)
        : null;
      applyStructVisualHighlight(activeHighlightId);
      if (buildModeRef.current && !visitorModeRef.current) {
        if (rotatePreviewNonceRef.current !== lastRotatePreviewSync) {
          lastRotatePreviewSync = rotatePreviewNonceRef.current;
          if (movingStructRef.current || (buildToolRef.current !== 'select_move' && buildToolRef.current !== 'erase_tile')) {
            activeGhostRot = (activeGhostRot + Math.PI / 2) % (Math.PI * 2);
            const gKey = movingStructRef.current || buildToolRef.current;
            if (lastPreviewCursor) {
              renderGhostAt(gKey, lastPreviewCursor.x, lastPreviewCursor.z, activeGhostRot);
            } else {
              const ex = selectableStructGroups.find(s => s.id === gKey);
              if (ex) renderGhostAt(gKey, ex.group.position.x, ex.group.position.z, activeGhostRot);
            }
          }
        }
        if (!movingStructRef.current && !draggingMoveStruct && activeGhostKey && activeGhostKey !== buildToolRef.current) {
          lastRotInitKey = null;
          clearGhostVisual();
        }
      } else if (activeGhostKey) {
        lastRotInitKey = null;
        clearGhostVisual();
      }
      if (selectOutlineRing.visible) {
        const pulse = 1 + Math.sin(t * 6.5) * 0.08;
        selectOutlineRing.rotation.z = t * 1.4;
        (selectOutlineRing.material as THREE.MeshBasicMaterial).opacity = 0.68 + Math.sin(t * 6.5) * 0.25;
        if (activeBoxHelper) {
          activeBoxHelper.update();
        }
        void pulse;
      }

      const horiz = Math.cos(camPitch) * camDist;
      camera.position.set(
        camTarget.x + Math.sin(camYaw) * horiz,
        camTarget.y + Math.sin(camPitch) * camDist,
        camTarget.z + Math.cos(camYaw) * horiz
      );
      camera.lookAt(camTarget);
      cameraViewRef.current = { yaw: camYaw, pitch: camPitch, dist: camDist, tx: camTarget.x, tz: camTarget.z, initialized: true };
      buildGridGroup.visible = buildModeRef.current && !visitorModeRef.current;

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

      if (farmSign) {
        const curPlanted = (cropSlotsRef.current || []).slice(0, activeHortaCount).filter(s => s.state === 'planted').length;
        const nextHSig = `${curPlanted}/${activeHortaCount}`;
        if (nextHSig !== lastHortaBadgeSig) {
          lastHortaBadgeSig = nextHSig;
          const m = farmSign.material as THREE.SpriteMaterial;
          m.map?.dispose();
          const fs2 = drawBadgeCanvas(`🌱 Horta (${nextHSig})`, '#22c55e');
          m.map = fs2.tex;
          m.needsUpdate = true;
          farmSign.scale.set((fs2.w / fs2.h) * 0.44, 0.44, 1);
        }
      }

      // Mostra badges flutuantes das estruturas apenas ao passar o mouse ou em alerta crítico (HP < 35% / nível < 25%)!
      const hpMapNow = structureHpRef.current || {};
      for (const b of structBadgeRegistry) {
        const hpRec = hpMapNow[b.structId];
        const lowHp = Boolean(hpRec && hpRec.maxHp > 0 && (hpRec.hp / hpRec.maxHp) < 0.35);
        b.sprite.visible =
          !buildModeRef.current &&
          (normalHoverStructId === b.structId || lowHp || Boolean(b.isAlert?.()));
      }

      // Sincroniza visual da horta externa imediatamente quando muda ou a cada ~0.9s (horário real!)
      if (cropDirtyRef.current || realNowMs - lastCropSync > 900) {
        cropDirtyRef.current = false;
        lastCropSync = realNowMs;
        syncCropTileVisuals(realNowMs);
      }
      if (stagingDirtyRef.current) {
        stagingDirtyRef.current = false;
        syncStagingVisuals();
      }
      if (scatteredDirtyRef.current) {
        scatteredDirtyRef.current = false;
        syncScatteredVisuals();
      }

      // Sincroniza estado dentro/fora da casa + comandos externos de Bater na Porta e Afastar Bichos
      if (farmerActor) {
        const isIn = farmerActor.houseState === 'inside';
        if (isIn !== lastFarmerInsideReported) {
          lastFarmerInsideReported = isIn;
          onFarmerInsideChangeRef.current?.(isIn);
        }
      }
      if (knockTriggerRef.current !== lastDoorKnockSync) {
        lastDoorKnockSync = knockTriggerRef.current;
        triggerDoorKnock();
      }
      if (shooTriggerRef.current !== lastShooSync) {
        lastShooSync = shooTriggerRef.current;
        petGroups.forEach((pg, idx) => {
          if (pg.dead || pg.isNeighborStray) return;
          const ang = (idx / Math.max(1, petGroups.length)) * Math.PI * 2 + 0.4;
          const safeSpot = findClearSpotNear(
            penOv.x + Math.cos(ang) * Math.max(1.2, petPenLimit * 0.42),
            penOv.z + Math.sin(ang) * Math.max(1.2, petPenLimit * 0.42),
            0.48,
            undefined,
            petPenLimit
          );
          pg.mode = 'run';
          pg.tx = safeSpot.x;
          pg.tz = safeSpot.z;
          pg.modeTimer = 3.5;
          setActorBubble(pg, '🐾!', 'thought');
        });
      }

      // Pausa a simulação dos animais, fazendeiro e cuidador enquanto o Modo Construção estiver ativo!
      if (buildModeRef.current && !visitorModeRef.current) {
        // Expressões faciais dinâmicas e piscada de olhos para dono, cuidador e visitantes
      if (farmerActor?.g.visible) {
        updateAvatarFaceRig(farmerActor.faceRig, dt, t, {
          activeBubbleText: farmerActor.activeBubbleText,
          activeBubbleKind: farmerActor.activeBubbleKind,
          moodScore: moodScoreRef.current,
          isTired: moodScoreRef.current < -3 || Boolean(workOutfitGroupRef.current?.nightPajama),
          sleeping: Boolean(workOutfitGroupRef.current?.nightPajama),
        });
      }
      if (caretakerActor?.g.visible) {
        const cWorking = resolveWorkingCaretakerNpc(activeCaretakerRef.current);
        const cMoodFallback = cWorking?.personality === 'resmungao' ? -2 : cWorking?.personality === 'alegre' ? 9 : 6;
        updateAvatarFaceRig(caretakerActor.faceRig, dt, t, {
          activeBubbleText: caretakerActor.activeBubbleText,
          activeBubbleKind: caretakerActor.activeBubbleKind,
          moodScore: cMoodFallback,
        });
      }
      if (selfVisitorActor?.g.visible) {
        updateAvatarFaceRig(selfVisitorActor.faceRig, dt, t, {
          activeBubbleText: selfVisitorActor.activeBubbleText,
          activeBubbleKind: selfVisitorActor.activeBubbleKind,
          moodScore: 8,
        });
      }
      for (const va of remoteVisitorActors.values()) {
        if (va.g.visible) {
          updateAvatarFaceRig(va.faceRig, dt, t, {
            activeBubbleText: va.activeBubbleText,
            activeBubbleKind: va.activeBubbleKind,
            moodScore: 8,
          });
        }
      }

      renderer.render(scene, camera);
        return;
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
        } else if (cmd.kind === 'deliver_staging') {
          activeCare = {
            cmd,
            phase: 'walking_to_border',
            elapsed: 0,
            tickAcc: 0,
            bitesDone: 0,
            stepAccum: 0,
          };
          careActorStart.mode = 'care_script';
        } else if (cmd.kind === 'refill_water') {
          // Se via === 'pump', caminha até a bomba; se via === 'item', caminha até a borda buscar o balde de água!
          activeCare = {
            cmd,
            phase: cmd.via === 'pump' ? 'walking_pump' : 'walking_border_water',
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
        if ((pg.mode === 'play' || pg.mode === 'fight' || pg.mode === 'mentor' || pg.mode === 'nurse' || pg.mode === 'nuzzle_friend') && pg.playTargetIdx != null && petGroups[pg.playTargetIdx] && !petGroups[pg.playTargetIdx].dead) {
          const mate = petGroups[pg.playTargetIdx];
          if (pg.mode === 'play') {
            pg.tx = mate.g.position.x + Math.cos(t * 2.5 + idx) * 1.15;
            pg.tz = mate.g.position.z + Math.sin(t * 2.5 + idx) * 1.15;
          } else if (pg.mode === 'nuzzle_friend') {
            pg.tx = mate.g.position.x + 0.92;
            pg.tz = mate.g.position.z + 0.45;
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
          } else if (pg.mode === 'tantrum') {
            const tgt = pg.tantrumTargetId ? selectableStructGroups.find(s => s.id === pg.tantrumTargetId) : null;
            if (tgt) {
              pg.yaw = lerpAngle(pg.yaw, Math.atan2(tgt.group.position.x - pg.g.position.x, tgt.group.position.z - pg.g.position.z), 0.22);
              pg.g.rotation.y = pg.yaw;
            }
            pg.base.rotation.x = Math.sin(t * 16) * 0.28;
            pg.g.position.y = Math.abs(Math.sin(t * 14)) * 0.14;
            setActorBubble(pg, '😡💢💥', 'speech');
            pg.tantrumTickAcc = (pg.tantrumTickAcc || 0) + dt;
            if (pg.tantrumTickAcc >= 1.1 && (pg.tantrumHitsLeft || 0) > 0) {
              pg.tantrumTickAcc = 0;
              pg.tantrumHitsLeft = (pg.tantrumHitsLeft || 1) - 1;
              const dmg = 14 + Math.floor(Math.random() * 11);
              playPetSound(pg, 'attack', 0.65, 900, true);
              if (pg.tantrumTargetId) {
                onStructureDamagedRef.current?.(
                  pg.tantrumTargetId,
                  pg.tantrumTargetLabel || 'Estrutura',
                  dmg,
                  pg.id,
                  pg.name || 'Animal'
                );
              }
              if ((pg.tantrumHitsLeft || 0) <= 0) {
                pg.tantrumCooldownAt = performance.now() + 45000;
                pg.mode = 'pause';
                pg.modeTimer = 2.0;
              }
            }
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
            pg.base.rotation.y = Math.sin(t * 0.9 + idx) * 0.2;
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
                            : null;
            setActorBubble(pg, mood, 'thought');
          } else if (pg.mode === 'nuzzle_friend') {
            const mate = pg.playTargetIdx != null ? petGroups[pg.playTargetIdx] : null;
            if (mate && !mate.dead) {
              pg.yaw = lerpAngle(pg.yaw, Math.atan2(mate.g.position.x - pg.g.position.x, mate.g.position.z - pg.g.position.z), 0.14);
              pg.g.rotation.y = pg.yaw;
            }
            pg.base.rotation.x = Math.sin(t * 3.5) * 0.06;
            pg.base.rotation.y = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, '💛', 'thought');
            pg.socialTickAcc = (pg.socialTickAcc || 0) + dt;
            if (pg.socialTickAcc >= 1.1) {
              pg.socialTickAcc = 0;
              onPetSocialTickRef.current?.(pg.id, 3.0);
            }
          } else if (pg.mode === 'sniff_inspect' || pg.mode === 'run') {
            pg.base.rotation.x = Math.sin(t * 2.5 + idx) * 0.05;
            pg.base.rotation.y = Math.sin(t * 1.6 + idx) * 0.25;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, pg.mode === 'sniff_inspect' ? '👃👀' : null, 'thought');
          } else if (pg.mode === 'graze') {
            pg.base.rotation.x = 0.16 + Math.sin(t * 4) * 0.05;
            pg.base.rotation.y = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, pg.isNeighborStray ? '🔎🌿' : pg.sad ? '😢' : pg.angry ? '💢' : '🌿😋', 'thought');
          } else {
            pg.base.rotation.x = 0;
            pg.base.rotation.y = 0;
            pg.base.position.y = 0;
            pg.g.position.y = 0;
            setActorBubble(pg, pg.isNeighborStray ? '🔎🌿' : pg.sad ? '😢' : pg.angry ? '💢' : null, 'thought');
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
          const moveActorOutside = (gx: number, gz: number, bubbleText: string, spd = 3.0, ignoreTag?: string) => {
            const otherHuman = careActor === farmerActor
              ? (caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null)
              : (farmerActor && farmerActor.g.visible ? { x: farmerActor.g.position.x, z: farmerActor.g.position.z } : null);
            const res = advanceFluidHumanRoute(careActor, gx, gz, spd, dt, t, 0.3, ignoreTag, otherHuman);
            if (!res.arrived) {
              if (Math.hypot(res.dx, res.dz) > 0.02) {
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(res.dx, res.dz), 0.18);
                careActor.g.rotation.y = careActor.yaw;
                careActor.phase += dt * 7.5;
                const a = Math.sin(careActor.phase) * 0.7;
                applyWalkArmPose(careActor, a, careActor === farmerActor);
              }
              setActorBubble(careActor, bubbleText, 'thought');
              return false;
            }
            try { careActor.po.skin.resetJoints(); } catch {}
            return true;
          };

          if (ac.phase === 'fetching_compost') {
            if (moveActorOutside(compostPos.x, compostPos.z + 1.15, '♻️ Pegando adubo', 3.0, 'compost')) {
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
            if (moveActorOutside(stockPos.x, stockPos.z + 1.18, '📦 Levando ao Estoque!', 3.0, 'stock')) {
              setActorBubble(careActor, '📦 Guardado no Estoque!', 'speech');
              const finished = cmd;
              cleanupCareScene();
              onCareCompleteRef.current?.(finished);
            }
          } else if (ac.phase === 'carrying_to_compost') {
            if (moveActorOutside(compostPos.x, compostPos.z + 1.15, '♻️ Levando à Composteira!', 3.0, 'compost')) {
              setActorBubble(careActor, '♻️ Depositado na Composteira!', 'speech');
              const finished = cmd;
              cleanupCareScene();
              onCareCompleteRef.current?.(finished);
            }
          }
        } else if (cmd.kind === 'deliver_staging') {
          const moveActorBorder = (gx: number, gz: number, bubbleText: string, spd = 2.9, ignoreTag?: string) => {
            const otherHuman = careActor === farmerActor
              ? (caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null)
              : (farmerActor && farmerActor.g.visible ? { x: farmerActor.g.position.x, z: farmerActor.g.position.z } : null);
            const res = advanceFluidHumanRoute(careActor, gx, gz, spd, dt, t, 0.34, ignoreTag, otherHuman);
            if (!res.arrived) {
              if (Math.hypot(res.dx, res.dz) > 0.02) {
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(res.dx, res.dz), 0.18);
                careActor.g.rotation.y = careActor.yaw;
                careActor.phase += dt * 7.5;
                applyWalkArmPose(careActor, Math.sin(careActor.phase) * 0.68, careActor === farmerActor);
              }
              setActorBubble(careActor, bubbleText, 'speech');
              return false;
            }
            try { careActor.po.skin.resetJoints(); } catch {}
            return true;
          };

          const bx = borderBasePos.x + 0.4;
          const bz = borderBasePos.z + 0.4;
          const nearW = allWaterPositions.length > 0 ? nearestPos(allWaterPositions, bx, bz) : waterPos;
          const nearF = allFoodPositions.length > 0 ? nearestPos(allFoodPositions, bx, bz) : foodPos;
          const nearH = allHayPositions.length > 0 ? nearestPos(allHayPositions, bx, bz) : hayPos;
          const nearS = allStockPositions.length > 0 ? nearestPos(allStockPositions, bx, bz) : stockPos;
          const destTarget =
            cmd.destMode === 'stock'
              ? { x: nearS.x, z: nearS.z + 1.18, lbl: '📦 Levando caixote da borda para o Armazém!' }
              : cmd.stagingKind === 'water_bucket'
                ? { x: nearW.x - 0.8, z: nearW.z + 0.92, lbl: '💧 Levando água da borda ao bebedouro mais próximo!' }
                : cmd.stagingKind === 'hay_bale'
                  ? { x: nearH.x - 0.9, z: nearH.z + 0.6, lbl: '🌾 Levando fardo de palha ao abrigo mais próximo!' }
                  : { x: nearF.x, z: nearF.z + 0.95, lbl: '🍽️ Levando comida da borda ao cocho mais próximo!' };

          if (ac.phase === 'walking_to_border') {
            if (moveActorBorder(bx, bz, `📦 Buscando ${cmd.title} na borda!`)) {
              while (careActor.heldItemGroup.children.length > 0) careActor.heldItemGroup.remove(careActor.heldItemGroup.children[0]);
              if (cmd.stagingKind === 'water_bucket') {
                careActor.heldItemGroup.add(createHeldBucketMesh('water'));
              } else {
                const col = cmd.stagingKind === 'hay_bale' ? 0xd4a017 : 0xc28a49;
                careActor.heldItemGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.34), new THREE.MeshStandardMaterial({ color: col, roughness: 0.88 })));
              }
              ac.phase = 'carrying_to_dest';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'carrying_to_dest') {
            if (moveActorBorder(destTarget.x, destTarget.z, destTarget.lbl, 2.8, cmd.destMode === 'stock' ? 'stock' : cmd.stagingKind === 'water_bucket' ? 'water' : cmd.stagingKind === 'hay_bale' ? 'hay' : 'food')) {
              ac.phase = 'applying_delivery';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'applying_delivery') {
            setActorBubble(careActor, cmd.destMode === 'stock' ? '📦 Guardado no Armazém!' : cmd.stagingKind === 'water_bucket' ? '💧 Despejando no bebedouro!' : cmd.stagingKind === 'hay_bale' ? '🌾 Espalhando palha nova!' : '🍽️ Abastecendo o cocho!', 'speech');
            careActor.domArm.rotation.x = -0.9 + Math.sin(t * 9) * 0.25;
            if (ac.elapsed >= 0.95) {
              if (cmd.destMode !== 'stock' && cmd.hasSurplus && hasStock && (cmd.stagingKind === 'ration_bag' || cmd.stagingKind === 'fruit_crate')) {
                ac.phase = 'carrying_surplus_stock';
                ac.elapsed = 0;
              } else {
                const finished = cmd;
                cleanupCareScene();
                onCareCompleteRef.current?.(finished);
              }
            }
          } else if (ac.phase === 'carrying_surplus_stock') {
            if (moveActorBorder(stockPos.x, stockPos.z + 1.18, '📦 Guardando a sobra no Armazém!', 2.9, 'stock')) {
              setActorBubble(careActor, '📦 Sobra guardada no Armazém!', 'speech');
              const finished = cmd;
              cleanupCareScene();
              onCareCompleteRef.current?.(finished);
            }
          }
        } else if (cmd.kind === 'refill_water') {
          const moveActorWater = (gx: number, gz: number, bubbleText: string, spd = 2.8, ignoreTag?: string) => {
            const otherHuman = careActor === farmerActor
              ? (caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null)
              : (farmerActor && farmerActor.g.visible ? { x: farmerActor.g.position.x, z: farmerActor.g.position.z } : null);
            const res = advanceFluidHumanRoute(careActor, gx, gz, spd, dt, t, 0.34, ignoreTag, otherHuman);
            if (!res.arrived) {
              if (Math.hypot(res.dx, res.dz) > 0.02) {
                careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(res.dx, res.dz), 0.18);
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

          if (ac.phase === 'walking_border_water') {
            if (moveActorWater(borderBasePos.x + 0.4, borderBasePos.z + 0.4, '🪣 Buscando balde d\'água na borda!')) {
              while (careActor.heldItemGroup.children.length > 0) careActor.heldItemGroup.remove(careActor.heldItemGroup.children[0]);
              careActor.heldItemGroup.add(createHeldBucketMesh('water'));
              ac.phase = 'carrying_to_trough';
              ac.elapsed = 0;
            }
          } else if (ac.phase === 'walking_pump') {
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
              const otherHuman = careActor === farmerActor
                ? (caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null)
                : (farmerActor && farmerActor.g.visible ? { x: farmerActor.g.position.x, z: farmerActor.g.position.z } : null);
              const res = advanceFluidHumanRoute(careActor, gx, gz, spd, dt, t, 0.34, ignoreTag, otherHuman);
              if (!res.arrived) {
                if (Math.hypot(res.dx, res.dz) > 0.02) {
                  careActor.yaw = lerpAngle(careActor.yaw, Math.atan2(res.dx, res.dz), 0.18);
                  careActor.g.rotation.y = careActor.yaw;
                  careActor.phase += dt * 7.5;
                  const a = Math.sin(careActor.phase) * 0.68;
                  applyWalkArmPose(careActor, a, careActor === farmerActor);
                }
                return false;
              }
              try { careActor.po.skin.resetJoints(); } catch {}
              return true;
            };

            const walkNearPet = (spd = 2.7) => {
              const dToPet = Math.hypot(pet.g.position.x - careActor.g.position.x, pet.g.position.z - careActor.g.position.z);
              if (dToPet <= 1.42 || ac.elapsed > 8.5) {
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

                if ((arrivedF && arrivedP) || ac.elapsed > 11.0) {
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

                if ((arrivedF && arrivedP) || ac.elapsed > 11.0) {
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
          const porchSpotW = toBarnWorld(0, 2.25);
          const doorInSpotW = toBarnWorld(0, 0.35);
          const porchX = porchSpotW.x;
          const porchZ = porchSpotW.z;
          const doorInX = doorInSpotW.x;
          const doorInZ = doorInSpotW.z;

          const clearHeldProps = () => {
            while (farmerActor!.heldItemGroup.children.length > 0) {
              farmerActor!.heldItemGroup.remove(farmerActor!.heldItemGroup.children[0]);
            }
            farmerActor!.morningProp = undefined;
          };

          const setFarmerOutfitVis = (isWork: boolean, isNightPajama = false) => {
            workOutfitRef.current = isWork;
            const wg = workOutfitGroupRef.current;
            if (wg) {
              wg.nightPajama = isNightPajama;
              wg.hat.visible = isWork && !isNightPajama;
              wg.apron.visible = isWork && !isNightPajama;
              wg.fork.visible = isWork && !isNightPajama;
              wg.pajama.forEach(pm => { pm.visible = isNightPajama; });
              wg.sleepyFace.visible = isNightPajama;
            }
            onAutoOutfitChangeRef.current?.(isWork);
          };

          const walkAlongBarnRoute = (gx: number, gz: number, spd = 2.5) => {
            const barnIgnore = (farmerActor!.houseState === 'entering_door' || farmerActor!.houseState === 'exiting_door') ? 'barn' : undefined;
            const carePos = caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null;
            const res = advanceFluidHumanRoute(
              farmerActor!,
              gx,
              gz,
              spd * moodWorkSpeedRef.current,
              dt,
              t,
              0.30,
              barnIgnore,
              carePos
            );
            if (!res.arrived) {
              if (Math.hypot(res.dx, res.dz) > 0.02) {
                farmerActor!.yaw = lerpAngle(farmerActor!.yaw, Math.atan2(res.dx, res.dz), 0.18);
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

          const nightWakeActive = sleepVisualNow.nightWakeActivity !== 'none' || realNowMs < nightWakeUntilMs;
          const farmerBusyWithWork =
            farmerActor.mode === 'clean_poop' ||
            farmerActor.mode === 'carry_poop_compost' ||
            farmerActor.mode === 'fork' ||
            farmerActor.mode === 'feed' ||
            farmerActor.mode === 'pet_interact' ||
            farmerActor.mode === 'farm_tend_water' ||
            farmerActor.mode === 'farm_tend_till';
          // Dispara ida para a casinha depois das 20h00 (aguardando concluir tarefa em andamento para não deixar nada pela metade!)
          if (farmerRoutine.shouldBeInHouse && !farmerBusyWithWork && farmerActor.mode !== 'night_door_complaint' && !nightWakeActive && farmerActor.houseState === 'outside') {
            clearHeldProps();
            farmerActor.changingToCasual = undefined;
            farmerActor.houseState = 'walking_to_door';
            farmerActor.mode = 'going_home';
            farmerActor.doorTimer = 0;
            farmerActor.speechLine = 'Hora de dormir! 🥱';
          }
          const curBrDate = new Date(realNowMs - 3 * 3600000).toISOString().slice(0, 10);
          if (farmerActor.morningDateKey !== curBrDate) {
            farmerActor.morningDateKey = curBrDate;
            farmerActor.morningDidCoffee = false;
            farmerActor.morningDidExercise = false;
            farmerActor.morningDidBook = false;
          }

          // Acorda ao amanhecer (rotina realista dentro de casa de pijama -> higiene -> troca de roupa -> assobia/resmunga -> sai) ou breve despertar noturno (NUNCA dispara quando está só descansando em casa de dia via house_chill!)
          if ((!farmerRoutine.shouldBeInHouse || nightWakeActive) && farmerActor.houseState === 'inside' && farmerActor.mode !== 'house_chill') {
            const isDawnWake = !farmerRoutine.shouldBeInHouse;
            if (isDawnWake) {
              nightDoorStage = 'sleeping';
              nightDoorLightsOn = true;
              setFarmerOutfitVis(false, true);
              onFarmerSleepResumedRef.current?.();
              prefetchAiMorningSpeech({
                moodScore: moodScoreRef.current,
                ownerGender,
                petsCount: petGroups.filter(x => !x.dead && !x.isNeighborStray).length,
                hasRooster: hasRoosterLive,
              });
              const seq = buildMorningWakeSequence(moodScoreRef.current, ownerGender);
              farmerActor.wakeQueue = seq;
              farmerActor.wakeIdx = 0;
              farmerActor.wakeTimer = seq[0]?.duration ?? 2.4;
              farmerActor.houseState = 'waking_inside';
              farmerActor.mode = 'inside_house';
              farmerActor.doorTimer = 0;
              farmerActor.g.visible = false;
              setBarnBubble(seq[0]?.text || '🥱 *Espreguiçando...*');
            } else {
              farmerActor.houseState = 'exiting_door';
              farmerActor.mode = 'night_door_complaint';
              farmerActor.doorTimer = 0;
              farmerActor.g.visible = true;
              farmerActor.g.position.set(doorInX, 0, doorInZ);
              setFarmerOutfitVis(false, true);
              nightWakeUntilMs = Math.max(nightWakeUntilMs, realNowMs + 18000);
              farmerActor.speechLine = sleepVisualNow.nightWakeActivity === 'water'
                ? '🥤 Sede de madrugada...'
                : '🌙 Perdi o sono, vou esticar as pernas na varanda...';
            }
          }

          if (farmerActor.houseState === 'inside') {
            farmerActor.g.visible = false;
            setActorBubble(farmerActor, null, 'thought');
            if (farmerActor.mode === 'house_chill' && !farmerRoutine.shouldBeInHouse) {
              farmerActor.timer -= dt;
              farmerActor.actionElapsed = (farmerActor.actionElapsed || 0) - dt;
              if (farmerActor.actionElapsed <= 0 || !farmerActor.speechLine) {
                farmerActor.speechLine = pickOwnerHouseActivity(moodScoreRef.current, ownerGender);
                farmerActor.actionElapsed = 7.5;
              }
              setBarnBubble(farmerActor.speechLine);
              if (farmerActor.timer <= 0 || !caretakerSupervising) {
                setBarnBubble(null);
                farmerActor.houseState = 'exiting_door';
                farmerActor.mode = 'exiting_home';
                farmerActor.doorTimer = 0;
                farmerActor.g.visible = true;
                farmerActor.g.position.set(doorInX, 0, doorInZ);
                farmerActor.speechLine = 'Voltando pra dar uma volta fora! ☀️🌿';
              }
            }
          } else if (farmerActor.houseState === 'waking_inside') {
            farmerActor.g.visible = false;
            setActorBubble(farmerActor, null, 'thought');
            const wq = farmerActor.wakeQueue || [];
            const wi = farmerActor.wakeIdx || 0;
            farmerActor.wakeTimer = (farmerActor.wakeTimer || 0) - dt;
            if (wq[wi]) {
              setBarnBubble(wq[wi].text);
            }
            if ((farmerActor.wakeTimer || 0) <= 0) {
              const nextIdx = wi + 1;
              if (nextIdx < wq.length) {
                farmerActor.wakeIdx = nextIdx;
                farmerActor.wakeTimer = wq[nextIdx].duration;
                setBarnBubble(wq[nextIdx].text);
              } else {
                setBarnBubble(null);
                setFarmerOutfitVis(workOutfitRef.current, false);
                farmerActor.houseState = 'exiting_door';
                farmerActor.mode = 'exiting_home';
                farmerActor.doorTimer = 0;
                farmerActor.g.visible = true;
                farmerActor.g.position.set(doorInX, 0, doorInZ);
                farmerActor.speechLine = pickFarmerGreeting(getLivingRanchPetRefs(), hasRoosterLive, true, moodScoreRef.current);
              }
            }
          } else if (farmerActor.houseState === 'walking_to_door') {
            setActorBubble(farmerActor, farmerActor.speechLine || 'Indo para casa... 🏡', 'speech');
            const bdx = farmerActor.g.position.x - houseOv.x;
            const bdz = farmerActor.g.position.z - barnZ;
            const bLx = bdx * cosHRef - bdz * sinHRef;
            const bLz = bdx * sinHRef + bdz * cosHRef;
            const doorApproach = (showLegacyBarn && bLz < 1.55)
              ? toBarnWorld(bLx < 0 ? -2.85 : 2.85, 2.25)
              : { x: porchX, z: porchZ };
            if (walkAlongBarnRoute(doorApproach.x, doorApproach.z, 2.5) && doorApproach.x === porchX && doorApproach.z === porchZ) {
              farmerActor.houseState = 'entering_door';
              farmerActor.doorTimer = 0;
            }
          } else if (farmerActor.houseState === 'entering_door') {
            farmerActor.doorTimer += dt;
            const returningPajama = Boolean(workOutfitGroupRef.current?.nightPajama);
            setActorBubble(
              farmerActor,
              returningPajama
                ? '😠 Voltando pra cama, mas o sono já foi...'
                : farmerActor.changingToCasual === 'to_casual'
                  ? 'Vou vestir roupa comum! 👕'
                  : farmerActor.changingToCasual === 'to_work'
                    ? 'Vestindo roupa da roça! 🧑‍🌾'
                    : farmerActor.mode === 'house_chill'
                      ? (farmerActor.speechLine || 'Entrando em casa um pouco... 🏡')
                      : 'Boa noite! 🌙',
              'speech'
            );
            if (farmerActor.doorTimer > 0.45) {
              if (walkAlongBarnRoute(doorInX, doorInZ, 2.4) || farmerActor.doorTimer > 2.6) {
                if (farmerActor.changingToCasual) {
                  farmerActor.houseState = 'changing_inside';
                  farmerActor.doorTimer = 0;
                  farmerActor.g.visible = false;
                  setActorBubble(farmerActor, null, 'thought');
                } else {
                  const wasHouseChill = farmerActor.mode === 'house_chill';
                  farmerActor.houseState = 'inside';
                  if (!wasHouseChill) {
                    farmerActor.mode = 'inside_house';
                  } else {
                    farmerActor.timer = 32 + Math.random() * 20;
                    farmerActor.actionElapsed = 0;
                    farmerActor.speechLine = undefined;
                  }
                  farmerActor.g.visible = false;
                  setActorBubble(farmerActor, null, 'thought');
                  if (returningPajama) {
                    nightDoorStage = 'cooling_down_lit';
                    nightDoorStageTimer = 50.0;
                    nightDoorLightsOn = true;
                    setBarnBubble('😠 Agora vai demorar pra pegar no sono...');
                  }
                }
              }
            }
          } else if (farmerActor.houseState === 'changing_inside') {
            farmerActor.doorTimer += dt;
            farmerActor.g.visible = false;
            setBarnBubble('👕 Trocando de roupa...');
            if (farmerActor.doorTimer >= 1.15) {
              const toCasual = farmerActor.changingToCasual === 'to_casual';
              setFarmerOutfitVis(!toCasual, false);
              farmerActor.autoSwappedCasual = toCasual;
              farmerActor.changingToCasual = undefined;
              farmerActor.houseState = 'exiting_door';
              farmerActor.mode = 'exiting_home';
              farmerActor.doorTimer = 0;
              farmerActor.g.visible = true;
              farmerActor.g.position.set(doorInX, 0, doorInZ);
              farmerActor.speechLine = toCasual ? 'Bem mais à vontade! 😎👕' : 'Pronto pra lida! 💪🧑‍🌾';
            }
          } else if (farmerActor.houseState === 'exiting_door') {
            farmerActor.doorTimer += dt;
            setActorBubble(farmerActor, farmerActor.speechLine || pickFarmerGreeting(getLivingRanchPetRefs(), hasRoosterLive, true, moodScoreRef.current), 'speech');
            if (farmerActor.doorTimer > 0.45) {
              const wasNightDoor = farmerActor.mode === 'night_door_complaint';
              // Caminha diretamente pela porta até a varanda sem teleportar para dentro do cercado!
              if (walkAlongBarnRoute(porchX, porchZ, wasNightDoor ? 1.85 : 2.6) || farmerActor.doorTimer > 2.8) {
                farmerActor.houseState = 'outside';
                if (wasNightDoor) {
                  farmerActor.mode = 'night_door_complaint';
                  farmerActor.timer = 15.0;
                  farmerActor.tx = porchX;
                  farmerActor.tz = porchZ;
                } else {
                  setFarmerOutfitVis(workOutfitRef.current, false);
                  farmerActor.mode = caretakerSupervising ? 'observe_watch' : farmerRoutine.isMorningChill ? (!farmerActor.morningDidCoffee ? 'morning_coffee' : 'morning_stroll') : 'stroll';
                  farmerActor.timer = 0.2;
                  farmerActor.tx = caretakerSupervising ? (-half - 2.1) : porchX;
                  farmerActor.tz = caretakerSupervising ? 0.8 : (porchZ + 0.6);
                  farmerActor.speechLine = farmerActor.speechLine || undefined;
                }
              }
            }
          } else if (farmerActor.mode === 'night_door_complaint') {
            // Fica na varanda em frente à porta de pijama, sonolento e resmungando, sem ir para o curral nem trabalhar!
            clearHeldProps();
            farmerActor.g.position.y = 0;
            try { farmerActor.po.skin.resetJoints(); } catch {}
            farmerActor.yaw = lerpAngle(farmerActor.yaw, houseOv.rot || 0, 0.14);
            farmerActor.g.rotation.y = farmerActor.yaw;
            farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.4) * 0.28;
            farmerActor.timer -= dt;
            const grumbleText = farmerActor.timer > 10
              ? (farmerActor.speechLine || '😡 Que hora de bater na porta!')
              : farmerActor.timer > 5
                ? (nightDoorWasDreaming ? '😠 Meu sonho já era... tô exausto!' : '😒 Olhando pra ver quem era... ninguém!')
                : '🥱 Vou tentar voltar a dormir...';
            setActorBubble(farmerActor, grumbleText, 'speech');
            if (farmerActor.timer <= 0 && realNowMs >= nightWakeUntilMs) {
              farmerActor.houseState = 'walking_to_door';
              farmerActor.mode = 'going_home';
              farmerActor.doorTimer = 0;
              farmerActor.speechLine = '😠 Voltando pra cama...';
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
          } else if (farmerRoutine.isMorningChill && !farmerBusyWithWork) {
            // Primeiros 30 min após acordar: rotina coerente e sem repetição robótica (café 1x, alongamento 1x, leitura 1x, caminhadas calmas pelo rancho)
            farmerActor.timer -= dt;
            const chillModes: FarmerMode[] = ['morning_coffee', 'morning_reading', 'morning_exercise', 'morning_stroll'];
            if (farmerActor.timer <= 0 || !chillModes.includes(farmerActor.mode)) {
              clearHeldProps();
              let nextM: FarmerMode = 'morning_stroll';
              if (!farmerActor.morningDidCoffee) {
                nextM = 'morning_coffee';
                farmerActor.morningDidCoffee = true;
              } else if (!farmerActor.morningDidExercise && Math.random() < 0.55) {
                nextM = 'morning_exercise';
                farmerActor.morningDidExercise = true;
              } else if (!farmerActor.morningDidBook && Math.random() < 0.65) {
                nextM = 'morning_reading';
                farmerActor.morningDidBook = true;
              } else if (!farmerActor.morningDidExercise) {
                nextM = 'morning_exercise';
                farmerActor.morningDidExercise = true;
              } else if (!farmerActor.morningDidBook) {
                nextM = 'morning_reading';
                farmerActor.morningDidBook = true;
              } else {
                nextM = 'morning_stroll';
              }
              farmerActor.mode = nextM;
              if (nextM === 'morning_coffee') {
                farmerActor.timer = 22.0 + Math.random() * 8.0;
                farmerActor.tx = porchX + 1.1;
                farmerActor.tz = porchZ + 0.5;
                const mug = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), new THREE.MeshStandardMaterial({ color: 0xfef3c7 }));
                farmerActor.heldItemGroup.add(mug);
                farmerActor.morningProp = 'coffee';
              } else if (nextM === 'morning_reading') {
                farmerActor.timer = 26.0 + Math.random() * 10.0;
                farmerActor.tx = houseOv.x + 3.2;
                farmerActor.tz = porchZ + 0.9;
                const book = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: 0x3b82f6 }));
                farmerActor.heldItemGroup.add(book);
                farmerActor.morningProp = 'book';
              } else if (nextM === 'morning_exercise') {
                farmerActor.timer = 22.0 + Math.random() * 8.0;
                farmerActor.tx = houseOv.x - 2.6;
                farmerActor.tz = porchZ + 1.3;
              } else {
                const spots = [
                  { x: hasPen ? -half - 2.2 : -3.0, z: 2.5 },
                  { x: hortaCenterX - 2.2, z: hortaCenterZ + 1.2 },
                  { x: stockPos.x + 1.3, z: stockPos.z + 1.6 },
                  { x: porchX - 1.5, z: porchZ + 1.5 },
                ];
                const pick = spots[Math.floor(Math.random() * spots.length)];
                farmerActor.timer = 16.0 + Math.random() * 10.0;
                farmerActor.tx = pick.x;
                farmerActor.tz = pick.z;
              }
            }
            const arrivedChill = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 2.25);
            if (!arrivedChill) {
              setActorBubble(
                farmerActor,
                farmerActor.mode === 'morning_coffee' ? '☕' : farmerActor.mode === 'morning_reading' ? '📖' : farmerActor.mode === 'morning_exercise' ? '💪' : '🌿',
                'thought'
              );
            } else {
              farmerActor.yaw = lerpAngle(farmerActor.yaw, 0, 0.12);
              farmerActor.g.rotation.y = farmerActor.yaw;
              farmerActor.g.position.y = 0;
              if (farmerActor.mode === 'morning_coffee') {
                farmerActor.domArm.rotation.x = -0.85 + Math.sin(t * 2.2) * 0.3;
                farmerActor.heldItemGroup.rotation.x = -farmerActor.domArm.rotation.x * 0.85;
                setActorBubble(farmerActor, moodScoreRef.current < 0 ? 'Tomando café pra ver se o humor melhora... ☕' : 'Café da manhã quentinho! ☕🥐', 'speech');
              } else if (farmerActor.mode === 'morning_reading') {
                farmerActor.domArm.rotation.x = -0.95;
                farmerActor.offArm.rotation.x = -0.85;
                farmerActor.heldItemGroup.rotation.x = 0.75;
                farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.6) * 0.18;
                setActorBubble(farmerActor, 'Lendo um pouco antes da lida 📖', 'speech');
              } else if (farmerActor.mode === 'morning_exercise') {
                const ex = Math.sin(t * 5.8);
                farmerActor.po.skin.rightArm.rotation.z = -0.55 - Math.abs(ex) * 1.5;
                farmerActor.po.skin.leftArm.rotation.z = 0.55 + Math.abs(ex) * 1.5;
                farmerActor.g.position.y = Math.abs(ex) * 0.11;
                setActorBubble(farmerActor, 'Alongando para começar bem o dia! 💪', 'speech');
              } else {
                farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.1) * 0.28;
                setActorBubble(farmerActor, moodScoreRef.current < 0 ? null : 'Curtindo o ar fresco da manhã 🌿☀️', 'thought');
              }
            }
          } else if (farmerRoutine.isLunchBreak && !farmerBusyWithWork) {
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
          } else if (caretakerSupervising && !farmerBusyWithWork) {
            // Cuidador trabalhando: dono usa roupa comum (sem repetir entrada na casa ao recarregar!), responde ao cuidador e faz atividades variadas no rancho e em casa
            if (workOutfitRef.current) {
              clearHeldProps();
              farmerActor.g.position.y = 0;
              farmerActor.changingToCasual = 'to_casual';
              farmerActor.houseState = 'walking_to_door';
              farmerActor.mode = 'going_home';
              farmerActor.doorTimer = 0;
              farmerActor.speechLine = 'O cuidador assumiu! Vou ficar à vontade 👕';
            } else {
              // Responde SOMENTE se o cuidador falou algo direcionado ao avatar enquanto ele estava próximo e olhando!
              const cSpeechNow = caretakerActor?.g.visible && caretakerActor.activeBubbleKind === 'speech' ? caretakerActor.activeBubbleText : null;
              const canPolitelyReply = farmerActor.mode === 'observe_watch' || farmerActor.mode === 'observe_stroll';
              const replyCdOk = !farmerActor.lastReplyAtMs || (realNowMs - farmerActor.lastReplyAtMs >= 55000);
              const dCareReply = caretakerActor
                ? Math.hypot(caretakerActor.g.position.x - farmerActor.g.position.x, caretakerActor.g.position.z - farmerActor.g.position.z)
                : 999;
              const ownerFacingCareReply = Boolean(
                caretakerActor &&
                dCareReply > 0.01 &&
                (Math.sin(farmerActor.yaw) * ((caretakerActor.g.position.x - farmerActor.g.position.x) / dCareReply) +
                  Math.cos(farmerActor.yaw) * ((caretakerActor.g.position.z - farmerActor.g.position.z) / dCareReply)) >= 0.35
              );
              if (
                caretakerActor &&
                caretakerActor.speechDirectedToOwner &&
                cSpeechNow &&
                canPolitelyReply &&
                replyCdOk &&
                ownerFacingCareReply &&
                caretakerActor.taskKind !== 'break_active' &&
                cSpeechNow !== farmerActor.lastCaretakerBubbleSpoken &&
                dCareReply <= 4.8
              ) {
                farmerActor.lastCaretakerBubbleSpoken = cSpeechNow;
                farmerActor.lastReplyAtMs = realNowMs;
                clearHeldProps();
                farmerActor.mode = 'reply_caretaker';
                farmerActor.timer = 3.2;
                farmerActor.replyTargetX = caretakerActor.g.position.x;
                farmerActor.replyTargetZ = caretakerActor.g.position.z;
                farmerActor.replySpeechLine = pickOwnerReplyToCaretaker(
                  workingC?.name || 'Cuidador',
                  moodScoreRef.current,
                  cSpeechNow
                );
              }

              farmerActor.timer -= dt;
              const obsModes: FarmerMode[] = [
                'observe_watch', 'observe_stroll', 'observe_coffee', 'observe_book',
                'observe_exercise', 'house_chill', 'farm_tend_water', 'farm_tend_till',
                'land_survey', 'reply_caretaker',
              ];
              const fLocPen = hasPen ? worldToPenLocal(farmerActor.g.position.x, farmerActor.g.position.z) : { lx: 0, lz: 0 };
              const insideNow = hasPen && fLocPen.lx > -half + 0.05 && fLocPen.lx < half - 0.05 && Math.abs(fLocPen.lz) < half - 0.05;
              if (farmerActor.timer <= 0 || !obsModes.includes(farmerActor.mode) || insideNow) {
                clearHeldProps();
                const slotsNow = (cropSlotsRef.current || []).slice(0, activeHortaCount);
                const unwateredSlot = hasHorta ? slotsNow.find(sl => sl.state === 'planted' && !sl.watered) : undefined;
                const rawSlot = hasHorta ? slotsNow.find(sl => sl.state === 'raw') : undefined;
                const lastObs = farmerActor.lastObserveMode;
                const canHouseChill = !farmerActor.lastHouseChillAt || (realNowMs - farmerActor.lastHouseChillAt > 105000);
                const canFarmTend = !farmerActor.lastFarmTendAt || (realNowMs - farmerActor.lastFarmTendAt > 75000);

                // Lista ponderada de atividades variadas com anti-repetição e cooldown para casa/horta
                const candidates: FarmerMode[] = ['observe_stroll', 'land_survey'];
                if (lastObs !== 'observe_stroll') candidates.push('observe_stroll');
                if (lastObs !== 'land_survey') candidates.push('land_survey');
                if (lastObs !== 'observe_book') candidates.push('observe_book');
                if (lastObs !== 'observe_watch') candidates.push('observe_watch');
                if (lastObs !== 'observe_exercise' && Math.random() < 0.45) candidates.push('observe_exercise');
                if (!farmerActor.morningDidCoffee && lastObs !== 'observe_coffee') candidates.push('observe_coffee');
                if (canHouseChill && lastObs !== 'house_chill') candidates.push('house_chill');
                if (hasHorta && canFarmTend && (unwateredSlot || rawSlot) && lastObs !== 'farm_tend_water' && lastObs !== 'farm_tend_till') {
                  candidates.push(unwateredSlot ? 'farm_tend_water' : 'farm_tend_till');
                }

                let nextObs = candidates[Math.floor(Math.random() * candidates.length)] || 'observe_stroll';
                if (nextObs === lastObs && candidates.length > 1) {
                  const others = candidates.filter(m => m !== lastObs);
                  nextObs = others[Math.floor(Math.random() * others.length)];
                }
                if (nextObs === 'farm_tend_water' && unwateredSlot) {
                  farmerActor.tendSlotIndex = unwateredSlot.index;
                  farmerActor.lastFarmTendAt = realNowMs;
                } else if (nextObs === 'farm_tend_till' && rawSlot) {
                  farmerActor.tendSlotIndex = rawSlot.index;
                  farmerActor.lastFarmTendAt = realNowMs;
                }
                if (nextObs === 'observe_coffee') farmerActor.morningDidCoffee = true;

                farmerActor.lastObserveMode = nextObs;
                farmerActor.mode = nextObs;
                farmerActor.actionElapsed = 0;

                const approxHa = Math.max(0.5, Number(((ownedHalfMeters * ownedHalfMeters) / 500).toFixed(1)));
                if (nextObs === 'house_chill') {
                  farmerActor.lastHouseChillAt = realNowMs;
                  prefetchAiOwnerThought({ kind: 'house', moodScore: moodScoreRef.current, ownerGender, hectares: approxHa, caretakerName: workingC?.name });
                  farmerActor.houseState = 'walking_to_door';
                  farmerActor.doorTimer = 0;
                  farmerActor.timer = 35 + Math.random() * 20;
                  farmerActor.speechLine = 'Vou fazer umas coisas lá dentro! 🏡☕';
                } else if ((nextObs === 'farm_tend_water' || nextObs === 'farm_tend_till') && farmerActor.tendSlotIndex !== undefined) {
                  const sp = slotWorld(farmerActor.tendSlotIndex);
                  farmerActor.tx = sp.x + 0.72;
                  farmerActor.tz = sp.z + 0.65;
                  farmerActor.timer = 18;
                  if (nextObs === 'farm_tend_water') {
                    farmerActor.heldItemGroup.add(createHeldBucketMesh('water'));
                    farmerActor.morningProp = 'water';
                  }
                } else if (nextObs === 'land_survey') {
                  prefetchAiOwnerThought({ kind: 'land', moodScore: moodScoreRef.current, ownerGender, hectares: approxHa, caretakerName: workingC?.name });
                  const maxR = Math.max(8, ownedHalfMeters - 2.4);
                  const ang = Math.random() * Math.PI * 2;
                  const distSurvey = Math.max(half + 2.8, maxR * (0.45 + Math.random() * 0.45));
                  const candX = Math.max(-maxR, Math.min(maxR, Math.cos(ang) * distSurvey));
                  const candZ = Math.max(-maxR, Math.min(maxR, Math.sin(ang) * distSurvey));
                  const safeLand = resolveStaticCollision(candX, candZ, 0.45, true, undefined, undefined, candX, candZ);
                  farmerActor.tx = safeLand.x;
                  farmerActor.tz = safeLand.z;
                  farmerActor.timer = 18 + Math.random() * 10;
                  farmerActor.speechLine = pickOwnerLandSurveyLine(approxHa, moodScoreRef.current);
                } else {
                  farmerActor.timer = nextObs === 'observe_stroll' ? (16 + Math.random() * 10) : (18 + Math.random() * 12);
                  if (hasPen) {
                    const southSpot = nextObs === 'observe_stroll' ? Math.random() < 0.65 : Math.random() < 0.45;
                    farmerActor.tx = southSpot ? (-half * 0.4 + Math.random() * half * 0.9) : (-half - 1.75 - Math.random() * 1.5);
                    farmerActor.tz = southSpot ? (half + 1.65 + Math.random() * 1.2) : (-2.0 + Math.random() * 5.0);
                  } else {
                    farmerActor.tx = -3.0 + Math.random() * 6.0;
                    farmerActor.tz = barnZ + 2.5 + Math.random() * 2.0;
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
              }

              if (farmerActor.mode === 'reply_caretaker') {
                const rx = farmerActor.replyTargetX ?? (caretakerActor ? caretakerActor.g.position.x : 0);
                const rz = farmerActor.replyTargetZ ?? (caretakerActor ? caretakerActor.g.position.z : 0);
                const dToC = Math.hypot(rx - farmerActor.g.position.x, rz - farmerActor.g.position.z);
                if (dToC > 3.6) {
                  walkAlongBarnRoute(rx + 1.35, rz + 1.15, 2.3);
                } else {
                  try { farmerActor.po.skin.resetJoints(); } catch {}
                  farmerActor.g.position.y = 0;
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(rx - farmerActor.g.position.x, rz - farmerActor.g.position.z), 0.16);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                  farmerActor.domArm.rotation.x = -0.85 + Math.sin(t * 7.5) * 0.26;
                  farmerActor.po.skin.head.rotation.x = Math.sin(t * 4.5) * 0.08;
                }
                setActorBubble(farmerActor, farmerActor.replySpeechLine || 'Combinado! 👍', 'speech');
              } else if (farmerActor.mode === 'farm_tend_water' || farmerActor.mode === 'farm_tend_till') {
                const arrivedFarm = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 2.45);
                if (!arrivedFarm) {
                  setActorBubble(farmerActor, farmerActor.mode === 'farm_tend_water' ? '💧 Indo regar a horta...' : '🪴 Indo arar a terra...', 'thought');
                } else {
                  farmerActor.actionElapsed += dt;
                  const sIdx = farmerActor.tendSlotIndex ?? 0;
                  const sp = slotWorld(sIdx);
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(sp.x - farmerActor.g.position.x, sp.z - farmerActor.g.position.z), 0.18);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                  farmerActor.domArm.rotation.x = -0.8 + Math.sin(t * 9) * 0.35;
                  setActorBubble(farmerActor, farmerActor.mode === 'farm_tend_water' ? 'Regando as mudinhas! 💧🌱' : 'Arando e preparando o solo! 🌾🪴', 'speech');
                  if (farmerActor.actionElapsed >= 2.4) {
                    const tendKind = farmerActor.mode === 'farm_tend_water' ? 'water' : 'till';
                    onOwnerFarmTendRef.current?.(tendKind, sIdx);
                    clearHeldProps();
                    farmerActor.timer = 0;
                  }
                }
              } else if (farmerActor.mode !== 'house_chill') {
                const arrivedObs = walkAlongBarnRoute(farmerActor.tx, farmerActor.tz, 2.35);
                if (!arrivedObs) {
                  setActorBubble(
                    farmerActor,
                    farmerActor.mode === 'land_survey'
                      ? '🗺️ Explorando o terreno...'
                      : farmerActor.mode === 'observe_stroll'
                        ? '🌿'
                        : '👀',
                    'thought'
                  );
                } else {
                  farmerActor.g.position.y = 0;
                  if (farmerActor.mode === 'land_survey') {
                    farmerActor.yaw = lerpAngle(farmerActor.yaw, farmerActor.yaw + Math.sin(t * 0.45) * 0.04, 0.15);
                    farmerActor.g.rotation.y = farmerActor.yaw;
                    farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.1) * 0.36;
                    setActorBubble(farmerActor, farmerActor.speechLine || pickOwnerLandSurveyLine(Math.max(0.5, Number(((ownedHalfMeters * ownedHalfMeters) / 500).toFixed(1))), moodScoreRef.current), 'speech');
                  } else {
                    const lookTargetX = caretakerActor ? caretakerActor.g.position.x : 0;
                    const lookTargetZ = caretakerActor ? caretakerActor.g.position.z : 0;
                    farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(lookTargetX - farmerActor.g.position.x, lookTargetZ - farmerActor.g.position.z), 0.12);
                    farmerActor.g.rotation.y = farmerActor.yaw;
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
                      setActorBubble(farmerActor, 'Alongando ao ar livre 💪🌿', 'speech');
                    } else if (farmerActor.mode === 'observe_stroll') {
                      farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.1) * 0.28;
                      setActorBubble(farmerActor, 'Dando uma volta pelo sítio 🏡🌿', 'thought');
                    } else {
                      farmerActor.po.skin.head.rotation.y = Math.sin(t * 1.2) * 0.25;
                      setActorBubble(farmerActor, `Dando uma olhada no serviço de ${workingC?.name || 'quem cuida'} 👀`, 'speech');
                    }
                  }
                }
              }
            }
          } else if (farmerActor.autoSwappedCasual && !workOutfitRef.current && !visitorNameRef.current && !(workingC && careStNow?.onDuty)) {
            clearHeldProps();
            farmerActor.g.position.y = 0;
            farmerActor.changingToCasual = 'to_work';
            farmerActor.houseState = 'walking_to_door';
            farmerActor.mode = 'going_home';
            farmerActor.doorTimer = 0;
            farmerActor.speechLine = 'Cuidador saiu! Voltando pra lida 🧑‍🌾';
          } else {
            if (farmerActor.morningProp && !farmerBusyWithWork) clearHeldProps();
            farmerActor.g.position.y = 0;
            // Modo autônomo normal do fazendeiro: nunca cancela tarefa de trabalho no meio do caminho!
            const autoWorkLocked =
              farmerActor.mode === 'clean_poop' ||
              farmerActor.mode === 'carry_poop_compost' ||
              farmerActor.mode === 'fork' ||
              farmerActor.mode === 'feed' ||
              farmerActor.mode === 'pet_interact';
            if (!autoWorkLocked) farmerActor.timer -= dt;
            if (!autoWorkLocked && farmerActor.timer <= 0 && (!hasPen || farmerActor.g.position.x > -half + 0.35)) {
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
                farmerActor.timer = 12.0;
                farmerActor.speechLine = hasCompost
                  ? ['Coletando p/ composteira! ♻️', 'Levando à composteira!'][Math.floor(Math.random() * 2)]
                  : ['Limpando o cercado! 🧹', 'Deixando tudo limpo!'][Math.floor(Math.random() * 2)];
              } else if (hayMessy && hasHay) {
                const forkTarget = findClearSpotNear(hayPos.x - 0.8 * obsScale, hayPos.z - 0.6 * obsScale, 0.45, 'hay');
                farmerActor.mode = 'fork';
                farmerActor.tx = forkTarget.x;
                farmerActor.tz = forkTarget.z;
                farmerActor.timer = 8.0;
                farmerActor.speechLine = ['Arrumando a palha! 🌾', 'Cama fofinha de novo!'][Math.floor(Math.random() * 2)];
              } else if (lonelyPet) {
                const lTerms = petGenderTerms(lonelyPet);
                const lOut = hasPen && (lonelyPet.g.position.x < -half || Math.abs(lonelyPet.g.position.z) > half);
                const petSpot = findClearSpotNear(lonelyPet.g.position.x, lonelyPet.g.position.z, 0.45, 'hay', undefined, lOut);
                farmerActor.mode = 'pet_interact';
                farmerActor.targetPetId = lonelyPet.id;
                farmerActor.tx = petSpot.x;
                farmerActor.tz = petSpot.z;
                farmerActor.timer = 8.0;
                farmerActor.speechLine = [
                  `Carinho ${lTerms.toTarget}! 💚`,
                  `Estou aqui, ${lTerms.callName}!`,
                ][Math.floor(Math.random() * 2)];
              } else if (hungryPet && hasFood && foodLevelRef.current > 5) {
                const feedSpot = findClearSpotNear(foodPos.x, foodPos.z + 1.05 * obsScale, 0.45, 'food');
                farmerActor.mode = 'feed';
                farmerActor.tx = feedSpot.x;
                farmerActor.tz = feedSpot.z;
                farmerActor.timer = 8.0;
                farmerActor.speechLine = ['Repondo a ração! 🥣', 'Comida fresquinha!'][Math.floor(Math.random() * 2)];
              } else if (living.length > 0 && Math.random() < 0.55) {
                const targetPet = living[Math.floor(Math.random() * living.length)];
                const tOut = hasPen && (targetPet.g.position.x < -half || Math.abs(targetPet.g.position.z) > half);
                const petSpot = findClearSpotNear(targetPet.g.position.x, targetPet.g.position.z, 0.45, 'hay', undefined, tOut);
                farmerActor.mode = 'pet_interact';
                farmerActor.targetPetId = targetPet.id;
                farmerActor.tx = petSpot.x;
                farmerActor.tz = petSpot.z;
                farmerActor.timer = 8.0;
                farmerActor.speechLine = pickFarmerAffectionLine(targetPet, Boolean(dayNightRef.current?.isSleepingHours), visitorNameRef.current);
              } else {
                const p = placeAt();
                farmerActor.mode = 'stroll'; farmerActor.tx = p.x; farmerActor.tz = p.z; farmerActor.timer = 3.2 + Math.random() * 2.0;
                farmerActor.speechLine = undefined;
              }
            }
            const isCompostTrip = farmerActor.mode === 'carry_poop_compost';
            const interactPet = farmerActor.targetPetId ? petGroups.find(p => p.id === farmerActor!.targetPetId) : null;
            if (farmerActor.mode === 'pet_interact' && interactPet && !interactPet.dead && Math.hypot(interactPet.g.position.x - farmerActor.tx, interactPet.g.position.z - farmerActor.tz) > 1.35) {
              const pOut = hasPen && (interactPet.g.position.x < -half || Math.abs(interactPet.g.position.z) > half);
              const nextPSpot = findClearSpotNear(interactPet.g.position.x, interactPet.g.position.z, 0.45, 'hay', undefined, pOut);
              farmerActor.tx = nextPSpot.x;
              farmerActor.tz = nextPSpot.z;
            }
            const closeToTargetPet = Boolean(
              farmerActor.mode === 'pet_interact' &&
              interactPet &&
              !interactPet.dead &&
              Math.hypot(interactPet.g.position.x - farmerActor.g.position.x, interactPet.g.position.z - farmerActor.g.position.z) <= 1.48
            );
            const closeToPoop = Boolean(
              farmerActor.mode === 'clean_poop' &&
              farmerActor.targetPoop &&
              Math.hypot(farmerActor.targetPoop.x - farmerActor.g.position.x, farmerActor.targetPoop.z - farmerActor.g.position.z) <= 1.55
            );
            const fIgnoreTag = isCompostTrip ? 'compost' : farmerActor.mode === 'feed' ? 'food' : (farmerActor.mode === 'pet_interact' || farmerActor.mode === 'clean_poop' || farmerActor.mode === 'fork') ? 'hay' : undefined;
            const carePosF = caretakerActor && caretakerActor.g.visible ? { x: caretakerActor.g.position.x, z: caretakerActor.g.position.z } : null;
            const routeResF = (closeToTargetPet || closeToPoop)
              ? { arrived: true, dx: 0, dz: 0 }
              : advanceFluidHumanRoute(
                  farmerActor,
                  farmerActor.tx,
                  farmerActor.tz,
                  (isCompostTrip ? 3.85 : 3.05) * moodWorkSpeedRef.current,
                  dt,
                  t,
                  0.34,
                  fIgnoreTag,
                  carePosF
                );
            if (!routeResF.arrived) {
              if (Math.hypot(routeResF.dx, routeResF.dz) > 0.02) {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(routeResF.dx, routeResF.dz), 0.16);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.phase += dt * 7.5;
                const a = Math.sin(farmerActor.phase) * 0.65;
                applyWalkArmPose(farmerActor, a, true);
              }
              setActorBubble(farmerActor, isCompostTrip ? '♻️🪣' : farmerActor.mode === 'clean_poop' ? '🧹' : farmerActor.mode === 'fork' ? '🌾' : farmerActor.mode === 'feed' ? '🥣' : null, 'thought');
            } else {
              farmerActor.stuckTime = 0;
              farmerActor.lastGoalDist = undefined;
              farmerActor.actionElapsed += dt;
              farmerActor.curSpeed = THREE.MathUtils.lerp(farmerActor.curSpeed, 0, 0.2);
              try { farmerActor.po.skin.resetJoints(); } catch { /* noop */ }
              if (workOutfitGroupRef.current) {
                workOutfitGroupRef.current.fork.visible = workOutfitRef.current && farmerActor.heldItemGroup.children.length === 0 && !workOutfitGroupRef.current.nightPajama;
              }
              if (farmerActor.mode === 'clean_poop') {
                farmerActor.domArm.rotation.x = -0.65 + Math.sin(t * 10) * 0.55;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Recolhendo no balde! 🧹', 'speech');
                if (farmerActor.targetPoop) {
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(farmerActor.targetPoop.x - farmerActor.g.position.x, farmerActor.targetPoop.z - farmerActor.g.position.z), 0.16);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                  const idxP = poopList.indexOf(farmerActor.targetPoop);
                  if (idxP === -1) {
                    farmerActor.targetPoop = null;
                    farmerActor.mode = 'stroll';
                    farmerActor.timer = 1.6;
                  } else if (farmerActor.actionElapsed >= 0.75) {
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
                      farmerActor.timer = 15.0;
                    } else {
                      farmerActor.mode = 'stroll';
                      farmerActor.timer = 2.0;
                    }
                  }
                } else {
                  farmerActor.mode = 'stroll';
                  farmerActor.timer = 1.6;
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
                  if (workOutfitGroupRef.current) workOutfitGroupRef.current.fork.visible = workOutfitRef.current && !workOutfitGroupRef.current.nightPajama;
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
                if (hayMessy && farmerActor.actionElapsed >= 1.1) {
                  hayMessy = false;
                  onHayTidiedRef.current?.();
                }
                if (farmerActor.actionElapsed >= 1.8) {
                  farmerActor.mode = 'stroll';
                  farmerActor.timer = 2.0;
                }
              } else if (farmerActor.mode === 'feed') {
                farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(foodPos.x - farmerActor.g.position.x, foodPos.z - farmerActor.g.position.z), 0.14);
                farmerActor.g.rotation.y = farmerActor.yaw;
                farmerActor.domArm.rotation.x = -0.6 + Math.sin(t * 8) * 0.35;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Ração fresquinha! 🥣', 'speech');
                if (farmerActor.actionElapsed >= 1.6) {
                  farmerActor.mode = 'stroll';
                  farmerActor.timer = 2.0;
                }
              } else if (farmerActor.mode === 'pet_interact') {
                if (interactPet) {
                  farmerActor.yaw = lerpAngle(farmerActor.yaw, Math.atan2(interactPet.g.position.x - farmerActor.g.position.x, interactPet.g.position.z - farmerActor.g.position.z), 0.16);
                  farmerActor.g.rotation.y = farmerActor.yaw;
                }
                farmerActor.domArm.rotation.x = -0.8 + Math.sin(t * 9) * 0.25;
                setActorBubble(farmerActor, farmerActor.speechLine || 'Que fofura! 💚', 'speech');
                if (farmerActor.actionElapsed >= 1.7) {
                  farmerActor.mode = 'stroll';
                  farmerActor.timer = 2.0;
                }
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
            const cFaceRig = attachAvatarFaceRig(cPo, curCaretaker.avatarConfig);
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
            const nowMsInit = getRealUtcMs();
            const st0 = getCaretakerWorkStatus(primaryCaretaker || curCaretaker, nowMsInit);
            const liveDayKey = new Date(nowMsInit - 3 * 3600000).toISOString().slice(0, 10);
            const freshSnap = getRanchSession(sessionOwnerId);
            const savedCare = freshSnap?.caretaker;
            const snapAgeSec = freshSnap?.savedAt ? Math.max(0, (Date.now() - freshSnap.savedAt) / 1000) : 99999;
            const canResumeSameDay = Boolean(st0.onDuty && !needsIntro && savedCare && savedCare.id === curCaretaker.id && savedCare.dayKey === liveDayKey && savedCare.onboardPhase === 'done');
            const resumeExact = Boolean(canResumeSameDay && snapAgeSec < 900);
            const hiredMs0 = primaryCaretaker?.contract?.hiredAt ? Date.parse(primaryCaretaker.contract.hiredAt) : NaN;
            const pastMorningWindow = Number.isFinite(hiredMs0) && (nowMsInit - hiredMs0) > 20 * 60 * 1000;
            const resumeMidShift = Boolean(st0.onDuty && !needsIntro && !resumeExact && (canResumeSameDay || pastMorningWindow));

            const farHorizonZ = Math.max(penLimit + 38, ownedHalfMeters + 16);
            const farHorizonX = hasPen ? -half - 2.0 : -2.0;
            const midSpot = hasPen ? findClearSpotNear(Math.random() < 0.55 ? 0 : -half - 1.5, 1.4, 0.45, undefined, undefined, true) : { x: 0.8, z: 2.2 };

            let spawnX = (st0.onDuty && !needsIntro) ? (hasPen ? -half - 2.2 : -2.2) : farHorizonX;
            let spawnZ = (st0.onDuty && !needsIntro) ? (penLimit + 10) : farHorizonZ;
            let initTx = needsIntro ? (hasPen ? -half - 1.3 : -1.4) : (hasPen ? -half - 1.2 : 1.2);
            let initTz = needsIntro ? 4.2 : 2.2;
            let initYaw = Math.PI;
            let initTaskKind = needsIntro ? 'onboarding' : 'idle';
            let initTaskTimer = 1.5;
            let initTargetPetId: string | undefined;
            let initTargetSlotIndex: number | undefined;
            let initBathReturnAfter: boolean | undefined;
            let initPendingProp: 'none' | 'crate' | 'bucket_empty' | 'bucket_full' | 'bucket_poop' | undefined;
            let initSpeechLine = needsIntro
              ? pickCaretakerTaskLine('arriving_horizon', st0.personality, '', curCaretaker.gender, ownerGender)
              : (st0.onDuty ? pickCaretakerMorningLine(getLivingRanchPetRefs(), st0.isLateType, st0.personality, curCaretaker.gender, getCaretakerOverallFamiliarity(primaryCaretaker, curCaretaker, nowMsInit)) : undefined);

            if (resumeExact && savedCare) {
              spawnX = savedCare.x;
              spawnZ = savedCare.z;
              initYaw = savedCare.yaw;
              initTx = savedCare.tx;
              initTz = savedCare.tz;
              initTaskTimer = Math.max(0.2, savedCare.taskTimer || 1.5);
              initTargetPetId = savedCare.targetPetId;
              initTargetSlotIndex = savedCare.targetSlotIndex;
              initBathReturnAfter = savedCare.bathReturnAfter;
              initTaskKind = savedCare.taskKind || 'idle';
              initSpeechLine = savedCare.speechLine;
              if (savedCare.heldProp && ['crate', 'bucket_empty', 'bucket_full', 'bucket_poop'].includes(savedCare.heldProp)) {
                initPendingProp = savedCare.heldProp as any;
              }
              if (savedCare.didCheckOpenGate) caretakerDidCheckOpenGate = true;
              // Valida se o pet alvo ainda existe e está vivo ao retomar ação em andamento (usa petsRef para evitar race no carregamento)
              const needsPetKinds = ['feed_pet', 'water_pet', 'interact_pet', 'bottle_orphan', 'bath_pet_fetch', 'bath_pet_lead', 'bath_pet_scrub', 'bath_pet_return'];
              if (needsPetKinds.includes(initTaskKind)) {
                const tpRef = initTargetPetId ? petsRef.current.find(p => p.id === initTargetPetId && p.state !== 'dead') : null;
                if (!tpRef) {
                  initTaskKind = 'idle';
                  initTargetPetId = undefined;
                  initTaskTimer = 1.0;
                  initSpeechLine = undefined;
                } else if (initTaskKind === 'bath_pet_lead' || initTaskKind === 'bath_pet_scrub' || initTaskKind === 'bath_pet_return') {
                  const tpActor = petGroups.find(p => p.id === initTargetPetId && !p.dead);
                  if (tpActor) {
                    tpActor.mode = 'care_hold';
                    if (initTaskKind === 'bath_pet_scrub') tpActor.g.position.set(bathPos.x, 0, bathPos.z);
                  }
                }
              }
            } else if (resumeMidShift) {
              spawnX = midSpot.x;
              spawnZ = midSpot.z;
              initTx = midSpot.x;
              initTz = midSpot.z;
              initTaskKind = 'idle';
              initTaskTimer = 1.2;
              caretakerDidCheckOpenGate = Boolean(savedCare?.didCheckOpenGate ?? true);
              initSpeechLine = pickCaretakerTaskLine('idle', st0.personality, '', curCaretaker.gender, ownerGender, {
                pets: getLivingRanchPetRefs(),
                familiarity: getCaretakerOverallFamiliarity(primaryCaretaker, curCaretaker, nowMsInit),
                traits: curCaretaker.traits,
              });
            }

            cg.position.set(spawnX, 0, spawnZ);
            cg.rotation.y = initYaw;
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
              faceRig: cFaceRig,
              pendingHeldProp: initPendingProp,
              bubble: cBubble,
              stuckTime: 0,
              stuckSide: 1,
              onboardPhase: needsIntro ? 'horizon_approach' : 'done',
              onboardTimer: 0,
              onboardPetIds: [],
              onboardPetIdx: 0,
              pumpTimer: 0,
              tx: initTx,
              tz: initTz,
              yaw: initYaw,
              phase: 0,
              taskTimer: initTaskTimer,
              taskKind: initTaskKind,
              targetPetId: initTargetPetId,
              targetSlotIndex: initTargetSlotIndex,
              bathReturnAfter: initBathReturnAfter,
              speechLine: initSpeechLine,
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
          caretakerActor.activeBubbleText = text;
          caretakerActor.activeBubbleKind = kind;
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

        const setCaretakerProp = (kind: 'none' | 'crate' | 'bucket_empty' | 'bucket_full' | 'bucket_poop' | 'coffee_mug' | 'lunch_plate' | 'book') => {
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
          } else if (kind === 'coffee_mug') {
            const mug = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.16), new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 }));
            caretakerActor.heldItemGroup.add(mug);
          } else if (kind === 'lunch_plate') {
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.24), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }));
            const food = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.14), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85 }));
            food.position.y = 0.06;
            plate.add(food);
            caretakerActor.heldItemGroup.add(plate);
          } else if (kind === 'book') {
            const book = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.22), new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.8 }));
            caretakerActor.heldItemGroup.add(book);
          }
        };
        if (caretakerActor.pendingHeldProp) {
          setCaretakerProp(caretakerActor.pendingHeldProp);
          caretakerActor.pendingHeldProp = undefined;
        }

        const stepCaretakerAlongRoute = (gx: number, gz: number, spd: number) => {
          if (!caretakerActor) return true;
          const cPers = cSt.personality;
          const tk = caretakerActor.taskKind;
          const ignoreTag =
            tk === 'deliver_food_trough' ? 'food'
              : tk === 'deliver_water_bucket' ? 'water'
                : tk === 'fetch_water_pump' ? 'pump'
                  : (tk === 'bath_pet_lead' || tk === 'bath_pet_scrub') ? 'bath'
                    : (tk === 'fetch_food_stock' || tk === 'deliver_harvest_stock') ? 'stock'
                      : (tk === 'deliver_spoiled_compost' || tk === 'deliver_poop_compost') ? 'compost'
                        : tk === 'tidy_hay' ? 'hay'
                          : undefined;
          const farmPos = farmerActor && farmerActor.g.visible ? { x: farmerActor.g.position.x, z: farmerActor.g.position.z } : null;
          const res = advanceFluidHumanRoute(caretakerActor, gx, gz, spd, dt, t, 0.42, ignoreTag, farmPos);

          if (!res.arrived) {
            if (Math.hypot(res.dx, res.dz) > 0.02) {
              caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(res.dx, res.dz), 0.16);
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

        const isForgetfulCaretaker = curCaretaker.traits.includes('esquecido') || curCaretaker.traits.includes('distraido');
        const activeBusyTasks = [
          'fetch_water_pump', 'fetch_water_store', 'deliver_water_bucket',
          'fetch_food_stock', 'deliver_food_trough', 'harvest_crop', 'deliver_harvest_stock',
          'clear_spoiled_crop', 'deliver_spoiled_compost', 'clean_poop', 'deliver_poop_compost',
          'feed_pet', 'water_pet', 'interact_pet', 'bottle_orphan', 'tidy_hay', 'water_crop',
          'bath_pet_fetch', 'bath_pet_lead', 'bath_pet_scrub', 'bath_pet_return',
          'break_walk', 'break_active',
        ];
        const isCriticalWorkTask = activeBusyTasks.includes(caretakerActor.taskKind) && caretakerActor.taskKind !== 'break_walk' && caretakerActor.taskKind !== 'break_active';
        const finishPendingShiftTask = Boolean(
          caretakerActor.wasOnDuty &&
          isCriticalWorkTask &&
          (!isForgetfulCaretaker || ['deliver_poop_compost', 'deliver_harvest_stock', 'deliver_spoiled_compost', 'deliver_water_bucket', 'deliver_food_trough', 'bath_pet_lead', 'bath_pet_scrub', 'bath_pet_return'].includes(caretakerActor.taskKind))
        );

        const ownerOutsideReady = Boolean(
          farmerActor &&
          farmerActor.g.visible &&
          farmerActor.houseState === 'outside' &&
          !['going_home', 'night_door_complaint'].includes(farmerActor.mode)
        );
        const distOwnerCare = ownerOutsideReady && farmerActor
          ? Math.hypot(farmerActor.g.position.x - caretakerActor.g.position.x, farmerActor.g.position.z - caretakerActor.g.position.z)
          : 999;
        const ownerFacingCare = Boolean(
          ownerOutsideReady &&
          farmerActor &&
          distOwnerCare > 0.01 &&
          (Math.sin(farmerActor.yaw) * ((caretakerActor.g.position.x - farmerActor.g.position.x) / distOwnerCare) +
            Math.cos(farmerActor.yaw) * ((caretakerActor.g.position.z - farmerActor.g.position.z) / distOwnerCare)) >= 0.35
        );
        const ownerNearAndLooking = Boolean(ownerOutsideReady && distOwnerCare <= 5.2 && ownerFacingCare);

        if (cSt.onDuty || finishPendingShiftTask) {
          if (!caretakerActor.wasOnDuty) {
            caretakerActor.wasOnDuty = true;
            caretakerActor.g.visible = true;
            const needsIntro = !isCaretakerIntroduced(primaryCaretaker);
            const farZ = Math.max(penLimit + 38, ownedHalfMeters + 16);
            caretakerActor.g.position.set(hasPen ? -half - 2.0 : -2.0, 0, farZ);
            if (needsIntro) {
              caretakerActor.onboardPhase = 'horizon_approach';
              caretakerActor.onboardTimer = 0;
              caretakerActor.onboardPetIds = [];
              caretakerActor.onboardPetIdx = 0;
              caretakerActor.taskKind = 'onboarding';
              caretakerActor.speechLine = pickCaretakerTaskLine('arriving_horizon', cSt.personality, '', curCaretaker.gender, ownerGender);
              caretakerActor.speechDirectedToOwner = false;
            } else {
              caretakerActor.tx = hasPen ? -half - 1.2 : 1.2;
              caretakerActor.tz = 2.0;
              caretakerActor.taskKind = 'arriving';
              caretakerActor.taskTimer = 2.6;
              caretakerActor.speechLine = pickCaretakerMorningLine(
                getLivingRanchPetRefs(),
                cSt.isLateType,
                cSt.personality,
                curCaretaker.gender,
                getCaretakerOverallFamiliarity(primaryCaretaker, curCaretaker, realNowMs),
                ownerNearAndLooking
              );
              caretakerActor.speechDirectedToOwner = ownerNearAndLooking && isCaretakerSpeechDirectedToOwner(caretakerActor.speechLine);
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
              const meetX = farmerActor && farmerActor.houseState === 'outside' ? farmerActor.g.position.x + 1.15 : (hasPen ? -half - 1.3 : -1.3);
              const meetZ = farmerActor && farmerActor.houseState === 'outside' ? farmerActor.g.position.z + 1.15 : 3.6;
              const arrivedMeet = stepCaretakerAlongRoute(meetX, meetZ, 2.55 * cSt.walkPaceMult);
              setCBubble(pickCaretakerTaskLine('arriving_horizon', cSt.personality, '', curCaretaker.gender, ownerGender), 'speech');
              if (arrivedMeet) {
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
                  ? pickCaretakerTaskLine('greet', cSt.personality, curCaretaker.name, curCaretaker.gender, ownerGender)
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
                  setCBubble(`Indo conhecer ${petGenderTerms(targetPet).directName}... 🐾`, 'speech');
                } else {
                  if (caretakerActor.onboardTimer === 0) {
                    bumpCaretakerPetFamiliarity(curCaretaker.id, targetPet.id, 0.16, curCaretaker.traits);
                  }
                  caretakerActor.onboardTimer += dt;
                  caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(targetPet.g.position.x - caretakerActor.g.position.x, targetPet.g.position.z - caretakerActor.g.position.z), 0.18);
                  caretakerActor.g.rotation.y = caretakerActor.yaw;
                  caretakerActor.domArm.rotation.x = -0.75 + Math.sin(t * 7) * 0.25;
                  setCBubble(
                    pickCaretakerIntroPetLine(targetPet, cSt.personality, curCaretaker.gender, curCaretaker.traits),
                    'speech'
                  );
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
            const brMinToday = ((Math.floor((realNowMs - 3 * 3600000) / 60000) % 1440) + 1440) % 1440;
            const brDateToday = new Date(realNowMs - 3 * 3600000).toISOString().slice(0, 10);
            if (caretakerActor.breakDayKey !== brDateToday) {
              caretakerActor.breakDayKey = brDateToday;
              caretakerActor.didLunchBreak = false;
              caretakerActor.didAfternoonCoffeeBreak = false;
              caretakerActor.extraBreaksCount = 0;
            }
            const resetCareProgress = () => {
              if (!caretakerActor) return;
              caretakerActor.taskStuckElapsed = 0;
              caretakerActor.taskLastProgressDist = undefined;
              caretakerActor.taskGhostAttempts = 0;
            };
            const multiStepBusy = activeBusyTasks.includes(caretakerActor.taskKind);
            if (multiStepBusy && caretakerActor.taskKind !== 'break_active') {
              const curDestDist = Math.hypot(caretakerActor.tx - caretakerActor.g.position.x, caretakerActor.tz - caretakerActor.g.position.z);
              if (curDestDist <= 0.48) {
                caretakerActor.taskStuckElapsed = 0;
                caretakerActor.taskLastProgressDist = curDestDist;
              } else if ((caretakerActor.taskLastProgressDist ?? 999) - curDestDist < 0.015) {
                caretakerActor.taskStuckElapsed = (caretakerActor.taskStuckElapsed || 0) + dt;
                if (caretakerActor.taskStuckElapsed > 4.2) {
                  caretakerActor.taskStuckElapsed = 0;
                  caretakerActor.taskGhostAttempts = (caretakerActor.taskGhostAttempts || 0) + 1;
                  if (isForgetfulCaretaker && caretakerActor.taskGhostAttempts >= 3) {
                    // Apenas perfis esquecidos/distraídos podem desistir após travamento prolongado, sem sumir com itens recolhidos!
                    if (caretakerActor.taskKind === 'deliver_poop_compost') {
                      spawnPoop(hasPen ? Math.max(-half + 0.8, Math.min(half - 0.8, caretakerActor.g.position.x)) : caretakerActor.g.position.x, hasPen ? Math.max(-half + 0.8, Math.min(half - 0.8, caretakerActor.g.position.z)) : caretakerActor.g.position.z);
                    }
                    if (!activeCare) {
                      leadLine.visible = false;
                      sprayDrops.forEach(d => { d.mesh.visible = false; });
                    }
                    const stuckPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
                    if (stuckPet && stuckPet.mode === 'care_hold') stuckPet.mode = 'pause';
                    caretakerActor.taskKind = 'idle';
                    caretakerActor.taskTimer = 2.5;
                    caretakerActor.speechLine = pickCaretakerTaskLine('forgot', cSt.personality, '', curCaretaker.gender, ownerGender);
                    setCaretakerProp('none');
                    resetCareProgress();
                  } else {
                    // Perfis não-esquecidos NUNCA cancelam a ação pela metade: ativa desvio direto temporário e conclui o trajeto!
                    const curRt = caretakerActor.routeState;
                    caretakerActor.routeState = {
                      destX: caretakerActor.tx,
                      destZ: caretakerActor.tz,
                      waypoints: (caretakerActor.taskGhostAttempts || 0) >= 2 ? [{ x: caretakerActor.tx, z: caretakerActor.tz }] : (curRt?.waypoints?.length ? curRt.waypoints : [{ x: caretakerActor.tx, z: caretakerActor.tz }]),
                      traveledDist: 0,
                      startDistToGoal: curDestDist,
                      lastRerouteAt: t,
                      rerouteCount: 0,
                      ghostUntil: t + 3.0,
                      ghostCenterX: caretakerActor.g.position.x,
                      ghostCenterZ: caretakerActor.g.position.z,
                    };
                  }
                }
              } else {
                caretakerActor.taskLastProgressDist = curDestDist;
                caretakerActor.taskStuckElapsed = Math.max(0, (caretakerActor.taskStuckElapsed || 0) - dt * 2.5);
              }
            } else {
              resetCareProgress();
              if (caretakerActor.taskKind !== 'break_walk') {
                caretakerActor.taskTimer -= dt;
              }
            }
            if (!multiStepBusy && caretakerActor.taskTimer <= 0 && cSt.onDuty) {
              setCaretakerProp('none');
              resetCareProgress();
              const forgot = Math.random() < cSt.skipChance;
              const breakCooldownOk = !caretakerActor.lastBreakEndAtMs || (realNowMs - caretakerActor.lastBreakEndAtMs >= 240000);
              const wantLunchNow = !caretakerActor.didLunchBreak && brMinToday >= 11 * 60 + 30 && brMinToday <= 13 * 60 + 15;
              const wantAfternoonCoffee = !caretakerActor.didAfternoonCoffeeBreak && brMinToday >= 15 * 60 && brMinToday <= 16 * 60 + 45;
              const maxExtraBreaks = curCaretaker.traits.includes('preguicoso') ? 2 : 1;
              const wantExtraBreak =
                cSt.isLazy &&
                breakCooldownOk &&
                (caretakerActor.extraBreaksCount || 0) < maxExtraBreaks &&
                t > 120 &&
                Math.random() < 0.22;

              if (wantLunchNow || wantAfternoonCoffee || wantExtraBreak) {
                let act: 'lunch' | 'coffee' | 'book' | 'exercise' | 'stroll' = 'coffee';
                let dur = 24 + Math.random() * 12;
                if (wantLunchNow) {
                  caretakerActor.didLunchBreak = true;
                  act = 'lunch';
                  dur = 30 + Math.random() * 14;
                } else if (wantAfternoonCoffee) {
                  caretakerActor.didAfternoonCoffeeBreak = true;
                  act = 'coffee';
                  dur = 22 + Math.random() * 12;
                } else {
                  caretakerActor.extraBreaksCount = (caretakerActor.extraBreaksCount || 0) + 1;
                  const pool: Array<'coffee' | 'book' | 'exercise' | 'stroll'> = ['coffee', 'book', 'exercise', 'stroll'];
                  act = pool[Math.floor(Math.random() * pool.length)];
                  dur = 20 + Math.random() * 12;
                }
                caretakerActor.breakActivity = act;
                caretakerActor.breakDuration = dur;
                caretakerActor.taskKind = 'break_walk';
                // Caminha para fora do cercado (sombra das árvores / varanda / cantinho tranquilo do terreno) para fazer a pausa de verdade!
                const porchFront = toBarnWorld(Math.random() < 0.5 ? -2.2 : 2.2, 2.6);
                const breakSpots = [
                  porchFront,
                  { x: Math.max(-ownedHalfMeters + 2, -half - 4.5), z: half + 2.8 },
                  { x: Math.min(ownedHalfMeters - 2, half + 4.2), z: -half + 1.5 },
                  { x: -half - 3.6, z: -half - 1.5 },
                ];
                const spot = breakSpots[Math.floor(Math.random() * breakSpots.length)];
                const safeSpot = findClearSpotNear(spot.x, spot.z, 0.45, undefined, undefined, true);
                caretakerActor.tx = safeSpot.x;
                caretakerActor.tz = safeSpot.z;
                caretakerActor.speechLine = act === 'lunch'
                  ? '🍽️ Saindo pro horário de almoço regulamentado!'
                  : act === 'coffee'
                    ? '☕ Indo tomar um cafezinho na sombra!'
                    : act === 'book'
                      ? '📖 Indo ler um pouco no meu intervalo!'
                      : act === 'exercise'
                        ? '🤸 Vou ali fora alongar as costas!'
                        : '🌿 Dando uma volta pra arejar a cabeça!';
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

                const livePetRefs = getLivingRanchPetRefs();
                const overallFam = getCaretakerOverallFamiliarity(primaryCaretaker, curCaretaker, realNowMs);
                const cBaseCtx = { pets: livePetRefs, familiarity: overallFam, traits: curCaretaker.traits, ownerNearAndLooking };
                caretakerActor.speechDirectedToOwner = false;
                if (orphan) {
                  caretakerActor.taskKind = 'bottle_orphan';
                  caretakerActor.targetPetId = orphan.id;
                  caretakerActor.tx = orphan.g.position.x + 0.7;
                  caretakerActor.tz = orphan.g.position.z + 0.5;
                  caretakerActor.speechLine = `🍼 Cuidando de ${petGenderTerms(orphan).directName} com todo carinho!`;
                } else if (caretakerSupervisingGraze) {
                  const grazingOut = petGroups.find(p => !p.dead && !p.isNeighborStray && p.g.position.x < -half - 0.5);
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.tx = grazingOut ? grazingOut.g.position.x + 1.5 : (-half - 2.4);
                  caretakerActor.tz = grazingOut ? grazingOut.g.position.z + 0.8 : (half + 2.2);
                  caretakerActor.taskTimer = 6.5;
                  caretakerActor.speechLine = grazingOut
                    ? `👀 De olho em ${petGenderTerms(grazingOut).directName} pastando lá fora! 🌿`
                    : '👀 Supervisionando o pasto lá fora! 🌿';
                } else if (poopList.length > 0) {
                  const pp = poopList[0];
                  const cleanTarget = findClearSpotNear(pp.x, pp.z, 0.45, 'hay');
                  caretakerActor.taskKind = 'clean_poop';
                  caretakerActor.tx = cleanTarget.x;
                  caretakerActor.tz = cleanTarget.z;
                  caretakerActor.speechLine = pickCaretakerTaskLine('clean_poop', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                } else if (hasFood && foodLevelRef.current < foodTh) {
                  if (hasStock && harvestStockCountRef.current > 0) {
                    caretakerActor.taskKind = 'fetch_food_stock';
                    caretakerActor.tx = stockPos.x;
                    caretakerActor.tz = stockPos.z + 1.15;
                    caretakerActor.speechLine = pickCaretakerTaskLine('refill_food', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                  } else {
                    caretakerActor.taskKind = 'deliver_food_trough';
                    caretakerActor.tx = foodPos.x;
                    caretakerActor.tz = foodPos.z + 0.9;
                    setCaretakerProp('crate');
                    caretakerActor.speechLine = pickCaretakerTaskLine('refill_food', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                  }
                } else if (hasWater && waterLevelRef.current <= waterTh) {
                  if (hasWaterPumpRef.current) {
                    caretakerActor.taskKind = 'fetch_water_pump';
                    caretakerActor.pumpTimer = 0;
                    caretakerActor.tx = pumpPos.x - 0.62;
                    caretakerActor.tz = pumpPos.z + 0.65;
                    setCaretakerProp('none');
                    caretakerActor.speechLine = pickCaretakerTaskLine('fetch_water_pump', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                  } else {
                    caretakerActor.taskKind = 'fetch_water_store';
                    caretakerActor.tx = hasPen ? -half - 1.8 : -1.8;
                    caretakerActor.tz = penLimit + 9.5;
                    setCaretakerProp('bucket_empty');
                    caretakerActor.speechLine = pickCaretakerTaskLine('fetch_water_store', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                  }
                } else if (hungryPet) {
                  caretakerActor.taskKind = 'feed_pet';
                  caretakerActor.targetPetId = hungryPet.id;
                  caretakerActor.tx = hungryPet.g.position.x + 0.8;
                  caretakerActor.tz = hungryPet.g.position.z + 0.5;
                  caretakerActor.speechLine = pickCaretakerTaskLine('feed_pet', cSt.personality, petGenderTerms(hungryPet).directName, curCaretaker.gender, ownerGender, {
                    ...cBaseCtx,
                    pet: hungryPet,
                    familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, hungryPet.id, realNowMs),
                  });
                } else if (thirstyPet) {
                  caretakerActor.taskKind = 'water_pet';
                  caretakerActor.targetPetId = thirstyPet.id;
                  caretakerActor.tx = thirstyPet.g.position.x + 0.8;
                  caretakerActor.tz = thirstyPet.g.position.z + 0.5;
                  caretakerActor.speechLine = pickCaretakerTaskLine('water_pet', cSt.personality, petGenderTerms(thirstyPet).directName, curCaretaker.gender, ownerGender, {
                    ...cBaseCtx,
                    pet: thirstyPet,
                    familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, thirstyPet.id, realNowMs),
                  });
                } else if (dirtyPet && hasBath) {
                  caretakerActor.taskKind = 'bath_pet_fetch';
                  caretakerActor.targetPetId = dirtyPet.id;
                  caretakerActor.tx = dirtyPet.g.position.x + 0.78;
                  caretakerActor.tz = dirtyPet.g.position.z + 0.48;
                  caretakerActor.bathReturnAfter = Boolean(hasPen && !gateOpenRef.current);
                  caretakerActor.speechLine = pickCaretakerTaskLine('bath_pet', cSt.personality, petGenderTerms(dirtyPet).directName, curCaretaker.gender, ownerGender, {
                    ...cBaseCtx,
                    pet: dirtyPet,
                    familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, dirtyPet.id, realNowMs),
                  });
                } else if (lonelyPet) {
                  caretakerActor.taskKind = 'interact_pet';
                  caretakerActor.targetPetId = lonelyPet.id;
                  caretakerActor.tx = lonelyPet.g.position.x + 0.8;
                  caretakerActor.tz = lonelyPet.g.position.z + 0.5;
                  caretakerActor.speechLine = pickCaretakerTaskLine('interact_pet', cSt.personality, petGenderTerms(lonelyPet).directName, curCaretaker.gender, ownerGender, {
                    ...cBaseCtx,
                    pet: lonelyPet,
                    familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, lonelyPet.id, realNowMs),
                  });
                } else if (harvestableCrop) {
                  const hp = slotWorld(harvestableCrop.index);
                  caretakerActor.taskKind = 'harvest_crop';
                  caretakerActor.targetSlotIndex = harvestableCrop.index;
                  caretakerActor.tx = hp.x + 0.85;
                  caretakerActor.tz = hp.z;
                  setCaretakerProp('crate');
                  caretakerActor.speechLine = pickCaretakerTaskLine('harvest_crop', cSt.personality, harvestableCrop.itemTitle || `lote #${harvestableCrop.index + 1}`, curCaretaker.gender, ownerGender, cBaseCtx);
                } else if (spoiledCrop) {
                  const sp = slotWorld(spoiledCrop.index);
                  caretakerActor.taskKind = 'clear_spoiled_crop';
                  caretakerActor.targetSlotIndex = spoiledCrop.index;
                  caretakerActor.tx = sp.x + 0.85;
                  caretakerActor.tz = sp.z;
                  setCaretakerProp('crate');
                  caretakerActor.speechLine = pickCaretakerTaskLine('clear_spoiled', cSt.personality, `#${spoiledCrop.index + 1}`, curCaretaker.gender, ownerGender, cBaseCtx);
                } else if (hayMessy && hasHay && realNowMs - lastHayTidyAt > 55000) {
                  lastHayTidyAt = realNowMs;
                  caretakerActor.taskKind = 'tidy_hay';
                  caretakerActor.tx = hayPos.x - 0.9;
                  caretakerActor.tz = hayPos.z + 0.6;
                  caretakerActor.speechLine = pickCaretakerTaskLine('tidy_hay', cSt.personality, '', curCaretaker.gender, ownerGender, cBaseCtx);
                } else if (unwateredCrop) {
                  const wp = slotWorld(unwateredCrop.index);
                  caretakerActor.taskKind = 'water_crop';
                  caretakerActor.targetSlotIndex = unwateredCrop.index;
                  caretakerActor.tx = wp.x;
                  caretakerActor.tz = wp.z + 0.7;
                  setCaretakerProp('bucket_full');
                  caretakerActor.speechLine = pickCaretakerTaskLine('water_crop', cSt.personality, `#${unwateredCrop.index + 1}`, curCaretaker.gender, ownerGender, cBaseCtx);
                } else {
                  const patrolSpots = [
                    { x: foodPos.x + 0.9, z: foodPos.z + 1.1 },
                    { x: waterPos.x - 0.9, z: waterPos.z + 1.1 },
                    ...(hasHorta ? [{ x: hortaCenterX - 1.6, z: hortaCenterZ + 1.2 }] : []),
                    ...(hasPen ? [{ x: -half - 1.4, z: 2.2 }, { x: 0, z: half + 1.5 }] : []),
                    ...(hasBath ? [{ x: bathPos.x + 0.9, z: bathPos.z + 0.9 }] : []),
                  ];
                  const nextSpot = patrolSpots[Math.floor(Math.random() * patrolSpots.length)];
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.tx = nextSpot.x;
                  caretakerActor.tz = nextSpot.z;
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 11.0 : 14.5;
                  caretakerActor.idleSpokeFlag = !caretakerActor.idleSpokeFlag;
                  if (caretakerActor.idleSpokeFlag) {
                    const line = pickCaretakerTaskLine('idle', cSt.personality, '', curCaretaker.gender, ownerGender, {
                      ...cBaseCtx,
                      ownerNearAndLooking,
                    });
                    caretakerActor.speechLine = line;
                    caretakerActor.speechDirectedToOwner = ownerNearAndLooking && isCaretakerSpeechDirectedToOwner(line);
                  } else {
                    caretakerActor.speechLine = undefined;
                    caretakerActor.speechDirectedToOwner = false;
                  }
                }
              } else {
                caretakerActor.taskKind = 'idle';
                caretakerActor.tx = (Math.random() - 0.5) * 3;
                caretakerActor.tz = (Math.random() - 0.5) * 3;
                caretakerActor.taskTimer = 7.0;
                caretakerActor.speechLine = pickCaretakerTaskLine('forgot', cSt.personality, '', curCaretaker.gender, ownerGender);
                caretakerActor.speechDirectedToOwner = false;
              }
            }

            // Acompanha pet conduzido em coleira durante banho na Estação de Banho (mesmo fora do cercado!)
            if (caretakerActor.taskKind === 'bath_pet_lead' || caretakerActor.taskKind === 'bath_pet_return') {
              const bathPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
              if (bathPet && !bathPet.dead) {
                bathPet.mode = 'care_hold';
                const trailX = caretakerActor.g.position.x - Math.sin(caretakerActor.yaw) * 1.1;
                const trailZ = caretakerActor.g.position.z - Math.cos(caretakerActor.yaw) * 1.1;
                const bGoal = hasPen ? computeRouteGoal(bathPet.g.position.x, bathPet.g.position.z, trailX, trailZ) : { x: trailX, z: trailZ };
                const bdx = bGoal.x - bathPet.g.position.x;
                const bdz = bGoal.z - bathPet.g.position.z;
                const bdist = Math.hypot(bdx, bdz);
                if (bdist > 0.16) {
                  const bStep = Math.min(bdist, 2.55 * dt);
                  bathPet.g.position.x += (bdx / bdist) * bStep;
                  bathPet.g.position.z += (bdz / bdist) * bStep;
                  bathPet.yaw = lerpAngle(bathPet.yaw, Math.atan2(bdx, bdz), 0.18);
                  bathPet.g.rotation.y = bathPet.yaw;
                  bathPet.base.rotation.x = 0;
                  bathPet.g.position.y = bathPet.legs ? 0 : Math.abs(Math.sin(t * 9)) * 0.05;
                  if (bathPet.legs) {
                    bathPet.legPhase += dt * 7;
                    const la = Math.sin(bathPet.legPhase) * 0.6;
                    bathPet.legs.skin.leftLeg.rotation.x = la;
                    bathPet.legs.skin.rightLeg.rotation.x = -la;
                  }
                }
                if (!activeCare) {
                  const lpPos = leadLine.geometry.attributes.position as THREE.BufferAttribute;
                  lpPos.setXYZ(0, caretakerActor.g.position.x, 1.05, caretakerActor.g.position.z);
                  lpPos.setXYZ(1, bathPet.g.position.x, 0.72, bathPet.g.position.z);
                  lpPos.needsUpdate = true;
                  leadLine.visible = true;
                }
              }
            }

            // Atualiza alvo caso o pet ande enquanto o cuidador caminha até ele (para não concluir ação no ar!)
            let petApproachClose = false;
            if (['feed_pet', 'water_pet', 'interact_pet', 'bottle_orphan', 'bath_pet_fetch'].includes(caretakerActor.taskKind) && caretakerActor.targetPetId) {
              const approachPet = petGroups.find(p => p.id === caretakerActor!.targetPetId && !p.dead);
              if (!approachPet) {
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = 1.5;
                caretakerActor.targetPetId = undefined;
                setCaretakerProp('none');
              } else {
                const distToPetNow = Math.hypot(approachPet.g.position.x - caretakerActor.g.position.x, approachPet.g.position.z - caretakerActor.g.position.z);
                if (distToPetNow <= 1.38) {
                  petApproachClose = true;
                } else if (Math.hypot(approachPet.g.position.x - caretakerActor.tx, approachPet.g.position.z - caretakerActor.tz) > 1.35) {
                  const pOut = hasPen && (approachPet.g.position.x < -half || Math.abs(approachPet.g.position.z) > half);
                  const followSpot = findClearSpotNear(approachPet.g.position.x, approachPet.g.position.z, 0.45, 'hay', undefined, pOut);
                  caretakerActor.tx = followSpot.x;
                  caretakerActor.tz = followSpot.z;
                }
              }
            }

            const arrivedCare = petApproachClose || stepCaretakerAlongRoute(caretakerActor.tx, caretakerActor.tz, 2.4 * cSt.speedMult);
            // Se o dono entrou em casa, se afastou ou virou de costas, cancela fala que era direcionada ao dono!
            if (caretakerActor.speechDirectedToOwner && !ownerNearAndLooking && caretakerActor.onboardPhase === 'done') {
              caretakerActor.speechDirectedToOwner = false;
              if (caretakerActor.taskKind === 'idle') {
                caretakerActor.speechLine = undefined;
              }
            }

            if (caretakerActor.taskKind === 'break_active') {
              caretakerActor.speechDirectedToOwner = false;
              const act = caretakerActor.breakActivity || 'coffee';
              if (act === 'coffee' || act === 'lunch') {
                caretakerActor.domArm.rotation.x = -0.82 + Math.sin(t * 2.8) * 0.32;
                caretakerActor.heldItemGroup.rotation.x = -caretakerActor.domArm.rotation.x * 0.85;
                setCBubble(act === 'lunch' ? '🍽️ Almoçando tranquilo na sombra...' : '☕ Tomando café no intervalo...', 'thought');
              } else if (act === 'book') {
                caretakerActor.domArm.rotation.x = -0.95;
                caretakerActor.offArm.rotation.x = -0.85;
                caretakerActor.heldItemGroup.rotation.x = 0.75;
                caretakerActor.po.skin.head.rotation.y = Math.sin(t * 1.5) * 0.16;
                setCBubble('📖 Lendo no horário de descanso...', 'thought');
              } else if (act === 'exercise') {
                const ex = Math.sin(t * 6.0);
                caretakerActor.po.skin.rightArm.rotation.z = -0.55 - Math.abs(ex) * 1.5;
                caretakerActor.po.skin.leftArm.rotation.z = 0.55 + Math.abs(ex) * 1.5;
                caretakerActor.g.position.y = Math.abs(ex) * 0.1;
                setCBubble('🤸 Alongando no intervalo...', 'thought');
              } else {
                caretakerActor.po.skin.head.rotation.y = Math.sin(t * 1.2) * 0.3;
                setCBubble('🌿 Aproveitando a pausa ao ar livre...', 'thought');
              }
            } else if (caretakerActor.taskKind === 'idle' && !caretakerActor.speechLine) {
              setCBubble(arrivedCare ? '🌿' : '👀', 'thought');
            } else if (caretakerActor.speechLine && /^[🎵🎶💭👀📝🌿🌾]/.test(caretakerActor.speechLine) && !caretakerActor.speechDirectedToOwner) {
              setCBubble(caretakerActor.speechLine, 'thought');
            } else {
              if (arrivedCare && caretakerActor.taskKind === 'idle' && caretakerActor.speechDirectedToOwner && ownerNearAndLooking && farmerActor) {
                caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(farmerActor.g.position.x - caretakerActor.g.position.x, farmerActor.g.position.z - caretakerActor.g.position.z), 0.14);
                caretakerActor.g.rotation.y = caretakerActor.yaw;
              }
              setCBubble(caretakerActor.speechLine || null, 'speech');
            }

            if (arrivedCare) {
              if (caretakerActor.taskKind === 'break_walk') {
                const act = caretakerActor.breakActivity || 'coffee';
                caretakerActor.taskKind = 'break_active';
                caretakerActor.taskTimer = caretakerActor.breakDuration || 24;
                setCaretakerProp(act === 'lunch' ? 'lunch_plate' : act === 'coffee' ? 'coffee_mug' : act === 'book' ? 'book' : 'none');
              } else if (caretakerActor.taskKind === 'break_active') {
                if (caretakerActor.taskTimer <= 0) {
                  setCaretakerProp('none');
                  caretakerActor.g.position.y = 0;
                  caretakerActor.lastBreakEndAtMs = realNowMs;
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = 1.5;
                  caretakerActor.speechLine = 'Intervalo encerrado! Voltando ao serviço 💪';
                }
              } else {
              caretakerActor.domArm.rotation.x = -0.7 + Math.sin(t * 9) * 0.35;
              const tk = caretakerActor.taskKind;
              if (tk === 'bath_pet_fetch') {
                const bathPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
                if (!bathPet || bathPet.dead) {
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = 2.0;
                } else {
                  bathPet.mode = 'care_hold';
                  caretakerActor.taskKind = 'bath_pet_lead';
                  caretakerActor.taskStuckElapsed = 0;
                  caretakerActor.tx = bathPos.x + 0.85;
                  caretakerActor.tz = bathPos.z + 0.85;
                  caretakerActor.speechLine = pickCaretakerBathStageLine(
                    'lead',
                    bathPet,
                    cSt.personality,
                    curCaretaker.gender,
                    {
                      pet: bathPet,
                      familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, bathPet.id, realNowMs),
                      traits: curCaretaker.traits,
                    }
                  );
                }
              } else if (tk === 'bath_pet_lead') {
                const bathPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
                if (!bathPet || bathPet.dead) {
                  leadLine.visible = false;
                  caretakerActor.taskKind = 'idle';
                  caretakerActor.taskTimer = 2.0;
                } else {
                  leadLine.visible = false;
                  bathPet.g.position.set(bathPos.x, 0, bathPos.z);
                  caretakerActor.taskKind = 'bath_pet_scrub';
                  caretakerActor.taskTimer = 3.6;
                  caretakerActor.taskStuckElapsed = 0;
                  caretakerActor.speechLine = pickCaretakerBathStageLine(
                    'scrub',
                    bathPet,
                    cSt.personality,
                    curCaretaker.gender,
                    {
                      pet: bathPet,
                      familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, bathPet.id, realNowMs),
                      traits: curCaretaker.traits,
                    }
                  );
                }
              } else if (tk === 'bath_pet_scrub') {
                const bathPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
                caretakerActor.taskTimer -= dt;
                if (bathPet && !bathPet.dead) {
                  caretakerActor.yaw = lerpAngle(caretakerActor.yaw, Math.atan2(bathPos.x - caretakerActor.g.position.x, bathPos.z - caretakerActor.g.position.z), 0.2);
                  caretakerActor.g.rotation.y = caretakerActor.yaw;
                  caretakerActor.domArm.rotation.x = -0.9 + Math.sin(t * 14) * 0.45;
                  bathPet.g.position.set(bathPos.x, 0, bathPos.z);
                  bathPet.g.rotation.y = t * 1.4;
                  setActorBubble(bathPet, '🫧🛁', 'thought');
                  if (!activeCare) {
                    sprayDrops.forEach((d, di) => {
                      d.mesh.visible = true;
                      d.life += dt * 2.2;
                      if (d.life > 1) d.life = 0;
                      const ang = (di / sprayDrops.length) * Math.PI * 2 + t * 2;
                      d.mesh.position.set(
                        bathPos.x + Math.cos(ang) * 0.42 * d.life,
                        0.95 - d.life * 0.85,
                        bathPos.z + Math.sin(ang) * 0.42 * d.life
                      );
                    });
                  }
                }
                if (caretakerActor.taskTimer <= 0) {
                  if (!activeCare) sprayDrops.forEach(d => { d.mesh.visible = false; });
                  if (bathPet) {
                    bumpCaretakerPetFamiliarity(curCaretaker.id, bathPet.id, 0.1, curCaretaker.traits);
                    onCaretakerActionRef.current?.({
                      kind: 'bath_pet',
                      petId: bathPet.id,
                      bonusMult: cSt.careBonusMult,
                    });
                  }
                  if (caretakerActor.bathReturnAfter && hasPen && bathPet && !bathPet.dead) {
                    const insideBack = placeAt();
                    caretakerActor.taskKind = 'bath_pet_return';
                    caretakerActor.taskStuckElapsed = 0;
                    caretakerActor.tx = insideBack.x;
                    caretakerActor.tz = insideBack.z;
                    caretakerActor.speechLine = pickCaretakerBathStageLine(
                      'return',
                      bathPet,
                      cSt.personality,
                      curCaretaker.gender,
                      {
                        pet: bathPet,
                        familiarity: getCaretakerPetFamiliarity(primaryCaretaker, curCaretaker, bathPet.id, realNowMs),
                        traits: curCaretaker.traits,
                      }
                    );
                  } else {
                    if (bathPet && bathPet.mode === 'care_hold') bathPet.mode = 'pause';
                    caretakerActor.taskKind = 'idle';
                    caretakerActor.taskTimer = cSt.hasPositiveMajority ? 1.5 : 2.5;
                  }
                }
              } else if (tk === 'bath_pet_return') {
                const bathPet = caretakerActor.targetPetId ? petGroups.find(p => p.id === caretakerActor!.targetPetId) : null;
                leadLine.visible = false;
                if (bathPet && bathPet.mode === 'care_hold') {
                  bathPet.mode = 'pause';
                  bathPet.modeTimer = 2.0;
                }
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 1.6 : 2.6;
              } else if (tk === 'fetch_food_stock') {
                setCaretakerProp('crate');
                caretakerActor.taskKind = 'deliver_food_trough';
                resetCareProgress();
                caretakerActor.tx = foodPos.x;
                caretakerActor.tz = foodPos.z + 0.9;
                caretakerActor.speechLine = '🥣 Levando alimento do Estoque pro cocho!';
              } else if (tk === 'deliver_food_trough') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'refill_food', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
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
                  resetCareProgress();
                  caretakerActor.tx = waterPos.x;
                  caretakerActor.tz = waterPos.z + 0.9;
                  caretakerActor.speechLine = '💧 Levando água da bomba pro bebedouro!';
                }
              } else if (tk === 'fetch_water_store') {
                setCaretakerProp('bucket_full');
                caretakerActor.taskKind = 'deliver_water_bucket';
                resetCareProgress();
                caretakerActor.tx = waterPos.x;
                caretakerActor.tz = waterPos.z + 0.9;
                caretakerActor.speechLine = '💧 Trazendo água da Loja Oficial!';
              } else if (tk === 'deliver_water_bucket') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'refill_water', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
              } else if (tk === 'harvest_crop') {
                if (hasStock) {
                  setCaretakerProp('crate');
                  caretakerActor.taskKind = 'deliver_harvest_stock';
                  resetCareProgress();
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
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
                }
              } else if (tk === 'deliver_harvest_stock') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({
                  kind: 'harvest_crop',
                  slotIndex: caretakerActor.targetSlotIndex,
                  bonusMult: cSt.careBonusMult,
                });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
              } else if (tk === 'clear_spoiled_crop') {
                if (hasCompost) {
                  setCaretakerProp('crate');
                  caretakerActor.taskKind = 'deliver_spoiled_compost';
                  resetCareProgress();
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
                  caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
                }
              } else if (tk === 'deliver_spoiled_compost') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({
                  kind: 'clear_spoiled',
                  slotIndex: caretakerActor.targetSlotIndex,
                  bonusMult: cSt.careBonusMult,
                });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
              } else if (tk === 'deliver_poop_compost') {
                setCaretakerProp('none');
                onCaretakerActionRef.current?.({ kind: 'clean_poop', bonusMult: cSt.careBonusMult });
                caretakerActor.taskKind = 'idle';
                caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
              } else if (tk && tk !== 'idle' && tk !== 'slack' && tk !== 'arriving' && tk !== 'leaving' && tk !== 'break_walk' && tk !== 'break_active') {
                if (tk === 'clean_poop') {
                  if (poopList.length > 0) {
                    const rm = poopList.shift();
                    if (rm) scene.remove(rm.mesh);
                    onPetCleanRef.current?.();
                    if (hasCompost) {
                      setCaretakerProp('bucket_poop');
                      caretakerActor.taskKind = 'deliver_poop_compost';
                      resetCareProgress();
                      caretakerActor.tx = compostPos.x;
                      caretakerActor.tz = compostPos.z + 1.15;
                      caretakerActor.speechLine = '🪣 Levando balde à Composteira!';
                    } else {
                      setCaretakerProp('none');
                      onCaretakerActionRef.current?.({ kind: 'clean_poop', bonusMult: cSt.careBonusMult });
                      caretakerActor.taskKind = 'idle';
                      caretakerActor.taskTimer = cSt.hasPositiveMajority ? 2.2 : 3.5;
                    }
                  } else {
                    setCaretakerProp('none');
                    caretakerActor.taskKind = 'idle';
                    caretakerActor.taskTimer = 1.5;
                  }
                } else {
                  setCaretakerProp('none');
                  if (tk === 'tidy_hay') {
                    hayMessy = false;
                    onCaretakerActionRef.current?.({ kind: 'tidy_hay', bonusMult: cSt.careBonusMult });
                  } else {
                    const isPetTask = ['feed_pet', 'water_pet', 'interact_pet', 'bottle_orphan'].includes(tk);
                    if (isPetTask && caretakerActor.targetPetId) {
                      bumpCaretakerPetFamiliarity(curCaretaker.id, caretakerActor.targetPetId, 0.09, curCaretaker.traits);
                    }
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
                  caretakerActor.taskTimer = cSt.isLazy ? 5.5 : (cSt.hasPositiveMajority ? 2.5 : 4.0);
                }
              }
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
            if (!activeCare) {
              leadLine.visible = false;
              sprayDrops.forEach(d => { d.mesh.visible = false; });
              petGroups.forEach(pg => { if (pg.mode === 'care_hold') pg.mode = 'pause'; });
            }
            caretakerActor.speechLine = pickCaretakerNightLine(
              getLivingRanchPetRefs(),
              cSt.isLateType,
              cSt.personality,
              curCaretaker.gender,
              ownerGender,
              getCaretakerOverallFamiliarity(primaryCaretaker, curCaretaker, realNowMs),
              ownerNearAndLooking
            );
            caretakerActor.speechDirectedToOwner = ownerNearAndLooking && isCaretakerSpeechDirectedToOwner(caretakerActor.speechLine);
            setCBubble(caretakerActor.speechLine, 'speech');
            const exitX = hasPen ? -half - 2.0 : -2.0;
            const exitZ = Math.max(penLimit + 34, ownedHalfMeters + 14);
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
        va.activeBubbleText = text;
        va.activeBubbleKind = kind;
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

      // Expressões faciais dinâmicas e piscada de olhos para dono, cuidador e visitantes
      if (farmerActor?.g.visible) {
        updateAvatarFaceRig(farmerActor.faceRig, dt, t, {
          activeBubbleText: farmerActor.activeBubbleText,
          activeBubbleKind: farmerActor.activeBubbleKind,
          moodScore: moodScoreRef.current,
          isTired: moodScoreRef.current < -3 || Boolean(workOutfitGroupRef.current?.nightPajama),
          sleeping: Boolean(workOutfitGroupRef.current?.nightPajama),
        });
      }
      if (caretakerActor?.g.visible) {
        const cWorking = resolveWorkingCaretakerNpc(activeCaretakerRef.current);
        const cMoodFallback = cWorking?.personality === 'resmungao' ? -2 : cWorking?.personality === 'alegre' ? 9 : 6;
        updateAvatarFaceRig(caretakerActor.faceRig, dt, t, {
          activeBubbleText: caretakerActor.activeBubbleText,
          activeBubbleKind: caretakerActor.activeBubbleKind,
          moodScore: cMoodFallback,
        });
      }
      if (selfVisitorActor?.g.visible) {
        updateAvatarFaceRig(selfVisitorActor.faceRig, dt, t, {
          activeBubbleText: selfVisitorActor.activeBubbleText,
          activeBubbleKind: selfVisitorActor.activeBubbleKind,
          moodScore: 8,
        });
      }
      for (const va of remoteVisitorActors.values()) {
        if (va.g.visible) {
          updateAvatarFaceRig(va.faceRig, dt, t, {
            activeBubbleText: va.activeBubbleText,
            activeBubbleKind: va.activeBubbleKind,
            moodScore: 8,
          });
        }
      }

      renderer.render(scene, camera);
      } catch (err) {
        console.error('[Ranch3D] frame error:', err);
      } finally {
        if (!disposed) raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      ro.disconnect();
      persistLiveSceneSnapshot();
      window.removeEventListener('beforeunload', onUnloadPersist);
      window.removeEventListener('pagehide', onUnloadPersist);
      clearStructVisualHighlight();
      if (!visitorModeRef.current && onCameraTargetChangeRef.current) {
        onCameraTargetChangeRef.current({ x: camTarget.x, y: camTarget.y, z: camTarget.z });
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurKeys);
      renderer.domElement.removeEventListener('mousedown', onDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(raf);
      try { renderer.dispose(); } catch { /* noop */ }
      try { mount.removeChild(renderer.domElement); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petIdsKey, hasFood, hasWater, hasWaterPump, hasHay, penLevel, hasBath, hasHorta, hortaSlotsCount, hasStock, hasCompost, hasBreeding, seasonId, weatherCondition, playerCfgKey, visitorMode, visitorSelf?.uid, layoutDoc?.updatedAt, isBareStarterLand, landGridRadius, structureLevels?.food, structureLevels?.water, structureLevels?.hay, structureLevels?.bath, structureLevels?.stock, structureLevels?.breeding]);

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
