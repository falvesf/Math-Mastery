import * as THREE from 'three';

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
  head: THREE.Group;
  body: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  handAnchor: THREE.Group;
  stunStars: THREE.Group;
  state: 'idle' | 'celebrate' | 'stunned' | 'walk';
  stateTimer: number;
  basePosition: THREE.Vector3;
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

  // Pernas
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.18, 0.75, 0);
  const lLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.34), pants);
  lLegMesh.position.y = -0.375;
  lLegMesh.castShadow = true;
  const lShoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.4), shoes);
  lShoe.position.set(0, -0.7, 0.03);
  leftLeg.add(lLegMesh, lShoe);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.18, 0.75, 0);
  const rLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.34), pants);
  rLegMesh.position.y = -0.375;
  rLegMesh.castShadow = true;
  const rShoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.4), shoes);
  rShoe.position.set(0, -0.7, 0.03);
  rightLeg.add(rLegMesh, rShoe);
  group.add(rightLeg);

  // Tronco
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.38), shirt);
  body.position.y = 1.2;
  body.castShadow = true;
  group.add(body);

  // Braços
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.5, 1.58, 0);
  const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.8, 0.28), shirt);
  lArmMesh.position.y = -0.35;
  lArmMesh.castShadow = true;
  const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.22, 0.27), skin);
  lHand.position.y = -0.78;
  leftArm.add(lArmMesh, lHand);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.5, 1.58, 0);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.8, 0.28), shirt);
  rArmMesh.position.y = -0.35;
  rArmMesh.castShadow = true;
  const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.22, 0.27), skin);
  rHand.position.y = -0.78;
  const handAnchor = new THREE.Group();
  handAnchor.position.set(0, -0.82, 0.24);
  rightArm.add(rArmMesh, rHand, handAnchor);
  group.add(rightArm);

  // Cabeça
  const head = new THREE.Group();
  head.position.set(0, 1.98, 0);
  const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.66, 0.66), skin);
  headBox.castShadow = true;
  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.7), hair);
  hairTop.position.y = 0.28;
  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.14), hair);
  hairBack.position.set(0, 0.06, -0.28);

  // Olhos
  const lEyeW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), whiteMat);
  lEyeW.position.set(-0.14, 0.02, 0.33);
  const rEyeW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), whiteMat);
  rEyeW.position.set(0.14, 0.02, 0.33);
  const lPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), eyeMat);
  lPupil.position.set(-0.14, 0.02, 0.335);
  const rPupil = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), eyeMat);
  rPupil.position.set(0.14, 0.02, 0.335);

  head.add(headBox, hairTop, hairBack, lEyeW, rEyeW, lPupil, rPupil);

  // Estrelinhas de atordoamento
  const stunStars = new THREE.Group();
  stunStars.position.y = 0.55;
  stunStars.visible = false;
  const starMat = new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#eab308', emissiveIntensity: 0.7 });
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), starMat);
    star.position.set(Math.cos(angle) * 0.48, 0, Math.sin(angle) * 0.48);
    stunStars.add(star);
  }
  head.add(stunStars);
  group.add(head);

  return {
    group,
    head,
    body,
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

export function triggerAvatarState(rig: ThreeAvatarRig, state: 'celebrate' | 'stunned', durationSec = 1.4) {
  rig.state = state;
  rig.stateTimer = durationSec;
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

  if (rig.state === 'celebrate') {
    // Vibração de comemoração ao capturar peça!
    const bounce = Math.abs(Math.sin(elapsed * 18)) * 0.26;
    rig.group.position.y = rig.basePosition.y + bounce;
    rig.group.position.x = rig.basePosition.x + Math.sin(elapsed * 42) * 0.05;
    rig.leftArm.rotation.x = -2.6 + Math.sin(elapsed * 18) * 0.35;
    rig.rightArm.rotation.x = -2.6 - Math.sin(elapsed * 18) * 0.35;
    rig.head.rotation.z = Math.sin(elapsed * 14) * 0.14;
  } else if (rig.state === 'stunned') {
    // Atordoado quando o adversário captura sua peça!
    rig.group.position.x = rig.basePosition.x + Math.sin(elapsed * 32) * 0.07;
    rig.group.position.y = rig.basePosition.y;
    rig.head.rotation.z = Math.sin(elapsed * 12) * 0.32;
    rig.head.rotation.x = 0.25;
    rig.stunStars.rotation.y = elapsed * 5.5;
    rig.leftArm.rotation.x = 0.2;
    rig.rightArm.rotation.x = 0.2;
  } else if (rig.state === 'walk') {
    const swing = Math.sin(elapsed * 10) * 0.65;
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;
    rig.leftArm.rotation.x = -swing * 0.8;
    rig.rightArm.rotation.x = swing * 0.8;
    rig.head.rotation.set(0, 0, 0);
  } else {
    rig.group.position.x = rig.basePosition.x;
    rig.group.position.y = rig.basePosition.y + Math.sin(elapsed * 2.2) * 0.025;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.leftArm.rotation.x = Math.sin(elapsed * 2) * 0.06;
    rig.rightArm.rotation.x = -Math.sin(elapsed * 2) * 0.06;
    rig.head.rotation.set(0, Math.sin(elapsed * 1.1) * 0.08, 0);
  }
}
