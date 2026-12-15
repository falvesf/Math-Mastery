import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BookOpen, ChevronLeft, ChevronRight, Play, RotateCcw, Shuffle, Timer, Trophy, Users, X } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import type { RubikCategory } from '../lib/gameModes';
import { fetchRubikRanking, formatStopwatchMs, recordRubikBestTime, type RubikRankingEntry } from '../lib/gameRankings';
import { buildSingleSceneAvatar, triggerAvatarState, updateAvatarRigAnimation, type ThreeAvatarRig } from '../lib/threeAvatarBuilder';
import { supabase } from '../lib/supabase';

interface Rubik3DGameProps {
  userData: UserData;
  tenantId?: string | null;
  roomId?: string | null;
  lockedCategory?: RubikCategory | null;
  opponentName?: string;
  opponentAvatar?: any;
  onExit: () => void;
  onQuestComplete?: (won: boolean, score: number) => void;
}

interface TutorialStep {
  title: string;
  text: string;
  suggestedMove?: string;
  axisHint?: 'R' | 'U' | 'F' | 'L' | 'D' | 'B';
}

const TUTORIALS: Record<RubikCategory, TutorialStep[]> = {
  '3x3': [
    {
      title: '1. Conhecendo as Peças e Notação',
      text: 'O cubo 3x3 possui Centros (fixos, definem a cor da face), Meio (2 cores) e Cantos (3 cores). As letras significam: R (Direita), L (Esquerda), U (Topo), D (Base), F (Frente) e B (Trás). O apóstrofo (ex: R\') gira no sentido anti-horário.',
      suggestedMove: 'R',
      axisHint: 'R',
    },
    {
      title: '2. Cruz Branca na Base',
      text: 'Comece formando uma cruz branca alinhada com os centros laterais. Gire a face frontal (F) e superior (U) para encaixar cada meio branco.',
      suggestedMove: 'F',
      axisHint: 'F',
    },
    {
      title: '3. Primeira Camada (Cantos Brancos)',
      text: 'Use o algoritmo "Sexy Move" (R U R\' U\') para encaixar os cantos brancos sem desmanchar a cruz.',
      suggestedMove: 'U',
      axisHint: 'U',
    },
    {
      title: '4. Camada do Meio e Topo Amarelo',
      text: 'Encaixe os meios da camada central e, por fim, forme a cruz amarela no topo com F R U R\' U\' F\' e finalize permutando cantos e meios!',
      suggestedMove: "R'",
      axisHint: 'R',
    },
  ],
  '2x2': [
    {
      title: '1. Estrutura do Cubo 2x2',
      text: 'O 2x2 tem apenas 8 peças de canto (sem centros fixos). Você escolhe qualquer canto branco como referência para montar a primeira face.',
      suggestedMove: 'R',
      axisHint: 'R',
    },
    {
      title: '2. Montando a Face Branca',
      text: 'Posicione o canto branco abaixo do local desejado e repita R U R\' U\' até que os 4 cantos brancos fiquem alinhados nas laterais também.',
      suggestedMove: 'U',
      axisHint: 'U',
    },
    {
      title: '3. Orientação e Permutação do Topo (Amarelo)',
      text: 'Com a face branca para baixo, oriente o amarelo no topo usando R U R\' U R U2 R\' e finalize trocando os cantos restantes.',
      suggestedMove: "U'",
      axisHint: 'U',
    },
  ],
  pyraminx: [
    {
      title: '1. Pontas e Centros do Pyraminx',
      text: 'O Pyraminx é um tetraedro com 4 faces triangulares. Os movimentos U (Topo), R (Direita), L (Esquerda) e B (Trás) giram os vértices e camadas.',
      suggestedMove: 'U',
      axisHint: 'U',
    },
    {
      title: '2. Alinhando os Centros da Base',
      text: 'Primeiro gire os vértices para juntar os 3 centros da mesma cor na face inferior.',
      suggestedMove: 'R',
      axisHint: 'R',
    },
    {
      title: '3. Encaixando Arestas e Topo',
      text: 'Use sequências simples de R U\' R\' U e L\' U L U\' para encaixar as arestas e concluir a pirâmide!',
      suggestedMove: 'L',
      axisHint: 'L',
    },
  ],
};

const FACE_COLORS: Record<string, string> = {
  right: '#ef4444', // Vermelho
  left: '#f97316',  // Laranja
  top: '#facc15',   // Amarelo
  bottom: '#ffffff',// Branco
  front: '#22c55e', // Verde
  back: '#3b82f6',  // Azul
};

interface CubieRecord {
  mesh: THREE.Group;
  gx: number;
  gy: number;
  gz: number;
}

function createStickerCubie(size: number, x: number, y: number, z: number, n: number): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(size * 0.94, size * 0.94, size * 0.94),
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4 })
  );
  g.add(core);

  const stSize = size * 0.8;
  const offset = size * 0.48;
  const half = (n - 1) / 2;

  const addSticker = (color: string, px: number, py: number, pz: number, rx: number, ry: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(stSize, stSize),
      new THREE.MeshStandardMaterial({ color, roughness: 0.25 })
    );
    m.position.set(px, py, pz);
    m.rotation.set(rx, ry, 0);
    g.add(m);
  };

  if (Math.abs(x - half) < 0.01) addSticker(FACE_COLORS.right, offset, 0, 0, 0, Math.PI / 2);
  if (Math.abs(x + half) < 0.01) addSticker(FACE_COLORS.left, -offset, 0, 0, 0, -Math.PI / 2);
  if (Math.abs(y - half) < 0.01) addSticker(FACE_COLORS.top, 0, offset, 0, -Math.PI / 2, 0);
  if (Math.abs(y + half) < 0.01) addSticker(FACE_COLORS.bottom, 0, -offset, 0, Math.PI / 2, 0);
  if (Math.abs(z - half) < 0.01) addSticker(FACE_COLORS.front, 0, 0, offset, 0, 0);
  if (Math.abs(z + half) < 0.01) addSticker(FACE_COLORS.back, 0, 0, -offset, 0, Math.PI);

  return g;
}

function buildPuzzleGroup(category: RubikCategory, unitSize: number): { root: THREE.Group; cubies: CubieRecord[] } {
  const root = new THREE.Group();
  const cubies: CubieRecord[] = [];

  if (category === 'pyraminx') {
    // 4 blocos tetraédricos estilizados em 2 camadas para representar Pyraminx 3D interativo
    const pyrColors = ['#22c55e', '#ef4444', '#3b82f6', '#facc15'];
    const positions = [
      [0, 0.75, 0],
      [-0.65, -0.38, 0.4],
      [0.65, -0.38, 0.4],
      [0, -0.38, -0.68],
    ];
    positions.forEach((pos, idx) => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: pyrColors[idx], roughness: 0.35 });
      const cone = new THREE.Mesh(new THREE.TetrahedronGeometry(unitSize * 0.78), mat);
      const wire = new THREE.Mesh(
        new THREE.TetrahedronGeometry(unitSize * 0.795),
        new THREE.MeshBasicMaterial({ color: '#0f172a', wireframe: true })
      );
      g.add(cone, wire);
      g.position.set(pos[0] * unitSize, pos[1] * unitSize, pos[2] * unitSize);
      root.add(g);
      cubies.push({ mesh: g, gx: pos[0], gy: pos[1], gz: pos[2] });
    });
    return { root, cubies };
  }

  const n = category === '2x2' ? 2 : 3;
  const half = (n - 1) / 2;
  for (let ix = 0; ix < n; ix++) {
    for (let iy = 0; iy < n; iy++) {
      for (let iz = 0; iz < n; iz++) {
        const gx = ix - half;
        const gy = iy - half;
        const gz = iz - half;
        const mesh = createStickerCubie(unitSize, gx, gy, gz, n);
        mesh.position.set(gx * unitSize, gy * unitSize, gz * unitSize);
        root.add(mesh);
        cubies.push({ mesh, gx, gy, gz });
      }
    }
  }
  return { root, cubies };
}

export default function Rubik3DGame({
  userData,
  tenantId,
  roomId,
  lockedCategory = null,
  opponentName,
  opponentAvatar,
  onExit,
  onQuestComplete,
}: Rubik3DGameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [category, setCategory] = useState<RubikCategory>(lockedCategory || '3x3');
  const [mode, setMode] = useState<'tutorial' | 'play'>('tutorial');
  const [tutStep, setTutStep] = useState(0);
  const [movesCount, setMovesCount] = useState(0);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [scrambled, setScrambled] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [solvedBanner, setSolvedBanner] = useState('');
  const [showRanking, setShowRanking] = useState(false);
  const [rankings, setRankings] = useState<RubikRankingEntry[]>([]);

  const startTimeRef = useRef<number | null>(null);
  const mainPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const miniPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const arrowRef = useRef<THREE.ArrowHelper | null>(null);
  const p1RigRef = useRef<ThreeAvatarRig | null>(null);
  const p2RigRef = useRef<ThreeAvatarRig | null>(null);
  const roomChannelRef = useRef<any>(null);

  const isPvp = !!roomId;

  // Cronômetro em tempo real
  useEffect(() => {
    if (!timerRunning) return;
    if (startTimeRef.current === null) startTimeRef.current = Date.now() - elapsedMs;
    const id = window.setInterval(() => {
      if (startTimeRef.current !== null) {
        setElapsedMs(Date.now() - startTimeRef.current);
      }
    }, 35);
    return () => window.clearInterval(id);
  }, [timerRunning]); // eslint-disable-line react-hooks/exhaustive-deps

  // Canal PvP (mesma categoria obrigatória)
  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`rubik_room_${roomId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'rubik_solved' }, ({ payload }: any) => {
      setSolvedBanner(`${payload?.name || 'Adversário'} resolveu em ${formatStopwatchMs(payload?.timeMs || 0)}!`);
    });
    ch.subscribe();
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId]);

  // Aplica rotação em um puzzle (principal E mini-cubo espelho na mão do avatar!)
  const applyRotationToPuzzle = useCallback((puzzle: { root: THREE.Group; cubies: CubieRecord[] } | null, move: string, unitSize: number) => {
    if (!puzzle) return;
    const base = move.replace("'", '');
    const prime = move.includes("'");
    const dir = prime ? 1 : -1;
    const angle = (Math.PI / 2) * dir;

    let axis = new THREE.Vector3(0, 1, 0);
    let selector = (_c: CubieRecord) => false;
    const eps = 0.2;
    const maxCoord = Math.max(...puzzle.cubies.map(c => Math.abs(c.gx)), 0.5);

    if (base === 'R') {
      axis = new THREE.Vector3(1, 0, 0);
      selector = c => c.gx > maxCoord - eps;
    } else if (base === 'L') {
      axis = new THREE.Vector3(-1, 0, 0);
      selector = c => c.gx < -maxCoord + eps;
    } else if (base === 'U') {
      axis = new THREE.Vector3(0, 1, 0);
      selector = c => c.gy > maxCoord - eps;
    } else if (base === 'D') {
      axis = new THREE.Vector3(0, -1, 0);
      selector = c => c.gy < -maxCoord + eps;
    } else if (base === 'F') {
      axis = new THREE.Vector3(0, 0, 1);
      selector = c => c.gz > maxCoord - eps;
    } else if (base === 'B') {
      axis = new THREE.Vector3(0, 0, -1);
      selector = c => c.gz < -maxCoord + eps;
    }

    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    for (const c of puzzle.cubies) {
      if (selector(c)) {
        c.mesh.position.applyQuaternion(q);
        c.mesh.quaternion.premultiply(q);
        c.gx = Math.round((c.mesh.position.x / unitSize) * 2) / 2;
        c.gy = Math.round((c.mesh.position.y / unitSize) * 2) / 2;
        c.gz = Math.round((c.mesh.position.z / unitSize) * 2) / 2;
      }
    }
  }, []);

  const executeMove = useCallback((move: string, recordMove = true) => {
    applyRotationToPuzzle(mainPuzzleRef.current, move, 0.9);
    // Espelho em tempo real no mini cubo na mão do avatar!
    applyRotationToPuzzle(miniPuzzleRef.current, move, 0.16);

    if (recordMove) {
      if (mode === 'play' && scrambled && !timerRunning) {
        startTimeRef.current = Date.now();
        setTimerRunning(true);
      }
      setMovesCount(c => c + 1);
      setMoveHistory(prev => {
        const next = [...prev, move];
        // Verifica se voltou ao estado resolvido (rotação líquida nula nos 3 eixos quando desfaz ou completa)
        return next;
      });
    }
  }, [applyRotationToPuzzle, mode, scrambled, timerRunning]);

  // Verifica se todas as peças voltaram à orientação e posição originais
  const checkIsSolved = useCallback((): boolean => {
    const puzzle = mainPuzzleRef.current;
    if (!puzzle || puzzle.cubies.length === 0) return false;
    const identity = new THREE.Quaternion();
    return puzzle.cubies.every(c => c.mesh.quaternion.angleTo(identity) < 0.08);
  }, []);

  useEffect(() => {
    if (mode !== 'play' || !scrambled || !timerRunning) return;
    if (checkIsSolved()) {
      setTimerRunning(false);
      const finalMs = startTimeRef.current ? Date.now() - startTimeRef.current : elapsedMs;
      setElapsedMs(finalMs);
      setScrambled(false);
      if (p1RigRef.current) triggerAvatarState(p1RigRef.current, 'celebrate', 2.2);
      setSolvedBanner(`Resolvido em ${formatStopwatchMs(finalMs)}!`);

      recordRubikBestTime({
        studentId: userData.uid,
        studentName: userData.name,
        classId: userData.classId,
        photoURL: userData.photoURL,
        category,
        timeMs: finalMs,
        moves: movesCount,
        tenantId,
      });

      if (isPvp && roomChannelRef.current) {
        roomChannelRef.current.send({ type: 'broadcast', event: 'rubik_solved', payload: { name: userData.name, timeMs: finalMs } });
      }
      onQuestComplete?.(true, Math.max(50, 300 - Math.floor(finalMs / 1000)));
    }
  }, [movesCount, mode, scrambled, timerRunning, checkIsSolved, elapsedMs, userData, category, tenantId, isPvp, onQuestComplete]);

  // Monta cena única Three.js (Cubo Principal + Avatares + Mini Cubo Espelho na mão)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    camera.position.set(4.5, 4.2, 6.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.3, 0);

    scene.add(new THREE.HemisphereLight('#ffffff', '#1e293b', 1.1));
    const dir = new THREE.DirectionalLight('#ffffff', 1.2);
    dir.position.set(5, 10, 7);
    scene.add(dir);

    // Cubo Principal
    const mainPuzzle = buildPuzzleGroup(category, 0.9);
    mainPuzzle.root.position.set(0, 0.5, 0);
    scene.add(mainPuzzle.root);
    mainPuzzleRef.current = mainPuzzle;

    // Seta 3D de Tutorial
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1.6, 0.5, 0), 1.4, 0xfacc15, 0.35, 0.25);
    arrow.visible = false;
    scene.add(arrow);
    arrowRef.current = arrow;

    // Avatar Jogador 1 (Esquerda) segurando Mini Cubo Espelho na mão!
    const p1Rig = buildSingleSceneAvatar(userData.avatarConfig, 1.2);
    p1Rig.basePosition.set(-3.8, -1.2, 0.5);
    p1Rig.group.position.copy(p1Rig.basePosition);
    p1Rig.group.rotation.y = Math.PI / 4;
    p1Rig.rightArm.rotation.x = -0.95; // Braço erguido mostrando o mini cubo

    const miniPuzzle = buildPuzzleGroup(category, 0.16);
    p1Rig.handAnchor.add(miniPuzzle.root);
    miniPuzzleRef.current = miniPuzzle;
    scene.add(p1Rig.group);
    p1RigRef.current = p1Rig;

    // Se PvP, Avatar do Oponente (Direita)
    if (isPvp) {
      const p2Rig = buildSingleSceneAvatar(opponentAvatar || { shirtColor: '#dc2626' }, 1.2);
      p2Rig.basePosition.set(3.8, -1.2, 0.5);
      p2Rig.group.position.copy(p2Rig.basePosition);
      p2Rig.group.rotation.y = -Math.PI / 4;
      scene.add(p2Rig.group);
      p2RigRef.current = p2Rig;
    } else {
      p2RigRef.current = null;
    }

    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let animId = 0;
    const animate = () => {
      const dt = clock.getDelta();
      const elapsed = clock.elapsedTime;
      if (p1RigRef.current) {
        updateAvatarRigAnimation(p1RigRef.current, dt, elapsed);
        if (p1RigRef.current.state === 'idle') p1RigRef.current.rightArm.rotation.x = -0.95;
      }
      if (p2RigRef.current) updateAvatarRigAnimation(p2RigRef.current, dt, elapsed);
      controls.update();
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [category, isPvp, userData.avatarConfig, opponentAvatar]);

  // Atualiza seta 3D do tutorial conforme o passo atual
  useEffect(() => {
    const arrow = arrowRef.current;
    if (!arrow) return;
    if (mode !== 'tutorial') {
      arrow.visible = false;
      return;
    }
    const step = TUTORIALS[category][tutStep];
    arrow.visible = !!step?.axisHint;
    if (step?.axisHint === 'R') {
      arrow.position.set(1.8, 0.1, 0);
      arrow.setDirection(new THREE.Vector3(0, 1, 0));
    } else if (step?.axisHint === 'L') {
      arrow.position.set(-1.8, 1.1, 0);
      arrow.setDirection(new THREE.Vector3(0, -1, 0));
    } else if (step?.axisHint === 'U') {
      arrow.position.set(-0.6, 2.0, 0.8);
      arrow.setDirection(new THREE.Vector3(1, 0, 0));
    } else if (step?.axisHint === 'F') {
      arrow.position.set(0, 1.8, 1.8);
      arrow.setDirection(new THREE.Vector3(1, 0, 0));
    }
  }, [mode, category, tutStep]);

  const handleScramble = () => {
    const pool = category === 'pyraminx' ? ['U', "U'", 'R', "R'", 'L', "L'", 'B', "B'"] : ['R', "R'", 'U', "U'", 'F', "F'", 'L', "L'"];
    setSolvedBanner('');
    setMovesCount(0);
    setElapsedMs(0);
    setTimerRunning(false);
    startTimeRef.current = null;
    for (let i = 0; i < 12; i++) {
      const m = pool[Math.floor(Math.random() * pool.length)];
      executeMove(m, false);
    }
    setScrambled(true);
  };

  const handleSolveInstantReset = () => {
    // Reverte movimentos aplicados para testar ou reiniciar limpo
    const rev = [...moveHistory].reverse().map(m => (m.includes("'") ? m.replace("'", '') : `${m}'`));
    rev.forEach(m => executeMove(m, false));
    setMoveHistory([]);
    setMovesCount(0);
    setElapsedMs(0);
    setTimerRunning(false);
    setScrambled(false);
    setSolvedBanner('');
  };

  const openRankingModal = async () => {
    setShowRanking(true);
    const list = await fetchRubikRanking(category, tenantId);
    setRankings(list);
  };

  const steps = TUTORIALS[category];
  const currentStep = steps[tutStep] || steps[0];
  const moveButtons = useMemo(
    () =>
      category === 'pyraminx'
        ? ['U', "U'", 'R', "R'", 'L', "L'", 'B', "B'"]
        : ['R', "R'", 'L', "L'", 'U', "U'", 'D', "D'", 'F', "F'", 'B', "B'"],
    [category]
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', background: '#0f172a', overflow: 'hidden' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {/* Barra Superior */}
      <div style={{ position: 'fixed', top: '14px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', zIndex: 10 }}>
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <button onClick={onExit} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.2)', color: 'white' }}>
            ← Sair
          </button>

          {(['3x3', '2x2', 'pyraminx'] as RubikCategory[]).map(cat => {
            const disabled = !!lockedCategory && lockedCategory !== cat;
            return (
              <button
                key={cat}
                disabled={disabled}
                onClick={() => {
                  setCategory(cat);
                  setTutStep(0);
                  setMovesCount(0);
                  setElapsedMs(0);
                  setTimerRunning(false);
                  setScrambled(false);
                  setSolvedBanner('');
                }}
                className="login-btn"
                style={{
                  padding: '0.48rem 0.85rem',
                  background: category === cat ? '#a855f7' : 'rgba(15,23,42,0.88)',
                  color: category === cat ? '#fff' : '#cbd5e1',
                  border: '1px solid rgba(168,85,247,0.45)',
                  opacity: disabled ? 0.4 : 1,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  fontWeight: 'bold',
                }}
                title={disabled ? `Categoria travada em ${lockedCategory} para competição justa` : `Modo ${cat.toUpperCase()}`}
              >
                {cat === 'pyraminx' ? 'Pyraminx' : cat}
              </button>
            );
          })}
        </div>

        {/* Cronômetro + Modo Tutorial/Valendo */}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            onClick={() => { setMode('tutorial'); setTimerRunning(false); }}
            className="login-btn"
            style={{ padding: '0.5rem 0.9rem', background: mode === 'tutorial' ? '#eab308' : 'rgba(15,23,42,0.88)', color: mode === 'tutorial' ? '#000' : '#fbbf24', border: '1px solid rgba(251,191,36,0.45)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <BookOpen size={15} /> Tutorial
          </button>
          <button
            onClick={() => setMode('play')}
            className="login-btn"
            style={{ padding: '0.5rem 0.9rem', background: mode === 'play' ? '#22c55e' : 'rgba(15,23,42,0.88)', color: mode === 'play' ? '#000' : '#4ade80', border: '1px solid rgba(34,197,94,0.45)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Play size={15} /> Jogar Valendo
          </button>
          <div style={{ padding: '0.5rem 0.95rem', borderRadius: '10px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.18)', color: '#fbbf24', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'monospace', fontSize: '1rem' }}>
            <Timer size={16} /> {formatStopwatchMs(elapsedMs)}
          </div>
          <button onClick={openRankingModal} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Trophy size={15} /> Top 10 ({category})
          </button>
        </div>
      </div>

      {isPvp && (
        <div style={{ position: 'fixed', top: '66px', right: '16px', padding: '0.4rem 0.85rem', borderRadius: '999px', background: 'rgba(168,85,247,0.2)', border: '1px solid #a855f7', color: '#e9d5ff', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', zIndex: 10 }}>
          <Users size={14} /> Duelo {category.toUpperCase()} vs {opponentName || 'Desafiante'}
        </div>
      )}

      {/* Painel do Tutorial */}
      {mode === 'tutorial' && (
        <div className="glass-panel" style={{ position: 'fixed', left: '16px', bottom: '84px', maxWidth: '390px', padding: '1rem', border: '1px solid rgba(251,191,36,0.5)', background: 'rgba(15,23,42,0.92)', zIndex: 12 }}>
          <div style={{ fontSize: '0.75rem', color: '#fbbf24', fontWeight: 'bold' }}>
            TUTORIAL {category.toUpperCase()} • PASSO {tutStep + 1} DE {steps.length}
          </div>
          <h4 style={{ margin: '0.25rem 0 0.4rem 0', color: '#fff' }}>{currentStep.title}</h4>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.45 }}>{currentStep.text}</p>
          <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
            <button disabled={tutStep === 0} onClick={() => setTutStep(s => s - 1)} className="login-btn" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
              <ChevronLeft size={14} /> Anterior
            </button>
            {currentStep.suggestedMove && (
              <button onClick={() => executeMove(currentStep.suggestedMove!, false)} className="login-btn" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', background: '#eab308', color: '#000', fontWeight: 'bold', border: 'none' }}>
                Testar {currentStep.suggestedMove}
              </button>
            )}
            {tutStep < steps.length - 1 ? (
              <button onClick={() => setTutStep(s => s + 1)} className="login-btn" style={{ padding: '0.4rem 0.7rem', fontSize: '0.8rem', marginLeft: 'auto' }}>
                Próximo <ChevronRight size={14} />
              </button>
            ) : (
              <button onClick={() => { setMode('play'); handleScramble(); }} className="login-btn" style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem', background: '#22c55e', color: '#000', fontWeight: 'bold', border: 'none', marginLeft: 'auto' }}>
                Ir para o Desafio!
              </button>
            )}
          </div>
        </div>
      )}

      {solvedBanner && (
        <div style={{ position: 'fixed', top: '76px', left: '50%', transform: 'translateX(-50%)', padding: '0.65rem 1.4rem', borderRadius: '12px', background: '#22c55e', color: '#000', fontWeight: 800, zIndex: 20 }}>
          {solvedBanner}
        </div>
      )}

      {/* Controles de Rotação na Base */}
      <div style={{ position: 'fixed', bottom: '14px', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '94vw', padding: '0.55rem 0.85rem', borderRadius: '14px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.16)', zIndex: 12 }}>
        {mode === 'play' && (
          <>
            <button onClick={handleScramble} className="login-btn" style={{ padding: '0.4rem 0.75rem', background: '#a855f7', color: '#fff', fontWeight: 'bold', border: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.82rem' }}>
              <Shuffle size={14} /> Embaralhar
            </button>
            <button onClick={handleSolveInstantReset} className="login-btn" style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <RotateCcw size={14} /> Zerar
            </button>
          </>
        )}
        {moveButtons.map(mv => (
          <button
            key={mv}
            onClick={() => executeMove(mv, true)}
            className="login-btn"
            style={{ padding: '0.4rem 0.65rem', fontSize: '0.84rem', fontWeight: 'bold', minWidth: '36px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}
          >
            {mv}
          </button>
        ))}
      </div>

      {/* Modal Top 10 Ranking */}
      {showRanking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowRanking(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px', width: '100%', padding: '1.4rem', border: '1px solid rgba(168,85,247,0.5)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#e9d5ff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trophy size={20} color="#fbbf24" /> Top 10 Cubo Mágico ({category.toUpperCase()})
              </h3>
              <button onClick={() => setShowRanking(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {rankings.length === 0 ? (
              <p style={{ color: '#94a3b8', textAlign: 'center', padding: '1.5rem 0' }}>Nenhum tempo registrado nesta categoria ainda.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '360px', overflowY: 'auto' }}>
                {rankings.map((r, i) => (
                  <div key={r.studentId} style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontWeight: 800, color: i < 3 ? '#fbbf24' : '#94a3b8', width: '24px' }}>{i + 1}º</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>{r.studentName}</div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{r.moves} movimentos</div>
                      </div>
                    </div>
                    <strong style={{ color: '#4ade80', fontFamily: 'monospace', fontSize: '0.98rem' }}>{formatStopwatchMs(r.bestTimeMs)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
