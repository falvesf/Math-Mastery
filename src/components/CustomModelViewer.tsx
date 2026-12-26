import React, { useEffect, useRef } from 'react';
// @ts-ignore - Three do skinview3d (mesma instância usada por MonsterThumb, Ranch3D e AvatarCharacter)
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
// @ts-ignore
import { OrbitControls } from 'skinview3d/node_modules/three/examples/jsm/controls/OrbitControls.js';
import { getSafeUrl } from '../lib/utils';
import { applyEnvironment, disposeEnvironment, tuneMaterialsForEnv, applyTextureAnisotropy } from '../lib/studioEnv';

// Cache global em memória de enquadramento (fit) de entidades 3D por URL de modelo seguro.
const entityFitCache = new Map<string, { scale: number; posY: number }>();

export function resolveModelUrl(url?: string | null): string {
  if (!url) return '';
  const safe = getSafeUrl(url);
  return safe || url.replace(/\\/g, '/');
}

interface ModelErrorBoundaryProps {
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

interface ModelErrorBoundaryState {
  hasError: boolean;
  error?: any;
}

export class ModelErrorBoundary extends React.Component<ModelErrorBoundaryProps, ModelErrorBoundaryState> {
  constructor(props: ModelErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: any): ModelErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.warn('CustomModelViewer: Error loading 3D model:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback !== undefined ? this.props.fallback : null;
    }
    return this.props.children;
  }
}

interface CustomModelViewerProps {
  modelUrl: string;
  textureUrl?: string;
  animation?: string;
  size?: number;
  width?: number | string;
  height?: number | string;
  role?: 'player' | 'monster';
  interactive?: boolean;
  /** Multiplicador de escala do modelo (1 = auto-enquadrado padrão) */
  zoom?: number;
  /** Rotação extra no eixo Y em GRAUS, somada à rotação base (salva no config do monstro) */
  configRotY?: number;
  chestZoom?: number;
  chestOffsetX?: number;
  chestOffsetY?: number;
  chestRotY?: number;
  chestOpenOffsetX?: number;
  chestOpenOffsetY?: number;
  chestSwapSides?: boolean;
  /** Cor HEX aplicada nos materiais do modelo (efeitos de dano). null = sem tint */
  effectTint?: string | null;
  /** Ativa o estado de fúria: pulso incandescente vermelho nos blocos 3D do modelo */
  enraged?: boolean;
  /** Distância da câmera (default 10). Aumente p/ monstros com zoom alto não cortarem a cabeça. */
  cameraDistance?: number;
  /** Desmonta o modelo (malhas espalhadas/caídas) — efeito estrondo em monstros GLB. */
  shatteredCount?: number;
  /** Multiplicador de velocidade da animação (1 = normal; 0 = parado/congelado). */
  slowFactor?: number;
  /** Mantém o buffer do canvas (necessário para capturar toDataURL — fatality de corte). */
  preserveDrawingBuffer?: boolean;
  /** Expõe o canvas WebGL assim que criado (para capturar "foto" do modelo). */
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

export function computeChestSlide(scene: any): { closedX: number; openX: number } | null {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const left: any[] = [];
  const right: any[] = [];
  s.traverse((child: any) => {
    if (child.isMesh) {
      const box = new THREE.Box3().setFromObject(child);
      const c = box.getCenter(new THREE.Vector3());
      if (c.x <= 0) left.push(box.clone());
      else right.push(box.clone());
    }
  });
  if (left.length === 0 || right.length === 0) return null;
  const leftBox = new THREE.Box3();
  left.forEach((b) => leftBox.union(b));
  const rightBox = new THREE.Box3();
  right.forEach((b) => rightBox.union(b));

  let closedBox = leftBox;
  let openBox = rightBox;
  const leftH = leftBox.max.y - leftBox.min.y;
  const rightH = rightBox.max.y - rightBox.min.y;
  if (Math.abs(leftH - rightH) > Math.max(leftH, rightH) * 0.05) {
    if (rightH < leftH) { closedBox = rightBox; openBox = leftBox; }
  }

  return {
    closedX: closedBox.getCenter(new THREE.Vector3()).x,
    openX: openBox.getCenter(new THREE.Vector3()).x,
  };
}

export function computeChestBaselineFit(
  scene: any,
  twoState: { closedX: number; openX: number } | null,
  swapSides = false
): { scale: number; posX: number; posY: number; posZ: number } {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const box = new THREE.Box3();

  if (twoState) {
    const autoClosedIsRight = twoState.closedX > 0;
    const useRight = swapSides ? !autoClosedIsRight : autoClosedIsRight;
    s.traverse((child: any) => {
      if (child.isMesh) {
        const b = new THREE.Box3().setFromObject(child);
        const c = b.getCenter(new THREE.Vector3()).x;
        if (useRight ? c > 0 : c <= 0) box.union(b);
      }
    });
  } else {
    box.setFromObject(s);
  }

  if (box.isEmpty()) return { scale: 2.8, posX: 0, posY: -1, posZ: 0 };

  const h = Math.max(0.001, box.max.y - box.min.y);
  const w = Math.max(0.001, box.max.x - box.min.x);
  const cx = (box.max.x + box.min.x) / 2;
  const cy = (box.max.y + box.min.y) / 2;
  const cz = (box.max.z + box.min.z) / 2;
  const fitScale = Math.max(0.001, Math.min(20, 6.5 / Math.max(h, w)));
  return {
    scale: fitScale,
    posX: twoState ? 0 : cx * fitScale,
    posY: 1.5 - cy * fitScale,
    posZ: twoState ? 0 : cz * fitScale,
  };
}

export function computeEntityFit(scene: any): { scale: number; posY: number } {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(s);
  if (box.isEmpty() || !isFinite(box.min.y)) return { scale: 2.6, posY: -1.2 };
  const h = Math.max(0.001, box.max.y - box.min.y);
  const w = Math.max(0.001, box.max.x - box.min.x);
  const d = Math.max(0.001, box.max.z - box.min.z);
  const minY = box.min.y;
  const maxDim = Math.max(h, w, d);
  const fitScale = Math.max(0.001, Math.min(20, 4.2 / maxDim));
  const posY = Math.max(-3, Math.min(3, -1.2 - minY * fitScale));
  return { scale: fitScale, posY };
}

function resolveTargetRotationY(role?: 'player' | 'monster', animationName?: string, configRotY?: number): number {
  const extra = (configRotY ?? 0) * (Math.PI / 180);
  if (!role) return Math.PI + extra;
  const isCombatAnim = animationName?.startsWith('attack') || animationName === 'hurt' || animationName?.startsWith('death');
  if (isCombatAnim) {
    return role === 'player' ? Math.PI / 2 + extra : -Math.PI / 2 + extra;
  }
  return Math.PI + extra;
}

export default React.memo(function CustomModelViewer({
  modelUrl,
  textureUrl,
  animation = 'idle',
  size = 150,
  width,
  height,
  role,
  interactive = false,
  zoom = 1,
  configRotY,
  chestZoom,
  chestOffsetX,
  chestOffsetY,
  chestRotY,
  chestOpenOffsetX,
  chestOpenOffsetY,
  chestSwapSides = false,
  effectTint = null,
  enraged = false,
  shatteredCount = 0,
  slowFactor = 1,
  preserveDrawingBuffer = false,
  onCanvasReady,
  cameraDistance = 10,
}: CustomModelViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isChest =
    modelUrl.includes('chest') ||
    modelUrl.toLowerCase().includes('bau') ||
    chestZoom !== undefined ||
    chestOffsetX !== undefined;
  const allowInteraction = !isChest && interactive;
  const w = width ?? size;
  const h = height ?? size;

  const onCanvasReadyRef = useRef(onCanvasReady);
  useEffect(() => {
    onCanvasReadyRef.current = onCanvasReady;
  }, [onCanvasReady]);

  // Refs mutáveis para o loop de animação reagir a mudanças de props sem recarregar o GLB
  const stateRef = useRef({
    animation,
    role,
    zoom,
    configRotY,
    chestZoom,
    chestOffsetX,
    chestOffsetY,
    chestRotY,
    chestOpenOffsetX,
    chestOpenOffsetY,
    chestSwapSides,
    effectTint,
    enraged,
    shatteredCount,
    slowFactor,
    cameraDistance,
  });
  stateRef.current = {
    animation,
    role,
    zoom,
    configRotY,
    chestZoom,
    chestOffsetX,
    chestOffsetY,
    chestRotY,
    chestOpenOffsetX,
    chestOpenOffsetY,
    chestSwapSides,
    effectTint,
    enraged,
    shatteredCount,
    slowFactor,
    cameraDistance,
  };

  // Refs de cena/objetos ativos para efeitos dinâmicos
  const runtimeRef = useRef<{
    renderer?: any;
    scene?: any;
    camera?: any;
    controls?: any;
    outerGroup?: any;
    slideGroup?: any;
    modelScene?: any;
    mixer?: any;
    actions?: Record<string, any>;
    activeAction?: any;
    initialTransforms?: Map<string, { position: any; rotation: any; scale: any }>;
    chestSlide?: { closedX: number; openX: number } | null;
    hasOpenAnim?: boolean;
    fit?: any;
    slideTargetX?: number;
  }>({});

  const safeModelUrl = resolveModelUrl(modelUrl);

  // Inicialização do WebGLRenderer + carga do GLB via GLTFLoader nativo (mesmo engine do MonsterThumb/Ranch3D)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !safeModelUrl) return;

    let cancelled = false;
    let rafId = 0;
    const rt: typeof runtimeRef.current = {};
    runtimeRef.current = rt;

    const initW = Math.max(1, container.clientWidth || (typeof w === 'number' ? w : 150));
    const initH = Math.max(1, container.clientHeight || (typeof h === 'number' ? h : 150));

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.outline = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rt.renderer = renderer;
    onCanvasReadyRef.current?.(renderer.domElement);

    const scene = new THREE.Scene();
    rt.scene = scene;
    applyEnvironment(THREE, renderer, scene, { intensity: 1.05, exposure: 0.9 });

    const ambient = new THREE.AmbientLight(0xffffff, 1.5);
    scene.add(ambient);
    const dir = new THREE.DirectionalLight(0xffffff, 0.7);
    dir.position.set(5, 10, 5);
    scene.add(dir);

    const camera = new THREE.PerspectiveCamera(45, initW / initH, 0.1, 1000);
    camera.position.set(0, 2.5, stateRef.current.cameraDistance || 10);
    rt.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = allowInteraction;
    controls.enableRotate = allowInteraction;
    controls.target.set(0, 1.2, 0);
    controls.update();
    rt.controls = controls;

    const ro = new ResizeObserver(() => {
      if (!container || !rt.renderer || !rt.camera) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw > 0 && ch > 0) {
        rt.renderer.setSize(cw, ch);
        rt.camera.aspect = cw / ch;
        rt.camera.updateProjectionMatrix();
      }
    });
    ro.observe(container);

    const loader = new GLTFLoader();
    if ((loader as any).setCrossOrigin) (loader as any).setCrossOrigin('anonymous');

    loader.load(
      safeModelUrl,
      (gltf: any) => {
        if (cancelled) return;
        const modelScene = gltf.scene;
        const animations: any[] = gltf.animations || [];

        const initialTransforms = new Map<string, { position: any; rotation: any; scale: any }>();
        modelScene.traverse((child: any) => {
          if (child.isMesh) child.frustumCulled = false;
          initialTransforms.set(child.uuid, {
            position: child.position.clone(),
            rotation: child.rotation.clone(),
            scale: child.scale.clone(),
          });
        });

        tuneMaterialsForEnv(modelScene, 1.05);
        applyTextureAnisotropy(modelScene, renderer);

        const hasOpenAnim = animations.some((a: any) => /open/i.test(a.name));
        let fit: any;
        let chestSlide: { closedX: number; openX: number } | null = null;
        if (isChest) {
          chestSlide = !hasOpenAnim ? computeChestSlide(modelScene) : null;
          fit = computeChestBaselineFit(modelScene, chestSlide, stateRef.current.chestSwapSides);
        } else {
          const cached = entityFitCache.get(safeModelUrl);
          if (cached) {
            fit = cached;
          } else {
            fit = computeEntityFit(modelScene);
            entityFitCache.set(safeModelUrl, fit);
          }
        }

        const outerGroup = new THREE.Group();
        const slideGroup = new THREE.Group();
        slideGroup.add(modelScene);
        outerGroup.add(slideGroup);
        scene.add(outerGroup);

        const mixer = new THREE.AnimationMixer(modelScene);
        const actions: Record<string, any> = {};
        animations.forEach((clip: any) => {
          actions[clip.name] = mixer.clipAction(clip);
        });

        rt.outerGroup = outerGroup;
        rt.slideGroup = slideGroup;
        rt.modelScene = modelScene;
        rt.mixer = mixer;
        rt.actions = actions;
        rt.initialTransforms = initialTransforms;
        rt.chestSlide = chestSlide;
        rt.hasOpenAnim = hasOpenAnim;
        rt.fit = fit;

        // Aplica layout inicial imediatamente (sem salto no 1º frame)
        applyGroupTransform(rt, stateRef.current, isChest, true);
        playAnimation(rt, stateRef.current.animation);
        if (textureUrl && !/\.(glb|gltf)(\?|$)/i.test(textureUrl)) {
          applyCustomTexture(modelScene, textureUrl);
        }
      },
      undefined,
      (err: any) => {
        if (!cancelled) console.warn('CustomModelViewer: Error loading GLB:', safeModelUrl, err);
      }
    );

    const clock = new THREE.Clock();
    const animate = () => {
      if (cancelled) return;
      rafId = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.1);
      const st = stateRef.current;

      if (rt.mixer) {
        rt.mixer.timeScale = Math.max(0, st.slowFactor ?? 1);
        rt.mixer.update(delta);
      }

      if (rt.slideGroup && typeof rt.slideTargetX === 'number') {
        const curX = rt.slideGroup.position.x;
        const nextX = THREE.MathUtils.damp(curX, rt.slideTargetX, 8, delta);
        if (Math.abs(nextX - curX) > 0.0001) rt.slideGroup.position.x = nextX;
      }

      if (st.enraged && rt.modelScene) {
        const pulse = 0.5 + 0.45 * Math.sin(clock.elapsedTime * 6.5);
        rt.modelScene.traverse((child: any) => {
          if (child.isMesh && child.material) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            mats.forEach((mat: any) => {
              if (!mat.color) return;
              if (!mat._originalColor) mat._originalColor = mat.color.clone();
              mat.color.copy(mat._originalColor).lerp(new THREE.Color('#ff1111'), pulse);
              if ('emissive' in mat && mat.emissive) {
                if (!mat._originalEmissive) mat._originalEmissive = mat.emissive.clone();
                mat.emissive.setRGB(pulse * 0.8, 0.02, 0.02);
              }
              mat.needsUpdate = true;
            });
          }
        });
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      try { controls.dispose(); } catch {}
      try { disposeEnvironment(scene); } catch {}
      try { renderer.dispose(); } catch {}
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      onCanvasReadyRef.current?.(null);
      runtimeRef.current = {};
    };
  }, [safeModelUrl, isChest, allowInteraction, preserveDrawingBuffer]);

  // Atualiza distância da câmera quando muda
  useEffect(() => {
    const rt = runtimeRef.current;
    if (rt.camera && rt.camera.position.z !== cameraDistance) {
      rt.camera.position.z = cameraDistance;
      rt.camera.updateProjectionMatrix();
    }
  }, [cameraDistance]);

  // Atualiza textura customizada quando muda
  useEffect(() => {
    const rt = runtimeRef.current;
    if (rt.modelScene && textureUrl && !/\.(glb|gltf)(\?|$)/i.test(textureUrl)) {
      applyCustomTexture(rt.modelScene, textureUrl);
    }
  }, [textureUrl]);

  // Atualiza transformação / zoom / rotação / offsets
  useEffect(() => {
    applyGroupTransform(runtimeRef.current, stateRef.current, isChest, false);
  }, [
    isChest,
    zoom,
    configRotY,
    role,
    animation,
    chestZoom,
    chestOffsetX,
    chestOffsetY,
    chestRotY,
    chestOpenOffsetX,
    chestOpenOffsetY,
    chestSwapSides,
  ]);

  // Atualiza animação quando muda
  useEffect(() => {
    playAnimation(runtimeRef.current, animation);
  }, [animation]);

  // Atualiza tint / fúria
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt.modelScene || enraged) return;
    rt.modelScene.traverse((child: any) => {
      if (child.isMesh && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((mat: any) => {
          if (!mat.color) return;
          if (!mat._originalColor) mat._originalColor = mat.color.clone();
          if (!mat._originalEmissive && mat.emissive) mat._originalEmissive = mat.emissive.clone();
          if (effectTint) {
            const tint = new THREE.Color(effectTint);
            mat.color.copy(mat._originalColor).lerp(tint, 0.35);
            if ('emissive' in mat && mat.emissive) {
              mat.emissive.copy(tint).multiplyScalar(0.25);
            }
          } else {
            mat.color.copy(mat._originalColor);
            if ('emissive' in mat && mat.emissive) {
              if (mat._originalEmissive) mat.emissive.copy(mat._originalEmissive);
              else mat.emissive.setRGB(0, 0, 0);
            }
          }
          mat.needsUpdate = true;
        });
      }
    });
  }, [effectTint, enraged, textureUrl]);

  // Atualiza desmontagem (estrondo)
  useEffect(() => {
    const rt = runtimeRef.current;
    const scene = rt.modelScene;
    const initialTransforms = rt.initialTransforms;
    if (!scene || !initialTransforms) return;

    const count = Math.max(0, Math.floor(shatteredCount || 0));
    if (count <= 0) {
      scene.traverse((child: any) => {
        const initial = initialTransforms.get(child.uuid);
        if (initial) {
          child.position.copy(initial.position);
          child.rotation.copy(initial.rotation);
          child.scale.copy(initial.scale);
        }
      });
      return;
    }

    const meshes: any[] = [];
    scene.traverse((child: any) => {
      if (child.isMesh) meshes.push(child);
    });
    meshes.sort((a, b) => a.getWorldPosition(new THREE.Vector3()).y - b.getWorldPosition(new THREE.Vector3()).y);
    const n = Math.min(count, Math.max(0, meshes.length - 1));
    meshes.forEach((m, idx) => {
      const initial = initialTransforms.get(m.uuid);
      if (!initial) return;
      if (idx < n) {
        const deltaY = -Math.max(0.2, initial.position.y);
        m.position.copy(initial.position).add(new THREE.Vector3((Math.random() - 0.5) * 4, deltaY, (Math.random() - 0.5) * 4));
        m.rotation.set((Math.random() - 0.5) * Math.PI * 1.5, (Math.random() - 0.5) * Math.PI * 2, (Math.random() - 0.5) * Math.PI * 1.5);
      }
    });
  }, [shatteredCount]);

  return (
    <div
      ref={containerRef}
      style={{
        width: w,
        height: h,
        position: 'relative',
        overflow: 'hidden',
        flexShrink: 0,
        pointerEvents: allowInteraction ? 'auto' : 'none',
      }}
    />
  );
});

function applyCustomTexture(modelScene: any, textureUrl: string) {
  const loader = new THREE.TextureLoader();
  loader.crossOrigin = 'anonymous';
  loader.load(
    textureUrl,
    (texture: any) => {
      texture.flipY = false;
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      modelScene.traverse((child: any) => {
        if (child.isMesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          const newMats = mats.map((m: any) => {
            const nm = m.clone();
            nm.map = texture;
            nm.transparent = false;
            nm.alphaTest = 0.5;
            nm.needsUpdate = true;
            return nm;
          });
          child.material = Array.isArray(child.material) ? newMats : newMats[0];
        }
      });
    },
    undefined,
    (err: any) => console.error('Erro ao carregar textura customizada:', err)
  );
}

function applyGroupTransform(rt: any, st: any, isChest: boolean, snapSlide: boolean) {
  if (!rt.outerGroup || !rt.slideGroup || !rt.fit) return;
  const fit = rt.fit;
  rt.slideGroup.rotation.set(0, resolveTargetRotationY(st.role, st.animation, st.configRotY), 0);

  if (rt.chestSlide) {
    const target = st.chestSwapSides
      ? (st.animation === 'open' ? rt.chestSlide.closedX : rt.chestSlide.openX)
      : (st.animation === 'open' ? rt.chestSlide.openX : rt.chestSlide.closedX);
    rt.slideTargetX = target;
    if (snapSlide) rt.slideGroup.position.x = target;
  }

  if (!isChest) {
    const effectiveZoom = Math.max(0.2, Math.min(4, st.zoom ?? 1));
    rt.outerGroup.position.set(0, fit.posY, 0);
    rt.outerGroup.scale.setScalar(fit.scale * effectiveZoom);
    rt.outerGroup.rotation.set(0, 0, 0);
    return;
  }

  const isOpen = st.animation === 'open';
  const offX = isOpen ? (st.chestOpenOffsetX ?? st.chestOffsetX ?? 0) : (st.chestOffsetX ?? 0);
  const offY = isOpen ? (st.chestOpenOffsetY ?? st.chestOffsetY ?? 0) : (st.chestOffsetY ?? 0);
  const chestZoomEff = Math.max(0.1, Math.min(5, st.chestZoom ?? 1));
  const rotRad = ((((st.chestRotY ?? 0) % 360) + 360) % 360) * Math.PI / 180;
  rt.outerGroup.position.set(
    (fit.posX ? fit.posX + offX : offX),
    fit.posY + offY,
    fit.posZ || 0
  );
  rt.outerGroup.scale.setScalar(fit.scale * chestZoomEff);
  rt.outerGroup.rotation.set(0, rotRad, 0);
}

function playAnimation(rt: any, animationName?: string) {
  if (!rt.actions || !rt.mixer || !rt.modelScene) return;
  const actions = rt.actions;
  let targetAction: any = null;

  if (animationName && animationName !== 'none') {
    const possibleNames = [
      animationName,
      animationName.toUpperCase(),
      animationName.toLowerCase(),
      `animation.${animationName}`,
      `animation.${animationName.toLowerCase()}`,
      `Armature|${animationName}`,
      `Armature|${animationName.toLowerCase()}`,
      'attack1',
      'attack2',
      'animation.idle',
      'animation.walk',
    ];
    for (const name of possibleNames) {
      if (actions[name]) {
        targetAction = actions[name];
        break;
      }
    }
  }

  if (!targetAction && Object.keys(actions).length > 0) {
    targetAction = Object.values(actions)[0];
  }

  if (targetAction && targetAction !== rt.activeAction) {
    if (rt.initialTransforms) {
      rt.modelScene.traverse((child: any) => {
        if (child === rt.modelScene) return;
        const initial = rt.initialTransforms.get(child.uuid);
        if (initial) {
          child.position.copy(initial.position);
          child.rotation.copy(initial.rotation);
          child.scale.copy(initial.scale);
        }
      });
    }
    rt.mixer.stopAllAction();
    targetAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.2).play();
    rt.activeAction = targetAction;
  }
}
