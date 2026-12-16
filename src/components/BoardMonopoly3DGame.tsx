import { useEffect, useRef, useState } from 'react';
import { Building2, Coins, Dices, Home, Sparkles, Trophy } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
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
import { supabase } from '../lib/supabase';
import { useBattleMusic } from '../lib/useBattleMusic';

interface BoardMonopoly3DGameProps {
  userData: UserData;
  questId?: string | null;
  isPvp?: boolean;
  roomId?: string | null;
  playerCount?: number; // até 4 jogadores
  battleMusicUrl?: string;
  battleMusicVolume?: number;
  onExit: () => void;
  onQuestComplete?: (won: boolean, score: number) => void;
}

interface BoardTile {
  index: number;
  name: string;
  type: 'start' | 'property' | 'chance' | 'tax' | 'jail' | 'parking';
  color: string;
  price?: number;
  rent?: number;
  ownerIndex?: number | null;
  houses?: number;
}

interface BoardPlayer {
  id: string;
  name: string;
  isCpu: boolean;
  money: number;
  position: number;
  skipTurns: number;
  bankrupt: boolean;
  shirtColor: string;
}

const INITIAL_TILES: BoardTile[] = [
  { index: 0, name: 'INÍCIO (+200)', type: 'start', color: '#22c55e' },
  { index: 1, name: 'Vila Pitágoras', type: 'property', color: '#a16207', price: 120, rent: 25, ownerIndex: null, houses: 0 },
  { index: 2, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 3, name: 'Av. Álgebra', type: 'property', color: '#a16207', price: 140, rent: 30, ownerIndex: null, houses: 0 },
  { index: 4, name: 'Imposto Escolar', type: 'tax', color: '#ef4444' },
  { index: 5, name: 'Rua Geometria', type: 'property', color: '#0ea5e9', price: 180, rent: 40, ownerIndex: null, houses: 0 },
  { index: 6, name: 'Prisão / Visita', type: 'jail', color: '#64748b' },
  { index: 7, name: 'Praça Bhaskara', type: 'property', color: '#0ea5e9', price: 200, rent: 45, ownerIndex: null, houses: 0 },
  { index: 8, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 9, name: 'Bairro Frações', type: 'property', color: '#ec4899', price: 220, rent: 50, ownerIndex: null, houses: 0 },
  { index: 10, name: 'Av. Trigonometria', type: 'property', color: '#ec4899', price: 240, rent: 55, ownerIndex: null, houses: 0 },
  { index: 11, name: 'Laboratório 3D', type: 'property', color: '#f97316', price: 260, rent: 60, ownerIndex: null, houses: 0 },
  { index: 12, name: 'Férias (Livre)', type: 'parking', color: '#10b981' },
  { index: 13, name: 'Parque Logaritmo', type: 'property', color: '#f97316', price: 280, rent: 65, ownerIndex: null, houses: 0 },
  { index: 14, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 15, name: 'Centro Cálculo', type: 'property', color: '#dc2626', price: 320, rent: 75, ownerIndex: null, houses: 0 },
  { index: 16, name: 'Av. Matrizes', type: 'property', color: '#dc2626', price: 340, rent: 80, ownerIndex: null, houses: 0 },
  { index: 17, name: 'Imposto Real', type: 'tax', color: '#ef4444' },
  { index: 18, name: 'Vá para Prisão', type: 'jail', color: '#475569' },
  { index: 19, name: 'Torre Infinito', type: 'property', color: '#eab308', price: 380, rent: 95, ownerIndex: null, houses: 0 },
  { index: 20, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 21, name: 'Bulevar Euler', type: 'property', color: '#eab308', price: 420, rent: 110, ownerIndex: null, houses: 0 },
  { index: 22, name: 'Cidadela Gauss', type: 'property', color: '#6366f1', price: 460, rent: 125, ownerIndex: null, houses: 0 },
  { index: 23, name: 'Palácio Lendário', type: 'property', color: '#6366f1', price: 520, rent: 150, ownerIndex: null, houses: 0 },
];

const CHANCE_CARDS = [
  { text: 'Bônus de Olimpíada de Matemática! Receba +150 moedas.', delta: 150 },
  { text: 'Taxa de manutenção de livros! Pague 80 moedas.', delta: -80 },
  { text: 'Prêmio de Destaque do Bimestre! Receba +200 moedas.', delta: 200 },
  { text: 'Multa de atraso na entrega! Pague 100 moedas.', delta: -100 },
  { text: 'Investimento rendeu bem! Receba +120 moedas.', delta: 120 },
];

function getTileWorldPos(index: number): THREE.Vector3 {
  // Perímetro 7x7 (24 casas: 6 passos por lado)
  const step = 1.65;
  const half = 3 * step;
  if (index <= 6) return new THREE.Vector3(half - index * step, 0.1, half);
  if (index <= 12) return new THREE.Vector3(-half, 0.1, half - (index - 6) * step);
  if (index <= 18) return new THREE.Vector3(-half + (index - 12) * step, 0.1, -half);
  return new THREE.Vector3(half, 0.1, -half + (index - 18) * step);
}

function getTileRotationY(index: number): number {
  if (index <= 6) return 0;
  if (index <= 12) return -Math.PI / 2;
  if (index <= 18) return Math.PI;
  return Math.PI / 2;
}

function createBoardTileTexture(tile: BoardTile): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bgMap: Record<BoardTile['type'], string> = {
    start: '#dcfce7',
    property: '#f8fafc',
    chance: '#fef3c7',
    tax: '#fee2e2',
    jail: '#e2e8f0',
    parking: '#d1fae5',
  };
  ctx.fillStyle = bgMap[tile.type] || '#f8fafc';
  ctx.fillRect(0, 0, 256, 256);

  // Borda externa
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);

  // Faixa superior colorida
  ctx.fillStyle = tile.color;
  ctx.fillRect(8, 8, 240, 56);

  const badgeMap: Record<BoardTile['type'], string> = {
    start: 'PARTIDA',
    property: 'PROPRIEDADE',
    chance: 'SORTE / REVÉS',
    tax: 'IMPOSTO',
    jail: 'PRISÃO',
    parking: 'FÉRIAS',
  };
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeMap[tile.type], 128, 37);

  // Nome da casa (quebra em até 2 linhas)
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px sans-serif';
  const words = tile.name.split(' ');
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 14) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  if (line2) {
    ctx.fillText(line1, 128, 114);
    ctx.fillText(line2.slice(0, 16), 128, 146);
  } else {
    ctx.fillText(line1, 128, 128);
  }

  // Valor ou efeito na base
  ctx.font = 'bold 26px sans-serif';
  if (tile.type === 'property' && tile.price) {
    ctx.fillStyle = '#059669';
    ctx.fillText(`$${tile.price}`, 128, 212);
  } else if (tile.type === 'start') {
    ctx.fillStyle = '#15803d';
    ctx.fillText('+200 MOEDAS', 128, 212);
  } else if (tile.type === 'tax') {
    ctx.fillStyle = '#dc2626';
    ctx.fillText('-120 MOEDAS', 128, 212);
  } else if (tile.type === 'chance') {
    ctx.fillStyle = '#b45309';
    ctx.fillText('TIRE CARTA', 128, 212);
  } else if (tile.index === 18) {
    ctx.fillStyle = '#334155';
    ctx.fillText('1 RODADA', 128, 212);
  } else {
    ctx.fillStyle = '#475569';
    ctx.fillText('LIVRE', 128, 212);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createCenterBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.save();
  ctx.translate(256, 256);
  ctx.rotate(-Math.PI / 8);
  ctx.fillStyle = 'rgba(251,191,36,0.16)';
  ctx.fillRect(-195, -58, 390, 116);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.strokeRect(-195, -58, 390, 116);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BANCO IMOBILIÁRIO', 0, -14);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('MATH MASTERY 3D', 0, 26);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createDieFaceMaterial(value: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);

  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[34, 34], [94, 94]],
    3: [[34, 34], [64, 64], [94, 94]],
    4: [[34, 34], [94, 34], [34, 94], [94, 94]],
    5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]],
    6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]],
  };
  ctx.fillStyle = value === 1 ? '#dc2626' : '#0f172a';
  for (const [px, py] of pips[value] || pips[1]) {
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25 });
}

function getDieRotationForValue(value: number): [number, number, number] {
  // Ordem dos materiais do BoxGeometry: [+X=3, -X=4, +Y=1, -Y=6, +Z=2, -Z=5]
  switch (value) {
    case 1: return [0, 0, 0];
    case 6: return [Math.PI, 0, 0];
    case 2: return [-Math.PI / 2, 0, 0];
    case 5: return [Math.PI / 2, 0, 0];
    case 3: return [0, 0, Math.PI / 2];
    case 4: return [0, 0, -Math.PI / 2];
    default: return [0, 0, 0];
  }
}

export default function BoardMonopoly3DGame({
  userData,
  questId,
  isPvp: isPvpProp = false,
  roomId,
  playerCount = 4,
  battleMusicUrl,
  battleMusicVolume = 0.5,
  onExit,
  onQuestComplete,
}: BoardMonopoly3DGameProps) {
  useBattleMusic(battleMusicUrl, battleMusicVolume);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const clampedCount = Math.max(2, Math.min(4, playerCount));
  const isPvp = !!isPvpProp && !!roomId;

  const [tiles, setTiles] = useState<BoardTile[]>(() => INITIAL_TILES.map(t => ({ ...t })));
  const [players, setPlayers] = useState<BoardPlayer[]>(() => {
    const cpuColors = ['#ef4444', '#22c55e', '#eab308'];
    const list: BoardPlayer[] = [
      {
        id: userData.uid,
        name: userData.name || 'Você',
        isCpu: false,
        money: 1500,
        position: 0,
        skipTurns: 0,
        bankrupt: false,
        shirtColor: userData.avatarConfig?.shirtColor || '#2563eb',
      },
    ];
    for (let i = 1; i < clampedCount; i++) {
      list.push({
        id: `cpu_${i}`,
        name: isPvp ? `Jogador ${i + 1}` : `Monstro ${i}`,
        isCpu: !isPvp,
        money: 1500,
        position: 0,
        skipTurns: 0,
        bankrupt: false,
        shirtColor: cpuColors[i - 1],
      });
    }
    return list;
  });

  const [turnIndex, setTurnIndex] = useState(0);
  const [diceValues, setDiceValues] = useState<[number, number]>([1, 1]);
  const [rolling, setRolling] = useState(false);
  const [eventLog, setEventLog] = useState<string>('Role os 2 dados 3D para iniciar!');
  const [pendingBuyTile, setPendingBuyTile] = useState<BoardTile | null>(null);
  const [winner, setWinner] = useState<BoardPlayer | null>(null);

  const rigsRef = useRef<(ThreeAvatarRig | null)[]>([]);
  const diceRefs = useRef<[THREE.Mesh | null, THREE.Mesh | null]>([null, null]);
  const diceTargetRef = useRef<[number, number]>([1, 1]);
  const housesGroupRef = useRef<THREE.Group | null>(null);
  const diceAnimRef = useRef(0);
  const hopQueuesRef = useRef<THREE.Vector3[][]>([[], [], [], []]);
  const hopAnimRef = useRef<({ from: THREE.Vector3; to: THREE.Vector3; elapsed: number; duration: number } | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const roomChannelRef = useRef<any>(null);

  // Sincronização PvP
  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`board_room_${roomId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'board_sync' }, ({ payload }: any) => {
      if (payload?.tiles) setTiles(payload.tiles);
      if (payload?.players) setPlayers(payload.players);
      if (typeof payload?.turnIndex === 'number') setTurnIndex(payload.turnIndex);
      if (payload?.diceValues) setDiceValues(payload.diceValues);
      if (payload?.eventLog) setEventLog(payload.eventLog);
    });
    ch.subscribe();
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId]);

  const broadcastState = (nextTiles: BoardTile[], nextPlayers: BoardPlayer[], nextTurn: number, dice: [number, number], log: string) => {
    if (isPvp && roomChannelRef.current) {
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'board_sync',
        payload: { tiles: nextTiles, players: nextPlayers, turnIndex: nextTurn, diceValues: dice, eventLog: log },
      });
    }
  };

  // Inicializa cena única Three.js (Tabuleiro + 2 Dados + até 4 Avatares como pinos)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#09131c');

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    camera.position.set(0, 12.5, 13.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.target.set(0, 0.3, 0);

    scene.add(new THREE.HemisphereLight('#f8fafc', '#1e293b', 1.0));
    const dir = new THREE.DirectionalLight('#ffffff', 1.25);
    dir.position.set(8, 15, 10);
    dir.castShadow = true;
    scene.add(dir);

    // Base verde central do tabuleiro com logotipo
    const centerBoard = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.25, 11.6),
      new THREE.MeshStandardMaterial({ map: createCenterBoardTexture(), roughness: 0.7 })
    );
    centerBoard.position.y = -0.15;
    centerBoard.receiveShadow = true;
    scene.add(centerBoard);

    // 24 Casas 3D no perímetro com CanvasTexture descritiva
    INITIAL_TILES.forEach(t => {
      const pos = getTileWorldPos(t.index);
      const tileMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.54, 0.16, 1.54),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.55 })
      );
      tileMesh.position.set(pos.x, 0, pos.z);
      tileMesh.receiveShadow = true;
      scene.add(tileMesh);

      const topPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshStandardMaterial({ map: createBoardTileTexture(t), roughness: 0.45 })
      );
      topPlane.rotation.x = -Math.PI / 2;
      topPlane.rotation.z = getTileRotationY(t.index);
      topPlane.position.set(pos.x, 0.085, pos.z);
      topPlane.receiveShadow = true;
      scene.add(topPlane);
    });

    // 2 Dados 3D com números/pips reais (1 a 6) no centro do tabuleiro
    const dieGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
    const dieMaterials = [3, 4, 1, 6, 2, 5].map(v => createDieFaceMaterial(v));
    const d1 = new THREE.Mesh(dieGeo, dieMaterials);
    d1.position.set(-0.68, 0.42, 0);
    d1.castShadow = true;
    const d2 = new THREE.Mesh(dieGeo, dieMaterials);
    d2.position.set(0.68, 0.42, 0);
    d2.castShadow = true;
    scene.add(d1, d2);
    diceRefs.current = [d1, d2];

    const housesGroup = new THREE.Group();
    scene.add(housesGroup);
    housesGroupRef.current = housesGroup;

    // Cria até 4 Avatares reais / Monstros como Pinos no Tabuleiro
    let disposed = false;
    rigsRef.current = new Array(clampedCount).fill(null);
    const pawnOffsets = [
      [-0.32, -0.32],
      [0.32, -0.32],
      [-0.32, 0.32],
      [0.32, 0.32],
    ];
    const startPos = getTileWorldPos(0);

    loadRealPlayerAvatarRig(userData, 1.1).then(rig => {
      if (disposed) return;
      rig.basePosition.set(startPos.x + pawnOffsets[0][0], 0.1, startPos.z + pawnOffsets[0][1]);
      rig.group.position.copy(rig.basePosition);
      scene.add(rig.group);
      rigsRef.current[0] = rig;
    });

    if (isPvp) {
      for (let idx = 1; idx < clampedCount; idx++) {
        const rig = buildSingleSceneAvatar({ shirtColor: players[idx].shirtColor, hairColor: '#1e293b' }, 1.1);
        rig.basePosition.set(startPos.x + pawnOffsets[idx][0], 0.1, startPos.z + pawnOffsets[idx][1]);
        rig.group.position.copy(rig.basePosition);
        scene.add(rig.group);
        rigsRef.current[idx] = rig;
      }
    } else {
      fetchMissionOrRandomMonsters(questId, clampedCount - 1).then(async monsters => {
        if (disposed) return;
        setPlayers(prev =>
          prev.map((pl, idx) => (idx > 0 && monsters[idx - 1] ? { ...pl, name: monsters[idx - 1].name } : pl))
        );
        for (let idx = 1; idx < clampedCount; idx++) {
          const m = monsters[idx - 1];
          const rig = m
            ? await loadMonsterRig(m, 1.1)
            : buildSingleSceneAvatar({ shirtColor: players[idx].shirtColor, hairColor: '#1e293b' }, 1.1);
          if (disposed) return;
          rig.basePosition.set(startPos.x + pawnOffsets[idx][0], 0.1, startPos.z + pawnOffsets[idx][1]);
          rig.group.position.copy(rig.basePosition);
          scene.add(rig.group);
          rigsRef.current[idx] = rig;
        }
      });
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

      if (diceAnimRef.current > 0) {
        diceAnimRef.current -= dt;
        if (diceRefs.current[0]) {
          diceRefs.current[0].rotation.x += dt * 18;
          diceRefs.current[0].rotation.y += dt * 14;
          diceRefs.current[0].position.y = 0.45 + Math.abs(Math.sin(elapsed * 18)) * 0.85;
        }
        if (diceRefs.current[1]) {
          diceRefs.current[1].rotation.x -= dt * 15;
          diceRefs.current[1].rotation.z += dt * 17;
          diceRefs.current[1].position.y = 0.45 + Math.abs(Math.cos(elapsed * 18)) * 0.85;
        }
      } else {
        if (diceRefs.current[0]) {
          const [rx, ry, rz] = getDieRotationForValue(diceTargetRef.current[0]);
          diceRefs.current[0].rotation.set(rx, ry, rz);
          diceRefs.current[0].position.y = 0.42;
        }
        if (diceRefs.current[1]) {
          const [rx, ry, rz] = getDieRotationForValue(diceTargetRef.current[1]);
          diceRefs.current[1].rotation.set(rx, ry, rz);
          diceRefs.current[1].position.y = 0.42;
        }
      }

      // Animação dos pinos pulando casa por casa
      rigsRef.current.forEach((rig, idx) => {
        if (!rig) return;
        let hop = hopAnimRef.current[idx];
        if (!hop && hopQueuesRef.current[idx] && hopQueuesRef.current[idx].length > 0) {
          const nextTarget = hopQueuesRef.current[idx].shift()!;
          hop = {
            from: rig.group.position.clone(),
            to: nextTarget,
            elapsed: 0,
            duration: 0.155,
          };
          hopAnimRef.current[idx] = hop;
          // Orienta avatar para direção do pulo
          const dx = nextTarget.x - hop.from.x;
          const dz = nextTarget.z - hop.from.z;
          if (Math.hypot(dx, dz) > 0.05) {
            rig.group.rotation.y = Math.atan2(dx, dz);
          }
        }

        if (hop) {
          hop.elapsed += dt;
          const t = Math.min(1, hop.elapsed / hop.duration);
          rig.group.position.lerpVectors(hop.from, hop.to, t);
          rig.group.position.y = hop.to.y + Math.sin(t * Math.PI) * 0.62;
          if (t >= 1) {
            rig.group.position.copy(hop.to);
            rig.basePosition.copy(hop.to);
            hopAnimRef.current[idx] = null;
          }
        } else {
          rig.group.position.lerp(rig.basePosition, Math.min(1, dt * 8));
        }
        updateAvatarRigAnimation(rig, dt, elapsed);
      });

      controls.update();
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [clampedCount, isPvp, questId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atualiza posição 3D dos pinos e casas construídas
  useEffect(() => {
    const offsets = [
      [-0.3, -0.3],
      [0.3, -0.3],
      [-0.3, 0.3],
      [0.3, 0.3],
    ];
    players.forEach((p, idx) => {
      const rig = rigsRef.current[idx];
      if (!rig) return;
      const pos = getTileWorldPos(p.position);
      rig.basePosition.set(pos.x + offsets[idx][0], 0.1, pos.z + offsets[idx][1]);
      rig.group.visible = !p.bankrupt;
    });

    const hg = housesGroupRef.current;
    if (hg) {
      while (hg.children.length > 0) hg.remove(hg.children[0]);
      tiles.forEach(t => {
        if (t.ownerIndex !== null && t.ownerIndex !== undefined) {
          const pos = getTileWorldPos(t.index);
          const ownerColor = players[t.ownerIndex]?.shirtColor || '#fbbf24';
          const count = Math.max(1, t.houses || 0);
          for (let h = 0; h < Math.min(4, count); h++) {
            const house = new THREE.Mesh(
              new THREE.BoxGeometry(0.24, 0.24, 0.24),
              new THREE.MeshStandardMaterial({ color: ownerColor, roughness: 0.4 })
            );
            house.position.set(pos.x - 0.45 + h * 0.3, 0.22, pos.z + 0.52);
            hg.add(house);
          }
        }
      });
    }
  }, [players, tiles]);

  const advanceTurn = (currIdx: number, list: BoardPlayer[]): number => {
    let next = (currIdx + 1) % list.length;
    for (let i = 0; i < list.length; i++) {
      if (!list[next].bankrupt) return next;
      next = (next + 1) % list.length;
    }
    return 0;
  };

  const handleRollDice = () => {
    if (rolling || winner || pendingBuyTile) return;
    const activePlayer = players[turnIndex];
    if (!activePlayer || activePlayer.bankrupt) return;

    if (activePlayer.skipTurns > 0) {
      const updated = players.map((p, idx) => (idx === turnIndex ? { ...p, skipTurns: p.skipTurns - 1 } : p));
      const nextTurn = advanceTurn(turnIndex, updated);
      const log = `${activePlayer.name} cumpriu rodada na Prisão.`;
      setPlayers(updated);
      setTurnIndex(nextTurn);
      setEventLog(log);
      broadcastState(tiles, updated, nextTurn, diceValues, log);
      return;
    }

    setRolling(true);
    diceAnimRef.current = 0.68;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const total = d1 + d2;
    diceTargetRef.current = [d1, d2];
    setDiceValues([d1, d2]);

    const oldPos = activePlayer.position;
    const pawnOffsets = [
      [-0.32, -0.32],
      [0.32, -0.32],
      [-0.32, 0.32],
      [0.32, 0.32],
    ];

    // Após os dados pousarem, enfileira pulos casa por casa
    window.setTimeout(() => {
      const steps: THREE.Vector3[] = [];
      for (let s = 1; s <= total; s++) {
        const tileIdx = (oldPos + s) % tiles.length;
        const tp = getTileWorldPos(tileIdx);
        steps.push(new THREE.Vector3(tp.x + pawnOffsets[turnIndex][0], 0.1, tp.z + pawnOffsets[turnIndex][1]));
      }
      hopQueuesRef.current[turnIndex].push(...steps);
    }, 680);

    window.setTimeout(() => {
      setRolling(false);
      const newPos = (oldPos + total) % tiles.length;
      const passedStart = oldPos + total >= tiles.length;
      let newMoney = activePlayer.money + (passedStart ? 200 : 0);
      let skipTurns = activePlayer.skipTurns;
      let log = `${activePlayer.name} tirou ${d1} + ${d2} = ${total}${passedStart ? ' (passou pelo Início +200)' : ''}. `;

      const landed = tiles[newPos];
      let nextTiles = [...tiles];
      let nextPlayers = players.map((p, idx) => (idx === turnIndex ? { ...p, position: newPos, money: newMoney, skipTurns } : p));

      if (landed.type === 'tax') {
        newMoney -= 120;
        log += `Pagou 120 moedas de ${landed.name}.`;
        if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'stunned', 1.2);
      } else if (landed.index === 18) {
        // Vá para prisão (casa 6)
        nextPlayers[turnIndex] = { ...nextPlayers[turnIndex], position: 6, skipTurns: 1 };
        log += `Foi para a Prisão (1 rodada)!`;
        if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'stunned', 1.2);
      } else if (landed.type === 'chance') {
        const card = CHANCE_CARDS[Math.floor(Math.random() * CHANCE_CARDS.length)];
        newMoney += card.delta;
        log += `Carta: ${card.text}`;
        if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], card.delta >= 0 ? 'celebrate' : 'stunned', 1.2);
      } else if (landed.type === 'property') {
        if (landed.ownerIndex === null || landed.ownerIndex === undefined) {
          if (!activePlayer.isCpu && newMoney >= (landed.price || 0)) {
            nextPlayers[turnIndex].money = newMoney;
            setPlayers(nextPlayers);
            setPendingBuyTile(landed);
            setEventLog(`${log} Caiu em ${landed.name} (${landed.price} moedas). Deseja comprar?`);
            return;
          } else if (activePlayer.isCpu && newMoney >= (landed.price || 0)) {
            newMoney -= landed.price || 0;
            nextTiles[newPos] = { ...landed, ownerIndex: turnIndex, houses: 1 };
            log += `Comprou ${landed.name} por ${landed.price}!`;
            if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'celebrate', 1.1);
          } else {
            log += `Caiu em ${landed.name} (sem saldo para comprar).`;
          }
        } else if (landed.ownerIndex !== turnIndex) {
          const rent = (landed.rent || 30) * Math.max(1, landed.houses || 1);
          newMoney -= rent;
          nextPlayers[landed.ownerIndex].money += rent;
          log += `Pagou ${rent} de aluguel para ${nextPlayers[landed.ownerIndex].name}!`;
          const payerRig = rigsRef.current[turnIndex];
          const ownerRig = rigsRef.current[landed.ownerIndex];
          if (payerRig) triggerAvatarState(payerRig, 'stunned', 1.2);
          if (ownerRig) triggerAvatarState(ownerRig, 'celebrate', 1.2);
        } else {
          log += `Visitou sua própria propriedade (${landed.name}).`;
        }
      }

      nextPlayers[turnIndex] = {
        ...nextPlayers[turnIndex],
        money: newMoney,
        bankrupt: newMoney < 0,
      };

      const alive = nextPlayers.filter(p => !p.bankrupt);
      if (alive.length === 1) {
        setWinner(alive[0]);
        setEventLog(`${alive[0].name} venceu o Banco Imobiliário 3D!`);
        onQuestComplete?.(alive[0].id === userData.uid, Math.max(100, alive[0].money));
      } else {
        const nextTurn = advanceTurn(turnIndex, nextPlayers);
        setTurnIndex(nextTurn);
        setEventLog(log);
        broadcastState(nextTiles, nextPlayers, nextTurn, [d1, d2], log);
      }
      setTiles(nextTiles);
      setPlayers(nextPlayers);
    }, 680 + total * 165 + 120);
  };

  // Turno automático da CPU
  useEffect(() => {
    const active = players[turnIndex];
    if (!active || !active.isCpu || rolling || winner || pendingBuyTile) return;
    const t = window.setTimeout(() => handleRollDice(), 900);
    return () => window.clearTimeout(t);
  }, [turnIndex, players, rolling, winner, pendingBuyTile]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleBuyProperty = (buy: boolean) => {
    if (!pendingBuyTile) return;
    const active = players[turnIndex];
    let nextTiles = [...tiles];
    let nextPlayers = [...players];
    let log = '';

    if (buy && active.money >= (pendingBuyTile.price || 0)) {
      nextPlayers[turnIndex] = { ...active, money: active.money - (pendingBuyTile.price || 0) };
      nextTiles[pendingBuyTile.index] = { ...pendingBuyTile, ownerIndex: turnIndex, houses: 1 };
      log = `${active.name} comprou ${pendingBuyTile.name} por ${pendingBuyTile.price} moedas!`;
      if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'celebrate', 1.2);
    } else {
      log = `${active.name} decidiu não comprar ${pendingBuyTile.name}.`;
    }

    const nextTurn = advanceTurn(turnIndex, nextPlayers);
    setPendingBuyTile(null);
    setTiles(nextTiles);
    setPlayers(nextPlayers);
    setTurnIndex(nextTurn);
    setEventLog(log);
    broadcastState(nextTiles, nextPlayers, nextTurn, diceValues, log);
  };

  const activePlayer = players[turnIndex];
  const isMyTurn = !activePlayer?.isCpu && (!isPvp || activePlayer?.id === userData.uid);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', background: '#09131c', overflow: 'hidden' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {/* Barra Superior */}
      <div style={{ position: 'fixed', top: '14px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', zIndex: 10 }}>
        <button onClick={onExit} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(255,255,255,0.2)', color: 'white' }}>
          ← Sair
        </button>

        <div style={{ padding: '0.5rem 1.2rem', borderRadius: '999px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(34,197,94,0.45)', color: '#4ade80', fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Building2 size={17} /> Banco Imobiliário 3D • Vez de {activePlayer?.name}
        </div>

        <div style={{ padding: '0.5rem 0.9rem', borderRadius: '10px', background: 'rgba(15,23,42,0.88)', border: '1px solid rgba(251,191,36,0.4)', color: '#fbbf24', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Dices size={17} /> {diceValues[0]} + {diceValues[1]} = {diceValues[0] + diceValues[1]}
        </div>
      </div>

      {/* Placar dos até 4 Jogadores */}
      <div style={{ position: 'fixed', left: '16px', top: '72px', display: 'flex', flexDirection: 'column', gap: '0.45rem', zIndex: 10, maxWidth: '240px' }}>
        {players.map((p, idx) => (
          <div key={p.id} style={{ padding: '0.55rem 0.85rem', borderRadius: '10px', background: idx === turnIndex ? 'rgba(34,197,94,0.2)' : 'rgba(15,23,42,0.84)', border: idx === turnIndex ? '1px solid #22c55e' : '1px solid rgba(255,255,255,0.12)', opacity: p.bankrupt ? 0.45 : 1 }}>
            <div style={{ fontWeight: 'bold', fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: p.shirtColor, display: 'inline-block' }} />
              {p.name} {p.bankrupt ? '(Faliu)' : ''}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <Coins size={12} /> {p.money.toLocaleString('pt-BR')} • <Home size={12} /> {tiles.filter(t => t.ownerIndex === idx).length} props
            </div>
          </div>
        ))}
      </div>

      {/* Modal de Compra de Propriedade */}
      {pendingBuyTile && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 30, padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '380px', width: '100%', padding: '1.35rem', border: `2px solid ${pendingBuyTile.color}`, textAlign: 'center' }}>
            <Sparkles size={28} color="#fbbf24" style={{ marginBottom: '0.4rem' }} />
            <h3 style={{ margin: '0 0 0.35rem 0' }}>{pendingBuyTile.name}</h3>
            <p style={{ margin: '0 0 1rem 0', fontSize: '0.88rem', color: '#cbd5e1' }}>
              Preço: <strong style={{ color: '#fbbf24' }}>{pendingBuyTile.price} moedas</strong> • Aluguel base: <strong>{pendingBuyTile.rent}</strong>
            </p>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button onClick={() => handleBuyProperty(false)} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: 'transparent', border: '1px solid rgba(255,255,255,0.2)' }}>
                Passar
              </button>
              <button onClick={() => handleBuyProperty(true)} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: '#22c55e', color: '#000', fontWeight: 'bold', border: 'none' }}>
                Comprar!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rodapé: Log do Turno + Botão Rolar 2 Dados */}
      <div style={{ position: 'fixed', bottom: '16px', left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.55rem', zIndex: 12, width: '92vw', maxWidth: '620px' }}>
        <div style={{ padding: '0.55rem 1rem', borderRadius: '10px', background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.14)', color: '#e2e8f0', fontSize: '0.85rem', textAlign: 'center', width: '100%' }}>
          {eventLog}
        </div>
        {!winner && isMyTurn && !pendingBuyTile && (
          <button
            onClick={handleRollDice}
            disabled={rolling}
            className="login-btn"
            style={{ padding: '0.75rem 1.8rem', borderRadius: '999px', background: 'linear-gradient(135deg, #22c55e, #15803d)', color: '#fff', fontWeight: 800, border: 'none', display: 'flex', alignItems: 'center', gap: '0.5rem', boxShadow: '0 6px 20px rgba(34,197,94,0.35)' }}
          >
            <Dices size={20} /> {rolling ? 'Rolando Dados...' : 'Rolar 2 Dados 3D'}
          </button>
        )}
        {winner && (
          <div style={{ padding: '0.75rem 1.5rem', borderRadius: '999px', background: '#fbbf24', color: '#000', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Trophy size={18} /> Vitória de {winner.name}!
          </div>
        )}
      </div>
    </div>
  );
}
