import { useEffect, useRef, useState } from 'react';
import { Crown, RotateCcw, Timer, Trophy, Users, X } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import {
  applyChessMove,
  chooseBestCpuMove,
  createInitialChessState,
  getLegalMovesForSquare,
  type ChessCoord,
  type ChessGameState,
  type ChessMove,
  type PieceColor,
  type PieceType,
} from '../lib/chessEngine';
import {
  THREE,
  OrbitControls,
  buildSingleSceneAvatar,
  fetchMissionOrRandomMonsters,
  loadMonsterRig,
  loadRealPlayerAvatarRig,
  triggerAvatarState,
  updateAvatarRigAnimation,
  type ThreeAvatarRig,
} from '../lib/threeAvatarBuilder';
import { fetchChessRanking, formatStopwatchMs, recordChessMatchResult, type ChessRankingEntry } from '../lib/gameRankings';
import { supabase } from '../lib/supabase';

function boardToWorld(r: number, c: number): THREE.Vector3 {
  // Brancas (r=7,6) ficam à esquerda (x=-3.5,-2.5), Pretas (r=1,0) ficam à direita (x=+2.5,+3.5)
  return new THREE.Vector3(7 - r - 3.5, 0.04, c - 3.5);
}

interface Chess3DGameProps {
  userData: UserData;
  tenantId?: string | null;
  questId?: string | null;
  isPvp?: boolean;
  roomId?: string | null;
  isChallenger?: boolean;
  opponentName?: string;
  opponentAvatar?: any;
  onExit: () => void;
  onQuestComplete?: (won: boolean, score: number) => void;
}

function buildChessPieceMesh(type: PieceType, color: PieceColor): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: color === 'w' ? '#f8fafc' : '#1e293b',
    roughness: 0.35,
    metalness: color === 'w' ? 0.1 : 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: color === 'w' ? '#eab308' : '#94a3b8',
    roughness: 0.3,
    metalness: 0.6,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.14, 18), mat);
  base.position.y = 0.07;
  base.castShadow = true;
  g.add(base);

  if (type === 'p') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.42, 14), mat);
    body.position.y = 0.35;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), mat);
    head.position.y = 0.65;
    g.add(body, head);
  } else if (type === 'r') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.56, 16), mat);
    body.position.y = 0.42;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.18, 16), mat);
    top.position.y = 0.76;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 16), accentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.68;
    g.add(body, top, ring);
  } else if (type === 'n') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.45, 14), mat);
    body.position.y = 0.36;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.28), mat);
    neck.position.set(0, 0.68, 0.03);
    neck.rotation.x = 0.2;
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.28), mat);
    snout.position.set(0, 0.78, 0.18);
    g.add(body, neck, snout);
  } else if (type === 'b') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 0.58, 16), mat);
    body.position.y = 0.43;
    const mitre = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), mat);
    mitre.scale.set(1, 1.35, 1);
    mitre.position.y = 0.84;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), accentMat);
    tip.position.y = 1.1;
    g.add(body, mitre, tip);
  } else if (type === 'q') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.27, 0.68, 18), mat);
    body.position.y = 0.48;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.17, 0.18, 16), accentMat);
    crown.position.y = 0.9;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), accentMat);
    orb.position.y = 1.06;
    g.add(body, crown, orb);
  } else if (type === 'k') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.74, 18), mat);
    body.position.y = 0.51;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.28), accentMat);
    crown.position.y = 0.96;
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, 0.07), accentMat);
    crossV.position.y = 1.16;
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.07), accentMat);
    crossH.position.y = 1.18;
    g.add(body, crown, crossV, crossH);
  }

  return g;
}

export default function Chess3DGame({
  userData,
  tenantId,
  questId,
  isPvp: isPvpProp = false,
  roomId,
  isChallenger = false,
  opponentName,
  opponentAvatar,
  onExit,
  onQuestComplete,
}: Chess3DGameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [gameState, setGameState] = useState<ChessGameState>(() => createInitialChessState());
  const [selectedSq, setSelectedSq] = useState<ChessCoord | null>(null);
  const [legalMoves, setLegalMoves] = useState<ChessMove[]>([]);
  const [showRanking, setShowRanking] = useState(false);
  const [rankings, setRankings] = useState<ChessRankingEntry[]>([]);
  const [bannerText, setBannerText] = useState<string>('');
  const [pvpPeerJoined, setPvpPeerJoined] = useState(false);
  const [cpuMonsterName, setCpuMonsterName] = useState<string>('Monstro CPU');
  const [elapsedMs, setElapsedMs] = useState(0);

  const isPvp = !!isPvpProp && !!roomId;
  const myColor: PieceColor = isPvp && isChallenger ? 'b' : 'w';

  const userDataRef = useRef(userData);
  userDataRef.current = userData;
  const onQuestCompleteRef = useRef(onQuestComplete);
  onQuestCompleteRef.current = onQuestComplete;
  const matchStartRef = useRef<number>(Date.now());
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const selectedRef = useRef(selectedSq);
  selectedRef.current = selectedSq;
  const legalMovesRef = useRef(legalMoves);
  legalMovesRef.current = legalMoves;

  const p1RigRef = useRef<ThreeAvatarRig | null>(null);
  const p2RigRef = useRef<ThreeAvatarRig | null>(null);
  const piecesGroupRef = useRef<THREE.Group | null>(null);
  const pieceMeshMapRef = useRef<Map<string, THREE.Group>>(new Map());
  const highlightsGroupRef = useRef<THREE.Group | null>(null);
  const roomChannelRef = useRef<any>(null);
  const recordedEndRef = useRef(false);
  const moveAnimRef = useRef<{
    side: PieceColor;
    pieceMesh: THREE.Group | null;
    capturedMesh: THREE.Group | null;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    isKnight: boolean;
    captured: boolean;
    phase: 'walk_to_piece' | 'push_piece' | 'walk_back';
    phaseElapsed: number;
    homePos: THREE.Vector3;
    homeRotY: number;
    pushStartPos: THREE.Vector3;
    pushEndPos: THREE.Vector3;
    nextState: ChessGameState;
    stateApplied: boolean;
  } | null>(null);

  const startNaturalMove = (nextState: ChessGameState, move: ChessMove, movingSide: PieceColor) => {
    const keyFrom = `${move.from.r},${move.from.c}`;
    const keyTo = `${move.to.r},${move.to.c}`;
    const pieceMesh = pieceMeshMapRef.current.get(keyFrom) || null;
    const capturedMesh = pieceMeshMapRef.current.get(keyTo) || null;
    const fromPos = boardToWorld(move.from.r, move.from.c);
    const toPos = boardToWorld(move.to.r, move.to.c);
    const homePos = movingSide === 'w' ? new THREE.Vector3(-5.6, 0, 0) : new THREE.Vector3(5.6, 0, 0);
    const homeRotY = movingSide === 'w' ? Math.PI / 2 : -Math.PI / 2;

    const dir = new THREE.Vector3().subVectors(toPos, fromPos);
    if (dir.lengthSq() > 0.001) dir.normalize();
    else dir.set(movingSide === 'w' ? 1 : -1, 0, 0);

    const pushStartPos = fromPos.clone().addScaledVector(dir, -0.75);
    pushStartPos.y = 0;
    const pushEndPos = toPos.clone().addScaledVector(dir, -0.75);
    pushEndPos.y = 0;

    const movedPiece = stateRef.current.board[move.from.r]?.[move.from.c];
    moveAnimRef.current = {
      side: movingSide,
      pieceMesh,
      capturedMesh,
      fromPos,
      toPos,
      isKnight: movedPiece?.type === 'n',
      captured: !!nextState.lastMove?.captured,
      phase: 'walk_to_piece',
      phaseElapsed: 0,
      homePos,
      homeRotY,
      pushStartPos,
      pushEndPos,
      nextState,
      stateApplied: false,
    };
  };

  // Sincroniza PvP via Supabase Realtime
  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`chess_room_${roomId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'chess_move' }, ({ payload }: any) => {
      if (payload?.move) {
        const next = applyChessMove(stateRef.current, payload.move);
        startNaturalMove(next, payload.move, stateRef.current.turn);
      }
    });
    ch.on('broadcast', { event: 'chess_reset' }, () => {
      recordedEndRef.current = false;
      matchStartRef.current = Date.now();
      setElapsedMs(0);
      setGameState(createInitialChessState());
      setSelectedSq(null);
      setLegalMoves([]);
    });
    ch.on('broadcast', { event: 'peer_ready' }, () => {
      setPvpPeerJoined(true);
    });
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        ch.send({ type: 'broadcast', event: 'peer_ready', payload: { name: userData.name } });
      }
    });
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId, userData.name]);

  // Cronômetro em tempo real da partida
  useEffect(() => {
    if (gameState.status === 'checkmate' || gameState.status === 'stalemate') return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - matchStartRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [gameState.status]);

  // Registra vitória/derrota e tempo no Ranking de Xadrez ao terminar
  useEffect(() => {
    if ((gameState.status === 'checkmate' || gameState.status === 'stalemate') && !recordedEndRef.current) {
      recordedEndRef.current = true;
      const finalMs = Date.now() - matchStartRef.current;
      setElapsedMs(finalMs);
      const won = gameState.winner === myColor;
      const myCaptures = myColor === 'w' ? gameState.capturedByWhite.length : gameState.capturedByBlack.length;
      const u = userDataRef.current;
      recordChessMatchResult({
        studentId: u.uid,
        studentName: u.name,
        classId: u.classId,
        photoURL: u.photoURL,
        won,
        captures: myCaptures,
        durationMs: finalMs,
        tenantId,
      });
      onQuestCompleteRef.current?.(won, myCaptures * 20 + (won ? 100 : 20));
    }
  }, [gameState.status, gameState.winner, myColor, gameState.capturedByWhite.length, gameState.capturedByBlack.length, tenantId]);

  // Jogada da CPU quando modo Solo
  useEffect(() => {
    if (isPvp) return;
    if (gameState.turn !== 'b') return;
    if (gameState.status === 'checkmate' || gameState.status === 'stalemate') return;

    const timer = window.setTimeout(() => {
      if (moveAnimRef.current) return;
      const cpuMove = chooseBestCpuMove(stateRef.current);
      if (!cpuMove) return;
      const next = applyChessMove(stateRef.current, cpuMove);
      startNaturalMove(next, cpuMove, 'b');
    }, 500);

    return () => window.clearTimeout(timer);
  }, [gameState.turn, gameState.status, isPvp]);

  // Inicializa cena única Three.js (Tabuleiro + Peças + Avatares)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1120');
    scene.fog = new THREE.Fog('#0b1120', 18, 42);

    const camera = new THREE.PerspectiveCamera(44, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    camera.position.set(0, 9.8, 10.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.minDistance = 6;
    controls.maxDistance = 18;
    controls.target.set(0, 0.4, 0);

    const hemi = new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.9);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight('#fffbeb', 1.35);
    dir.position.set(6, 12, 8);
    dir.castShadow = true;
    scene.add(dir);

    // Base do tabuleiro
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 0.4, 8.8),
      new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.6 })
    );
    frame.position.y = -0.22;
    frame.receiveShadow = true;
    scene.add(frame);

    // Casas 8x8 clicáveis
    const squareMeshes: THREE.Mesh[] = [];
    const lightMat = new THREE.MeshStandardMaterial({ color: '#f3e5ab', roughness: 0.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.6 });

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = new THREE.Mesh(
          new THREE.BoxGeometry(1, 0.08, 1),
          (r + c) % 2 === 0 ? lightMat : darkMat
        );
        const wp = boardToWorld(r, c);
        sq.position.set(wp.x, 0, wp.z);
        sq.receiveShadow = true;
        sq.userData = { r, c };
        scene.add(sq);
        squareMeshes.push(sq);
      }
    }

    const piecesGroup = new THREE.Group();
    scene.add(piecesGroup);
    piecesGroupRef.current = piecesGroup;

    const highlightsGroup = new THREE.Group();
    scene.add(highlightsGroup);
    highlightsGroupRef.current = highlightsGroup;

    // Avatar Real Jogador 1 (Esquerda, atrás das Brancas) e Monstro/Jogador 2 (Direita, atrás das Pretas)
    let disposed = false;
    loadRealPlayerAvatarRig(userDataRef.current, 2.35).then(p1Rig => {
      if (disposed) return;
      p1Rig.basePosition.set(-5.6, 0, 0);
      p1Rig.group.position.copy(p1Rig.basePosition);
      p1Rig.group.rotation.y = Math.PI / 2;
      scene.add(p1Rig.group);
      p1RigRef.current = p1Rig;
    });

    if (isPvp) {
      const p2Rig = buildSingleSceneAvatar(
        opponentAvatar || { skinColor: '#cbd5e1', hairColor: '#0f172a', shirtColor: '#dc2626', pantsColor: '#1e293b' },
        2.35
      );
      p2Rig.basePosition.set(5.6, 0, 0);
      p2Rig.group.position.copy(p2Rig.basePosition);
      p2Rig.group.rotation.y = -Math.PI / 2;
      scene.add(p2Rig.group);
      p2RigRef.current = p2Rig;
    } else {
      fetchMissionOrRandomMonsters(questId, 1).then(async monsters => {
        if (disposed) return;
        const m = monsters[0];
        if (!m) return;
        setCpuMonsterName(m.name);
        const mRig = await loadMonsterRig(m, 2.4);
        if (disposed) return;
        mRig.basePosition.set(5.6, 0, 0);
        mRig.group.position.copy(mRig.basePosition);
        mRig.group.rotation.y = -Math.PI / 2;
        scene.add(mRig.group);
        p2RigRef.current = mRig;
      });
    }

    // Clique no tabuleiro / peças
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return; // foi arraste de câmera

      const st = stateRef.current;
      if (st.status === 'checkmate' || st.status === 'stalemate') return;
      if (st.turn !== myColor || moveAnimRef.current) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects([...squareMeshes, ...piecesGroup.children], true);
      if (hits.length === 0) return;

      let obj: THREE.Object3D | null = hits[0].object;
      while (obj && obj.userData?.r === undefined) {
        obj = obj.parent;
      }
      if (!obj) return;
      const { r, c } = obj.userData as ChessCoord;

      // Verifica se clicou em um movimento legal
      const targetMove = legalMovesRef.current.find(m => m.to.r === r && m.to.c === c);
      if (targetMove) {
        const next = applyChessMove(st, targetMove);
        setSelectedSq(null);
        setLegalMoves([]);
        startNaturalMove(next, targetMove, myColor);
        if (isPvp && roomChannelRef.current) {
          roomChannelRef.current.send({ type: 'broadcast', event: 'chess_move', payload: { move: targetMove } });
        }
        return;
      }

      // Seleciona peça própria
      const clickedPiece = st.board[r][c];
      if (clickedPiece && clickedPiece.color === myColor) {
        setSelectedSq({ r, c });
        setLegalMoves(getLegalMovesForSquare(st, r, c));
      } else {
        setSelectedSq(null);
        setLegalMoves([]);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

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

      const anim = moveAnimRef.current;
      if (anim) {
        const activeRig = anim.side === 'w' ? p1RigRef.current : p2RigRef.current;
        const oppRig = anim.side === 'w' ? p2RigRef.current : p1RigRef.current;
        anim.phaseElapsed += dt;

        if (anim.phase === 'walk_to_piece') {
          const dur = 0.28;
          const t = Math.min(1, anim.phaseElapsed / dur);
          if (activeRig) {
            activeRig.state = 'walk';
            activeRig.basePosition.lerpVectors(anim.homePos, anim.pushStartPos, t);
            activeRig.group.position.copy(activeRig.basePosition);
            const dx = anim.pushStartPos.x - anim.homePos.x;
            const dz = anim.pushStartPos.z - anim.homePos.z;
            if (Math.hypot(dx, dz) > 0.05) activeRig.group.rotation.y = Math.atan2(dx, dz);
          }
          if (t >= 1) {
            anim.phase = 'push_piece';
            anim.phaseElapsed = 0;
          }
        } else if (anim.phase === 'push_piece') {
          const dur = 0.42;
          const t = Math.min(1, anim.phaseElapsed / dur);
          const eased = 1 - Math.pow(1 - t, 2);
          if (activeRig) {
            activeRig.state = 'walk';
            activeRig.basePosition.lerpVectors(anim.pushStartPos, anim.pushEndPos, eased);
            activeRig.group.position.copy(activeRig.basePosition);
            const dx = anim.toPos.x - anim.fromPos.x;
            const dz = anim.toPos.z - anim.fromPos.z;
            if (Math.hypot(dx, dz) > 0.05) activeRig.group.rotation.y = Math.atan2(dx, dz);
          }
          if (anim.pieceMesh) {
            anim.pieceMesh.position.lerpVectors(anim.fromPos, anim.toPos, eased);
            if (anim.isKnight) {
              anim.pieceMesh.position.y = 0.04 + Math.sin(t * Math.PI) * 0.75;
            }
          }
          if (anim.capturedMesh && t > 0.65) {
            const ct = (t - 0.65) / 0.35;
            anim.capturedMesh.scale.setScalar(Math.max(0.01, 1 - ct));
            anim.capturedMesh.rotation.z = ct * 1.2;
          }
          if (t >= 1) {
            if (!anim.stateApplied) {
              anim.stateApplied = true;
              setGameState(anim.nextState);
              if (anim.captured) {
                if (activeRig) triggerAvatarState(activeRig, 'celebrate');
                if (oppRig) triggerAvatarState(oppRig, 'stunned');
                setBannerText(anim.side === myColor ? 'Você capturou uma peça!' : 'O adversário capturou uma peça sua!');
                window.setTimeout(() => setBannerText(''), 1800);
              }
            }
            anim.phase = 'walk_back';
            anim.phaseElapsed = 0;
          }
        } else if (anim.phase === 'walk_back') {
          const dur = 0.28;
          const t = Math.min(1, anim.phaseElapsed / dur);
          if (activeRig) {
            if (activeRig.state !== 'celebrate') activeRig.state = 'walk';
            activeRig.basePosition.lerpVectors(anim.pushEndPos, anim.homePos, t);
            activeRig.group.position.copy(activeRig.basePosition);
            const dx = anim.homePos.x - anim.pushEndPos.x;
            const dz = anim.homePos.z - anim.pushEndPos.z;
            if (Math.hypot(dx, dz) > 0.05 && t < 0.85) activeRig.group.rotation.y = Math.atan2(dx, dz);
            else activeRig.group.rotation.y = anim.homeRotY;
          }
          if (t >= 1) {
            if (activeRig) {
              if (activeRig.state === 'walk') activeRig.state = 'idle';
              activeRig.basePosition.copy(anim.homePos);
              activeRig.group.position.copy(anim.homePos);
              activeRig.group.rotation.y = anim.homeRotY;
            }
            moveAnimRef.current = null;
          }
        }
      }

      if (p1RigRef.current) {
        updateAvatarRigAnimation(p1RigRef.current, dt, elapsed);
        if (moveAnimRef.current?.side === 'w' && moveAnimRef.current.phase === 'push_piece') {
          if (p1RigRef.current.leftArm) p1RigRef.current.leftArm.rotation.x = -1.15;
          if (p1RigRef.current.rightArm) p1RigRef.current.rightArm.rotation.x = -1.15;
        }
      }
      if (p2RigRef.current) {
        updateAvatarRigAnimation(p2RigRef.current, dt, elapsed);
        if (moveAnimRef.current?.side === 'b' && moveAnimRef.current.phase === 'push_piece') {
          if (p2RigRef.current.leftArm) p2RigRef.current.leftArm.rotation.x = -1.15;
          if (p2RigRef.current.rightArm) p2RigRef.current.rightArm.rotation.x = -1.15;
        }
      }
      controls.update();
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      moveAnimRef.current = null;
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [myColor, isPvp, questId, userData.uid]);

  // Atualiza malhas das peças e destaques quando o tabuleiro muda
  useEffect(() => {
    const pg = piecesGroupRef.current;
    const hg = highlightsGroupRef.current;
    if (!pg || !hg) return;

    while (pg.children.length > 0) pg.remove(pg.children[0]);
    while (hg.children.length > 0) hg.remove(hg.children[0]);
    pieceMeshMapRef.current.clear();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = gameState.board[r][c];
        if (piece) {
          const mesh = buildChessPieceMesh(piece.type, piece.color);
          const wp = boardToWorld(r, c);
          mesh.position.set(wp.x, wp.y, wp.z);
          mesh.userData = { r, c };
          // Brancas olham para +X (direita), Pretas olham para -X (esquerda)
          mesh.rotation.y = piece.color === 'w' ? Math.PI / 2 : -Math.PI / 2;
          pg.add(mesh);
          pieceMeshMapRef.current.set(`${r},${c}`, mesh);
        }
      }
    }

    if (selectedSq) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.46, 24),
        new THREE.MeshBasicMaterial({ color: '#fbbf24', side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      const wp = boardToWorld(selectedSq.r, selectedSq.c);
      ring.position.set(wp.x, 0.06, wp.z);
      hg.add(ring);
    }

    for (const m of legalMoves) {
      const marker = new THREE.Mesh(
        new THREE.CircleGeometry(m.captured ? 0.36 : 0.18, 20),
        new THREE.MeshBasicMaterial({ color: m.captured ? '#ef4444' : '#22c55e', transparent: true, opacity: 0.78, side: THREE.DoubleSide })
      );
      marker.rotation.x = -Math.PI / 2;
      const wp = boardToWorld(m.to.r, m.to.c);
      marker.position.set(wp.x, 0.065, wp.z);
      marker.userData = { r: m.to.r, c: m.to.c };
      hg.add(marker);
    }
  }, [gameState, selectedSq, legalMoves]);

  const handleReset = () => {
    recordedEndRef.current = false;
    moveAnimRef.current = null;
    matchStartRef.current = Date.now();
    setElapsedMs(0);
    setGameState(createInitialChessState());
    setSelectedSq(null);
    setLegalMoves([]);
    if (isPvp && roomChannelRef.current) {
      roomChannelRef.current.send({ type: 'broadcast', event: 'chess_reset', payload: {} });
    }
  };

  const openRankingModal = async () => {
    setShowRanking(true);
    const list = await fetchChessRanking(tenantId);
    setRankings(list);
  };

  const turnLabel =
    gameState.status === 'checkmate'
      ? `Xeque-Mate! Vitória das ${gameState.winner === 'w' ? 'Brancas' : 'Pretas'}`
      : gameState.status === 'stalemate'
      ? 'Empate por Afogamento!'
      : gameState.turn === myColor
      ? `Sua vez (${myColor === 'w' ? 'Brancas' : 'Pretas'})${gameState.status === 'check' ? ' — XEQUE!' : ''}`
      : `Vez de ${isPvp ? opponentName || 'Adversário' : 'CPU'}`;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', background: '#0b1120', overflow: 'hidden' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {/* HUD Superior */}
      <div style={{ position: 'fixed', top: '14px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', pointerEvents: 'none', zIndex: 10 }}>
        <div style={{ display: 'flex', gap: '0.5rem', pointerEvents: 'auto' }}>
          <button onClick={onExit} className="login-btn" style={{ padding: '0.55rem 0.95rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.2)', color: 'white' }}>
            ← Sair
          </button>
          <button onClick={handleReset} className="login-btn" style={{ padding: '0.55rem 0.9rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(56,189,248,0.4)', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <RotateCcw size={15} /> Reiniciar
          </button>
        </div>

        <div style={{ padding: '0.55rem 1.2rem', borderRadius: '999px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', fontWeight: 'bold', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Crown size={17} /> {turnLabel}
          {isPvp && (
            <span style={{ fontSize: '0.75rem', color: pvpPeerJoined ? '#4ade80' : '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Users size={13} /> {pvpPeerJoined ? 'Conectado' : 'Aguardando'}
            </span>
          )}
        </div>

        <div style={{ pointerEvents: 'auto', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ padding: '0.5rem 0.9rem', borderRadius: '10px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.18)', color: '#fbbf24', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'monospace', fontSize: '0.96rem' }}>
            <Timer size={15} /> {formatStopwatchMs(elapsedMs)}
          </div>
          <button onClick={openRankingModal} className="login-btn" style={{ padding: '0.55rem 0.95rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Trophy size={15} /> Ranking Xadrez
          </button>
        </div>
      </div>

      {/* Placar de Capturas */}
      <div style={{ position: 'fixed', bottom: '16px', left: '50%', transform: 'translateX(-50%)', padding: '0.5rem 1.15rem', borderRadius: '12px', background: 'rgba(15,23,42,0.86)', border: '1px solid rgba(255,255,255,0.14)', color: '#e2e8f0', fontSize: '0.84rem', display: 'flex', gap: '1.5rem', zIndex: 10 }}>
        <span><strong>{userData.name}</strong> (Capturas: {myColor === 'w' ? gameState.capturedByWhite.length : gameState.capturedByBlack.length})</span>
        <span><strong>{isPvp ? opponentName || 'Jogador 2' : cpuMonsterName}</strong> (Capturas: {myColor === 'w' ? gameState.capturedByBlack.length : gameState.capturedByWhite.length})</span>
      </div>

      {bannerText && (
        <div style={{ position: 'fixed', top: '72px', left: '50%', transform: 'translateX(-50%)', padding: '0.55rem 1.25rem', borderRadius: '10px', background: 'rgba(234, 179, 8, 0.92)', color: '#000', fontWeight: 'bold', zIndex: 15 }}>
          {bannerText}
        </div>
      )}

      {/* Modal Ranking de Xadrez */}
      {showRanking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowRanking(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px', width: '100%', padding: '1.4rem', border: '1px solid rgba(251,191,36,0.45)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trophy size={20} /> Ranking de Xadrez 3D
              </h3>
              <button onClick={() => setShowRanking(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {rankings.length === 0 ? (
              <p style={{ color: '#94a3b8', textAlign: 'center', padding: '1.5rem 0' }}>Nenhuma partida registrada ainda. Seja o primeiro!</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '380px', overflowY: 'auto' }}>
                {rankings.map((r, i) => (
                  <div key={r.studentId} style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontWeight: 800, color: i < 3 ? '#fbbf24' : '#94a3b8', width: '24px' }}>{i + 1}º</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>{r.studentName}</div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          {r.wins} Xeque-Mates • {r.losses}D • {r.captures} capturas
                          {r.bestTimeMs ? ` • Melhor tempo: ${formatStopwatchMs(r.bestTimeMs)}` : ''}
                        </div>
                      </div>
                    </div>
                    <strong style={{ color: '#38bdf8' }}>{r.score} pts</strong>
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
