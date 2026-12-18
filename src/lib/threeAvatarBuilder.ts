// @ts-ignore - Three do skinview3d (0.156) para compartilhar a mesma instância com PlayerObject
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { OrbitControls } from 'skinview3d/node_modules/three/examples/jsm/controls/OrbitControls.js';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { generateMinecraftSkinUrl } from './SkinGenerator';
import { fetchEquippedItems } from './equippedItems';
import { attachEquippedItemsToPlayer } from '../components/VoxelArena3D';
import { supabase } from './supabase';
import type { UserData } from '../contexts/AuthContext';

export { THREE, OrbitControls };

export interface SimpleAvatarAppearance {
  skinColor?: string;
  hairColor?: string;
  shirtColor?: string;
  pantsColor?: string;
  shoeColor?: string;
  eyeColor?: string;
}

export interface ThreeAvatarRig {
  group: THREE.Group;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  handAnchor: THREE.Group;
  stunStars: THREE.Group;
  state: 'idle' | 'celebrate' | 'stunned' | 'mourn' | 'walk' | 'dead' | 'sleep' | 'impatient' | 'play' | 'watch';
  stateTimer: number;
  basePosition: THREE.Vector3;
}

function attachStunStars(root: THREE.Object3D, yHeight: number): THREE.Group {
  const stunStars = new THREE.Group();
  stunStars.position.y = yHeight;
  stunStars.visible = false;
  const starMat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    emissive: '#eab308',
    emissiveIntensity: 0.8,
  });
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), starMat);
    star.position.set(Math.cos(angle) * 0.55, 0, Math.sin(angle) * 0.55);
    stunStars.add(star);
  }
  root.add(stunStars);
  return stunStars;
}

function fitToTargetHeight(obj: THREE.Object3D, targetHeight: number) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxHoriz = Math.max(size.x, size.z);
  const scaleByY = size.y > 0.001 ? targetHeight / size.y : 1;
  const scaleByHoriz = maxHoriz > 0.001 ? (targetHeight * 0.95) / maxHoriz : scaleByY;
  const s = Math.min(scaleByY, scaleByHoriz);
  obj.scale.multiplyScalar(s);
  obj.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(obj);
  const center = new THREE.Vector3();
  box2.getCenter(center);
  obj.position.x -= center.x;
  obj.position.z -= center.z;
  obj.position.y -= box2.min.y;
}

export function buildSingleSceneAvatar(appearance?: SimpleAvatarAppearance, scale = 1): ThreeAvatarRig {
  const skin = new THREE.MeshStandardMaterial({ color: appearance?.skinColor || '#f1c27d', roughness: 0.7 });
  const hair = new THREE.MeshStandardMaterial({ color: appearance?.hairColor || '#3b2414', roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: appearance?.shirtColor || '#2563eb', roughness: 0.65 });
  const pants = new THREE.MeshStandardMaterial({ color: appearance?.pantsColor || '#1e293b', roughness: 0.75 });
  const shoes = new THREE.MeshStandardMaterial({ color: appearance?.shoeColor || '#0f172a', roughness: 0.7 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: appearance?.eyeColor || '#1e293b' });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });

  const group = new THREE.Group();
  group.scale.setScalar(scale);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.18, 0.75, 0);
  const lLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.34), pants);
  lLegMesh.position.y = -0.375;
  const lShoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.4), shoes);
  lShoe.position.set(0, -0.7, 0.03);
  leftLeg.add(lLegMesh, lShoe);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.18, 0.75, 0);
  const rLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.34), pants);
  rLegMesh.position.y = -0.375;
  const rShoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.4), shoes);
  rShoe.position.set(0, -0.7, 0.03);
  rightLeg.add(rLegMesh, rShoe);
  group.add(rightLeg);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.38), shirt);
  body.position.y = 1.2;
  group.add(body);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.5, 1.58, 0);
  const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.8, 0.28), shirt);
  lArmMesh.position.y = -0.35;
  const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.22, 0.27), skin);
  lHand.position.y = -0.78;
  leftArm.add(lArmMesh, lHand);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.5, 1.58, 0);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.8, 0.28), shirt);
  rArmMesh.position.y = -0.35;
  const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.22, 0.27), skin);
  rHand.position.y = -0.78;
  const handAnchor = new THREE.Group();
  handAnchor.position.set(0, -0.82, 0.24);
  rightArm.add(rArmMesh, rHand, handAnchor);
  group.add(rightArm);

  const head = new THREE.Group();
  head.position.set(0, 1.98, 0);
  const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.66, 0.66), skin);
  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.7), hair);
  hairTop.position.y = 0.28;
  const lEyeW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), whiteMat);
  lEyeW.position.set(-0.14, 0.02, 0.33);
  const rEyeW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), whiteMat);
  rEyeW.position.set(0.14, 0.02, 0.33);
  const lPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), eyeMat);
  lPupil.position.set(-0.14, 0.02, 0.335);
  const rPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), eyeMat);
  rPupil.position.set(0.14, 0.02, 0.335);
  head.add(headBox, hairTop, lEyeW, rEyeW, lPupil, rPupil);

  const stunStars = attachStunStars(head, 0.55);
  group.add(head);

  return {
    group,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    handAnchor,
    stunStars,
    state: 'idle',
    stateTimer: 0,
    basePosition: new THREE.Vector3(),
  };
}

/**
 * Constrói o Avatar REAL do jogador (skinview3d + todos os itens equipados: armas, armadura, barba, etc.)
 * dentro de uma única instância Three.js!
 */
export async function loadRealPlayerAvatarRig(
  userData: UserData,
  targetHeight = 2.6,
  includeEquipped = true
): Promise<ThreeAvatarRig> {
  try {
    const [{ SkinViewer }, equippedItems] = await Promise.all([
      import('skinview3d'),
      includeEquipped ? fetchEquippedItems(userData.uid).catch(() => []) : Promise.resolve([]),
    ]);

    const cfg: any = userData.avatarConfig || {};
    const rawSkin = cfg.customSkinUrl || (await generateMinecraftSkinUrl(cfg));
    const skinUrl = rawSkin && !/^(https?:|data:|blob:)/i.test(rawSkin) ? `https://${rawSkin}` : rawSkin;

    const viewer = new SkinViewer({ width: 150, height: 240, renderPaused: true });
    await viewer.loadSkin(skinUrl, { model: cfg.gender === 'female' ? 'slim' : 'default' });
    const player = (viewer as any).playerObject;

    if (includeEquipped && (equippedItems?.length || 0) > 0) {
      const loader = new GLTFLoader();
      try {
        attachEquippedItemsToPlayer(player, cfg, equippedItems || [], loader);
      } catch (e) {
        console.warn('Erro ao anexar itens equipados:', e);
      }
    }

    const group = new THREE.Group();
    fitToTargetHeight(player, targetHeight);
    group.add(player);

    // Libera imediatamente o contexto WebGL temporário do SkinViewer para não estourar o limite do navegador
    try {
      (viewer as any).controls?.dispose?.();
      const vr = (viewer as any).renderer;
      vr?.forceContextLoss?.();
      vr?.dispose?.();
    } catch { /* noop */ }

    const handAnchor = new THREE.Group();
    if (player?.skin?.rightArm) {
      handAnchor.position.set(0, -10, 4);
      player.skin.rightArm.add(handAnchor);
    } else {
      group.add(handAnchor);
    }

    const stunStars = attachStunStars(group, targetHeight + 0.35);

    return {
      group,
      head: player?.skin?.head,
      leftArm: player?.skin?.leftArm,
      rightArm: player?.skin?.rightArm,
      leftLeg: player?.skin?.leftLeg,
      rightLeg: player?.skin?.rightLeg,
      handAnchor,
      stunStars,
      state: 'idle',
      stateTimer: 0,
      basePosition: new THREE.Vector3(),
    };
  } catch (err) {
    console.warn('Fallback para avatar simplificado:', err);
    return buildSingleSceneAvatar(userData.avatarConfig, targetHeight / 2.3);
  }
}

export interface MonsterPresetInfo {
  id: string;
  name: string;
  config: any;
}

/**
 * Busca o monstro configurado na missão (se houver) e completa com monstros aleatórios
 * de Entidades 3D > Monstros (preset_skins where type = 'monster').
 */
export async function fetchMissionOrRandomMonsters(questId?: string | null, count = 1): Promise<MonsterPresetInfo[]> {
  const result: MonsterPresetInfo[] = [];
  try {
    if (questId) {
      const { data: q } = await supabase
        .from('quests')
        .select('*')
        .eq('id', questId)
        .maybeSingle();

      if (q) {
        const rawCfg = (q as any).monster_avatar_config ?? (q as any).monsterAvatarConfig;
        const cfg = typeof rawCfg === 'string' ? JSON.parse(rawCfg) : (rawCfg || {});
        const mName = (q as any).monster_name || (q as any).monsterName;
        const mModelUrl = (q as any).monster_model_url || (q as any).monsterModelUrl;
        if (mModelUrl && !cfg.customModelUrl) cfg.customModelUrl = mModelUrl;
        if (Object.keys(cfg).length > 0 || mName) {
          result.push({
            id: `quest_monster_${questId}`,
            name: mName || 'Guardião da Missão',
            config: cfg,
          });
        }
      }
    }

    const { data: allMonsters } = await supabase
      .from('preset_skins')
      .select('id, name, config')
      .eq('type', 'monster');

    const pool = (allMonsters || []).map((m: any) => ({
      id: m.id,
      name: m.name || 'Monstro',
      config: typeof m.config === 'string' ? (() => { try { return JSON.parse(m.config); } catch { return {}; } })() : (m.config || {}),
    }));

    // Atualiza o monstro da missão com a orientação mais recente de Entidades 3D > Monstros
    if (result.length > 0) {
      const qm = result[0];
      const match = pool.find(
        p => (qm.config?.presetSkinId && p.id === qm.config.presetSkinId) || p.name.toLowerCase() === qm.name.toLowerCase()
      );
      if (match?.config) {
        qm.config = {
          ...qm.config,
          ...(match.config.modelForward !== undefined ? { modelForward: match.config.modelForward } : {}),
          ...(match.config.customRotY !== undefined ? { customRotY: match.config.customRotY } : {}),
          ...(match.config.modelRotationY !== undefined ? { modelRotationY: match.config.modelRotationY } : {}),
        };
      }
    }

    // Embaralha o pool para escolher monstros aleatórios
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    for (const m of pool) {
      if (result.length >= count) break;
      if (!result.some(r => r.name === m.name)) {
        result.push(m);
      }
    }
  } catch (err) {
    console.warn('Erro ao buscar monstros de Entidades 3D:', err);
  }

  while (result.length < count) {
    result.push({
      id: `fallback_monster_${result.length}`,
      name: `Guardião ${result.length + 1}`,
      config: { skinColor: '#475569', shirtColor: '#dc2626', hairColor: '#0f172a' },
    });
  }
  return result.slice(0, count);
}

/**
 * Carrega o modelo 3D real do monstro (GLB ou skin Minecraft) na cena única Three.js.
 */
export async function loadMonsterRig(monster: MonsterPresetInfo, targetHeight = 2.6): Promise<ThreeAvatarRig> {
  const cfg = monster.config || {};
  try {
    if (cfg.customModelUrl) {
      const loader = new GLTFLoader();
      if ((loader as any).setCrossOrigin) (loader as any).setCrossOrigin('anonymous');
      const modelUrl = !/^(https?:|data:|blob:)/i.test(cfg.customModelUrl) ? `https://${cfg.customModelUrl}` : cfg.customModelUrl;
      const gltf: any = await new Promise((resolve, reject) => loader.load(modelUrl, resolve, undefined, reject));
      const model = gltf.scene as THREE.Group;

      if (cfg.customSkinUrl) {
        try {
          const tl = new THREE.TextureLoader();
          if (tl.setCrossOrigin) tl.setCrossOrigin('anonymous');
          const skinUrl = !/^(https?:|data:|blob:)/i.test(cfg.customSkinUrl) ? `https://${cfg.customSkinUrl}` : cfg.customSkinUrl;
          const tex: any = await new Promise((res, rej) => tl.load(skinUrl, res, undefined, rej));
          if (tex) {
            tex.flipY = false;
            try { tex.colorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            model.traverse((ch: any) => {
              if (!ch.isMesh || !ch.material) return;
              const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
              mats.forEach((m: any) => {
                if (m) {
                  m.map = tex;
                  m.transparent = false;
                  m.alphaTest = 0.5;
                  m.needsUpdate = true;
                }
              });
            });
          }
        } catch (skinErr) {
          console.warn('Falha ao aplicar skin sobre GLB do monstro:', skinErr);
        }
      }

      // Segue exatamente a mesma convenção de MonsterThumb.tsx e VoxelArena3D.tsx:
      // base Math.PI para modelos .glb + rotação extra em graus configurada em Entidades 3D (customRotY).
      const faceOffset = typeof cfg.modelRotationY === 'number' ? cfg.modelRotationY : Math.PI;
      const customRotRad = (Number(cfg.customRotY) || 0) * (Math.PI / 180);
      model.rotation.y = faceOffset + customRotRad;
      fitToTargetHeight(model, targetHeight);
      const group = new THREE.Group();
      group.add(model);
      const handAnchor = new THREE.Group();
      group.add(handAnchor);
      const stunStars = attachStunStars(group, targetHeight + 0.35);

      let head: THREE.Object3D | undefined;
      let leftArm: THREE.Object3D | undefined;
      let rightArm: THREE.Object3D | undefined;
      let leftLeg: THREE.Object3D | undefined;
      let rightLeg: THREE.Object3D | undefined;
      model.traverse((obj: THREE.Object3D) => {
        const n = (obj.name || '').toLowerCase();
        if (!n) return;
        if (!head && (n === 'head' || n.includes('head') || n.includes('cabeca'))) head = obj;
        else if (!leftArm && (n.includes('leftarm') || n.includes('left_arm') || n.includes('arm_left') || n === 'arm_l')) leftArm = obj;
        else if (!rightArm && (n.includes('rightarm') || n.includes('right_arm') || n.includes('arm_right') || n === 'arm_r')) rightArm = obj;
        else if (!leftLeg && (n.includes('leftleg') || n.includes('left_leg') || n.includes('leg_left') || n === 'leg_l')) leftLeg = obj;
        else if (!rightLeg && (n.includes('rightleg') || n.includes('right_leg') || n.includes('leg_right') || n === 'leg_r')) rightLeg = obj;
      });

      return {
        group,
        head,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
        handAnchor,
        stunStars,
        state: 'idle',
        stateTimer: 0,
        basePosition: new THREE.Vector3(),
      };
    }

    const { SkinViewer } = await import('skinview3d');
    const rawSkin = cfg.customSkinUrl || (await generateMinecraftSkinUrl(cfg));
    const skinUrl = rawSkin && !/^(https?:|data:|blob:)/i.test(rawSkin) ? `https://${rawSkin}` : rawSkin;
    const viewer = new SkinViewer({ width: 150, height: 240, renderPaused: true });
    await viewer.loadSkin(skinUrl, { model: cfg.gender === 'female' ? 'slim' : 'default' });
    const player = (viewer as any).playerObject;
    fitToTargetHeight(player, targetHeight);
    const group = new THREE.Group();
    group.add(player);

    // Libera imediatamente o contexto WebGL temporário do SkinViewer para não estourar o limite do navegador
    try {
      (viewer as any).controls?.dispose?.();
      const vr = (viewer as any).renderer;
      vr?.forceContextLoss?.();
      vr?.dispose?.();
    } catch { /* noop */ }
    const handAnchor = new THREE.Group();
    group.add(handAnchor);
    const stunStars = attachStunStars(group, targetHeight + 0.35);
    return {
      group,
      head: player?.skin?.head,
      leftArm: player?.skin?.leftArm,
      rightArm: player?.skin?.rightArm,
      leftLeg: player?.skin?.leftLeg,
      rightLeg: player?.skin?.rightLeg,
      handAnchor,
      stunStars,
      state: 'idle',
      stateTimer: 0,
      basePosition: new THREE.Vector3(),
    };
  } catch {
    return buildSingleSceneAvatar(cfg, targetHeight / 2.3);
  }
}

export function triggerAvatarState(
  rig: ThreeAvatarRig,
  state: 'celebrate' | 'stunned' | 'mourn' | 'dead' | 'sleep' | 'impatient' | 'play' | 'watch',
  durationSec = 1.4
) {
  rig.state = state;
  rig.stateTimer = durationSec;
}

export function formatAvatarDisplayName(user?: { characterName?: string | null; name?: string | null } | null): string {
  const nick = user?.characterName?.trim();
  if (nick) return nick;
  const full = (user?.name || '').trim();
  if (!full) return 'Jogador';
  const parts = full.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

export function createFloatingLabelSprite(mainText: string, topSubText?: string, accentColor = '#fbbf24'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = topSubText ? 160 : 112;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (topSubText) {
    ctx.font = 'bold 28px sans-serif';
    const subW = Math.min(460, Math.max(180, ctx.measureText(topSubText).width + 44));
    const subX = (512 - subW) / 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.roundRect(subX, 8, subW, 44, 22);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(topSubText, 256, 31);
  }

  ctx.font = 'bold 34px sans-serif';
  const mainW = Math.min(490, Math.max(160, ctx.measureText(mainText).width + 54));
  const mainX = (512 - mainW) / 2;
  const mainY = topSubText ? 64 : 18;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.beginPath();
  ctx.roundRect(mainX, mainY, mainW, 64, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(mainText.slice(0, 26), 256, mainY + 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, topSubText ? 0.92 : 0.66, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export function updateAvatarRigAnimation(rig: ThreeAvatarRig, dt: number, elapsed: number) {
  if (rig.stateTimer > 0) {
    rig.stateTimer -= dt;
    if (rig.stateTimer <= 0) {
      rig.state = 'idle';
      rig.stateTimer = 0;
    }
  }

  rig.stunStars.visible = rig.state === 'stunned';

  if (rig.state === 'dead') {
    rig.stunStars.visible = false;
    rig.group.rotation.x = THREE.MathUtils.lerp(rig.group.rotation.x, -Math.PI / 2, Math.min(1, dt * 8));
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = THREE.MathUtils.lerp(rig.group.position.y, rig.basePosition.y + 0.35, Math.min(1, dt * 8));
    if (rig.leftArm) rig.leftArm.rotation.x = 0.2;
    if (rig.rightArm) rig.rightArm.rotation.x = -0.2;
    if (rig.leftLeg) rig.leftLeg.rotation.x = 0;
    if (rig.rightLeg) rig.rightLeg.rotation.x = 0;
  } else if (rig.state === 'celebrate') {
    // Animação padronizada "Vitória": braços erguidos em V e pulo rítmico suave (sem tremor lateral)
    const hop = Math.abs(Math.sin(elapsed * 3.6)) * 0.22;
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y + hop;
    const wave = Math.sin(elapsed * 4.5) * 0.1;
    if (rig.leftArm) {
      rig.leftArm.rotation.x = -Math.PI * 0.88 + wave;
      rig.leftArm.rotation.z = -0.22;
    }
    if (rig.rightArm) {
      rig.rightArm.rotation.x = -Math.PI * 0.88 - wave;
      rig.rightArm.rotation.z = 0.22;
    }
    if (rig.leftLeg) rig.leftLeg.rotation.x = Math.sin(elapsed * 3.6) * 0.15;
    if (rig.rightLeg) rig.rightLeg.rotation.x = -Math.sin(elapsed * 3.6) * 0.15;
    if (rig.head) rig.head.rotation.set(-0.08, Math.sin(elapsed * 2.2) * 0.08, 0);
  } else if (rig.state === 'sleep') {
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y + Math.sin(elapsed * 1.4) * 0.02;
    if (rig.head) rig.head.rotation.set(0.45 + Math.sin(elapsed * 1.4) * 0.08, 0, 0.15);
    if (rig.leftArm) { rig.leftArm.rotation.x = 0.15; rig.leftArm.rotation.z = 0; }
    if (rig.rightArm) { rig.rightArm.rotation.x = 0.15; rig.rightArm.rotation.z = 0; }
  } else if (rig.state === 'impatient') {
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y;
    if (rig.head) rig.head.rotation.set(0, Math.sin(elapsed * 8) * 0.22, 0);
    if (rig.leftArm) { rig.leftArm.rotation.x = -0.45; rig.leftArm.rotation.z = -0.35; }
    if (rig.rightArm) { rig.rightArm.rotation.x = -0.45; rig.rightArm.rotation.z = 0.35; }
    if (rig.rightLeg) rig.rightLeg.rotation.x = Math.abs(Math.sin(elapsed * 10)) * 0.22;
  } else if (rig.state === 'play') {
    // Brincando / pulando corda no lugar enquanto espera
    const jump = Math.abs(Math.sin(elapsed * 6.5)) * 0.28;
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y + jump;
    if (rig.leftArm) { rig.leftArm.rotation.x = -elapsed * 5.5; rig.leftArm.rotation.z = -0.2; }
    if (rig.rightArm) { rig.rightArm.rotation.x = -elapsed * 5.5; rig.rightArm.rotation.z = 0.2; }
    if (rig.leftLeg) rig.leftLeg.rotation.x = 0.18;
    if (rig.rightLeg) rig.rightLeg.rotation.x = 0.18;
  } else if (rig.state === 'watch') {
    // Olhando o relógio no pulso
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y;
    if (rig.rightArm) { rig.rightArm.rotation.x = -1.25; rig.rightArm.rotation.z = 0.35; }
    if (rig.leftArm) { rig.leftArm.rotation.x = 0; rig.leftArm.rotation.z = 0; }
    if (rig.head) rig.head.rotation.set(0.32, -0.25, 0);
  } else if (rig.state === 'stunned') {
    rig.group.position.x = rig.basePosition.x + Math.sin(elapsed * 32) * 0.07;
    rig.group.position.y = rig.basePosition.y;
    if (rig.head) {
      rig.head.rotation.z = Math.sin(elapsed * 12) * 0.32;
      rig.head.rotation.x = 0.25;
    }
    rig.stunStars.rotation.y = elapsed * 5.5;
  } else if (rig.state === 'mourn') {
    // Lamento solene de falência: cabisbaixo, balançando a cabeça devagar de um lado para o outro em silêncio
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y;
    if (rig.leftLeg) rig.leftLeg.rotation.x = 0;
    if (rig.rightLeg) rig.rightLeg.rotation.x = 0;
    if (rig.leftArm) { rig.leftArm.rotation.x = 0.16; rig.leftArm.rotation.z = -0.06; }
    if (rig.rightArm) { rig.rightArm.rotation.x = 0.16; rig.rightArm.rotation.z = 0.06; }
    if (rig.head) {
      rig.head.rotation.x = 0.48;
      rig.head.rotation.y = Math.sin(elapsed * 3.6) * 0.34;
      rig.head.rotation.z = Math.sin(elapsed * 3.6) * 0.06;
    }
  } else if (rig.state === 'walk') {
    const swing = Math.sin(elapsed * 12) * 0.65;
    if (rig.leftLeg) rig.leftLeg.rotation.x = swing;
    if (rig.rightLeg) rig.rightLeg.rotation.x = -swing;
    if (rig.leftArm) rig.leftArm.rotation.x = -swing * 0.8;
    if (rig.rightArm) rig.rightArm.rotation.x = swing * 0.8;
    if (rig.head) rig.head.rotation.set(0, 0, 0);
  } else {
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y;
    rig.group.scale.y = 1 + Math.sin(elapsed * 2.2) * 0.014;
    if (rig.leftLeg) rig.leftLeg.rotation.x = 0;
    if (rig.rightLeg) rig.rightLeg.rotation.x = 0;
    if (rig.leftArm) { rig.leftArm.rotation.x = Math.sin(elapsed * 2) * 0.06; rig.leftArm.rotation.z = 0; }
    if (rig.rightArm) { rig.rightArm.rotation.x = -Math.sin(elapsed * 2) * 0.06; rig.rightArm.rotation.z = 0; }
    if (rig.head) rig.head.rotation.set(0, Math.sin(elapsed * 1.1) * 0.06, 0);
  }
  if (rig.state !== 'idle') {
    rig.group.scale.y = 1;
  }
}
