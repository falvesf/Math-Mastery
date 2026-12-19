import React, { useEffect, useMemo, useRef } from 'react';
// @ts-ignore
import { Canvas, useFrame, useThree } from '@react-three/fiber';
// @ts-ignore
import { useGLTF, useAnimations, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { getSafeUrl } from '../lib/utils';
import { applyEnvironment, disposeEnvironment, tuneMaterialsForEnv, applyTextureAnisotropy } from '../lib/studioEnv';

// Cache global em memória de enquadramento (fit) de entidades 3D por URL de modelo seguro.
// Garante que o bounding box do modelo seja calculado uma única vez na pose neutra (rest pose)
// e NUNCA sofra desvios causados por animações ativas de ossos, pulos ou respiração.
// @ts-ignore
const entityFitCache = new Map<string, { scale: number; posY: number }>();

// Aplica o environment de estúdio (PMREM procedural) na cena R3F: faz os metais
// (metalness alto) refletirem como no Sketchfab em vez de ficarem cinza/preto.
// @ts-ignore
function StudioEnvironment() {
  // @ts-ignore
  const { gl, scene } = useThree();
  useEffect(() => {
    applyEnvironment(THREE, gl, scene, { intensity: 1.05, exposure: 0.9 });
    return () => disposeEnvironment(scene);
  }, [gl, scene]);
  return null;
}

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
  /** Desmonta o modelo (malhas espalhadas/caídas) — efeito estrondo em monstros GLB.
   *  Nº de "partes" que caíram (0 = intacto). As malhas inferiores caem primeiro. */
  shatteredCount?: number;
  /** Multiplicador de velocidade da animação (1 = normal; 0 = parado/congelado). */
  slowFactor?: number;
  /** Mantém o buffer do canvas (necessário para capturar toDataURL — fatality de corte). */
  preserveDrawingBuffer?: boolean;
  /** Expõe o canvas WebGL assim que criado (para capturar "foto" do modelo). */
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

// Para baús "de dois estados" (fechado à esquerda + aberto à direita no MESMO .glb,
// sem animação de ossos): detecta o centro de cada baú para saber a distância do deslize.
// Retorna null se não conseguir separar em dois grupos (ex.: um único mesh).
// Usa uma CÓPIA da cena (matrizes locais autoradas) para ser estável, independente
// de rotação/escala aplicadas em runtime pelo R3F.
export function computeChestSlide(scene: THREE.Object3D): { closedX: number; openX: number } | null {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const left: THREE.Box3[] = [];
  const right: THREE.Box3[] = [];
  s.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const box = new THREE.Box3().setFromObject(child as THREE.Object3D);
      const c = box.getCenter(new THREE.Vector3());
      if (c.x <= 0) left.push(box.clone());
      else right.push(box.clone());
    }
  });
  if (left.length === 0 || right.length === 0) return null;
  const leftBox = new THREE.Box3();
  left.forEach(b => leftBox.union(b));
  const rightBox = new THREE.Box3();
  right.forEach(b => rightBox.union(b));

  // Detecção automática: o baú FECHADO costuma ser mais baixo (tampa abaixada);
  // o ABERTO mais alto (tampa levantada). Se as alturas diferirem de forma
  // significativa, o menor é o fechado — independente do lado.
  let closedBox = leftBox;
  let openBox = rightBox;
  const leftH = leftBox.max.y - leftBox.min.y;
  const rightH = rightBox.max.y - rightBox.min.y;
  if (Math.abs(leftH - rightH) > Math.max(leftH, rightH) * 0.05) {
    if (rightH < leftH) { closedBox = rightBox; openBox = leftBox; }
  }

  return {
    closedX: closedBox.getCenter(new THREE.Vector3()).x,
    openX: openBox.getCenter(new THREE.Vector3()).x
  };
}

// Encaixe base (baseline) para baús: faz o baú (ou o baú fechado, se "de dois estados")
// preencher ~78% da área visível com zoom=1. Retorna { scale, posY }.
// Com zoom/offsets manuais, o usuário ajusta por cima (WYSIWYG com o preview).
// Usa CÓPIA da cena (matrizes locais) para ficar estável durante giro/zoom.
export function computeChestBaselineFit(scene: THREE.Object3D, twoState: { closedX: number; openX: number } | null, swapSides = false): { scale: number; posX: number; posY: number; posZ: number } {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const box = new THREE.Box3();

  if (twoState) {
    // Encaixa o cluster identificado como FECHADO (pela detecção automática),
    // respeitando a inversão manual se o admin tiver marcado "Inverter lados".
    const autoClosedIsRight = twoState.closedX > 0;
    const useRight = swapSides ? !autoClosedIsRight : autoClosedIsRight;
    s.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const b = new THREE.Box3().setFromObject(child as THREE.Object3D);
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
  // Clamp largo para permitir encolher modelos grandes (ex.: autorados enormes)
  const fitScale = Math.max(0.001, Math.min(20, 6.5 / Math.max(h, w)));
  // Centraliza na altura do alvo da câmera (y=1.5) e no eixo X/Z para baús únicos fora do centro
  return {
    scale: fitScale,
    posX: twoState ? 0 : cx * fitScale,
    posY: 1.5 - cy * fitScale,
    posZ: twoState ? 0 : cz * fitScale,
  };
}

// Encaixe automático para ENTIDADES (jogadores/monstros):
// calcula a bounding box do modelo e ajusta a escala para preencher ~50% da área
// visível. A BASE (pés) fica ancorada perto do FUNDO da área (y≈-1.2) — o boneco
// "fica em pé" no chão (não voa) e, ao dar zoom, cresce PARA CIMA a partir dos
// pés, sem cortar a cabeça no topo dentro da faixa de zoom razoável.
// Câmera: posição [0,3,10], fov 45, alvo y=1.5 → altura visível ≈ 8.4 unidades.
export function computeEntityFit(scene: THREE.Object3D): { scale: number; posY: number } {
  const s = scene.clone();
  s.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(s);
  if (box.isEmpty() || !isFinite(box.min.y)) return { scale: 2.6, posY: -1.2 };
  const h = Math.max(0.001, box.max.y - box.min.y);
  const w = Math.max(0.001, box.max.x - box.min.x);
  const d = Math.max(0.001, box.max.z - box.min.z);
  const minY = box.min.y;
  const maxDim = Math.max(h, w, d);
  // Alvo ~4.2 unidades (50% da altura visível) — margem para o zoom crescer
  const fitScale = Math.max(0.001, Math.min(20, 4.2 / maxDim));
  // Base ancorada perto do fundo da área, MAS com CLAMP para o modelo nunca
  // sair da área visível (mesmo se a bounding box estiver imprecisa).
  const posY = Math.max(-3, Math.min(3, -1.2 - minY * fitScale));
  return { scale: fitScale, posY };
}

// @ts-ignore
function Model({ modelUrl, textureUrl, animationName, role, chestSwapSides, configRotY, effectTint = null, enraged = false, shatteredCount = 0, slowFactor = 1 }: { modelUrl: string, textureUrl?: string, animationName?: string, role?: 'player' | 'monster', chestSwapSides?: boolean, configRotY?: number, effectTint?: string | null, enraged?: boolean, shatteredCount?: number, slowFactor?: number }) {
  const safeModelUrl = resolveModelUrl(modelUrl);
  // @ts-ignore
  const { scene: originalScene, animations } = useGLTF(safeModelUrl);
  
  // Clone para não mutar o GLTF cacheado (se houver múltiplos renders) e desliga o
  // frustum culling das malhas (evita "cortar" partes do modelo em certos ângulos).
  const scene = useMemo(() => {
    const c = originalScene.clone();
    c.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).frustumCulled = false;
      }
    });
    return c;
  }, [originalScene]);

  // Brilho PBR: intensifica o environment nos metais (dourado etc.) + anisotropia
  // (evita a textura "cintilar" em ângulos oblíquos).
  // @ts-ignore
  const { gl } = useThree();
  useEffect(() => { tuneMaterialsForEnv(scene, 1.05); applyTextureAnisotropy(scene, gl); }, [scene, gl]);

  // Efeito de dano direto nos materiais do modelo (veneno/fogo/sangramento/impacto).
  // Usa cor + emissive para ficar visível mesmo em modelos escuros e texturizados.
  useEffect(() => {
    if (enraged) return;
    scene.traverse((child: any) => {
      if (child.isMesh && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((mat: any) => {
          if (!mat.color) return;
          if (!mat._originalColor) mat._originalColor = mat.color.clone();
          if (!mat._originalEmissive && mat.emissive) mat._originalEmissive = mat.emissive.clone();
          if (effectTint) {
            const tint = new THREE.Color(effectTint);
            // Tint SUTIL: mistura leve na cor + emissive baixo, para parecer um efeito
            // translúcido por cima (e não uma pintura sólida).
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
  }, [scene, effectTint, enraged, textureUrl]);

  // Efeito de fúria: pulso incandescente vermelho nos blocos 3D do modelo
  useFrame((state) => {
    if (!enraged) return;
    const pulse = 0.5 + 0.45 * Math.sin(state.clock.elapsedTime * 6.5);
    scene.traverse((child: any) => {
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
  });

  // Restaura materiais quando sai do estado de fúria
  useEffect(() => {
    if (!enraged) {
      scene.traverse((child: any) => {
        if (child.isMesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((mat: any) => {
            if (mat._originalColor && mat.color) mat.color.copy(mat._originalColor);
            if (mat._originalEmissive && mat.emissive) mat.emissive.copy(mat._originalEmissive);
            else if (mat.emissive) mat.emissive.setRGB(0, 0, 0);
            mat.needsUpdate = true;
          });
        }
      });
    }
  }, [enraged, scene]);

  const { actions, mixer } = useAnimations(animations, scene);

  // Lentidão progressiva (gelo): reduz a velocidade da animação. 0 = parado (congelado).
  useEffect(() => {
    if (mixer) mixer.timeScale = Math.max(0, slowFactor);
  }, [mixer, slowFactor]);

  // Guarda a pose original neutra (rest pose) de todos os ossos e meshes antes de qualquer animação
  const initialTransforms = useMemo(() => {
    const map = new Map();
    originalScene.traverse((child) => {
      map.set(child.uuid, {
        position: child.position.clone(),
        rotation: child.rotation.clone(),
        scale: child.scale.clone()
      });
    });
    return map;
  }, [originalScene]);

  // Desmontagem progressiva (efeito estrondo) para GLB:
//  - as malhas INFERIORES caem primeiro e ficam no chão aleatoriamente;
//  - as malhas VIVAS ficam no lugar → o monstro nunca desaparece durante a luta.
// Offsets são DELTAS sobre a pose original; estáveis para o mesmo count.
  const shatteredOffsets = useMemo(() => {
    const count = Math.max(0, Math.floor(shatteredCount || 0));
    if (count <= 0) return null;
    const meshes: THREE.Mesh[] = [];
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    if (meshes.length === 0) return null;
    // Ordena de BAIXO para CIMA (as partes de baixo caem antes)
    meshes.sort((a, b) => {
      const ay = a.getWorldPosition(new THREE.Vector3()).y;
      const by = b.getWorldPosition(new THREE.Vector3()).y;
      return ay - by;
    });
    // SEMPRE mantém ao menos 1 malha viva (a "cabeça"), como no modelo cubo — o GLB
    // costuma ter poucas malhas, então sem esse cap o monstro sumiria no meio da luta.
    const n = Math.min(count, Math.max(0, meshes.length - 1));
    const map = new Map();
    meshes.forEach((m, idx) => {
      const original = initialTransforms.get(m.uuid);
      if (!original) return;
      if (idx < n) {
        // Parte desmembrada: cai no chão (delta para a base) + rotação aleatória.
        // Usa o próprio Y original para o delta: a parte desce até a base, nunca para baixo dela.
        const deltaY = -Math.max(0.2, original.position.y);
        map.set(m.uuid, {
          posDelta: new THREE.Vector3((Math.random() - 0.5) * 4, deltaY, (Math.random() - 0.5) * 4),
          rot: new THREE.Euler((Math.random() - 0.5) * Math.PI * 1.5, (Math.random() - 0.5) * Math.PI * 2, (Math.random() - 0.5) * Math.PI * 1.5),
        });
      }
      // As partes VIVAS ficam no lugar (não afundam) → o monstro nunca desaparece.
    });
    return map;
  }, [shatteredCount, scene, initialTransforms]);

  useEffect(() => {
    if (!shatteredOffsets) return;
    scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const initial = initialTransforms.get(child.uuid);
        const o = shatteredOffsets.get(child.uuid);
        if (initial && o) {
          child.position.copy(initial.position).add(o.posDelta);
          if (o.rot) child.rotation.copy(o.rot);
        }
      }
    });
    return () => {
      // Restaura a pose original quando a desmontagem mudar/terminar
      scene.traverse((child) => {
        const initial = initialTransforms.get(child.uuid);
        if (initial) {
          child.position.copy(initial.position);
          child.rotation.copy(initial.rotation);
          child.scale.copy(initial.scale);
        }
      });
    };
  }, [shatteredCount, shatteredOffsets, scene, initialTransforms]);

  useEffect(() => {
    // Só aplica a "skin" se ela for uma IMAGEM. Se o campo vier com o próprio .glb
    // (comum em monstros com skin embutida), NÃO sobrescreve (senão vira "só ossos").
    if (textureUrl && !/\.(glb|gltf)(\?|$)/i.test(textureUrl)) {
      const loader = new THREE.TextureLoader();
      loader.crossOrigin = 'anonymous';
      loader.load(textureUrl, (texture) => {
        texture.flipY = false; // GLTF padrão usa flipY falso
        texture.magFilter = THREE.NearestFilter; // Para manter o estilo pixel art
        texture.minFilter = THREE.NearestFilter;
        scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            if (mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const newMats = mats.map((m: any) => {
                const nm = m.clone();
                nm.map = texture;
                nm.transparent = false;
                nm.alphaTest = 0.5;
                nm.needsUpdate = true;
                return nm;
              });
              mesh.material = Array.isArray(mesh.material) ? (newMats as any) : (newMats[0] as any);
            }
          }
        });
      }, undefined, (err) => {
        console.error('Erro ao carregar textura customizada:', err);
      });
    }
  }, [scene, textureUrl]);

  useEffect(() => {
    let targetAction: THREE.AnimationAction | null = null;
    
    if (animationName && animationName !== 'none') {
      const possibleNames = [
        animationName, 
        animationName.toUpperCase(), 
        animationName.toLowerCase(), 
        `animation.${animationName}`, 
        `animation.${animationName.toLowerCase()}`,
        `Armature|${animationName}`,
        `Armature|${animationName.toLowerCase()}`,
        `attack1`,
        `attack2`,
        'animation.idle', 
        'animation.walk'
      ];
      for (const name of possibleNames) {
        if (actions[name]) {
          targetAction = actions[name];
          break;
        }
      }
    }

    if (!targetAction && Object.keys(actions).length > 0) {
       targetAction = Object.values(actions)[0]; // Fallback to first animation
    }

    if (targetAction) {
      // Restaura a pose original do esqueleto antes de transicionar
      // Isso impede que ossos "presos" por animações anteriores deformem ou movam o modelo pra perto da câmera
      scene.traverse((child) => {
        if (child === scene) return; // Não sobrescreve o transform da raiz da cena
        const initial = initialTransforms.get(child.uuid);
        if (initial) {
          child.position.copy(initial.position);
          child.rotation.copy(initial.rotation);
          child.scale.copy(initial.scale);
        }
      });
      
      mixer.stopAllAction();
      targetAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.2).play();
      return () => { targetAction?.fadeOut(0.2); };
    }
  }, [actions, animationName, mixer, scene, initialTransforms]);

  const targetRotation: [number, number, number] = React.useMemo(() => {
    // Rotação extra definida pelo usuário (graus → radianos), compensa GLBs autorados de costas/lado.
    const extra = (configRotY ?? 0) * (Math.PI / 180);
    if (!role) {
      // Editor / Visualizador: virado para a frente (para a câmera)
      return [0, Math.PI + extra, 0];
    }
    const isCombatAnim = animationName?.startsWith('attack') || animationName === 'hurt' || animationName?.startsWith('death');
    if (isCombatAnim) {
      // Durante o combate ativo: jogador à esquerda vira para a direita; monstro à direita vira para a esquerda
      return role === 'player' ? [0, Math.PI / 2 + extra, 0] : [0, -Math.PI / 2 + extra, 0];
    }
    // Em repouso (início das lutas / idle na arena): ambos olham de frente para a câmera
    return [0, Math.PI + extra, 0];
  }, [role, animationName, configRotY]);

  // Baú "de dois estados" (fechado | aberto no mesmo arquivo, SEM animação de ossos):
  // quando o arquivo tem animação 'open' de verdade, deixamos a animação rodar.
  // Quando NÃO tem, usamos o deslize horizontal para revelar o baú aberto.
  const isChest = modelUrl.includes('chest') || modelUrl.toLowerCase().includes('bau') || chestZoom !== undefined || chestOffsetX !== undefined;
  const hasOpenAnimation = Object.keys(actions).some(name => /open/i.test(name));
  const chestSlide = React.useMemo(() => {
    if (!isChest || hasOpenAnimation) return null;
    return computeChestSlide(scene);
  }, [isChest, hasOpenAnimation, scene]);

  const slideTargetX = React.useMemo(() => {
    if (!chestSlide) return 0;
    // Se o arquivo tiver o fechado no lado invertido, troca os lados
    const target = chestSwapSides
      ? (animationName === 'open' ? chestSlide.closedX : chestSlide.openX)
      : (animationName === 'open' ? chestSlide.openX : chestSlide.closedX);
    return target;
  }, [chestSlide, animationName, chestSwapSides]);

  const slideGroupRef = useRef<THREE.Group>(null);
  const isFirstSlideFrame = useRef(true);
  useFrame((_, delta) => {
    const g = slideGroupRef.current;
    if (!g) return;
    if (isFirstSlideFrame.current) {
      g.position.x = slideTargetX;
      isFirstSlideFrame.current = false;
      return;
    }
    const next = THREE.MathUtils.damp(g.position.x, slideTargetX, 8, delta);
    if (Math.abs(next - g.position.x) > 0.0001) g.position.x = next;
  });

  return (
    <group ref={slideGroupRef} rotation={targetRotation}>
      <primitive object={scene} />
    </group>
  );
}

// Decide como enquadrar o modelo na área:
//  - Baús: enquadramento MANUAL (baseline + chestZoom + offsets + giro), WYSIWYG com o preview.
//  - Jogadores/monstros: escala/posição fixas (comportamento atual).
function ModelGroup({ modelUrl, textureUrl, animationName, role, zoom = 1, chestZoom = 1, chestOffsetX = 0, chestOffsetY = 0, chestRotY = 0, chestOpenOffsetX, chestOpenOffsetY, chestSwapSides = false, configRotY = 0, effectTint = null, enraged = false, shatteredCount = 0, slowFactor = 1 }: {
  modelUrl: string; textureUrl?: string; animationName?: string; role?: 'player' | 'monster';
  zoom?: number; chestZoom?: number; chestOffsetX?: number; chestOffsetY?: number; chestRotY?: number;
  chestOpenOffsetX?: number; chestOpenOffsetY?: number; chestSwapSides?: boolean; configRotY?: number; effectTint?: string | null; enraged?: boolean; shatteredCount?: number; slowFactor?: number;
}) {
  const safeModelUrl = resolveModelUrl(modelUrl);
  const { scene, animations } = useGLTF(safeModelUrl);
  const isChest = modelUrl.includes('chest') || modelUrl.toLowerCase().includes('bau') || chestZoom !== undefined || chestOffsetX !== undefined;

  const hasOpenAnim = animations.some(a => /open/i.test(a.name));

  // Encaixe calculado UMA vez por URL seguro de modelo (estável, imunizado contra distorções de animação em runtime).
  // Baús: enquadramento MANUAL (baseline + zoom/offsets). Entidades: auto-fit (Sketchfab-like).
  // @ts-ignore
  const { twoState, fit } = useMemo(() => {
    if (isChest) {
      const slide = !hasOpenAnim ? computeChestSlide(scene) : null;
      const base = computeChestBaselineFit(scene, slide, chestSwapSides);
      return { twoState: slide, fit: base };
    }
    const cached = entityFitCache.get(safeModelUrl);
    if (cached) {
      return { twoState: null, fit: cached };
    }
    const base = computeEntityFit(scene);
    entityFitCache.set(safeModelUrl, base);
    return { twoState: null, fit: base };
  }, [scene, safeModelUrl, isChest, hasOpenAnim, chestSwapSides]);

  const content = (
    <Model modelUrl={modelUrl} textureUrl={textureUrl} animationName={animationName} role={role} chestSwapSides={chestSwapSides} configRotY={configRotY} effectTint={effectTint} enraged={enraged} shatteredCount={shatteredCount} slowFactor={slowFactor} />
  );

  if (!isChest) {
    const effectiveZoom = Math.max(0.2, Math.min(4, zoom ?? 1));
    // A base já está ancorada em y=0 (computeEntityFit). Ao dar zoom, o modelo
    // cresce para cima a partir dos pés — sem cortar a cabeça no topo.
    return (
      <group position={[0, fit.posY, 0]} scale={fit.scale * effectiveZoom}>
        {content}
      </group>
    );
  }

  // Baú: posição X/Y SEPARADA para o estado fechado e aberto (WYSIWYG com o preview)
  const isOpen = animationName === 'open';
  const offX = isOpen ? (chestOpenOffsetX ?? chestOffsetX ?? 0) : (chestOffsetX ?? 0);
  const offY = isOpen ? (chestOpenOffsetY ?? chestOffsetY ?? 0) : (chestOffsetY ?? 0);
  const chestZoomEff = Math.max(0.1, Math.min(5, chestZoom ?? 1));
  const rotRad = ((((chestRotY ?? 0) % 360) + 360) % 360) * Math.PI / 180;
  return (
    <group position={[(fit as any).posX ? (fit as any).posX + offX : offX, fit.posY + offY, (fit as any).posZ || 0]} scale={fit.scale * chestZoomEff} rotation={[0, rotRad, 0]}>
      {content}
    </group>
  );
}

function CameraDistanceUpdater({ cameraDistance }: { cameraDistance: number }) {
  const { camera } = useThree();
  useEffect(() => {
    if (camera && camera.position.z !== cameraDistance) {
      camera.position.z = cameraDistance;
      camera.updateProjectionMatrix();
    }
  }, [camera, cameraDistance]);
  return null;
}

// Câmera padrão ESTÁVEL (mesmo objeto sempre) para o R3F não reconfigurar/resetar a
// cena quando o componente pai re-renderiza (ex.: scroll do painel). A distância é
// ajustada em runtime pelo CameraDistanceUpdater.
const DEFAULT_CANVAS_CAMERA = { position: [0, 2.5, 10] as [number, number, number], fov: 45 };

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
  chestSwapSides,
  effectTint = null,
  enraged = false,
  shatteredCount = 0,
  slowFactor = 1,
  preserveDrawingBuffer = false,
  onCanvasReady,
  cameraDistance = 10
}: CustomModelViewerProps) {
  const isChest = modelUrl.includes('chest') || modelUrl.toLowerCase().includes('bau') || chestZoom !== undefined || chestOffsetX !== undefined;
  
  // Interação (girar/zoom) habilitada explicitamente pelo chamador (editores).
  // Em batalha (role preenchido sem interactive) fica travado.
  const allowInteraction = !isChest && interactive;
  const w = width ?? size;
  const h = height ?? size;

  const onCanvasReadyRef = useRef(onCanvasReady);
  useEffect(() => {
    onCanvasReadyRef.current = onCanvasReady;
  }, [onCanvasReady]);

  // Objeto estável para os parâmetros do GL (evita o R3F reconfigurar a cena em re-renders).
  const glOptions = useMemo(() => ({ preserveDrawingBuffer }), [preserveDrawingBuffer]);

  return (
    <div style={{ width: w, height: h, position: 'relative', overflow: 'hidden', flexShrink: 0, pointerEvents: allowInteraction ? 'auto' : 'none' }}>
      <ModelErrorBoundary key={modelUrl}>
        <Canvas
          gl={glOptions}
          onCreated={({ gl }) => onCanvasReadyRef.current?.(gl.domElement)}
          camera={DEFAULT_CANVAS_CAMERA}
          // Não re-medir o canvas em eventos de SCROLL (padrão do R3F = true). Com o painel
          // do Arena Debug (portal) rolando por cima, esse re-measure redimensionava a cena
          // do WebGL e "resetava" escala/posição do modelo GLB.
          resize={{ scroll: false }}
          style={{ width: '100%', height: '100%' }}
        >
          <CameraDistanceUpdater cameraDistance={cameraDistance} />
          <StudioEnvironment />
          <ambientLight intensity={1.5} />
          <directionalLight position={[5, 10, 5]} intensity={0.5} />
          <OrbitControls enablePan={false} enableZoom={allowInteraction} enableRotate={allowInteraction} target={[0, 1.2, 0]} />
          <React.Suspense fallback={null}>
            <ModelErrorBoundary key={modelUrl}>
              <ModelGroup modelUrl={modelUrl} textureUrl={textureUrl} animationName={animation} role={role} zoom={zoom} configRotY={configRotY} chestZoom={chestZoom} chestOffsetX={chestOffsetX} chestOffsetY={chestOffsetY} chestRotY={chestRotY} chestOpenOffsetX={chestOpenOffsetX} chestOpenOffsetY={chestOpenOffsetY} chestSwapSides={chestSwapSides} effectTint={effectTint} enraged={enraged} shatteredCount={shatteredCount} slowFactor={slowFactor} />
            </ModelErrorBoundary>
          </React.Suspense>
        </Canvas>
      </ModelErrorBoundary>
    </div>
  );
});
