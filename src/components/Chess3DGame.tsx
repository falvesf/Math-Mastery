import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Crown, Eye, Play, RotateCcw, Timer, Trophy, Users, Volume2, VolumeX, X } from 'lucide-react';
import { ArenaDroppedCoins, useArenaCoinDrops } from './ArenaDroppedCoins';
import LandscapeGuard from './LandscapeGuard';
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
  createFloatingLabelSprite,
  fetchMissionOrRandomMonsters,
  formatAvatarDisplayName,
  loadMonsterRig,
  loadRealPlayerAvatarRig,
  triggerAvatarState,
  updateAvatarRigAnimation,
  type ThreeAvatarRig,
} from '../lib/threeAvatarBuilder';
import { fetchChessRanking, formatStopwatchMs, recordChessMatchResult, type ChessRankingEntry } from '../lib/gameRankings';
import { supabase } from '../lib/supabase';
import { useBattleMusic } from '../lib/useBattleMusic';
import { fetchAiImpatientLine } from '../lib/questAi';

const PIECE_NAMES_PT: Record<PieceType, string> = {
  p: 'Peão',
  r: 'Torre',
  n: 'Cavalo',
  b: 'Bispo',
  q: 'Rainha',
  k: 'Rei',
};

type ChessSceneTheme = 'plains' | 'snow' | 'desert' | 'nether' | 'end';

const CHESS_THEMES: Record<ChessSceneTheme, { label: string; sky: string; fog: string; ground: string; pedestal: string; accent: string }> = {
  plains: { label: 'Campo Ensolarado', sky: '#7dd3fc', fog: '#bae6fd', ground: '#4ade80', pedestal: '#78350f', accent: '#16a34a' },
  snow: { label: 'Reino Nevado', sky: '#bae6fd', fog: '#e0f2fe', ground: '#f1f5f9', pedestal: '#334155', accent: '#38bdf8' },
  desert: { label: 'Oásis Dourado', sky: '#fde68a', fog: '#fef3c7', ground: '#eab308', pedestal: '#92400e', accent: '#15803d' },
  nether: { label: 'Arena Vulcânica', sky: '#450a0a', fog: '#7f1d1d', ground: '#292524', pedestal: '#1c1917', accent: '#f97316' },
  end: { label: 'Galáxia Mística', sky: '#1e1b4b', fog: '#312e81', ground: '#0f172a', pedestal: '#3b0764', accent: '#c084fc' },
};

const CHESS_TUTORIAL = [
  {
    title: '1. O Tabuleiro e o Objetivo (Xeque-Mate)',
    text: 'O Xadrez é jogado em um tabuleiro 8×8. Seu objetivo é encurralar o Rei adversário (Xeque-Mate) para que ele não tenha para onde escapar. Clique em uma peça sua para ver as casas verdes (movimento) e peças vermelhas (captura).',
    demoPos: { r: 7, c: 4 },
  },
  {
    title: '2. O Peão (Linha de Frente)',
    text: 'O Peão anda 1 casa para frente (ou 2 casas no seu primeiro movimento). Ele captura peças inimigas apenas na diagonal à frente!',
    demoPos: { r: 6, c: 4 },
  },
  {
    title: '3. A Torre (Linhas Retas)',
    text: 'A Torre anda quantas casas quiser na horizontal ou na vertical, desde que o caminho esteja livre.',
    demoPos: { r: 7, c: 0 },
  },
  {
    title: '4. O Bispo (Diagonais)',
    text: 'O Bispo desliza pelas diagonais quantas casas quiser! Cada jogador tem um Bispo das casas claras e outro das casas escuras.',
    demoPos: { r: 7, c: 2 },
  },
  {
    title: '5. O Cavalo (Movimento em "L")',
    text: 'O Cavalo anda em formato de "L" (2 casas em uma direção + 1 casa para o lado). Ele é a ÚNICA peça que pode pular por cima de outras peças!',
    demoPos: { r: 7, c: 1 },
  },
  {
    title: '6. A Rainha / Dama (Mais Poderosa)',
    text: 'A Rainha combina os poderes da Torre e do Bispo: anda em linha reta ou diagonal quantas casas quiser!',
    demoPos: { r: 7, c: 3 },
  },
  {
    title: '7. O Rei e o Xeque-Mate',
    text: 'O Rei anda 1 casa em qualquer direção. Quando o Rei está ameaçado, é XEQUE. Se não houver nenhuma jogada para salvá-lo, é XEQUE-MATE e a partida acaba!',
    demoPos: { r: 7, c: 4 },
  },
];

const CHEER_EMOJIS = ['👏', '🔥', '😲', '😂', '👑', '♟️'];
const CHEER_PHRASES = ['Boa jogada!', 'Vai dar Xeque-Mate!', 'Cuidado com a Rainha!', 'Que virada!'];

function boardToWorld(r: number, c: number): THREE.Vector3 {
  // Brancas (r=7,6) ficam à esquerda (x=-3.5,-2.5), Pretas (r=1,0) ficam à direita (x=+2.5,+3.5)
  return new THREE.Vector3(7 - r - 3.5, 0.04, c - 3.5);
}

interface Chess3DGameProps {
  userData: UserData;
  tenantId?: string | null;
  questId?: string | null;
  isPvp?: boolean;
  isSpectator?: boolean;
  roomId?: string | null;
  isChallenger?: boolean;
  opponentName?: string;
  opponentAvatar?: any;
  battleMusicUrl?: string;
  battleMusicVolume?: number;
  battleBiome?: string;
  combatCoinDrop?: any;
  onCoinsUpdated?: (coins: number) => void;
  onPeerJoined?: () => void;
  spectators?: Array<{ uid: string; name: string; avatarConfig?: any }>;
  onExit: () => void;
  onQuestComplete?: (won: boolean, score: number) => void;
}

function buildChessPieceMesh(type: PieceType, color: PieceColor, isCapturable = false): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: isCapturable ? '#ef4444' : color === 'w' ? '#f8fafc' : '#1e293b',
    emissive: isCapturable ? '#991b1b' : '#000000',
    emissiveIntensity: isCapturable ? 0.55 : 0,
    roughness: 0.35,
    metalness: color === 'w' ? 0.1 : 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: isCapturable ? '#fca5a5' : color === 'w' ? '#eab308' : '#94a3b8',
    emissive: isCapturable ? '#7f1d1d' : '#000000',
    emissiveIntensity: isCapturable ? 0.4 : 0,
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
  isSpectator = false,
  roomId,
  isChallenger = false,
  opponentName,
  opponentAvatar,
  battleMusicUrl,
  battleMusicVolume = 0.5,
  battleBiome,
  combatCoinDrop,
  onCoinsUpdated,
  onPeerJoined,
  spectators = [],
  onExit,
  onQuestComplete,
}: Chess3DGameProps) {
  const { muted, toggleMute, hasMusic } = useBattleMusic(battleMusicUrl, battleMusicVolume);
  const coinDrops = useArenaCoinDrops({
    userId: userData?.uid,
    combatCoinDrop,
    onCoinsUpdated,
  });
  const triggerCoinDropRef = useRef(coinDrops.triggerCoinDrop);
  triggerCoinDropRef.current = coinDrops.triggerCoinDrop;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const storageKey = `chess_match_${roomId || questId || 'solo'}`;
  const savedMatch = (() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const [gameState, setGameState] = useState<ChessGameState>(() => savedMatch?.gameState || createInitialChessState());
  const [matchStarted, setMatchStarted] = useState<boolean>(() => isSpectator || !!savedMatch?.matchStarted);
  const [selectedSq, setSelectedSq] = useState<ChessCoord | null>(null);
  const [legalMoves, setLegalMoves] = useState<ChessMove[]>([]);
  const [showRanking, setShowRanking] = useState(false);
  const [rankings, setRankings] = useState<ChessRankingEntry[]>([]);
  const [topRecord, setTopRecord] = useState<ChessRankingEntry | null>(null);
  useEffect(() => {
    fetchChessRanking(tenantId).then(list => setTopRecord(list[0] || null)).catch(() => {});
  }, [tenantId, gameState.status]);
  const [bannerText, setBannerText] = useState<string>('');
  const [pvpPeerJoined, setPvpPeerJoined] = useState(false);
  const [cpuMonsterName, setCpuMonsterName] = useState<string>(() => (savedMatch?.matchStarted && savedMatch?.cpuMonster?.name) || 'Monstro CPU');
  const [elapsedMs, setElapsedMs] = useState<number>(() => savedMatch?.elapsedMs || 0);
  const cpuMonsterRef = useRef<any>(savedMatch?.matchStarted ? savedMatch?.cpuMonster || null : null);
  const sceneTheme: ChessSceneTheme =
    battleBiome === 'snow' || battleBiome === 'desert' || battleBiome === 'nether' || battleBiome === 'end'
      ? battleBiome
      : 'plains';
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutStep, setTutStep] = useState(0);
  const [cheerFeed, setCheerFeed] = useState<{ id: number; sender: string; text: string }[]>([]);
  const [spectatorCount, setSpectatorCount] = useState(0);

  const isPvp = !!isPvpProp && !!roomId && !isSpectator;
  const myColor: PieceColor = isPvp && isChallenger ? 'b' : 'w';
  const sceneThemeGroupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const spectatorRigsRef = useRef<Map<string, ThreeAvatarRig>>(new Map());

  const userDataRef = useRef(userData);
  userDataRef.current = userData;
  const onQuestCompleteRef = useRef(onQuestComplete);
  onQuestCompleteRef.current = onQuestComplete;
  const onPeerJoinedRef = useRef(onPeerJoined);
  onPeerJoinedRef.current = onPeerJoined;
  const matchStartRef = useRef<number>(Date.now() - (savedMatch?.elapsedMs || 0));
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const matchStartedRef = useRef(matchStarted);
  matchStartedRef.current = matchStarted;
  const selectedRef = useRef(selectedSq);
  selectedRef.current = selectedSq;
  const legalMovesRef = useRef(legalMoves);
  legalMovesRef.current = legalMoves;

  const p1RigRef = useRef<ThreeAvatarRig | null>(null);
  const p2RigRef = useRef<ThreeAvatarRig | null>(null);
  const p1ShadowRef = useRef<THREE.Mesh | null>(null);
  const p2ShadowRef = useRef<THREE.Mesh | null>(null);
  const p1LabelRef = useRef<THREE.Sprite | null>(null);
  const p2LabelRef = useRef<THREE.Sprite | null>(null);
  const oppBubbleRef = useRef<THREE.Sprite | null>(null);
  const [oppWaitBubble, setOppWaitBubble] = useState<string>('');
  const lastMoveAtRef = useRef<number>(Date.now());
  const idleThresholdMsRef = useRef<number>(60_000 + Math.random() * 240_000);
  const oppWaitActiveRef = useRef<boolean>(false);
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

  // Sincroniza PvP e Espectadores via Supabase Realtime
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
      if (p1RigRef.current) {
        p1RigRef.current.state = 'idle';
        p1RigRef.current.stateTimer = 0;
        p1RigRef.current.group.rotation.set(0, Math.PI / 2, 0);
        p1RigRef.current.group.position.copy(p1RigRef.current.basePosition);
      }
      if (p2RigRef.current) {
        p2RigRef.current.state = 'idle';
        p2RigRef.current.stateTimer = 0;
        p2RigRef.current.group.rotation.set(0, -Math.PI / 2, 0);
        p2RigRef.current.group.position.copy(p2RigRef.current.basePosition);
      }
    });
    ch.on('broadcast', { event: 'peer_ready' }, () => {
      setPvpPeerJoined(true);
      onPeerJoinedRef.current?.();
    });
    ch.on('broadcast', { event: 'spectator_join' }, async ({ payload }: any) => {
      if (!payload?.uid) return;
      if (!isSpectator && roomChannelRef.current) {
        roomChannelRef.current.send({ type: 'broadcast', event: 'chess_state_sync', payload: { state: stateRef.current } });
      }
      if (sceneRef.current && !spectatorRigsRef.current.has(payload.uid)) {
        const idx = spectatorRigsRef.current.size;
        const sideZ = idx % 2 === 0 ? -5.8 : 5.8;
        const slotX = ((Math.floor(idx / 2) % 3) - 1) * 2.4;
        const rig = await loadRealPlayerAvatarRig({ uid: payload.uid, name: payload.name || 'Espectador', avatarConfig: payload.avatarConfig } as any, 2.0, true);
        rig.basePosition.set(slotX, 0, sideZ);
        rig.group.position.copy(rig.basePosition);
        rig.group.rotation.y = sideZ < 0 ? 0 : Math.PI;
        sceneRef.current.add(rig.group);
        spectatorRigsRef.current.set(payload.uid, rig);
        setSpectatorCount(spectatorRigsRef.current.size);
      }
    });
    ch.on('broadcast', { event: 'chess_state_sync' }, ({ payload }: any) => {
      if (isSpectator && payload?.state) {
        setGameState(payload.state);
      }
    });
    ch.on('broadcast', { event: 'chess_cheer' }, ({ payload }: any) => {
      if (!payload?.text) return;
      setCheerFeed(prev => [...prev.slice(-3), { id: Date.now() + Math.random(), sender: payload.name || 'Torcida', text: payload.text }]);
      const rig = payload.uid ? spectatorRigsRef.current.get(payload.uid) : null;
      if (rig) triggerAvatarState(rig, 'celebrate', 1.6);
    });
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        if (isSpectator) {
          ch.send({
            type: 'broadcast',
            event: 'spectator_join',
            payload: { uid: userDataRef.current.uid, name: userDataRef.current.name, avatarConfig: userDataRef.current.avatarConfig },
          });
        } else {
          ch.send({ type: 'broadcast', event: 'peer_ready', payload: { name: userDataRef.current.name } });
          ch.send({ type: 'broadcast', event: 'chess_sync_request', payload: {} });
        }
      }
    });
    ch.on('broadcast', { event: 'chess_sync_request' }, () => {
      if (!isSpectator && matchStartedRef.current && roomChannelRef.current) {
        roomChannelRef.current.send({ type: 'broadcast', event: 'chess_state_sync', payload: { state: stateRef.current } });
      }
    });
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId, isSpectator]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;
    spectators.forEach(async (sp, i) => {
      if (!sp?.uid || spectatorRigsRef.current.has(sp.uid)) return;
      const idx = spectatorRigsRef.current.size + i;
      const slotX = ((idx % 5) - 2) * 2.2;
      const rig = await loadRealPlayerAvatarRig(
        { uid: sp.uid, name: sp.name || 'Espectador', avatarConfig: sp.avatarConfig } as any,
        2.0,
        true
      );
      if (cancelled || !sceneRef.current || spectatorRigsRef.current.has(sp.uid)) return;
      rig.basePosition.set(slotX, 0, -5.8);
      rig.group.position.copy(rig.basePosition);
      rig.group.rotation.y = 0;
      sceneRef.current.add(rig.group);
      spectatorRigsRef.current.set(sp.uid, rig);
      setSpectatorCount(spectatorRigsRef.current.size);
    });
    return () => {
      cancelled = true;
    };
  }, [spectators]);

  const exitingRef = useRef(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  // Persiste partida em localStorage para nunca perder o estado por recarregamento ou queda de internet
  useEffect(() => {
    if (isSpectator || exitingRef.current) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          gameState,
          matchStarted,
          elapsedMs,
          cpuMonster: cpuMonsterRef.current,
        })
      );
    } catch { /* ignore quota */ }
  }, [gameState, matchStarted, elapsedMs, storageKey, isSpectator]);

  useEffect(() => {
    if (isSpectator || !matchStarted || gameState.status === 'checkmate' || gameState.status === 'stalemate') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isSpectator, matchStarted, gameState.status]);

  // Cronômetro em tempo real da partida (só conta após iniciar)
  useEffect(() => {
    if (!matchStarted || gameState.status === 'checkmate' || gameState.status === 'stalemate') return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - matchStartRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [matchStarted, gameState.status]);

  // Registra vitória/derrota, tempo no Ranking e animação contínua de Xeque-Mate
  useEffect(() => {
    if (gameState.status === 'checkmate') {
      const winnerRig = gameState.winner === 'w' ? p1RigRef.current : p2RigRef.current;
      const loserRig = gameState.winner === 'w' ? p2RigRef.current : p1RigRef.current;
      if (winnerRig) triggerAvatarState(winnerRig, 'celebrate', 999999);
      if (loserRig) triggerAvatarState(loserRig, 'dead', 999999);
    }

    if ((gameState.status === 'checkmate' || gameState.status === 'stalemate') && !recordedEndRef.current && !isSpectator) {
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
      const runScore = myCaptures * 20 + (won ? 100 : 20);
      if (won && userData?.uid) {
        const winCoins = Math.max(50, Math.round(runScore * 0.5));
        supabase.rpc('collect_combat_coin', { p_student_id: userData.uid, p_value: winCoins }).then(({ data }: any) => {
          if (data?.ok && typeof data?.coins === 'number') {
            userData.coins = data.coins;
            onCoinsUpdated?.(data.coins);
          }
        }, () => {});
      }
      onQuestCompleteRef.current?.(won, runScore);
    }
  }, [gameState.status, gameState.winner, myColor, gameState.capturedByWhite.length, gameState.capturedByBlack.length, tenantId, isSpectator]);

  // Jogada da CPU quando modo Solo
  useEffect(() => {
    if (isPvp || isSpectator || !matchStarted) return;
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
  }, [gameState.turn, gameState.status, isPvp, isSpectator]);

  // Animações divertidas de espera quando o jogador demora de 1 a 5 minutos para jogar
  useEffect(() => {
    if (!matchStarted || isSpectator || gameState.status === 'checkmate' || gameState.status === 'stalemate') return;
    const id = window.setInterval(async () => {
      if (stateRef.current.turn !== myColor || moveAnimRef.current || oppWaitActiveRef.current) return;
      if (Date.now() - lastMoveAtRef.current < idleThresholdMsRef.current) return;

      const p2 = p2RigRef.current;
      if (!p2) return;
      oppWaitActiveRef.current = true;
      const modes = ['sleep', 'impatient', 'play', 'watch'] as const;
      const picked = modes[Math.floor(Math.random() * modes.length)];
      if (picked === 'sleep') {
        triggerAvatarState(p2, 'sleep', 999);
        setOppWaitBubble('💤 Zzz... (dormindo)');
      } else if (picked === 'play') {
        triggerAvatarState(p2, 'play', 999);
        setOppWaitBubble('🎵 La la la... passando o tempo!');
      } else if (picked === 'watch') {
        triggerAvatarState(p2, 'watch', 999);
        setOppWaitBubble('⌚ Tic-tac... sua vez!');
      } else {
        triggerAvatarState(p2, 'impatient', 999);
        const oppName = isPvp ? opponentName || 'Adversário' : cpuMonsterName;
        const line = await fetchAiImpatientLine(oppName);
        if (oppWaitActiveRef.current) setOppWaitBubble(line);
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [matchStarted, isSpectator, gameState.status, myColor, isPvp, opponentName, cpuMonsterName]);

  // Atualiza placas RPG (Nome + Capturas) acima da cabeça dos jogadores e balão de espera
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const wCaps = gameState.capturedByWhite.length;
    const bCaps = gameState.capturedByBlack.length;
    const p1Name = formatAvatarDisplayName(userDataRef.current);
    const p2Name = isPvp ? opponentName || 'Jogador 2' : cpuMonsterName;

    if (p1LabelRef.current) scene.remove(p1LabelRef.current);
    const l1 = createFloatingLabelSprite(p1Name, `⚔️ ${wCaps} ${wCaps === 1 ? 'captura' : 'capturas'}`, '#38bdf8');
    l1.position.set(-5.6, 2.95, 0);
    scene.add(l1);
    p1LabelRef.current = l1;

    if (p2LabelRef.current) scene.remove(p2LabelRef.current);
    const l2 = createFloatingLabelSprite(p2Name, `⚔️ ${bCaps} ${bCaps === 1 ? 'captura' : 'capturas'}`, '#f87171');
    l2.position.set(5.6, 2.95, 0);
    scene.add(l2);
    p2LabelRef.current = l2;

    if (oppBubbleRef.current) {
      scene.remove(oppBubbleRef.current);
      oppBubbleRef.current = null;
    }
    if (oppWaitBubble) {
      const b = createFloatingLabelSprite(oppWaitBubble, undefined, '#fbbf24');
      b.scale.set(3.4, 0.72, 1);
      b.position.set(5.6, 3.85, 0);
      scene.add(b);
      oppBubbleRef.current = b;
    }
  }, [gameState.capturedByWhite.length, gameState.capturedByBlack.length, cpuMonsterName, opponentName, isPvp, oppWaitBubble]);

  // Inicializa cena única Three.js (Tabuleiro + Peças + Avatares + Cenário com chão)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    const initTheme = CHESS_THEMES[sceneTheme];
    scene.background = new THREE.Color(initTheme.sky);
    scene.fog = new THREE.Fog(initTheme.fog, 22, 55);

    const themeGroup = new THREE.Group();
    scene.add(themeGroup);
    sceneThemeGroupRef.current = themeGroup;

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
    dir.shadow.camera.left = -12;
    dir.shadow.camera.right = 12;
    dir.shadow.camera.top = 12;
    dir.shadow.camera.bottom = -12;
    dir.shadow.mapSize.set(1024, 1024);
    scene.add(dir);

    // Base do tabuleiro apoiada diretamente no chão
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 0.14, 8.8),
      new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.6 })
    );
    frame.position.y = -0.05;
    frame.receiveShadow = true;
    frame.castShadow = true;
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

    const createFloorShadow = (x: number, z: number) => {
      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.62, 24),
        new THREE.MeshBasicMaterial({
          color: '#000000',
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.set(x, 0.008, z);
      scene.add(shadowDisc);
      return shadowDisc;
    };

    const enableRigShadow = (rig: ThreeAvatarRig) => {
      rig.group.traverse((o: any) => {
        if (o.isMesh) o.castShadow = true;
      });
    };

    // Avatar Real Jogador 1 (Esquerda, atrás das Brancas) e Monstro/Jogador 2 (Direita, atrás das Pretas)
    let disposed = false;
    p1ShadowRef.current = createFloorShadow(-5.6, 0);
    p2ShadowRef.current = createFloorShadow(5.6, 0);

    loadRealPlayerAvatarRig(userDataRef.current, 2.35, false).then(p1Rig => {
      if (disposed) return;
      enableRigShadow(p1Rig);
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
      enableRigShadow(p2Rig);
      p2Rig.basePosition.set(5.6, 0, 0);
      p2Rig.group.position.copy(p2Rig.basePosition);
      p2Rig.group.rotation.y = -Math.PI / 2;
      scene.add(p2Rig.group);
      p2RigRef.current = p2Rig;
    } else {
      const loadOpponent = async () => {
        let m = cpuMonsterRef.current;
        if (!m) {
          const monsters = await fetchMissionOrRandomMonsters(questId, 1);
          m = monsters[0];
          cpuMonsterRef.current = m;
        }
        if (disposed || !m) return;
        setCpuMonsterName(m.name);
        const mRig = await loadMonsterRig(m, 2.4);
        if (disposed) return;
        enableRigShadow(mRig);
        mRig.basePosition.set(5.6, 0, 0);
        mRig.group.position.copy(mRig.basePosition);
        mRig.group.rotation.y = -Math.PI / 2;
        scene.add(mRig.group);
        p2RigRef.current = mRig;
      };
      loadOpponent();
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
      if (isSpectator || !matchStartedRef.current) return;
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
        lastMoveAtRef.current = Date.now();
        idleThresholdMsRef.current = 60_000 + Math.random() * 240_000;
        if (oppWaitActiveRef.current) {
          oppWaitActiveRef.current = false;
          setOppWaitBubble('');
          if (p2RigRef.current) {
            p2RigRef.current.state = 'idle';
            p2RigRef.current.stateTimer = 0;
          }
        }
        const next = applyChessMove(st, targetMove);
        setSelectedSq(null);
        setLegalMoves([]);
        startNaturalMove(next, targetMove, myColor);
        if (isPvp && roomChannelRef.current) {
          roomChannelRef.current.send({ type: 'broadcast', event: 'chess_move', payload: { move: targetMove } });
        } else if (roomChannelRef.current) {
          roomChannelRef.current.send({ type: 'broadcast', event: 'chess_state_sync', payload: { state: next } });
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
                if (anim.side === myColor && !isSpectator) {
                  triggerCoinDropRef.current();
                }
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
        if (p1ShadowRef.current) {
          p1ShadowRef.current.position.x = p1RigRef.current.group.position.x;
          p1ShadowRef.current.position.z = p1RigRef.current.group.position.z;
        }
        if (p1LabelRef.current) {
          p1LabelRef.current.position.set(p1RigRef.current.group.position.x, 2.95, p1RigRef.current.group.position.z);
        }
      }
      if (p2RigRef.current) {
        updateAvatarRigAnimation(p2RigRef.current, dt, elapsed);
        if (moveAnimRef.current?.side === 'b' && moveAnimRef.current.phase === 'push_piece') {
          if (p2RigRef.current.leftArm) p2RigRef.current.leftArm.rotation.x = -1.15;
          if (p2RigRef.current.rightArm) p2RigRef.current.rightArm.rotation.x = -1.15;
        }
        if (p2ShadowRef.current) {
          p2ShadowRef.current.position.x = p2RigRef.current.group.position.x;
          p2ShadowRef.current.position.z = p2RigRef.current.group.position.z;
        }
        if (p2LabelRef.current) {
          p2LabelRef.current.position.set(p2RigRef.current.group.position.x, 2.95, p2RigRef.current.group.position.z);
        }
        if (oppBubbleRef.current) {
          oppBubbleRef.current.position.set(p2RigRef.current.group.position.x, 3.85, p2RigRef.current.group.position.z);
        }
      }
      spectatorRigsRef.current.forEach(sRig => updateAvatarRigAnimation(sRig, dt, elapsed));
      controls.update();
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      moveAnimRef.current = null;
      sceneRef.current = null;
      spectatorRigsRef.current.clear();
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [myColor, isPvp, isSpectator, questId, userData.uid]);

  // Atualiza o cenário 3D (chão, pedestal e enfeites temáticos ao redor) sempre que sceneTheme muda
  useEffect(() => {
    const scene = sceneRef.current;
    const tg = sceneThemeGroupRef.current;
    if (!scene || !tg) return;
    while (tg.children.length > 0) tg.remove(tg.children[0]);

    const t = CHESS_THEMES[sceneTheme];
    scene.background = new THREE.Color(t.sky);
    scene.fog = new THREE.Fog(t.fog, 22, 58);

    // Chão sólido exatamente na altura dos pés dos avatares (y = 0)
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(48, 48),
      new THREE.MeshStandardMaterial({ color: t.ground, roughness: 0.9 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    tg.add(ground);

    // Pedestal fino sob o tabuleiro
    const pedestal = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.08, 9.6),
      new THREE.MeshStandardMaterial({ color: t.pedestal, roughness: 0.7 })
    );
    pedestal.position.y = -0.04;
    pedestal.receiveShadow = true;
    tg.add(pedestal);

    // Decorações temáticas ao redor da arena
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 });
    const accentMat = new THREE.MeshStandardMaterial({ color: t.accent, roughness: 0.6 });
    const decoCoords = [
      [-11, -9], [11, -9], [-12, 0], [12, 0], [-11, 9], [11, 9],
      [-5, -11], [5, -11], [-5, 11], [5, 11],
    ];
    decoCoords.forEach(([dx, dz], idx) => {
      if (sceneTheme === 'plains' || sceneTheme === 'desert') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 1.8, 8), trunkMat);
        trunk.position.set(dx, 0.45, dz);
        const top = new THREE.Mesh(
          sceneTheme === 'desert' ? new THREE.ConeGeometry(1.1, 2.2, 4) : new THREE.DodecahedronGeometry(1.15),
          accentMat
        );
        top.position.set(dx, 1.8, dz);
        tg.add(trunk, top);
      } else {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2 + (idx % 2) * 0.8, 0.9), accentMat);
        pillar.position.set(dx, 0.65, dz);
        tg.add(pillar);
      }
    });
  }, [sceneTheme]);

  // Atualiza malhas das peças e destaques quando o tabuleiro muda
  useEffect(() => {
    const pg = piecesGroupRef.current;
    const hg = highlightsGroupRef.current;
    if (!pg || !hg) return;

    while (pg.children.length > 0) pg.remove(pg.children[0]);
    while (hg.children.length > 0) hg.remove(hg.children[0]);
    pieceMeshMapRef.current.clear();

    const capturableSet = new Set(legalMoves.filter(m => m.captured).map(m => `${m.to.r},${m.to.c}`));
    const tutDemo = showTutorial ? CHESS_TUTORIAL[tutStep]?.demoPos : null;
    const activeLegalMoves = showTutorial && tutDemo
      ? getLegalMovesForSquare(gameState, tutDemo.r, tutDemo.c)
      : legalMoves;
    const activeSelected = showTutorial && tutDemo ? tutDemo : selectedSq;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = gameState.board[r][c];
        if (piece) {
          const isCapturable = capturableSet.has(`${r},${c}`);
          const mesh = buildChessPieceMesh(piece.type, piece.color, isCapturable);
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

    if (activeSelected) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.46, 24),
        new THREE.MeshBasicMaterial({ color: '#fbbf24', side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      const wp = boardToWorld(activeSelected.r, activeSelected.c);
      ring.position.set(wp.x, 0.06, wp.z);
      hg.add(ring);

      const selPiece = gameState.board[activeSelected.r]?.[activeSelected.c];
      if (selPiece) {
        const pieceLabel = createFloatingLabelSprite(PIECE_NAMES_PT[selPiece.type], undefined, '#fbbf24');
        pieceLabel.scale.set(1.8, 0.44, 1);
        pieceLabel.position.set(wp.x, 1.55, wp.z);
        hg.add(pieceLabel);
      }
    }

    for (const m of activeLegalMoves) {
      if (m.captured) continue; // Peças capturáveis já ficam inteiras vermelhas!
      const marker = new THREE.Mesh(
        new THREE.CircleGeometry(0.2, 20),
        new THREE.MeshBasicMaterial({ color: '#22c55e', transparent: true, opacity: 0.82, side: THREE.DoubleSide })
      );
      marker.rotation.x = -Math.PI / 2;
      const wp = boardToWorld(m.to.r, m.to.c);
      marker.position.set(wp.x, 0.065, wp.z);
      marker.userData = { r: m.to.r, c: m.to.c };
      hg.add(marker);
    }
  }, [gameState, selectedSq, legalMoves, showTutorial, tutStep]);

  const handleReset = () => {
    if (isSpectator) return;
    recordedEndRef.current = false;
    moveAnimRef.current = null;
    matchStartRef.current = Date.now();
    setElapsedMs(0);
    setGameState(createInitialChessState());
    setSelectedSq(null);
    setLegalMoves([]);
    try { sessionStorage.removeItem(storageKey); } catch { /* ignore */ }
    if (p1RigRef.current) {
      p1RigRef.current.state = 'idle';
      p1RigRef.current.stateTimer = 0;
      p1RigRef.current.basePosition.set(-5.6, 0, 0);
      p1RigRef.current.group.position.copy(p1RigRef.current.basePosition);
      p1RigRef.current.group.rotation.set(0, Math.PI / 2, 0);
    }
    if (p2RigRef.current) {
      p2RigRef.current.state = 'idle';
      p2RigRef.current.stateTimer = 0;
      p2RigRef.current.basePosition.set(5.6, 0, 0);
      p2RigRef.current.group.position.copy(p2RigRef.current.basePosition);
      p2RigRef.current.group.rotation.set(0, -Math.PI / 2, 0);
    }
    if (roomChannelRef.current) {
      roomChannelRef.current.send({ type: 'broadcast', event: 'chess_reset', payload: {} });
    }
  };

  const handleExitClean = () => {
    exitingRef.current = true;
    try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
    onExit();
  };

  const requestExit = () => {
    if (!isSpectator && matchStarted && gameState.status !== 'checkmate' && gameState.status !== 'stalemate') {
      setShowExitConfirm(true);
      return;
    }
    handleExitClean();
  };

  const handleStartMatch = () => {
    setShowTutorial(false);
    matchStartRef.current = Date.now();
    setElapsedMs(0);
    setMatchStarted(true);
  };

  const sendCheer = (text: string) => {
    const displayName = formatAvatarDisplayName(userData);
    const msg = { id: Date.now() + Math.random(), sender: displayName, text };
    setCheerFeed(prev => [...prev.slice(-3), msg]);
    const myRig = spectatorRigsRef.current.get(userData.uid);
    if (myRig) triggerAvatarState(myRig, 'celebrate', 1.5);
    if (roomChannelRef.current) {
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'chess_cheer',
        payload: { uid: userData.uid, name: displayName, text },
      });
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
      <LandscapeGuard />
      <ArenaDroppedCoins
        droppedCoins={coinDrops.droppedCoins}
        collectPopups={coinDrops.collectPopups}
        activeCoinImageUrl={coinDrops.activeCoinImageUrl}
        onCollect={coinDrops.collectCoin}
      />

      {/* HUD Superior */}
      <div style={{ position: 'fixed', top: '14px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', pointerEvents: 'none', zIndex: 10 }}>
        <div style={{ display: 'flex', gap: '0.45rem', pointerEvents: 'auto', flexWrap: 'wrap' }}>
          <button onClick={requestExit} className="login-btn" style={{ padding: '0.5rem 0.85rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.2)', color: 'white' }}>
            ← Sair
          </button>
          {!isSpectator && matchStarted && (
            <button onClick={handleReset} className="login-btn" style={{ padding: '0.5rem 0.85rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(56,189,248,0.4)', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <RotateCcw size={15} /> Reiniciar
            </button>
          )}
          {!isSpectator && !matchStarted && (
            <button onClick={() => setShowTutorial(t => !t)} className="login-btn" style={{ padding: '0.5rem 0.85rem', background: showTutorial ? '#eab308' : 'rgba(15,23,42,0.88)', border: '1px solid rgba(251,191,36,0.45)', color: showTutorial ? '#000' : '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 'bold' }}>
              <BookOpen size={15} /> Tutorial
            </button>
          )}
          {hasMusic && (
            <button onClick={toggleMute} className="login-btn" style={{ padding: '0.5rem 0.75rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.2)', color: muted ? '#94a3b8' : '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.3rem' }} title={muted ? 'Ativar música' : 'Silenciar música'}>
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', maxWidth: 'calc(100vw - 32px)' }}>
          {topRecord && (
            <div style={{ padding: '0.22rem 0.75rem', borderRadius: '999px', background: 'rgba(15,23,42,0.92)', border: '1px solid rgba(251,191,36,0.55)', color: '#fbbf24', fontWeight: 900, fontSize: 'clamp(0.65rem, 1.8vw, 0.74rem)', letterSpacing: '0.03em', display: 'flex', alignItems: 'center', gap: '0.35rem', boxShadow: '0 2px 10px rgba(251,191,36,0.18)', maxWidth: '100%' }}>
              <Trophy size={12} style={{ flexShrink: 0 }} /> RECORDE: {topRecord.studentName} • {topRecord.wins}V{topRecord.bestTimeMs ? ` • ${formatStopwatchMs(topRecord.bestTimeMs)}` : ''}
            </div>
          )}
          <div style={{ padding: '0.42rem 0.9rem', borderRadius: '999px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', fontWeight: 'bold', fontSize: 'clamp(0.72rem, 2.1vw, 0.88rem)', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '100%' }}>
            <Crown size={17} /> {isSpectator ? `Espectador • ${turnLabel}` : matchStarted ? turnLabel : 'Prepare-se para o Xadrez 3D'}
            {isPvp && (
              <span style={{ fontSize: '0.75rem', color: pvpPeerJoined ? '#4ade80' : '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Users size={13} /> {pvpPeerJoined ? 'Conectado' : 'Aguardando'}
              </span>
            )}
            {spectatorCount > 0 && (
              <span style={{ fontSize: '0.75rem', color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Eye size={13} /> {spectatorCount}
              </span>
            )}
          </div>
        </div>

        <div style={{ pointerEvents: 'auto', display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <div style={{ padding: '0.5rem 0.85rem', borderRadius: '10px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.18)', color: '#fbbf24', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'monospace', fontSize: '0.94rem' }}>
            <Timer size={15} /> {formatStopwatchMs(elapsedMs)}
          </div>
          {(!matchStarted || gameState.status === 'checkmate' || gameState.status === 'stalemate') && (
            <button onClick={openRankingModal} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Trophy size={15} /> Ranking
            </button>
          )}
        </div>
      </div>

      {/* Tela Pré-Jogo (Iniciar ou ver Tutorial antes da partida começar) */}
      {!matchStarted && !isSpectator && !showTutorial && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 13 }}>
          <div className="glass-panel" style={{ pointerEvents: 'auto', padding: '1.5rem 2rem', border: '1px solid rgba(251,191,36,0.5)', background: 'rgba(15,23,42,0.9)', textAlign: 'center', maxWidth: '400px', width: '90%' }}>
            <Crown size={36} color="#fbbf24" style={{ margin: '0 auto 0.6rem auto', display: 'block' }} />
            <h3 style={{ margin: '0 0 0.4rem 0', color: '#fff' }}>Xadrez 3D</h3>
            <p style={{ margin: '0 0 1.2rem 0', color: '#cbd5e1', fontSize: '0.88rem' }}>
              {isPvp ? `Duelo contra ${opponentName || 'Desafiante'}` : `Desafio contra ${cpuMonsterName}`}
            </p>
            <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button onClick={() => setShowTutorial(true)} className="login-btn" style={{ padding: '0.65rem 1rem', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(251,191,36,0.45)', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 'bold' }}>
                <BookOpen size={16} /> Tutorial
              </button>
              <button onClick={handleStartMatch} className="login-btn" style={{ padding: '0.65rem 1.35rem', background: '#22c55e', border: 'none', color: '#000', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 800 }}>
                <Play size={16} /> Iniciar Partida
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Painel do Tutorial Interativo (9-18 anos) */}
      {showTutorial && (
        <div className="glass-panel" style={{ position: 'fixed', left: '16px', bottom: '80px', maxWidth: '390px', padding: '1rem', border: '1px solid rgba(251,191,36,0.55)', background: 'rgba(15,23,42,0.94)', zIndex: 15 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
            <span style={{ fontSize: '0.75rem', color: '#fbbf24', fontWeight: 'bold' }}>
              TUTORIAL DE XADREZ • PASSO {tutStep + 1} DE {CHESS_TUTORIAL.length}
            </span>
            <button onClick={() => setShowTutorial(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={16} /></button>
          </div>
          <h4 style={{ margin: '0.2rem 0 0.45rem 0', color: '#fff' }}>{CHESS_TUTORIAL[tutStep].title}</h4>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.45 }}>{CHESS_TUTORIAL[tutStep].text}</p>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
            <button disabled={tutStep === 0} onClick={() => setTutStep(s => s - 1)} className="login-btn" style={{ padding: '0.38rem 0.7rem', fontSize: '0.8rem' }}>
              <ChevronLeft size={14} /> Anterior
            </button>
            {tutStep < CHESS_TUTORIAL.length - 1 ? (
              <button onClick={() => setTutStep(s => s + 1)} className="login-btn" style={{ padding: '0.38rem 0.75rem', fontSize: '0.8rem', marginLeft: 'auto', background: '#eab308', color: '#000', fontWeight: 'bold', border: 'none' }}>
                Próximo <ChevronRight size={14} />
              </button>
            ) : (
              <button onClick={() => setShowTutorial(false)} className="login-btn" style={{ padding: '0.38rem 0.85rem', fontSize: '0.8rem', marginLeft: 'auto', background: '#22c55e', color: '#000', fontWeight: 'bold', border: 'none' }}>
                Começar a Jogar!
              </button>
            )}
          </div>
        </div>
      )}

      {/* Feed da Torcida (Espectadores) */}
      {cheerFeed.length > 0 && (
        <div style={{ position: 'fixed', right: '16px', bottom: '84px', display: 'flex', flexDirection: 'column', gap: '0.35rem', zIndex: 14, pointerEvents: 'none' }}>
          {cheerFeed.map(c => (
            <div key={c.id} style={{ padding: '0.4rem 0.8rem', borderRadius: '999px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(251,191,36,0.45)', color: '#fef3c7', fontSize: '0.8rem', boxShadow: '0 4px 12px rgba(0,0,0,0.35)' }}>
              <strong>{c.sender}:</strong> {c.text}
            </div>
          ))}
        </div>
      )}

      {/* Barra de Torcida para Espectadores */}
      {isSpectator && (
        <div style={{ position: 'fixed', bottom: '58px', left: '50%', transform: 'translateX(-50%)', padding: '0.45rem 0.85rem', borderRadius: '14px', background: 'rgba(15,23,42,0.92)', border: '1px solid rgba(168,85,247,0.5)', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center', zIndex: 14, maxWidth: '94vw' }}>
          {CHEER_EMOJIS.map(em => (
            <button key={em} onClick={() => sendCheer(em)} className="login-btn" style={{ padding: '0.3rem 0.55rem', fontSize: '1rem', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}>
              {em}
            </button>
          ))}
          {CHEER_PHRASES.map(ph => (
            <button key={ph} onClick={() => sendCheer(ph)} className="login-btn" style={{ padding: '0.32rem 0.65rem', fontSize: '0.76rem', background: 'rgba(168,85,247,0.2)', border: '1px solid rgba(168,85,247,0.45)', color: '#e9d5ff' }}>
              {ph}
            </button>
          ))}
        </div>
      )}

      {bannerText && (
        <div style={{ position: 'fixed', top: '72px', left: '50%', transform: 'translateX(-50%)', padding: '0.55rem 1.25rem', borderRadius: '10px', background: 'rgba(234, 179, 8, 0.92)', color: '#000', fontWeight: 'bold', zIndex: 15 }}>
          {bannerText}
        </div>
      )}

      {/* Modal Ranking de Xadrez */}
      {showRanking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowRanking(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px', width: '100%', padding: '1.4rem', border: '1px solid rgba(245,158,11,0.5)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#b45309', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trophy size={20} color="#d97706" /> Ranking de Xadrez 3D
              </h3>
              <button onClick={() => setShowRanking(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {rankings.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '1.5rem 0' }}>Nenhuma partida registrada ainda. Seja o primeiro!</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '380px', overflowY: 'auto' }}>
                {rankings.map((r, i) => (
                  <div key={r.studentId} style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontWeight: 800, color: i < 3 ? '#d97706' : 'var(--text-secondary)', width: '24px' }}>{i + 1}º</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.9rem', color: 'var(--text-primary)' }}>{r.studentName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {r.wins} Xeque-Mates • {r.losses}D • {r.captures} capturas
                          {r.bestTimeMs ? ` • Melhor tempo: ${formatStopwatchMs(r.bestTimeMs)}` : r.wins > 0 ? ' • Melhor tempo: —' : ''}
                        </div>
                      </div>
                    </div>
                    <strong style={{ color: '#0284c7' }}>{r.score} pts</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showExitConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => setShowExitConfirm(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px', width: '100%', padding: '1.35rem', border: '1px solid var(--border-glass)', background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 0.45rem 0', fontSize: '1.1rem', color: 'var(--text-primary)' }}>Tem certeza que deseja sair?</h3>
            <p style={{ margin: '0 0 1.15rem 0', fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Se sair agora, o progresso desta partida de Xadrez será encerrado.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button type="button" onClick={() => setShowExitConfirm(false)} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontWeight: 700, borderRadius: '8px' }}>
                Continuar Jogando
              </button>
              <button type="button" onClick={handleExitClean} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: '#ef4444', border: 'none', color: '#fff', fontWeight: 800, borderRadius: '8px' }}>
                Sair do Jogo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
