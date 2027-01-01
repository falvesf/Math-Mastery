import { useEffect, useRef, useState } from 'react';
// @ts-ignore - Mesma instância Three do skinview3d usada em todo o projeto
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { applyEnvironment, applyTextureAnisotropy, tuneMaterialsForEnv } from '../lib/studioEnv';
import { applyPetCoatColor, attachPetAccessories, type PetAppearance } from '../lib/petCustomization';

interface Pet3DPreviewProps {
  modelUrl?: string | null;
  rotYDeg?: number;
  zoom?: number;
  size?: number;
  appearance?: PetAppearance | null;
  paused?: boolean;
  fallbackIcon?: React.ReactNode;
}

/**
 * Renderizador 3D ao vivo para o animal equipado no Rancho (com pelagem personalizada,
 * acessórios equipados, lesões/cicatrizes e animação idle contínua em objeto 3D real).
 */
export default function Pet3DPreview({
  modelUrl,
  rotYDeg = 180,
  zoom = 1,
  size = 136,
  appearance,
  paused = false,
  fallbackIcon = <span style={{ fontSize: '3rem' }}>🐾</span>,
}: Pet3DPreviewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [failed, setFailed] = useState(false);

  const appKey = JSON.stringify(appearance || null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !modelUrl) {
      setFailed(!modelUrl);
      return;
    }
    let disposed = false;
    setFailed(false);

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    try { (renderer as any).outputColorSpace = (THREE as any).SRGBColorSpace; } catch { /* noop */ }
    renderer.domElement.style.width = `${size}px`;
    renderer.domElement.style.height = `${size}px`;
    renderer.domElement.style.display = 'block';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    applyEnvironment(THREE, renderer, scene, { intensity: 0.92, toneMapping: false });
    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.65);
    d1.position.set(2.5, 4.5, 3.5);
    scene.add(d1);
    const d2 = new THREE.DirectionalLight(0x93c5fd, 0.55);
    d2.position.set(-3, 2, -2);
    scene.add(d2);

    const holder = new THREE.Group();
    scene.add(holder);

    let mixer: THREE.AnimationMixer | null = null;
    const baseRotY = Math.PI + (Number(rotYDeg) || 0) * (Math.PI / 180);
    let modelReady = false;
    let raf = 0;

    const loader = new GLTFLoader();
    if ((loader as any).setCrossOrigin) (loader as any).setCrossOrigin('anonymous');
    loader.loadAsync(modelUrl).then((gltf: any) => {
      if (disposed || !renderer) return;
      const model = gltf.scene;
      applyTextureAnisotropy(model, renderer);

      // Mede e centraliza primeiro no wrapper para aplicar coatColor e acessórios na escala correta
      const wrap = new THREE.Group();
      wrap.add(model);
      if (appearance?.coatColor) applyPetCoatColor(model, appearance.coatColor);
      attachPetAccessories(model, appearance || null);

      const box = new THREE.Box3().setFromObject(wrap);
      const sz = new THREE.Vector3(); box.getSize(sz);
      const ctr = new THREE.Vector3(); box.getCenter(ctr);
      const maxDim = Math.max(0.001, sz.x, sz.y, sz.z);
      const sc = 1.48 / maxDim;
      wrap.scale.setScalar(sc);
      wrap.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);

      holder.add(wrap);
      tuneMaterialsForEnv(holder, 0.92);

      const h = sz.y * sc;
      const zVal = Math.max(0.55, Math.min(1.6, Number(zoom) || 1));
      camera.position.set(0, h * 0.58 + 0.15, 3.25 / zVal);
      camera.lookAt(0, h * 0.48, 0);

      const clips: THREE.AnimationClip[] = gltf.animations || [];
      if (clips.length > 0) {
        const idleClip = clips.find(c => /idle|stand|wait/i.test(c.name)) || clips[0];
        mixer = new THREE.AnimationMixer(model);
        mixer.clipAction(idleClip).play();
      }
      holder.rotation.y = baseRotY;
      modelReady = true;
    }).catch(() => {
      if (!disposed) setFailed(true);
    });

    let lastMs = performance.now();
    let elapsed = 0;
    const renderLoop = () => {
      const now = performance.now();
      const dt = Math.max(0.001, Math.min(0.05, (now - lastMs) / 1000));
      lastMs = now;
      if (!pausedRef.current && modelReady && renderer) {
        elapsed += dt;
        if (mixer) {
          try { mixer.update(dt); } catch { /* noop */ }
        }
        // Giro suave + respiração sutil para mostrar acessórios e pelagem em 3D real
        holder.rotation.y = baseRotY + Math.sin(elapsed * 1.15) * 0.42;
        holder.position.y = Math.sin(elapsed * 2.3) * 0.025;
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(renderLoop);
    };
    raf = requestAnimationFrame(renderLoop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      try { renderer?.dispose(); } catch { /* noop */ }
      try {
        if (renderer?.domElement && mount.contains(renderer.domElement)) {
          mount.removeChild(renderer.domElement);
        }
      } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl, rotYDeg, zoom, size, appKey]);

  if (failed || !modelUrl) {
    return <div style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fallbackIcon}</div>;
  }

  return <div ref={mountRef} style={{ width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} />;
}
