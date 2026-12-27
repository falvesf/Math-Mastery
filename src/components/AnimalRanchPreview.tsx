import { useEffect, useRef, useState } from 'react';
// @ts-ignore
import * as THREE from 'skinview3d/node_modules/three';
// @ts-ignore
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { applyTextureAnisotropy } from '../lib/studioEnv';
import { getSafeUrl } from '../lib/utils';

interface AnimalRanchPreviewProps {
  modelUrl: string;
  modelForward?: string;
  renderScale?: number;
}

function forwardToRad(fwd?: string): number {
  if (fwd === '-z') return Math.PI;
  if (fwd === 'x') return -Math.PI / 2;
  if (fwd === '-x') return Math.PI / 2;
  return 0;
}

/**
 * Diorama 3D em escala real do Rancho para pré-visualizar animais (.glb ou .png):
 * mostra o modelo inteiro sem cortes, com seta de Frente (+Z), cerca (1.15 blocos)
 * e silhueta de referência do jogador para ajustar Escala e Frente com precisão.
 */
export default function AnimalRanchPreview({
  modelUrl,
  modelForward = 'z',
  renderScale = 1,
}: AnimalRanchPreviewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const camPresetRef = useRef<(yaw: number, pitch: number, dist?: number) => void>(() => {});
  const applyTransformRef = useRef<() => void>(() => {});
  const fwdRef = useRef(modelForward);
  const scaleRef = useRef(renderScale);
  fwdRef.current = modelForward;
  scaleRef.current = renderScale;

  const [dimsText, setDimsText] = useState('Carregando modelo...');
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    applyTransformRef.current();
  }, [modelForward, renderScale]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !modelUrl) return;
    let disposed = false;
    setLoadErr('');
    setDimsText('Carregando modelo 3D...');

    const width = Math.max(260, mount.clientWidth || 420);
    const height = Math.max(220, mount.clientHeight || 260);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    scene.fog = new THREE.Fog(0x0f172a, 10, 26);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    try { (renderer as any).outputColorSpace = (THREE as any).SRGBColorSpace; } catch {}
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.95));
    const sun = new THREE.DirectionalLight(0xfff5d6, 1.35);
    sun.position.set(4, 7, 5);
    sun.castShadow = true;
    scene.add(sun);

    // Chão do rancho + cercadinho de referência atrás (escala real 1:1 com Ranch3D)
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshStandardMaterial({ color: 0x3f7d2c, roughness: 0.95 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.02;
    scene.add(grass);

    const dirt = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.04, 4.0),
      new THREE.MeshStandardMaterial({ color: 0x855a32, roughness: 0.95 })
    );
    dirt.position.y = -0.01;
    dirt.receiveShadow = true;
    scene.add(dirt);

    // Cerca de referência ao fundo (altura real = 1.15 blocos)
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 });
    [-1.8, 0, 1.8].forEach(px => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.18), fenceMat);
      post.position.set(px, 0.57, -1.75);
      post.castShadow = true;
      scene.add(post);
    });
    [0.42, 0.86].forEach(ry => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.1, 0.08), fenceMat);
      rail.position.set(0, ry, -1.75);
      scene.add(rail);
    });

    // Referência visual do tamanho de um Avatar (~1.85 blocos) à esquerda
    const refGroup = new THREE.Group();
    const refMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.35, roughness: 0.8 });
    const refLegs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.24), refMat); refLegs.position.y = 0.36;
    const refTorso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.68, 0.26), refMat); refTorso.position.y = 1.06;
    const refHead = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), refMat); refHead.position.y = 1.62;
    refGroup.add(refLegs, refTorso, refHead);
    refGroup.position.set(-1.55, 0, -0.5);
    scene.add(refGroup);

    // Seta verde indicando exatamente onde é a FRENTE (+Z) dentro do Rancho e Batalha
    const arrowGroup = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.85), arrowMat);
    shaft.position.set(0, 0.02, 0.55);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 4), arrowMat);
    tip.rotation.x = Math.PI / 2;
    tip.rotation.y = Math.PI / 4;
    tip.position.set(0, 0.02, 1.08);
    arrowGroup.add(shaft, tip);
    scene.add(arrowGroup);

    const modelHolder = new THREE.Group();
    scene.add(modelHolder);
    let loadedModel: any = null;
    let mixer: THREE.AnimationMixer | null = null;

    const applyTransform = () => {
      if (!loadedModel) return;
      loadedModel.scale.setScalar(1);
      loadedModel.position.set(0, 0, 0);
      loadedModel.rotation.set(0, forwardToRad(fwdRef.current), 0);
      loadedModel.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(loadedModel);
      if (box.isEmpty()) return;
      const sz = new THREE.Vector3(); box.getSize(sz);
      const ctr = new THREE.Vector3(); box.getCenter(ctr);
      const maxDim = Math.max(0.001, sz.x, sz.y, sz.z);
      const userScale = Math.max(0.25, Math.min(2.8, Number(scaleRef.current) || 1));
      const sc = (1.25 / maxDim) * userScale;

      loadedModel.scale.setScalar(sc);
      loadedModel.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);

      const rw = (sz.x * sc).toFixed(2);
      const rh = (sz.y * sc).toFixed(2);
      const rd = (sz.z * sc).toFixed(2);
      setDimsText(`Tamanho no Rancho: ${rw}×${rh}×${rd} blocos (Escala ${userScale.toFixed(1)}x) · Seta verde = Frente`);
    };
    applyTransformRef.current = applyTransform;

    const safeUrl = getSafeUrl(modelUrl) || modelUrl;
    const isImg = /\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(safeUrl) || safeUrl.startsWith('data:image/');

    if (isImg) {
      const tex = new THREE.TextureLoader().load(safeUrl);
      try { (tex as any).colorSpace = (THREE as any).SRGBColorSpace; } catch {}
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
      const sc = 1.25 * Math.max(0.25, Math.min(2.8, Number(scaleRef.current) || 1));
      sp.scale.set(sc, sc, 1);
      sp.position.y = sc * 0.5;
      modelHolder.add(sp);
      setDimsText(`Imagem 2D · Altura ${sc.toFixed(2)} blocos`);
    } else {
      const loader = new GLTFLoader();
      if ((loader as any).setCrossOrigin) (loader as any).setCrossOrigin('anonymous');
      loader.loadAsync(safeUrl).then((gltf: any) => {
        if (disposed) return;
        loadedModel = gltf.scene;
        loadedModel.traverse((ch: any) => { if (ch.isMesh) ch.castShadow = true; });
        applyTextureAnisotropy(loadedModel, renderer);
        modelHolder.add(loadedModel);
        if (gltf.animations?.length) {
          mixer = new THREE.AnimationMixer(loadedModel);
          const clip = gltf.animations.find((c: any) => /idle|stand|walk/i.test(c.name)) || gltf.animations[0];
          if (clip) mixer.clipAction(clip).play();
        }
        applyTransform();
      }).catch((err: any) => {
        if (disposed) return;
        setLoadErr(String(err?.message || 'Falha ao carregar .glb'));
        setDimsText('');
      });
    }

    let camYaw = 0.42;
    let camPitch = 0.34;
    let camDist = 4.2;
    camPresetRef.current = (yaw, pitch, dist) => {
      camYaw = yaw;
      camPitch = pitch;
      if (dist !== undefined) camDist = dist;
    };

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: MouseEvent) => { dragging = true; lastX = e.clientX; lastY = e.clientY; };
    const onMove = (e: MouseEvent) => {
      if (!dragging) return;
      camYaw -= (e.clientX - lastX) * 0.009;
      camPitch = Math.max(0.08, Math.min(1.35, camPitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => { dragging = false; };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDist = Math.max(1.8, Math.min(10, camDist + e.deltaY * 0.006));
    };

    renderer.domElement.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      if (disposed || !mount) return;
      const cw = Math.max(240, mount.clientWidth);
      const ch = Math.max(200, mount.clientHeight);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
    });
    ro.observe(mount);

    let raf = 0;
    const lookTarget = new THREE.Vector3(0, 0.58, 0);
    const loop = () => {
      if (mixer) {
        try { mixer.update(0.016); } catch {}
      }
      const horiz = Math.cos(camPitch) * camDist;
      camera.position.set(
        Math.sin(camYaw) * horiz,
        lookTarget.y + Math.sin(camPitch) * camDist,
        Math.cos(camYaw) * horiz
      );
      camera.lookAt(lookTarget);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      ro.disconnect();
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      try { renderer.dispose(); } catch {}
      try { mount.removeChild(renderer.domElement); } catch {}
    };
  }, [modelUrl]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 460 }}>
      <div
        ref={mountRef}
        style={{
          width: '100%',
          height: 265,
          borderRadius: 12,
          overflow: 'hidden',
          border: '1px solid var(--border-glass)',
          background: '#0f172a',
          cursor: 'grab',
          position: 'relative',
        }}
      >
        {loadErr && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fca5a5', fontSize: '0.8rem', padding: 12, textAlign: 'center' }}>
            ❌ {loadErr}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          {[
            { label: 'Frente', yaw: 0, pitch: 0.22, dist: 4.0 },
            { label: '3/4', yaw: 0.42, pitch: 0.34, dist: 4.2 },
            { label: 'Lado', yaw: Math.PI / 2, pitch: 0.22, dist: 4.2 },
            { label: 'Cima', yaw: 0.05, pitch: 1.25, dist: 4.6 },
          ].map(p => (
            <button
              key={p.label}
              type="button"
              onClick={() => camPresetRef.current(p.yaw, p.pitch, p.dist)}
              style={{ padding: '0.22rem 0.52rem', borderRadius: 6, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <span style={{ fontSize: '0.72rem', color: '#86efac' }}>
          {dimsText || 'Arraste p/ girar · scroll p/ zoom'}
        </span>
      </div>
      <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
        💡 Dica: A silhueta cinza representa o jogador (~1.85 blocos) e a cerca atrás tem a altura real do Rancho. Alinhe a cabeça do animal com a <b>seta verde (Frente)</b>.
      </div>
    </div>
  );
}
