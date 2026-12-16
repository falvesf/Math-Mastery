import * as THREE from 'skinview3d/node_modules/three';

export type SceneThemeKey = 'plains' | 'snow' | 'desert' | 'nether' | 'end';

export const SCENE_THEMES: Record<
  SceneThemeKey,
  { label: string; sky: string; fog: string; ground: string; pedestal: string; accent: string }
> = {
  plains: { label: 'Campo Ensolarado', sky: '#7dd3fc', fog: '#bae6fd', ground: '#4ade80', pedestal: '#78350f', accent: '#16a34a' },
  snow: { label: 'Reino Nevado', sky: '#bae6fd', fog: '#e0f2fe', ground: '#f1f5f9', pedestal: '#334155', accent: '#38bdf8' },
  desert: { label: 'Oásis Dourado', sky: '#fde68a', fog: '#fef3c7', ground: '#eab308', pedestal: '#92400e', accent: '#15803d' },
  nether: { label: 'Arena Vulcânica', sky: '#450a0a', fog: '#7f1d1d', ground: '#292524', pedestal: '#1c1917', accent: '#f97316' },
  end: { label: 'Galáxia Mística', sky: '#1e1b4b', fog: '#312e81', ground: '#0f172a', pedestal: '#3b0764', accent: '#c084fc' },
};

export function resolveSceneTheme(raw?: string | null): SceneThemeKey {
  if (raw === 'snow' || raw === 'desert' || raw === 'nether' || raw === 'end') return raw;
  return 'plains';
}

export function populateThemedEnvironment(
  scene: THREE.Scene,
  targetGroup: THREE.Group,
  themeKey: SceneThemeKey,
  groundY = -1.2
) {
  while (targetGroup.children.length > 0) targetGroup.remove(targetGroup.children[0]);

  const t = SCENE_THEMES[themeKey];
  scene.background = new THREE.Color(t.sky);
  scene.fog = new THREE.Fog(t.fog, 22, 58);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(48, 48),
    new THREE.MeshStandardMaterial({ color: t.ground, roughness: 0.9 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = groundY;
  ground.receiveShadow = true;
  targetGroup.add(ground);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 });
  const accentMat = new THREE.MeshStandardMaterial({ color: t.accent, roughness: 0.6 });
  const decoCoords = [
    [-11, -9], [11, -9], [-12, 0], [12, 0], [-11, 9], [11, 9],
    [-5, -11], [5, -11], [-5, 11], [5, 11],
  ];
  decoCoords.forEach(([dx, dz], idx) => {
    if (themeKey === 'plains' || themeKey === 'desert') {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 1.8, 8), trunkMat);
      trunk.position.set(dx, groundY + 0.9, dz);
      const top = new THREE.Mesh(
        themeKey === 'desert' ? new THREE.ConeGeometry(1.1, 2.2, 4) : new THREE.DodecahedronGeometry(1.15),
        accentMat
      );
      top.position.set(dx, groundY + 2.25, dz);
      targetGroup.add(trunk, top);
    } else {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2 + (idx % 2) * 0.8, 0.9), accentMat);
      pillar.position.set(dx, groundY + 1.1, dz);
      targetGroup.add(pillar);
    }
  });
}
