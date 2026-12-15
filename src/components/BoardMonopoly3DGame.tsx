import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Building2, Coins, Dices, Home, Sparkles, Trophy, Users } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import { buildSingleSceneAvatar, triggerAvatarState, updateAvatarRigAnimation, type ThreeAvatarRig } from '../lib/threeAvatarBuilder';
import { supabase } from '../lib/supabase';

interface BoardMonopoly3DGameProps {
  userData: UserData;
  roomId?: string | null;
  playerCount?: number; // até 4 jogadores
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

export default function BoardMonopoly3DGame({
  userData,
  roomId,
  playerCount = 4,
  onExit,
  onQuestComplete,
}: BoardMonopoly3DGameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const clampedCount = Math.max(2, Math.min(4, playerCount));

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
        name: `Bot ${i}`,
        isCpu: !roomId,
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

  const rigsRef = useRef<ThreeAvatarRig[]>([]);
  const diceRefs = useRef<[THREE.Mesh | null, THREE.Mesh | null]>([null, null]);
  const housesGroupRef = useRef<THREE.Group | null>(null);
  const diceAnimRef = useRef(0);
  const roomChannelRef = useRef<any>(null);

  const isPvp = !!roomId;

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

    // Base verde central do tabuleiro
    const centerBoard = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.25, 11.6),
      new THREE.MeshStandardMaterial({ color: '#064e3b', roughness: 0.7 })
    );
    centerBoard.position.y = -0.15;
    centerBoard.receiveShadow = true;
    scene.add(centerBoard);

    // 24 Casas 3D no perímetro
    INITIAL_TILES.forEach(t => {
      const pos = getTileWorldPos(t.index);
      const tileMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.52, 0.16, 1.52),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 })
      );
      tileMesh.position.set(pos.x, 0, pos.z);
      tileMesh.receiveShadow = true;
      scene.add(tileMesh);

      const band = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 0.06, 0.35),
        new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.4 })
      );
      band.position.set(pos.x, 0.09, pos.z - 0.52);
      scene.add(band);
    });

    // 2 Dados 3D no centro do tabuleiro
    const dieGeo = new THREE.BoxGeometry(0.72, 0.72, 0.72);
    const dieMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25 });
    const d1 = new THREE.Mesh(dieGeo, dieMat);
    d1.position.set(-0.65, 0.4, 0);
    d1.castShadow = true;
    const d2 = new THREE.Mesh(dieGeo, dieMat);
    d2.position.set(0.65, 0.4, 0);
    d2.castShadow = true;
    scene.add(d1, d2);
    diceRefs.current = [d1, d2];

    const housesGroup = new THREE.Group();
    scene.add(housesGroup);
    housesGroupRef.current = housesGroup;

    // Cria até 4 Avatares como Pinos no Tabuleiro
    const rigs: ThreeAvatarRig[] = players.map((p, idx) => {
      const rig = buildSingleSceneAvatar(
        idx === 0 ? userData.avatarConfig : { shirtColor: p.shirtColor, hairColor: '#1e293b' },
        0.58
      );
      const startPos = getTileWorldPos(0);
      const offset = [
        [-0.3, -0.3],
        [0.3, -0.3],
        [-0.3, 0.3],
        [0.3, 0.3],
      ][idx];
      rig.basePosition.set(startPos.x + offset[0], 0.1, startPos.z + offset[1]);
      rig.group.position.copy(rig.basePosition);
      scene.add(rig.group);
      return rig;
    });
    rigsRef.current = rigs;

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
          diceRefs.current[0].rotation.x += dt * 16;
          diceRefs.current[0].rotation.y += dt * 13;
          diceRefs.current[0].position.y = 0.45 + Math.abs(Math.sin(elapsed * 18)) * 0.8;
        }
        if (diceRefs.current[1]) {
          diceRefs.current[1].rotation.x -= dt * 14;
          diceRefs.current[1].rotation.z += dt * 15;
          diceRefs.current[1].position.y = 0.45 + Math.abs(Math.cos(elapsed * 18)) * 0.8;
        }
      } else {
        if (diceRefs.current[0]) diceRefs.current[0].position.y = 0.4;
        if (diceRefs.current[1]) diceRefs.current[1].position.y = 0.4;
      }

      rigsRef.current.forEach(rig => {
        rig.group.position.lerp(rig.basePosition, Math.min(1, dt * 8));
        updateAvatarRigAnimation(rig, dt, elapsed);
      });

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
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
    diceAnimRef.current = 0.75;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const total = d1 + d2;
    setDiceValues([d1, d2]);

    window.setTimeout(() => {
      setRolling(false);
      const oldPos = activePlayer.position;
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
          if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'stunned', 1.2);
          if (rigsRef.current[landed.ownerIndex]) triggerAvatarState(rigsRef.current[landed.ownerIndex], 'celebrate', 1.2);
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
    }, 780);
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
