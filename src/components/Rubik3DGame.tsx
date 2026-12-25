import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Play, RotateCcw, Shuffle, Timer, Trophy, Users, Volume2, VolumeX, X } from 'lucide-react';
import { ArenaDroppedCoins, useArenaCoinDrops } from './ArenaDroppedCoins';
import LandscapeGuard from './LandscapeGuard';
import type { UserData } from '../contexts/AuthContext';
import type { RubikCategory } from '../lib/gameModes';
import { fetchRubikRanking, formatStopwatchMs, recordRubikBestTime, type RubikRankingEntry } from '../lib/gameRankings';
import {
  THREE,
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
import { supabase } from '../lib/supabase';
import { useBattleMusic } from '../lib/useBattleMusic';
import { populateThemedEnvironment, resolveSceneTheme } from '../lib/sceneThemes';
import { solvePyraminxOptimal, solve3x3Optimal } from '../lib/puzzleSolvers';

interface Rubik3DGameProps {
  userData: UserData;
  tenantId?: string | null;
  questId?: string | null;
  isPvp?: boolean;
  roomId?: string | null;
  lockedCategory?: RubikCategory | null;
  opponentName?: string;
  opponentAvatar?: any;
  battleMusicUrl?: string;
  battleMusicVolume?: number;
  battleBiome?: string;
  combatCoinDrop?: any;
  onCoinsUpdated?: (coins: number) => void;
  onMatchStart?: () => void;
  onCategoryChange?: (cat: RubikCategory) => void;
  spectators?: Array<{ uid: string; name: string; avatarConfig?: any }>;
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
      text: 'Cada face tem uma cor fixa (Frente=Verde, Esq=Vermelho, Dir=Azul, Base=Amarelo). A ponta do topo nunca tem Amarelo! Alinhe primeiro os centros e pontas de cada face.',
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

function makeOrientedTriangleMesh(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  outwardRef: THREE.Vector3,
  mat: THREE.Material
): THREE.Mesh {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  const verts = n.dot(outwardRef) >= 0 ? [a, b, c] : [a, c, b];
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array([
    verts[0].x, verts[0].y, verts[0].z,
    verts[1].x, verts[1].y, verts[1].z,
    verts[2].x, verts[2].y, verts[2].z,
  ]);
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, mat);
}

function buildPolyhedronPiece(
  worldVerts: THREE.Vector3[],
  faces: number[][],
  outerFlags: (number | null)[], // index of outer tetrahedron face (0..3) if on boundary
  faceColors: string[],
  unitSize: number
): THREE.Group {
  const centroid = new THREE.Vector3();
  worldVerts.forEach(v => centroid.add(v));
  centroid.divideScalar(worldVerts.length);

  const g = new THREE.Group();
  g.position.copy(centroid);

  const localVerts = worldVerts.map(v => v.clone().sub(centroid).multiplyScalar(0.955));
  const coreMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.45 });

  for (let fi = 0; fi < faces.length; fi++) {
    const [i0, i1, i2] = faces[fi];
    const p0 = localVerts[i0];
    const p1 = localVerts[i1];
    const p2 = localVerts[i2];
    const faceCenter = new THREE.Vector3().add(p0).add(p1).add(p2).divideScalar(3);
    const outRef = faceCenter.clone().normalize();
    g.add(makeOrientedTriangleMesh(p0, p1, p2, outRef, coreMat));

    const outerIdx = outerFlags[fi];
    if (outerIdx !== null) {
      const s0 = p0.clone().lerp(faceCenter, 0.14).addScaledVector(outRef, 0.012 * unitSize);
      const s1 = p1.clone().lerp(faceCenter, 0.14).addScaledVector(outRef, 0.012 * unitSize);
      const s2 = p2.clone().lerp(faceCenter, 0.14).addScaledVector(outRef, 0.012 * unitSize);
      const stMat = new THREE.MeshStandardMaterial({ color: faceColors[outerIdx], roughness: 0.25 });
      g.add(makeOrientedTriangleMesh(s0, s1, s2, outRef, stMat));
    }
  }
  return g;
}

function getPyraminxAxes(): { U: THREE.Vector3; L: THREE.Vector3; R: THREE.Vector3; B: THREE.Vector3 } {
  return {
    U: new THREE.Vector3(0, 1, 0),
    L: new THREE.Vector3(-Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).normalize(),
    R: new THREE.Vector3(Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).normalize(),
    B: new THREE.Vector3(0, -1 / 3, (-2 * Math.sqrt(2)) / 3).normalize(),
  };
}

function buildPuzzleGroup(category: RubikCategory, unitSize: number): { root: THREE.Group; cubies: CubieRecord[] } {
  const root = new THREE.Group();
  const cubies: CubieRecord[] = [];

  if (category === 'pyraminx') {
    const axes = getPyraminxAxes();
    const R = unitSize * 1.75;
    const V = [
      axes.U.clone().multiplyScalar(R),
      axes.L.clone().multiplyScalar(R),
      axes.R.clone().multiplyScalar(R),
      axes.B.clone().multiplyScalar(R),
    ];
    // Faces opostas aos vértices [U, L, R, B]: Base=Amarelo, Dir=Azul, Esq=Vermelho, Frente=Verde
    const pyrFaceColors = ['#facc15', '#3b82f6', '#ef4444', '#22c55e'];
    const baryPoint = (a: number, b: number, c: number, d: number) =>
      new THREE.Vector3()
        .addScaledVector(V[0], a / 3)
        .addScaledVector(V[1], b / 3)
        .addScaledVector(V[2], c / 3)
        .addScaledVector(V[3], d / 3);

    // 10 sub-tetraedros sólidos (3 camadas)
    for (let a = 0; a <= 2; a++) {
      for (let b = 0; b <= 2 - a; b++) {
        for (let c = 0; c <= 2 - a - b; c++) {
          const d = 2 - a - b - c;
          const verts = [
            baryPoint(a + 1, b, c, d),
            baryPoint(a, b + 1, c, d),
            baryPoint(a, b, c + 1, d),
            baryPoint(a, b, c, d + 1),
          ];
          const faces = [
            [1, 2, 3], // a constante (= a)
            [0, 2, 3], // b constante (= b)
            [0, 1, 3], // c constante (= c)
            [0, 1, 2], // d constante (= d)
          ];
          const outer = [a === 0 ? 0 : null, b === 0 ? 1 : null, c === 0 ? 2 : null, d === 0 ? 3 : null];
          const g = buildPolyhedronPiece(verts, faces, outer, pyrFaceColors, unitSize);
          root.add(g);
          cubies.push({ mesh: g, gx: g.position.x / unitSize, gy: g.position.y / unitSize, gz: g.position.z / unitSize });
        }
      }
    }

    // 4 octaedros centrais de preenchimento (sem vãos!)
    for (let a = 0; a <= 1; a++) {
      for (let b = 0; b <= 1 - a; b++) {
        for (let c = 0; c <= 1 - a - b; c++) {
          const d = 1 - a - b - c;
          const verts = [
            baryPoint(a + 1, b + 1, c, d), // 0: ab
            baryPoint(a + 1, b, c + 1, d), // 1: ac
            baryPoint(a + 1, b, c, d + 1), // 2: ad
            baryPoint(a, b + 1, c + 1, d), // 3: bc
            baryPoint(a, b + 1, c, d + 1), // 4: bd
            baryPoint(a, b, c + 1, d + 1), // 5: cd
          ];
          // 8 faces do octaedro (triplas sem pares opostos (0,5), (1,4), (2,3))
          const faces = [
            [0, 1, 2], [3, 4, 5],
            [0, 1, 3], [2, 4, 5],
            [0, 2, 4], [1, 3, 5],
            [1, 2, 5], [0, 3, 4],
          ];
          const outer: (number | null)[] = [
            null,
            a === 0 ? 0 : null,
            d === 0 ? 3 : null,
            null,
            c === 0 ? 2 : null,
            null,
            b === 0 ? 1 : null,
            null,
          ];
          const g = buildPolyhedronPiece(verts, faces, outer, pyrFaceColors, unitSize);
          root.add(g);
          cubies.push({ mesh: g, gx: g.position.x / unitSize, gy: g.position.y / unitSize, gz: g.position.z / unitSize });
        }
      }
    }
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

function invertMove(m: string): string {
  return m.includes("'") ? m.replace("'", '') : `${m}'`;
}

// Simplifica uma sequência de movimentos (cancela inversos e agrupa giros repetidos)
function simplifyMoveStack(moves: string[], category: RubikCategory): string[] {
  const order = category === 'pyraminx' ? 3 : 4;
  const out = [...moves];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i];
      const b = out[i + 1];
      if (invertMove(a) === b) {
        out.splice(i, 2);
        changed = true;
        break;
      }
      if (a === b) {
        // Conta repetições consecutivas idênticas
        let run = 2;
        while (i + run < out.length && out[i + run] === a) run++;
        if (run >= order) {
          out.splice(i, order);
          changed = true;
          break;
        }
        if (order === 4 && run === 3) {
          out.splice(i, 3, invertMove(a));
          changed = true;
          break;
        }
        if (order === 3 && run === 2) {
          out.splice(i, 2, invertMove(a));
          changed = true;
          break;
        }
      }
    }
  }
  return out;
}

// Solver exato (BFS bidirecional) para Cubo 2x2 — garante no máximo 14 movimentos a partir de qualquer estado.
const SOLVER_2X2_MOVES = ['U', "U'", 'R', "R'", 'F', "F'"] as const;
const SOLVER_2X2_QUATS: THREE.Quaternion[] = (() => {
  const dirs = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
  ];
  const list: THREE.Quaternion[] = [];
  for (const up of dirs) {
    for (const fwd of dirs) {
      if (Math.abs(up.dot(fwd)) > 0.1) continue;
      const right = new THREE.Vector3().crossVectors(up, fwd);
      const m = new THREE.Matrix4().makeBasis(right, up, fwd);
      list.push(new THREE.Quaternion().setFromRotationMatrix(m));
    }
  }
  return list;
})();

function matchQuatIndex2x2(q: THREE.Quaternion): number {
  let bestIdx = 0;
  let bestDot = -1;
  for (let i = 0; i < SOLVER_2X2_QUATS.length; i++) {
    const d = Math.abs(q.dot(SOLVER_2X2_QUATS[i]));
    if (d > bestDot) {
      bestDot = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function cornerPosIndex2x2(v: THREE.Vector3): number {
  return (v.x > 0 ? 1 : 0) | (v.y > 0 ? 2 : 0) | (v.z > 0 ? 4 : 0);
}

// Tabela de transição para os 6 movimentos {U, U', R, R', F, F'} no referencial com DBL (idx 0) fixo
const SOLVER_2X2_MOVE_SPECS = SOLVER_2X2_MOVES.map(mv => {
  const base = mv.replace("'", '');
  const prime = mv.includes("'");
  const angle = (Math.PI / 2) * (prime ? 1 : -1);
  const axis =
    base === 'U' ? new THREE.Vector3(0, 1, 0) :
    base === 'R' ? new THREE.Vector3(1, 0, 0) :
    new THREE.Vector3(0, 0, 1);
  const qRot = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const affects = (posIdx: number) =>
    base === 'U' ? (posIdx & 2) !== 0 :
    base === 'R' ? (posIdx & 1) !== 0 :
    (posIdx & 4) !== 0;

  const posMap = new Int8Array(8);
  const quatMul = Array.from({ length: 24 }, () => new Int8Array(24));
  for (let p = 0; p < 8; p++) {
    if (!affects(p)) {
      posMap[p] = p;
    } else {
      const vec = new THREE.Vector3(p & 1 ? 0.5 : -0.5, p & 2 ? 0.5 : -0.5, p & 4 ? 0.5 : -0.5);
      vec.applyQuaternion(qRot);
      posMap[p] = cornerPosIndex2x2(vec);
    }
  }
  const tmpQ = new THREE.Quaternion();
  for (let qi = 0; qi < 24; qi++) {
    tmpQ.copy(qRot).multiply(SOLVER_2X2_QUATS[qi]);
    quatMul[0][qi] = matchQuatIndex2x2(tmpQ);
  }
  return { mv, affects, posMap, quatStep: quatMul[0] };
});

function solve2x2Optimal(cubies: CubieRecord[]): string[] | null {
  if (!cubies || cubies.length !== 8) return null;

  // Escolhe qualquer cubie como âncora e traz todo o cubo para o referencial dele,
  // posicionando-o em DBL (-0.5, -0.5, -0.5) com rotação identidade.
  // Se o jogador girou faces opostas (L/D/B), a âncora pode estar em qualquer slot;
  // encontramos o cubie que na solução fica em DBL (ou qualquer cubie, pois checkIsSolved
  // verifica alinhamento relativo entre todas as 8 peças!).
  // Usar o cubie 0 (que foi criado com gx=-0.5, gy=-0.5, gz=-0.5 na montagem inicial) funciona sempre!
  const anchor = cubies[0];
  const invAnchorQ = anchor.mesh.quaternion.clone().invert();

  const corners = new Uint8Array(16); // [pos0, ori0, pos1, ori1, ...]
  for (let i = 0; i < 8; i++) {
    const c = cubies[i];
    const relPos = new THREE.Vector3(c.gx, c.gy, c.gz).applyQuaternion(invAnchorQ);
    const relQ = invAnchorQ.clone().multiply(c.mesh.quaternion);
    const pIdx = cornerPosIndex2x2(relPos);
    const qIdx = matchQuatIndex2x2(relQ);
    corners[i * 2] = pIdx;
    corners[i * 2 + 1] = qIdx;
  }

  // O estado resolvido tem todas as peças com o mesmo qIdx (0 = identidade relativa à âncora)
  // e cada peça em sua posição relativa; mas como checkIsSolved só exige todas com qIdx igual,
  // na verdade em um 2x2 legal as posições relativas à âncora são únicas quando qIdx=0!
  // Monta a chave canônica indexada por posição 1..7 (posição 0 é sempre a âncora se DBL,
  // ou caso a âncora não esteja em 0 após L/D/B, normalizamos pelo slot que tem q=0).
  const anchorSlot = corners[0];
  if (anchorSlot !== 0) {
    // Re-centraliza com um giro inteiro do cubo que leve anchorSlot para 0?
    // Mais simples: usamos o cubie que ATUALMENTE está em DBL (slot 0) como âncora!
    let dblCubie = cubies[0];
    for (const c of cubies) {
      if (c.gx < 0 && c.gy < 0 && c.gz < 0) {
        dblCubie = c;
        break;
      }
    }
    const invDblQ = dblCubie.mesh.quaternion.clone().invert();
    for (let i = 0; i < 8; i++) {
      const c = cubies[i];
      const relPos = new THREE.Vector3(c.gx, c.gy, c.gz).applyQuaternion(invDblQ);
      const relQ = invDblQ.clone().multiply(c.mesh.quaternion);
      corners[i * 2] = cornerPosIndex2x2(relPos);
      corners[i * 2 + 1] = matchQuatIndex2x2(relQ);
    }
  }

  // Estado representado por um array de 8 pares (cubieId_no_slot? Não: cada cubie 0..7 tem (pos, qIdx),
  // e no estado resolvido todos têm qIdx === 0 e pos === seu pos resolvido).
  // Como todos os cubies têm cores únicas, o estado resolvido relativo ao DBL atual é único:
  // Basta saber qual cubie está em cada slot 1..7 e seu qIdx? Melhor: no referencial do DBL,
  // se identificarmos cada cubie pelo seu pos inicial? Não precisamos se soubermos a posição-alvo!
  // Na montagem inicial, cubie[i] foi criado em uma ordem fixa; mas se usarmos DBL qualquer,
  // qual é o pos-alvo de cada cubie? Na montagem (for x in [-0.5,0.5], for y..., for z...),
  // cubie[0] é (-,-,-), cubie[1] é (-,-,+), ..., cubie[i] tem pos inicial = i_initial!
  // Mas se rodarmos por invDblQ, cubie[i] deveria ir para cornerPosIndex2x2(invDblQ * initialPos[i])!
  // Porém no Three.js, quando giramos o cubo, gx/gy/gz são atualizados, e a ordem no array cubies[] é preservada!
  // Melhor ainda: só precisamos de 14 bytes: para cada slot s=0..7, qual peça (0..7) está lá? Não, queremos
  // que NO ESTADO RESOLVIDO todas as 8 peças tenham qIdx === 0!
  // Se todas as 8 peças tiverem qIdx === 0 (e DBL está fixo em 0 com qIdx === 0), então pelo grupo do 2x2
  // as posições também estarão resolvidas? NÃO necessariamente (um 2x2 pode ter 3 peças permutadas com qIdx=0? Não,
  // se todas têm qIdx=0, uma permutação de cantos sem rotação é possível! Ex: U2 R2 U2... deixa qIdx=0? Não, deixa cores trocadas!).
  // Então precisamos codificar (pos[0..7], qIdx[0..7]) — e o alvo é:
  // para todo i, qIdx[i] === 0 E pos[i] === targetPos[i], onde targetPos[i] é a posição da peça i quando
  // a âncora DBL volta ao seu lugar! Como DBL (digamos peça d) estava em initialPos[d], a rotação do cubo que
  // leva initialPos[d] -> (0,0,0) (DBL) define targetPos!
  // Mais fácil ainda: no estado resolvido, TODAS as 8 peças têm a MESMA orientação (qIdx=0) E suas posições
  // relativas à peça DBL são fixas (rotacionadas por alguma das 3 orientações? Não, a peça d tem uma orientação
  // fixa no espaço local do cubo: initialPos[d]!).
  // Como na criação do 2x2 (buildPuzzleGroup):
  // idx = (x>0?1:0) | (y>0?2:0) | (z>0?4:0) -> loop x, y, z gera exatamente índices 0..7!
  // Vamos verificar: loop x in [-0.5,0.5], y in [-0.5,0.5], z in [-0.5,0.5]:
  // 0: (-,-,-)=0, 1: (-,-,+)=4, 2: (-,+,-)=2, 3: (-,+,+)=6, 4: (+,-,-)=1, 5: (+,-,+)=5, 6: (+,+,-)=3, 7: (+,+,+)=7.
  const INIT_POS = [0, 4, 2, 6, 1, 5, 3, 7];

  // Escolhe o cubie que está atualmente em slot 0 (-0.5,-0.5,-0.5)
  let dblIdx = 0;
  for (let i = 0; i < 8; i++) {
    if (cubies[i].gx < 0 && cubies[i].gy < 0 && cubies[i].gz < 0) {
      dblIdx = i;
      break;
    }
  }

  // Qual rotação inteira do cubo leva INIT_POS[dblIdx] -> slot 0 (-0.5,-0.5,-0.5) mantendo DBL em slot 0?
  // Na verdade, no estado resolvido, quando DBL está em slot 0, a orientação do cubo inteiro relativa ao estado
  // inicial é alguma das 24 rotações R_whole tal que R_whole * initVec[dblIdx] == (-0.5,-0.5,-0.5).
  // E qual das 3 rotações ao redor da diagonal (-1,-1,-1) é a correta? A que faz R_whole = invDblQ?
  // Não! Se o jogador não usou L/D/B, dblIdx === 0 e R_whole === I. Se usou L/D/B, qualquer uma das 3 rotações
  // é um estado resolvido? NÃO, só a que corresponde ao `cubies[dblIdx]` sem torção!
  // Na verdade, como `cubies[dblIdx].mesh.quaternion` guarda a rotação REAL acumulada desde a criação do cubo,
  // no estado inicial `cubies[dblIdx]` tinha `quaternion = I` em `initVec[dblIdx]`.
  // Quando qualquer sequência de movimentos levou `cubies[dblIdx]` para `(-0.5,-0.5,-0.5)` com `quaternion = Q_dbl`,
  // se você aplicar `inv(Q_dbl)` ao estado atual, `cubies[dblIdx]` volta para `Q = I`... e em que posição ele fica?!
  // Ele fica em `inv(Q_dbl) * (-0.5,-0.5,-0.5)` = `initVec[dblIdx]`!
  // Então `Q_dbl` É EXATAMENTE a rotação que levou `initVec[dblIdx]` para `(-0.5,-0.5,-0.5)`!
  // Portanto, aplicando `Q_dbl` a cada `initVec[i]`, obtemos a `targetPos[i]` EXATA de cada peça i quando o cubo está resolvido com `dblIdx` em `(-0.5,-0.5,-0.5)`!
  const dblQ = cubies[dblIdx].mesh.quaternion;
  const targetPos = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    const p = INIT_POS[i];
    const v = new THREE.Vector3(p & 1 ? 0.5 : -0.5, p & 2 ? 0.5 : -0.5, p & 4 ? 0.5 : -0.5);
    v.applyQuaternion(dblQ);
    targetPos[i] = cornerPosIndex2x2(v);
  }

  // Estado inicial em coordenadas de mundo (mantendo dblIdx fixo em slot 0 com rotação dblQ)
  const dblQIdx = matchQuatIndex2x2(dblQ);
  const startState = new Uint8Array(16);
  const solvedState = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    const c = cubies[i];
    const pIdx = cornerPosIndex2x2(new THREE.Vector3(c.gx, c.gy, c.gz));
    startState[i * 2] = pIdx;
    startState[i * 2 + 1] = matchQuatIndex2x2(c.mesh.quaternion);
    solvedState[i * 2] = targetPos[i];
    solvedState[i * 2 + 1] = dblQIdx;
  }

  const encode = (st: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < 16; i++) s += String.fromCharCode(65 + st[i]);
    return s;
  };

  const startKey = encode(startState);
  const solvedKey = encode(solvedState);
  if (startKey === solvedKey) return [];

  const applyMoveToState = (st: Uint8Array, moveIdx: number): Uint8Array => {
    const spec = SOLVER_2X2_MOVE_SPECS[moveIdx];
    const next = new Uint8Array(st);
    for (let i = 0; i < 8; i++) {
      const p = st[i * 2];
      if (spec.affects(p)) {
        next[i * 2] = spec.posMap[p];
        next[i * 2 + 1] = spec.quatStep[st[i * 2 + 1]];
      }
    }
    return next;
  };

  // BFS Bidirecional (máximo 7 passos de cada lado = 14 passos totais)
  type Node = { state: Uint8Array; lastFace: number; parent: string | null; moveIdx: number };
  const fwdVisited = new Map<string, Node>();
  const bwdVisited = new Map<string, Node>();
  let fwdFrontier: string[] = [startKey];
  let bwdFrontier: string[] = [solvedKey];
  fwdVisited.set(startKey, { state: startState, lastFace: -1, parent: null, moveIdx: -1 });
  bwdVisited.set(solvedKey, { state: solvedState, lastFace: -1, parent: null, moveIdx: -1 });

  const reconstruct = (meetKey: string): string[] => {
    const left: string[] = [];
    let cur: string | null = meetKey;
    while (cur) {
      const node = fwdVisited.get(cur)!;
      if (node.moveIdx >= 0) left.push(SOLVER_2X2_MOVES[node.moveIdx]);
      cur = node.parent;
    }
    left.reverse();
    const right: string[] = [];
    cur = meetKey;
    while (cur) {
      const node = bwdVisited.get(cur)!;
      if (node.moveIdx >= 0) {
        // Na busca reversa, o movimento aplicado para ir de parent -> cur foi moveIdx;
        // para ir de cur -> parent (em direção ao resolvido), aplicamos o inverso!
        right.push(invertMove(SOLVER_2X2_MOVES[node.moveIdx]));
      }
      cur = node.parent;
    }
    return [...left, ...right];
  };

  // Busca bidirecional até 7 passos de cada lado (14 passos totais = Número de Deus do 2x2)
  let fwdDepth = 0;
  let bwdDepth = 0;
  while (fwdDepth < 7 || bwdDepth < 7) {
    const expandFwd = fwdDepth < 7 && (bwdDepth >= 7 || fwdFrontier.length <= bwdFrontier.length);
    if (expandFwd) {
      fwdDepth++;
      const nextFrontier: string[] = [];
      for (const k of fwdFrontier) {
        const node = fwdVisited.get(k)!;
        for (let m = 0; m < 6; m++) {
          const face = m >> 1;
          if (face === node.lastFace) continue;
          const ns = applyMoveToState(node.state, m);
          const nk = encode(ns);
          if (!fwdVisited.has(nk)) {
            fwdVisited.set(nk, { state: ns, lastFace: face, parent: k, moveIdx: m });
            if (bwdVisited.has(nk)) return reconstruct(nk);
            nextFrontier.push(nk);
          }
        }
      }
      fwdFrontier = nextFrontier;
      if (fwdFrontier.length === 0) break;
    } else {
      bwdDepth++;
      const nextFrontier: string[] = [];
      for (const k of bwdFrontier) {
        const node = bwdVisited.get(k)!;
        for (let m = 0; m < 6; m++) {
          const face = m >> 1;
          if (face === node.lastFace) continue;
          const ns = applyMoveToState(node.state, m);
          const nk = encode(ns);
          if (!bwdVisited.has(nk)) {
            bwdVisited.set(nk, { state: ns, lastFace: face, parent: k, moveIdx: m });
            if (fwdVisited.has(nk)) return reconstruct(nk);
            nextFrontier.push(nk);
          }
        }
      }
      bwdFrontier = nextFrontier;
      if (bwdFrontier.length === 0) break;
    }
  }
  return null;
}

function computeOptimalSolution(cat: RubikCategory, cubies: CubieRecord[]): string[] | null {
  if (cat === '2x2') return solve2x2Optimal(cubies);
  if (cat === 'pyraminx') return solvePyraminxOptimal(cubies);
  if (cat === '3x3') {
    const sol = solve3x3Optimal(cubies);
    return sol ? simplifyMoveStack(sol, '3x3') : null;
  }
  return null;
}

export default function Rubik3DGame({
  userData,
  tenantId,
  questId,
  isPvp: isPvpProp = false,
  roomId,
  lockedCategory = null,
  opponentName,
  opponentAvatar,
  battleMusicUrl,
  battleMusicVolume = 0.5,
  battleBiome,
  combatCoinDrop,
  onCoinsUpdated,
  onMatchStart,
  onCategoryChange,
  spectators = [],
  onExit,
  onQuestComplete,
}: Rubik3DGameProps) {
  const { muted, toggleMute, hasMusic } = useBattleMusic(battleMusicUrl, battleMusicVolume);
  const coinDrops = useArenaCoinDrops({
    userId: userData?.uid,
    combatCoinDrop,
    onCoinsUpdated,
  });
  const bestPlayerProgressRef = useRef<number>(0);
  const prevPlayerProgressRef = useRef<number>(0);
  const prevPlayerStepsRef = useRef<number>(Infinity);
  const lastOppStepsRef = useRef<number>(Infinity);
  const lastDropMoveRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [category, setCategory] = useState<RubikCategory>(lockedCategory || '3x3');

  useEffect(() => {
    if (lockedCategory) {
      setCategory(lockedCategory);
      setTutStep(0);
    }
  }, [lockedCategory]);
  const rubikSessionKey = `rubik_session_${roomId || `solo_${questId || 'free'}_${category}_${userData.uid}`}`;
  const savedRubikSession = (() => {
    try {
      const raw = localStorage.getItem(rubikSessionKey);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  })();
  const [mode, setMode] = useState<'tutorial' | 'play'>(() => savedRubikSession?.mode === 'play' ? 'play' : 'tutorial');
  const [tutStep, setTutStep] = useState(0);
  const [movesCount, setMovesCount] = useState<number>(() => Number(savedRubikSession?.movesCount) || 0);
  const [moveHistory, setMoveHistory] = useState<string[]>(() => Array.isArray(savedRubikSession?.moveHistory) ? savedRubikSession.moveHistory : []);
  const [scrambled, setScrambled] = useState<boolean>(() => Boolean(savedRubikSession?.scrambled));
  const [timerRunning, setTimerRunning] = useState<boolean>(() => Boolean(savedRubikSession?.scrambled && !savedRubikSession?.solvedBanner));
  const [elapsedMs, setElapsedMs] = useState<number>(() => Number(savedRubikSession?.elapsedMs) || 0);
  const [solvedBanner, setSolvedBanner] = useState<string>(() => savedRubikSession?.solvedBanner || '');
  const [solutionVersion, setSolutionVersion] = useState(0);
  const [opponentWon, setOpponentWon] = useState<boolean>(() => Boolean(savedRubikSession?.opponentWon));
  const scrambleSeqRef = useRef<string[]>(Array.isArray(savedRubikSession?.scrambleSeq) ? savedRubikSession.scrambleSeq : []);
  const restoredSessionMovesRef = useRef<boolean>(false);
  const [autoSolving, setAutoSolving] = useState(false);
  const [autoSolveQueue, setAutoSolveQueue] = useState<string[]>([]);
  const [autoSolveStepIdx, setAutoSolveStepIdx] = useState(0);
  const [activeHighlightMove, setActiveHighlightMove] = useState<string | null>(null);
  const [showAdminDebug, setShowAdminDebug] = useState(false);
  const [isCompactScreen, setIsCompactScreen] = useState(
    () => typeof window !== 'undefined' && (window.innerWidth <= 960 || window.innerHeight <= 540)
  );
  useEffect(() => {
    const onResize = () => {
      setIsCompactScreen(window.innerWidth <= 960 || window.innerHeight <= 540);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [showRanking, setShowRanking] = useState(false);
  const [rankings, setRankings] = useState<RubikRankingEntry[]>([]);
  const [topRecord, setTopRecord] = useState<RubikRankingEntry | null>(null);
  useEffect(() => {
    fetchRubikRanking(category, tenantId).then(list => setTopRecord(list[0] || null)).catch(() => {});
  }, [category, tenantId, solvedBanner]);
  const [dragMode, setDragMode] = useState<'layer' | 'rotate'>('layer');
  const dragModeRef = useRef<'layer' | 'rotate'>('layer');
  dragModeRef.current = dragMode;

  const userDataRef = useRef(userData);
  userDataRef.current = userData;
  const playStateRef = useRef({ mode, scrambled, timerRunning });
  playStateRef.current = { mode, scrambled, timerRunning };

  const startTimeRef = useRef<number | null>(
    savedRubikSession?.scrambled && !savedRubikSession?.solvedBanner
      ? Date.now() - (Number(savedRubikSession?.elapsedMs) || 0)
      : null
  );
  const oppMoveHistoryRef = useRef<string[]>(Array.isArray(savedRubikSession?.oppMoveHistory) ? savedRubikSession.oppMoveHistory : []);
  const exitingRef = useRef(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  useEffect(() => {
    if (exitingRef.current || (!scrambled && mode !== 'play')) return;
    try {
      localStorage.setItem(
        rubikSessionKey,
        JSON.stringify({
          mode,
          scrambled,
          scrambleSeq: scrambleSeqRef.current,
          moveHistory,
          oppMoveHistory: oppMoveHistoryRef.current,
          movesCount,
          elapsedMs,
          solvedBanner,
          opponentWon,
          playerSolution: playerSolutionRef.current,
          oppSolution: oppSolutionRef.current,
        })
      );
    } catch {}
  }, [rubikSessionKey, mode, scrambled, moveHistory, movesCount, elapsedMs, solvedBanner, opponentWon]);

  useEffect(() => {
    if (mode !== 'play' || !scrambled || solvedBanner) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [mode, scrambled, solvedBanner]);

  // Se restaurado de localStorage, reaplica o embaralhamento + lances salvos assim que o cubo 3D montar
  useEffect(() => {
    if (restoredSessionMovesRef.current || !savedRubikSession?.scrambled) return;
    const id = window.setInterval(() => {
      if (!mainPuzzleRef.current) return;
      restoredSessionMovesRef.current = true;
      window.clearInterval(id);
      if (Array.isArray(savedRubikSession.playerSolution)) {
        playerSolutionRef.current = [...savedRubikSession.playerSolution];
      }
      if (Array.isArray(savedRubikSession.oppSolution)) {
        oppSolutionRef.current = [...savedRubikSession.oppSolution];
      }
      const seq = Array.isArray(savedRubikSession.scrambleSeq) ? savedRubikSession.scrambleSeq : [];
      const hist = Array.isArray(savedRubikSession.moveHistory) ? savedRubikSession.moveHistory : [];
      const oppHist = Array.isArray(savedRubikSession.oppMoveHistory) ? savedRubikSession.oppMoveHistory : [];
      for (const m of seq) {
        moveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
        oppMoveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
      }
      for (const m of hist) {
        moveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
      }
      for (const m of oppHist) {
        oppMoveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
      }
    }, 100);
    return () => window.clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleExitClean = () => {
    exitingRef.current = true;
    try { localStorage.removeItem(rubikSessionKey); } catch {}
    onExit();
  };

  const requestExit = () => {
    if (mode === 'play' && scrambled && !solvedBanner) {
      setShowExitConfirm(true);
      return;
    }
    handleExitClean();
  };
  const executeMoveRef = useRef<(move: string, recordMove?: boolean) => void>(() => {});
  const mainPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const miniPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const oppMainPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const oppMiniPuzzleRef = useRef<{ root: THREE.Group; cubies: CubieRecord[] } | null>(null);
  const oppStandRef = useRef<THREE.Mesh | null>(null);
  const arrowRef = useRef<THREE.ArrowHelper | null>(null);
  const p1RigRef = useRef<ThreeAvatarRig | null>(null);
  const p2RigRef = useRef<ThreeAvatarRig | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const spectatorRigsRef = useRef<Map<string, ThreeAvatarRig>>(new Map());
  const p1LabelRef = useRef<THREE.Sprite | null>(null);
  const p2LabelRef = useRef<THREE.Sprite | null>(null);
  const p2ShadowRef = useRef<THREE.Mesh | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const [cpuMonsterName, setCpuMonsterName] = useState<string>('Monstro');
  const oppSolutionRef = useRef<string[]>([]);
  const playerSolutionRef = useRef<string[]>([]);
  const oppSolvedRef = useRef(false);
  const roomChannelRef = useRef<any>(null);
  const moveQueueRef = useRef<{ move: string; durationMs: number; recordMove: boolean }[]>([]);
  const oppMoveQueueRef = useRef<{ move: string; durationMs: number; recordMove: boolean }[]>([]);
  const activeAnimRef = useRef<{
    axis: THREE.Vector3;
    angle: number;
    durationMs: number;
    elapsedMs: number;
    recordMove: boolean;
    mainPivot: THREE.Group;
    mainCubies: CubieRecord[];
    miniPivot: THREE.Group | null;
    miniCubies: CubieRecord[];
  } | null>(null);
  const oppActiveAnimRef = useRef<{
    axis: THREE.Vector3;
    angle: number;
    durationMs: number;
    elapsedMs: number;
    mainPivot: THREE.Group;
    mainCubies: CubieRecord[];
    miniPivot: THREE.Group | null;
    miniCubies: CubieRecord[];
  } | null>(null);

  const isPvp = !!isPvpProp && !!roomId;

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
    ch.on('broadcast', { event: 'rubik_move' }, ({ payload }: any) => {
      if (payload?.move) {
        oppMoveHistoryRef.current.push(payload.move);
        oppMoveQueueRef.current.push({ move: payload.move, durationMs: 190, recordMove: false });
      }
    });
    ch.on('broadcast', { event: 'rubik_sync_request' }, () => {
      if (!roomChannelRef.current || !playStateRef.current.scrambled) return;
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'rubik_sync_state',
        payload: {
          scrambleSeq: scrambleSeqRef.current,
          moves: moveHistory,
          solved: Boolean(solvedBanner),
        },
      });
    });
    ch.on('broadcast', { event: 'rubik_sync_state' }, ({ payload }: any) => {
      if (Array.isArray(payload?.scrambleSeq) && oppMoveHistoryRef.current.length === 0) {
        for (const m of payload.scrambleSeq) {
          oppMoveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
        }
      }
      if (Array.isArray(payload?.moves) && payload.moves.length > oppMoveHistoryRef.current.length) {
        const missing = payload.moves.slice(oppMoveHistoryRef.current.length);
        oppMoveHistoryRef.current.push(...missing);
        for (const m of missing) {
          oppMoveQueueRef.current.push({ move: m, durationMs: 1, recordMove: false });
        }
      }
    });
    ch.on('broadcast', { event: 'rubik_solved' }, ({ payload }: any) => {
      oppSolvedRef.current = true;
      setTimerRunning(false);
      setScrambled(false);
      if (mainPuzzleRef.current?.cubies) {
        const opt = computeOptimalSolution(category, mainPuzzleRef.current.cubies);
        if (opt) playerSolutionRef.current = opt;
      }
      setOpponentWon(true);
      if (p2RigRef.current) triggerAvatarState(p2RigRef.current, 'celebrate', 2.4);
      setSolvedBanner(`${payload?.name || 'Adversário'} resolveu em ${formatStopwatchMs(payload?.timeMs || 0)}!`);
    });
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        ch.send({ type: 'broadcast', event: 'rubik_sync_request', payload: {} });
      }
    });
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId]);

  const getMoveSpec = useCallback((puzzle: { root: THREE.Group; cubies: CubieRecord[] }, move: string, unitSize: number) => {
    const base = move.replace("'", '');
    const prime = move.includes("'");
    if (category === 'pyraminx') {
      const axes = getPyraminxAxes();
      const upper = base.toUpperCase();
      if (upper === 'Y' || /^Y[URLB]$/.test(upper)) {
        const key = (upper === 'Y' ? 'U' : upper.slice(1)) as keyof typeof axes;
        const axis = (axes[key] || axes.U).clone();
        const angle = ((2 * Math.PI) / 3) * (prime ? 1 : -1);
        const R = unitSize * 1.75;
        const selected = puzzle.cubies.filter(c => c.mesh.position.dot(axis) < 0.05 * R);
        return { axis, angle, selected };
      }
      const isTipOnly = base === base.toLowerCase() && base !== upper;
      const axis = (axes[upper as keyof typeof axes] || axes.U).clone();
      const angle = ((2 * Math.PI) / 3) * (prime ? 1 : -1);
      const R = unitSize * 1.75;
      const threshold = isTipOnly ? 0.45 * R : 0.1 * R;
      const selected = puzzle.cubies.filter(c => c.mesh.position.dot(axis) > threshold);
      return { axis, angle, selected };
    }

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
    } else if (base === 'M') {
      axis = new THREE.Vector3(1, 0, 0);
      selector = c => Math.abs(c.gx) < 0.4;
    } else if (base === 'E') {
      axis = new THREE.Vector3(0, 1, 0);
      selector = c => Math.abs(c.gy) < 0.4;
    } else if (base === 'S') {
      axis = new THREE.Vector3(0, 0, 1);
      selector = c => Math.abs(c.gz) < 0.4;
    }
    return { axis, angle, selected: puzzle.cubies.filter(selector) };
  }, [category]);

  const executeMove = useCallback((move: string, recordMove = true, durationMs = 220) => {
    moveQueueRef.current.push({ move, durationMs, recordMove });
    if (recordMove) {
      const stack = playerSolutionRef.current;
      if (stack.length > 0 && stack[0] === move) {
        stack.shift();
      } else {
        stack.unshift(invertMove(move));
        const simplified = simplifyMoveStack(stack, category);
        playerSolutionRef.current = simplified;
      }
      if (isPvp && roomChannelRef.current) {
        roomChannelRef.current.send({ type: 'broadcast', event: 'rubik_move', payload: { move } });
      }
    }
  }, [isPvp, category]);
  executeMoveRef.current = executeMove;

  // Atalhos de teclado (WASD / Setas / Q E Z X / Shift para inverso + CTRL+ALT+D Debug Admin)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && (e.key === 'd' || e.key === 'D' || e.code === 'KeyD')) {
        const isAdmin = userData?.role === 'admin' || userData?.role === 'superadmin';
        if (isAdmin) {
          e.preventDefault();
          setShowAdminDebug(v => !v);
        }
        return;
      }
      const tag = ((e.target as HTMLElement | null)?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key;
      const kl = k.toLowerCase();
      let base: string | null = null;
      let forcePrime = false;

      if (k === 'ArrowRight' || kl === 'd' || kl === 'r') base = 'R';
      else if (k === 'ArrowLeft' || kl === 'a' || kl === 'l') base = 'L';
      else if (k === 'ArrowUp' || kl === 'w' || kl === 'u') base = 'U';
      else if (k === 'ArrowDown' || kl === 's') base = 'D';
      else if (kl === 'e' || kl === 'f') base = 'F';
      else if (kl === 'q' || kl === 'b') base = 'B';
      else if (kl === 'z') { base = 'L'; forcePrime = true; }
      else if (kl === 'x') { base = 'R'; forcePrime = true; }

      if (!base) return;
      if (category === 'pyraminx' && (base === 'D' || base === 'F')) return;

      if (k.startsWith('Arrow')) e.preventDefault();
      const isPrime = forcePrime ? !e.shiftKey : e.shiftKey;
      const move = isPrime ? `${base}'` : base;
      executeMoveRef.current(move, true);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [category]);

  // Verifica se todas as peças estão alinhadas entre si (mesma orientação relativa)
  const checkIsSolved = useCallback((): boolean => {
    const puzzle = mainPuzzleRef.current;
    if (!puzzle || puzzle.cubies.length === 0) return false;
    const refQ = puzzle.cubies[0].mesh.quaternion;
    return puzzle.cubies.every(c => c.mesh.quaternion.angleTo(refQ) < 0.08);
  }, []);

  const computePuzzleProgress = useCallback((puzzle: { cubies: CubieRecord[] } | null): number => {
    if (!puzzle || puzzle.cubies.length === 0) return 0;
    const identity = new THREE.Quaternion();
    let aligned = 0;
    for (const c of puzzle.cubies) {
      if (c.mesh.quaternion.angleTo(identity) < 0.08) aligned += 1;
    }
    return aligned / puzzle.cubies.length;
  }, []);

  useEffect(() => {
    if (!scrambled) {
      bestPlayerProgressRef.current = 0;
      prevPlayerProgressRef.current = 0;
      prevPlayerStepsRef.current = Infinity;
      lastOppStepsRef.current = Infinity;
      lastDropMoveRef.current = 0;
    } else {
      prevPlayerStepsRef.current = playerSolutionRef.current.length || Infinity;
    }
  }, [scrambled]);

  useEffect(() => {
    if (!opponentWon) return;
    if (moveQueueRef.current.length > 0 || activeAnimRef.current) return;
    if (mainPuzzleRef.current?.cubies) {
      const opt = computeOptimalSolution(category, mainPuzzleRef.current.cubies);
      if (opt) {
        playerSolutionRef.current = opt;
        setSolutionVersion(v => v + 1);
      }
    }
  }, [category, opponentWon, movesCount]);

  useEffect(() => {
    if (mode !== 'play' || !scrambled || !timerRunning || movesCount === 0) return;
    if (moveQueueRef.current.length > 0 || activeAnimRef.current) return;
    if (savedRubikSession?.scrambled && !restoredSessionMovesRef.current) return;
    if (checkIsSolved()) {
      setTimerRunning(false);
      const finalMs = startTimeRef.current ? Date.now() - startTimeRef.current : elapsedMs;
      setElapsedMs(finalMs);
      setScrambled(false);
      oppSolutionRef.current = [];
      if (p1RigRef.current) triggerAvatarState(p1RigRef.current, 'celebrate', 2.4);
      const wonBeforeOpponent = !oppSolvedRef.current;
      const runScore = Math.max(50, 300 - Math.floor(finalMs / 1000));
      const winCoins = wonBeforeOpponent ? Math.max(40, Math.round(runScore * 0.4)) : 0;
      setSolvedBanner(
        wonBeforeOpponent
          ? `Resolvido em ${formatStopwatchMs(finalMs)}! (+${winCoins} moedas)`
          : `Resolvido em ${formatStopwatchMs(finalMs)}!`
      );
      coinDrops.triggerCoinDrop(wonBeforeOpponent ? 1.5 : 0.8);

      // Evolui levemente a habilidade da CPU conforme o aluno vence (aprendendo junto)
      if (!isPvp && wonBeforeOpponent) {
        try {
          const skKey = `rubik_cpu_skill_${userData.uid}`;
          const cur = Number(localStorage.getItem(skKey) || '1');
          localStorage.setItem(skKey, String(Math.min(8, cur + 1)));
        } catch { /* ignore */ }
      }

      const displayName = formatAvatarDisplayName(userData);
      recordRubikBestTime({
        studentId: userData.uid,
        studentName: displayName,
        classId: userData.classId,
        photoURL: userData.photoURL,
        category,
        timeMs: finalMs,
        moves: movesCount,
        tenantId,
      });

      if (isPvp && roomChannelRef.current) {
        roomChannelRef.current.send({ type: 'broadcast', event: 'rubik_solved', payload: { name: displayName, timeMs: finalMs } });
      }
      if (userData?.uid && winCoins > 0) {
        // award_spectate_coins aceita até 500 moedas por chamada (collect_combat_coin barra > 50)
        supabase.rpc('award_spectate_coins', {
          p_student_id: userData.uid,
          p_coins: Math.min(500, winCoins),
          p_reason: `Vitória no Cubo Mágico (${category})`,
        }).then(({ data }: any) => {
          if (data?.ok && typeof data?.coins === 'number') {
            userData.coins = data.coins;
            onCoinsUpdated?.(data.coins);
          }
        }, () => {});
      }
      onQuestComplete?.(true, runScore);
      return;
    }

    // Dropa moedas quando o jogador avança (reduz passos restantes ou alinha mais peças) e está à frente da CPU
    if (movesCount > lastDropMoveRef.current) {
      lastDropMoveRef.current = movesCount;
      const optPlayer = mainPuzzleRef.current?.cubies ? computeOptimalSolution(category, mainPuzzleRef.current.cubies) : null;
      if (optPlayer) {
        playerSolutionRef.current = optPlayer;
      }
      // Só recalcula solver da CPU quando ela não está no meio de uma rotação
      const optOpp = (!oppActiveAnimRef.current && oppMainPuzzleRef.current?.cubies)
        ? computeOptimalSolution(category, oppMainPuzzleRef.current.cubies)
        : null;
      if (optOpp) {
        lastOppStepsRef.current = optOpp.length;
      }
      const playerSteps = optPlayer ? optPlayer.length : playerSolutionRef.current.length;
      const oppSteps = optOpp
        ? optOpp.length
        : (Number.isFinite(lastOppStepsRef.current) ? lastOppStepsRef.current : oppSolutionRef.current.length);

      const pProg = computePuzzleProgress(mainPuzzleRef.current);
      const isAhead = !oppSolvedRef.current && playerSteps < oppSteps;
      const stepImproved = playerSteps < prevPlayerStepsRef.current;
      const progImproved = pProg > prevPlayerProgressRef.current + 0.015 || pProg > bestPlayerProgressRef.current + 0.025;
      prevPlayerStepsRef.current = playerSteps;
      prevPlayerProgressRef.current = pProg;
      if ((stepImproved || progImproved) && isAhead) {
        bestPlayerProgressRef.current = Math.max(bestPlayerProgressRef.current, pProg);
        coinDrops.triggerCoinDrop(1);
      }
    }
  }, [movesCount, mode, scrambled, timerRunning, checkIsSolved, computePuzzleProgress, coinDrops, elapsedMs, userData, category, tenantId, isPvp, onQuestComplete]);

  // CPU humana progressiva (Solo/Missão no modo Jogar Valendo): acompanha o nível do aluno sem ser apelona
  useEffect(() => {
    if (isPvp || mode !== 'play' || !scrambled || oppSolvedRef.current) return;
    let cancelled = false;
    let timerId = 0;

    let skillLevel = 1;
    try {
      skillLevel = Math.max(1, Math.min(8, Number(localStorage.getItem(`rubik_cpu_skill_${userData.uid}`) || '1')));
    } catch { skillLevel = 1; }

    const baseDelay = Math.max(3000, 7800 - skillLevel * 600);
    const mistakeChance = Math.max(0.12, 0.42 - skillLevel * 0.035);

    const stepCpu = () => {
      if (cancelled || oppSolvedRef.current) return;
      if (oppMoveQueueRef.current.length > 0 || oppActiveAnimRef.current) {
        timerId = window.setTimeout(stepCpu, 450);
        return;
      }
      if (oppSolutionRef.current.length === 0) return;

      // Hesitação humana ocasional (faz um movimento lateral e depois desfaz)
      if (oppSolutionRef.current.length > 2 && Math.random() < mistakeChance) {
        const pool = category === 'pyraminx' ? ['U', 'R', 'L', 'B'] : ['R', 'U', 'F', 'L'];
        const detour = pool[Math.floor(Math.random() * pool.length)];
        oppSolutionRef.current.unshift(invertMove(detour));
        oppMoveHistoryRef.current.push(detour);
        oppMoveQueueRef.current.push({ move: detour, durationMs: 280, recordMove: false });
      } else {
        const nextMv = oppSolutionRef.current.shift()!;
        oppMoveHistoryRef.current.push(nextMv);
        oppMoveQueueRef.current.push({ move: nextMv, durationMs: 260, recordMove: false });

        if (oppSolutionRef.current.length === 0) {
          window.setTimeout(() => {
            if (cancelled) return;
            oppSolvedRef.current = true;
            setTimerRunning(false);
            setScrambled(false);
            if (mainPuzzleRef.current?.cubies) {
              const opt = computeOptimalSolution(category, mainPuzzleRef.current.cubies);
              if (opt) playerSolutionRef.current = opt;
            }
            setOpponentWon(true);
            if (p2RigRef.current) triggerAvatarState(p2RigRef.current, 'celebrate', 2.4);
            if (p1RigRef.current) triggerAvatarState(p1RigRef.current, 'stunned', 1.6);
            setSolvedBanner(`${cpuMonsterName} resolveu o cubo primeiro! Tente terminar ou veja a solução guiada.`);
          }, 320);
          return;
        }
      }

      const jitter = Math.random() * 2200;
      timerId = window.setTimeout(stepCpu, baseDelay + jitter);
    };

    timerId = window.setTimeout(stepCpu, baseDelay + 4500);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [isPvp, mode, scrambled, category, userData.uid, cpuMonsterName]);

  // Monta cena única Three.js (Cubo Principal + Avatares + Mini Cubo Espelho na mão)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    const themeGroup = new THREE.Group();
    scene.add(themeGroup);
    populateThemedEnvironment(scene, themeGroup, resolveSceneTheme(battleBiome), -1.2);

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    if (playStateRef.current.mode === 'play') {
      camera.position.set(0, 2.0, 9.2);
    } else {
      camera.position.set(0, 1.8, 7.6);
    }
    camera.lookAt(0, 0.35, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.domElement.style.touchAction = 'none';
    el.appendChild(renderer.domElement);

    // Arrastar NO cubo gira a camada tocada (celular e mouse); arrastar FORA gira o cubo 3D para olhar ângulos.
    const raycaster = new THREE.Raycaster();
    let dragging = false;
    let lastPt = { x: 0, y: 0 };
    let swipeState: {
      startX: number;
      startY: number;
      hitLocalPos: THREE.Vector3;
      faceNormalLocal: THREE.Vector3;
      consumed: boolean;
    } | null = null;

    const projectVecToScreen = (worldOrigin: THREE.Vector3, worldDir: THREE.Vector3) => {
      const p0 = worldOrigin.clone().project(camera);
      const p1 = worldOrigin.clone().add(worldDir).project(camera);
      return new THREE.Vector2(
        (p1.x - p0.x) * (el.clientWidth * 0.5),
        -(p1.y - p0.y) * (el.clientHeight * 0.5)
      );
    };

    const resolveSwipeMove = (
      puzzle: { root: THREE.Group; cubies: CubieRecord[] },
      hitLocalPos: THREE.Vector3,
      faceNormalLocal: THREE.Vector3,
      dx: number,
      dy: number
    ): string | null => {
      const rootQuat = puzzle.root.getWorldQuaternion(new THREE.Quaternion());
      const worldOrigin = puzzle.root.getWorldPosition(new THREE.Vector3());
      const swipe2D = new THREE.Vector2(dx, dy);
      if (swipe2D.lengthSq() < 1) return null;
      swipe2D.normalize();

      if (category === 'pyraminx') {
        const axes = getPyraminxAxes();
        const R = MAIN_UNIT * 1.75;
        let bestMoveBase: string | null = null;
        let bestAlign = 0;

        (Object.keys(axes) as (keyof typeof axes)[]).forEach(k => {
          const ax = axes[k];
          if (Math.abs(ax.dot(faceNormalLocal)) > 0.85) return;
          const tangentLocal = new THREE.Vector3().crossVectors(ax, faceNormalLocal);
          if (tangentLocal.lengthSq() < 0.01) return;
          tangentLocal.normalize();
          const tangentScreen = projectVecToScreen(worldOrigin, tangentLocal.clone().applyQuaternion(rootQuat));
          if (tangentScreen.lengthSq() < 1e-4) return;
          const align = swipe2D.dot(tangentScreen.normalize());
          if (Math.abs(align) > Math.abs(bestAlign)) {
            bestAlign = align;
            const d = hitLocalPos.dot(ax);
            if (d >= 0.05 * R) {
              bestMoveBase = d > 0.42 * R ? k.toLowerCase() : k;
            } else {
              // Camada oposta (base plana), independente de qual lado do Pyraminx está virado para cima/baixo
              bestMoveBase = k === 'U' ? 'Y' : `Y${k}`;
            }
          }
        });

        if (!bestMoveBase || Math.abs(bestAlign) < 0.48) return null;
        return bestAlign >= 0 ? `${bestMoveBase}'` : bestMoveBase;
      }

      // 3x3 e 2x2: identifica eixo tangente na face mais alinhado ao gesto do usuário
      const nAbs = [
        Math.abs(faceNormalLocal.x),
        Math.abs(faceNormalLocal.y),
        Math.abs(faceNormalLocal.z),
      ];
      const normalIdx = nAbs[0] >= nAbs[1] && nAbs[0] >= nAbs[2] ? 0 : nAbs[1] >= nAbs[2] ? 1 : 2;
      const nVec = new THREE.Vector3(
        normalIdx === 0 ? Math.sign(faceNormalLocal.x) || 1 : 0,
        normalIdx === 1 ? Math.sign(faceNormalLocal.y) || 1 : 0,
        normalIdx === 2 ? Math.sign(faceNormalLocal.z) || 1 : 0
      );

      const candAxes: THREE.Vector3[] = [];
      if (normalIdx !== 0) candAxes.push(new THREE.Vector3(1, 0, 0));
      if (normalIdx !== 1) candAxes.push(new THREE.Vector3(0, 1, 0));
      if (normalIdx !== 2) candAxes.push(new THREE.Vector3(0, 0, 1));

      let bestTan = candAxes[0];
      let bestDotVal = 0;
      for (const tan of candAxes) {
        const scr = projectVecToScreen(worldOrigin, tan.clone().applyQuaternion(rootQuat));
        if (scr.lengthSq() < 1e-4) continue;
        const d = swipe2D.dot(scr.normalize());
        if (Math.abs(d) > Math.abs(bestDotVal)) {
          bestDotVal = d;
          bestTan = tan;
        }
      }
      if (Math.abs(bestDotVal) < 0.48) return null;

      const swipeDirLocal = bestTan.clone().multiplyScalar(bestDotVal >= 0 ? 1 : -1);
      const rotAxisLocal = new THREE.Vector3().crossVectors(nVec, swipeDirLocal);
      const rx = Math.round(rotAxisLocal.x);
      const ry = Math.round(rotAxisLocal.y);
      const rz = Math.round(rotAxisLocal.z);

      const midThreshold = category === '3x3' ? MAIN_UNIT * 0.5 : 0;
      let faceLetter: 'R' | 'L' | 'U' | 'D' | 'F' | 'B' | 'M' | 'E' | 'S' = 'U';
      let faceAxisSign = 1;
      if (rx !== 0) {
        if (midThreshold > 0 && Math.abs(hitLocalPos.x) < midThreshold) {
          faceLetter = 'M';
          faceAxisSign = rx;
        } else {
          faceLetter = hitLocalPos.x >= 0 ? 'R' : 'L';
          faceAxisSign = faceLetter === 'R' ? rx : -rx;
        }
      } else if (ry !== 0) {
        if (midThreshold > 0 && Math.abs(hitLocalPos.y) < midThreshold) {
          faceLetter = 'E';
          faceAxisSign = ry;
        } else {
          faceLetter = hitLocalPos.y >= 0 ? 'U' : 'D';
          faceAxisSign = faceLetter === 'U' ? ry : -ry;
        }
      } else if (rz !== 0) {
        if (midThreshold > 0 && Math.abs(hitLocalPos.z) < midThreshold) {
          faceLetter = 'S';
          faceAxisSign = rz;
        } else {
          faceLetter = hitLocalPos.z >= 0 ? 'F' : 'B';
          faceAxisSign = faceLetter === 'F' ? rz : -rz;
        }
      } else {
        return null;
      }

      // Em getMoveSpec: prime=true => angle > 0 (+90°), prime=false => angle < 0 (-90°)
      return faceAxisSign >= 0 ? `${faceLetter}'` : faceLetter;
    };

    const onPointerDown = (e: PointerEvent) => {
      lastPt = { x: e.clientX, y: e.clientY };
      swipeState = null;

      // Botão direito do mouse ou modo "Girar Cubo" sempre gira o cubo inteiro em 3D
      if (e.button === 2 || dragModeRef.current === 'rotate') {
        dragging = true;
        return;
      }

      const puzzle = mainPuzzleRef.current;
      if (puzzle && !activeAnimRef.current && moveQueueRef.current.length === 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObject(puzzle.root, true);
        if (hits.length > 0 && hits[0].face) {
          const hit = hits[0];
          const hitLocalPos = puzzle.root.worldToLocal(hit.point.clone());
          const objWorldQuat = hit.object.getWorldQuaternion(new THREE.Quaternion());
          const rootWorldQuat = puzzle.root.getWorldQuaternion(new THREE.Quaternion());
          const faceNormalLocal = hit.face.normal
            .clone()
            .applyQuaternion(objWorldQuat)
            .applyQuaternion(rootWorldQuat.clone().invert())
            .normalize();
          swipeState = {
            startX: e.clientX,
            startY: e.clientY,
            hitLocalPos,
            faceNormalLocal,
            consumed: false,
          };
          dragging = false;
          return;
        }
      }
      dragging = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (swipeState && !swipeState.consumed) {
        const sdx = e.clientX - swipeState.startX;
        const sdy = e.clientY - swipeState.startY;
        if (Math.hypot(sdx, sdy) >= 28) {
          swipeState.consumed = true;
          const puzzle = mainPuzzleRef.current;
          if (puzzle) {
            const mv = resolveSwipeMove(puzzle, swipeState.hitLocalPos, swipeState.faceNormalLocal, sdx, sdy);
            if (mv) executeMoveRef.current(mv, true);
          }
        }
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastPt.x;
      const dy = e.clientY - lastPt.y;
      lastPt = { x: e.clientX, y: e.clientY };
      const target = mainPuzzleRef.current?.root;
      const mirrorMini = miniPuzzleRef.current?.root;
      if (target) {
        const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * 0.014);
        const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * 0.014);
        target.quaternion.premultiply(qYaw).premultiply(qPitch).normalize();
        if (mirrorMini) {
          mirrorMini.quaternion.copy(target.quaternion);
        }
      }
    };
    const onPointerUp = () => { dragging = false; swipeState = null; };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    scene.add(new THREE.HemisphereLight('#ffffff', '#1e293b', 1.1));
    const dir = new THREE.DirectionalLight('#ffffff', 1.2);
    dir.position.set(5, 10, 7);
    scene.add(dir);

    const MAIN_UNIT = 0.76;
    const MINI_UNIT = 0.14;

    // Cubo Principal do Jogador 1
    const mainPuzzle = buildPuzzleGroup(category, MAIN_UNIT);
    mainPuzzle.root.position.set(playStateRef.current.mode === 'play' ? -2.15 : 0, 0.5, 0);
    mainPuzzle.root.rotation.set(0.32, -0.55, 0);
    scene.add(mainPuzzle.root);
    mainPuzzleRef.current = mainPuzzle;

    // Cubo Principal do Oponente (visível no modo Jogar Valendo)
    const oppMainPuzzle = buildPuzzleGroup(category, MAIN_UNIT);
    oppMainPuzzle.root.position.set(2.15, 0.5, 0);
    oppMainPuzzle.root.rotation.set(0.32, 0.55, 0);
    oppMainPuzzle.root.visible = playStateRef.current.mode === 'play';
    scene.add(oppMainPuzzle.root);
    oppMainPuzzleRef.current = oppMainPuzzle;

    // Seta 3D de Tutorial
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1.6, 0.5, 0), 1.4, 0xfacc15, 0.35, 0.25);
    arrow.visible = false;
    scene.add(arrow);
    arrowRef.current = arrow;

    // Avatar Real Jogador 1 (Esquerda) segurando Mini Cubo Espelho com as DUAS mãos fechadas nele!
    let disposed = false;
    const miniPuzzle = buildPuzzleGroup(category, MINI_UNIT);
    miniPuzzle.root.position.set(0, 1.15, 0.54);
    miniPuzzle.root.rotation.set(0.22, -0.25, 0);
    miniPuzzleRef.current = miniPuzzle;

    const oppMiniPuzzle = buildPuzzleGroup(category, MINI_UNIT);
    oppMiniPuzzle.root.position.set(0, 1.15, 0.54);
    oppMiniPuzzle.root.rotation.set(0.22, 0.25, 0);
    oppMiniPuzzleRef.current = oppMiniPuzzle;

    const p1Shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 24),
      new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    p1Shadow.rotation.x = -Math.PI / 2;
    p1Shadow.position.set(-4.8, -1.19, 0.4);
    scene.add(p1Shadow);

    const p2Shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 24),
      new THREE.MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    p2Shadow.rotation.x = -Math.PI / 2;
    p2Shadow.position.set(4.8, -1.19, 0.4);
    p2Shadow.visible = playStateRef.current.mode === 'play' || isPvp;
    scene.add(p2Shadow);
    p2ShadowRef.current = p2Shadow;

    loadRealPlayerAvatarRig(userDataRef.current, 2.25, false).then(p1Rig => {
      if (disposed) return;
      p1Rig.basePosition.set(-4.8, -1.2, 0.4);
      p1Rig.group.position.copy(p1Rig.basePosition);
      p1Rig.group.rotation.y = Math.PI / 5;
      if (p1Rig.leftArm) { p1Rig.leftArm.rotation.x = -1.05; p1Rig.leftArm.rotation.z = -0.38; }
      if (p1Rig.rightArm) { p1Rig.rightArm.rotation.x = -1.05; p1Rig.rightArm.rotation.z = 0.38; }
      p1Rig.group.add(miniPuzzle.root);
      const l1 = createFloatingLabelSprite(formatAvatarDisplayName(userDataRef.current), undefined, '#38bdf8');
      l1.position.set(-4.8, 1.55, 0.4);
      scene.add(l1);
      p1LabelRef.current = l1;
      scene.add(p1Rig.group);
      p1RigRef.current = p1Rig;
    });

    // Oponente: PvP = outro jogador; Solo/Missão = Monstro configurado ou aleatório
    if (isPvp) {
      const p2Rig = buildSingleSceneAvatar(opponentAvatar || { shirtColor: '#dc2626' }, 2.25);
      p2Rig.basePosition.set(4.8, -1.2, 0.4);
      p2Rig.group.position.copy(p2Rig.basePosition);
      p2Rig.group.rotation.y = -Math.PI / 5;
      if (p2Rig.leftArm) { p2Rig.leftArm.rotation.x = -1.05; p2Rig.leftArm.rotation.z = -0.38; }
      if (p2Rig.rightArm) { p2Rig.rightArm.rotation.x = -1.05; p2Rig.rightArm.rotation.z = 0.38; }
      p2Rig.group.add(oppMiniPuzzle.root);
      const l2 = createFloatingLabelSprite(opponentName || 'Jogador 2', undefined, '#f87171');
      l2.position.set(4.8, 1.55, 0.4);
      l2.visible = playStateRef.current.mode === 'play' || isPvp;
      scene.add(l2);
      p2LabelRef.current = l2;
      scene.add(p2Rig.group);
      p2RigRef.current = p2Rig;
    } else {
      p2RigRef.current = null;
      fetchMissionOrRandomMonsters(questId, 1).then(async monsters => {
        if (disposed || !monsters[0]) return;
        setCpuMonsterName(monsters[0].name);
        const mRig = await loadMonsterRig(monsters[0], 2.25);
        if (disposed) return;
        mRig.basePosition.set(4.8, -1.2, 0.4);
        mRig.group.position.copy(mRig.basePosition);
        mRig.group.rotation.y = -Math.PI / 5;
        mRig.group.visible = playStateRef.current.mode === 'play';
        if (!mRig.rightArm) {
          // Monstro sem braços articulados (ex: Slime ou GLB sem ossos):
          // apoia o mini cubo em um pedestal FIXO no chão da cena (não dentro de mRig.group) para não pular na comemoração
          const dist = 1.32;
          const rotY = -Math.PI / 5;
          const px = 4.8 + Math.sin(rotY) * dist;
          const pz = 0.4 + Math.cos(rotY) * dist;
          const stand = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.22, 0.48, 12),
            new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.7 })
          );
          stand.position.set(px, -1.2 + 0.24, pz);
          stand.visible = playStateRef.current.mode === 'play';
          scene.add(stand);
          oppStandRef.current = stand;

          oppMiniPuzzle.root.position.set(px, -1.2 + 0.72, pz);
          oppMiniPuzzle.root.rotation.set(0.22, rotY + 0.25, 0);
          oppMiniPuzzle.root.visible = playStateRef.current.mode === 'play';
          scene.add(oppMiniPuzzle.root);
        } else {
          if (mRig.leftArm) { mRig.leftArm.rotation.x = -1.05; mRig.leftArm.rotation.z = -0.38; }
          if (mRig.rightArm) { mRig.rightArm.rotation.x = -1.05; mRig.rightArm.rotation.z = 0.38; }
          mRig.group.add(oppMiniPuzzle.root);
        }
        const l2 = createFloatingLabelSprite(monsters[0].name, undefined, '#f87171');
        l2.position.set(4.8, 1.55, 0.4);
        l2.visible = playStateRef.current.mode === 'play';
        scene.add(l2);
        p2LabelRef.current = l2;
        scene.add(mRig.group);
        p2RigRef.current = mRig;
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
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      // Processa fila de rotações suaves em 3D (Cubo principal + Mini cubo espelho do Jogador 1)
      if (!activeAnimRef.current && moveQueueRef.current.length > 0 && mainPuzzleRef.current) {
        const nextItem = moveQueueRef.current.shift()!;
        const mainP = mainPuzzleRef.current;
        const miniP = miniPuzzleRef.current;
        const mainSpec = getMoveSpec(mainP, nextItem.move, MAIN_UNIT);
        const mainPivot = new THREE.Group();
        mainP.root.add(mainPivot);
        mainSpec.selected.forEach(c => mainPivot.attach(c.mesh));

        let miniPivot: THREE.Group | null = null;
        let miniSelected: CubieRecord[] = [];
        if (miniP) {
          const miniSpec = getMoveSpec(miniP, nextItem.move, MINI_UNIT);
          miniPivot = new THREE.Group();
          miniP.root.add(miniPivot);
          miniSpec.selected.forEach(c => miniPivot!.attach(c.mesh));
          miniSelected = miniSpec.selected;
        }

        if (nextItem.recordMove) {
          const ps = playStateRef.current;
          if (ps.mode === 'play' && ps.scrambled && !ps.timerRunning && startTimeRef.current === null) {
            startTimeRef.current = Date.now();
            setTimerRunning(true);
          }
          setMoveHistory(prev => [...prev, nextItem.move]);
        }

        activeAnimRef.current = {
          axis: mainSpec.axis,
          angle: mainSpec.angle,
          durationMs: nextItem.durationMs,
          elapsedMs: 0,
          recordMove: nextItem.recordMove,
          mainPivot,
          mainCubies: mainSpec.selected,
          miniPivot,
          miniCubies: miniSelected,
        };
      }

      if (activeAnimRef.current) {
        const anim = activeAnimRef.current;
        anim.elapsedMs += dt * 1000;
        const t = Math.min(1, anim.elapsedMs / Math.max(1, anim.durationMs));
        const eased = 1 - Math.pow(1 - t, 3);
        const curAngle = anim.angle * eased;
        anim.mainPivot.setRotationFromAxisAngle(anim.axis, curAngle);
        if (anim.miniPivot) anim.miniPivot.setRotationFromAxisAngle(anim.axis, curAngle);

        if (t >= 1) {
          const mainP = mainPuzzleRef.current;
          if (mainP) {
            anim.mainCubies.forEach(c => {
              mainP.root.attach(c.mesh);
              c.gx = Math.round((c.mesh.position.x / MAIN_UNIT) * 2) / 2;
              c.gy = Math.round((c.mesh.position.y / MAIN_UNIT) * 2) / 2;
              c.gz = Math.round((c.mesh.position.z / MAIN_UNIT) * 2) / 2;
            });
            mainP.root.remove(anim.mainPivot);
          }
          const miniP = miniPuzzleRef.current;
          if (miniP && anim.miniPivot) {
            anim.miniCubies.forEach(c => {
              miniP.root.attach(c.mesh);
              c.gx = Math.round((c.mesh.position.x / MINI_UNIT) * 2) / 2;
              c.gy = Math.round((c.mesh.position.y / MINI_UNIT) * 2) / 2;
              c.gz = Math.round((c.mesh.position.z / MINI_UNIT) * 2) / 2;
            });
            miniP.root.remove(anim.miniPivot);
          }
          const wasRecorded = anim.recordMove;
          activeAnimRef.current = null;
          if (wasRecorded) {
            setMovesCount(c => c + 1);
          } else if (moveQueueRef.current.length === 0) {
            setSolutionVersion(v => v + 1);
          }
        }
      }

      // Processa fila de rotações suaves em 3D (Cubo grande + Mini cubo espelho do Oponente)
      if (!oppActiveAnimRef.current && oppMoveQueueRef.current.length > 0 && oppMainPuzzleRef.current) {
        const nextItem = oppMoveQueueRef.current.shift()!;
        const oppMainP = oppMainPuzzleRef.current;
        const oppMiniP = oppMiniPuzzleRef.current;
        const mainSpec = getMoveSpec(oppMainP, nextItem.move, MAIN_UNIT);
        const mainPivot = new THREE.Group();
        oppMainP.root.add(mainPivot);
        mainSpec.selected.forEach(c => mainPivot.attach(c.mesh));

        let miniPivot: THREE.Group | null = null;
        let miniSelected: CubieRecord[] = [];
        if (oppMiniP) {
          const miniSpec = getMoveSpec(oppMiniP, nextItem.move, MINI_UNIT);
          miniPivot = new THREE.Group();
          oppMiniP.root.add(miniPivot);
          miniSpec.selected.forEach(c => miniPivot!.attach(c.mesh));
          miniSelected = miniSpec.selected;
        }

        oppActiveAnimRef.current = {
          axis: mainSpec.axis,
          angle: mainSpec.angle,
          durationMs: nextItem.durationMs,
          elapsedMs: 0,
          mainPivot,
          mainCubies: mainSpec.selected,
          miniPivot,
          miniCubies: miniSelected,
        };
      }

      if (oppActiveAnimRef.current) {
        const anim = oppActiveAnimRef.current;
        anim.elapsedMs += dt * 1000;
        const t = Math.min(1, anim.elapsedMs / Math.max(1, anim.durationMs));
        const eased = 1 - Math.pow(1 - t, 3);
        const curAngle = anim.angle * eased;
        anim.mainPivot.setRotationFromAxisAngle(anim.axis, curAngle);
        if (anim.miniPivot) anim.miniPivot.setRotationFromAxisAngle(anim.axis, curAngle);

        if (t >= 1) {
          const oppMainP = oppMainPuzzleRef.current;
          if (oppMainP) {
            anim.mainCubies.forEach(c => {
              oppMainP.root.attach(c.mesh);
              c.gx = Math.round((c.mesh.position.x / MAIN_UNIT) * 2) / 2;
              c.gy = Math.round((c.mesh.position.y / MAIN_UNIT) * 2) / 2;
              c.gz = Math.round((c.mesh.position.z / MAIN_UNIT) * 2) / 2;
            });
            oppMainP.root.remove(anim.mainPivot);
          }
          const oppMiniP = oppMiniPuzzleRef.current;
          if (oppMiniP && anim.miniPivot) {
            anim.miniCubies.forEach(c => {
              oppMiniP.root.attach(c.mesh);
              c.gx = Math.round((c.mesh.position.x / MINI_UNIT) * 2) / 2;
              c.gy = Math.round((c.mesh.position.y / MINI_UNIT) * 2) / 2;
              c.gz = Math.round((c.mesh.position.z / MINI_UNIT) * 2) / 2;
            });
            oppMainP?.root.remove(anim.miniPivot);
            oppMiniP.root.remove(anim.miniPivot);
          }
          oppActiveAnimRef.current = null;
          if (oppMoveQueueRef.current.length === 0) {
            setSolutionVersion(v => v + 1);
          }
        }
      }

      if (p1RigRef.current) {
        updateAvatarRigAnimation(p1RigRef.current, dt, elapsed);
        if (p1RigRef.current.state === 'idle') {
          const anim = activeAnimRef.current;
          const handWave = anim ? Math.sin(Math.min(1, anim.elapsedMs / Math.max(1, anim.durationMs)) * Math.PI) : 0;
          if (p1RigRef.current.leftArm) {
            p1RigRef.current.leftArm.rotation.x = -1.05 + handWave * 0.26;
            p1RigRef.current.leftArm.rotation.z = -0.38 - handWave * 0.08;
          }
          if (p1RigRef.current.rightArm) {
            p1RigRef.current.rightArm.rotation.x = -1.05 - handWave * 0.26;
            p1RigRef.current.rightArm.rotation.z = 0.38 + handWave * 0.08;
          }
        }
      }
      if (p2RigRef.current) {
        updateAvatarRigAnimation(p2RigRef.current, dt, elapsed);
        if (p2RigRef.current.state === 'idle') {
          const anim = oppActiveAnimRef.current;
          const handWave = anim ? Math.sin(Math.min(1, anim.elapsedMs / Math.max(1, anim.durationMs)) * Math.PI) : 0;
          if (p2RigRef.current.leftArm) {
            p2RigRef.current.leftArm.rotation.x = -1.05 + handWave * 0.26;
            p2RigRef.current.leftArm.rotation.z = -0.38 - handWave * 0.08;
          }
          if (p2RigRef.current.rightArm) {
            p2RigRef.current.rightArm.rotation.x = -1.05 - handWave * 0.26;
            p2RigRef.current.rightArm.rotation.z = 0.38 + handWave * 0.08;
          }
        }
      }
      spectatorRigsRef.current.forEach(sRig => {
        updateAvatarRigAnimation(sRig, dt, elapsed);
      });
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      moveQueueRef.current = [];
      oppMoveQueueRef.current = [];
      activeAnimRef.current = null;
      oppActiveAnimRef.current = null;
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.dispose();
      spectatorRigsRef.current.clear();
      sceneRef.current = null;
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [category, isPvp, questId, userData.uid, battleBiome, getMoveSpec]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;
    spectators.forEach(async (sp, i) => {
      if (!sp?.uid || spectatorRigsRef.current.has(sp.uid)) return;
      const idx = spectatorRigsRef.current.size + i;
      const slotX = ((idx % 5) - 2) * 1.9;
      const rig = await loadRealPlayerAvatarRig(
        { uid: sp.uid, name: sp.name || 'Espectador', avatarConfig: sp.avatarConfig } as any,
        2.0,
        true
      );
      if (cancelled || !sceneRef.current || spectatorRigsRef.current.has(sp.uid)) return;
      rig.basePosition.set(slotX, -1.2, -4.2);
      rig.group.position.copy(rig.basePosition);
      rig.group.rotation.y = 0;
      sceneRef.current.add(rig.group);
      spectatorRigsRef.current.set(sp.uid, rig);
    });
    return () => {
      cancelled = true;
    };
  }, [spectators]);

  // Ajusta layout Tutorial (1 cubo no centro, só o jogador) vs Jogar Valendo (2 cubos + 2 minis + oponente)
  useEffect(() => {
    const mainP = mainPuzzleRef.current;
    const oppP = oppMainPuzzleRef.current;
    const p2 = p2RigRef.current;
    const cam = cameraRef.current;

    if (mode === 'tutorial') {
      if (mainP) mainP.root.position.set(0, 0.5, 0);
      if (oppP) oppP.root.visible = false;
      if (p2) p2.group.visible = isPvp;
      if (oppStandRef.current) oppStandRef.current.visible = false;
      if (oppMiniPuzzleRef.current) oppMiniPuzzleRef.current.root.visible = isPvp;
      if (p2LabelRef.current) p2LabelRef.current.visible = isPvp;
      if (p2ShadowRef.current) p2ShadowRef.current.visible = isPvp;
      if (cam) { cam.position.set(0, 1.8, 7.6); cam.lookAt(0, 0.35, 0); }
    } else {
      if (mainP) mainP.root.position.set(-2.15, 0.5, 0);
      if (oppP) oppP.root.visible = true;
      if (p2) p2.group.visible = true;
      if (oppStandRef.current) oppStandRef.current.visible = true;
      if (oppMiniPuzzleRef.current) oppMiniPuzzleRef.current.root.visible = true;
      if (p2LabelRef.current) p2LabelRef.current.visible = true;
      if (p2ShadowRef.current) p2ShadowRef.current.visible = true;
      if (cam) { cam.position.set(0, 2.0, 9.2); cam.lookAt(0, 0.35, 0); }
    }
  }, [mode, isPvp, cpuMonsterName, category, battleBiome, getMoveSpec]);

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

  // Execução passo a passo da solução guiada (apenas quando o jogador clica explicitamente no botão)
  useEffect(() => {
    if (!autoSolving || autoSolveQueue.length === 0) return;
    if (autoSolveStepIdx >= autoSolveQueue.length) {
      const doneTimer = window.setTimeout(() => {
        setAutoSolving(false);
        setActiveHighlightMove(null);
        setOpponentWon(false);
        playerSolutionRef.current = [];
        setSolvedBanner('✅ Cubo resolvido passo a passo!');
      }, 450);
      return () => window.clearTimeout(doneTimer);
    }

    const mv = autoSolveQueue[autoSolveStepIdx];
    setActiveHighlightMove(mv);
    executeMoveRef.current(mv, false);
    const t = window.setTimeout(() => {
      setAutoSolveStepIdx(i => i + 1);
    }, 680);
    return () => window.clearTimeout(t);
  }, [autoSolving, autoSolveQueue, autoSolveStepIdx]);

  const handleStartGuidedSolve = () => {
    if (autoSolving) return;
    if (mainPuzzleRef.current?.cubies) {
      const opt = computeOptimalSolution(category, mainPuzzleRef.current.cubies);
      if (opt) playerSolutionRef.current = opt;
    }
    if (playerSolutionRef.current.length === 0) return;
    setOpponentWon(false);
    setAutoSolveQueue([...playerSolutionRef.current]);
    setAutoSolveStepIdx(0);
    setAutoSolving(true);
    setSolvedBanner('');
  };

  const handleScramble = () => {
    onMatchStart?.();
    const pool = category === 'pyraminx' ? ['U', "U'", 'R', "R'", 'L', "L'", 'B', "B'"] : ['R', "R'", 'U', "U'", 'F', "F'", 'L', "L'"];
    setSolvedBanner('');
    setOpponentWon(false);
    setAutoSolving(false);
    setAutoSolveQueue([]);
    setActiveHighlightMove(null);
    setMovesCount(0);
    setElapsedMs(0);
    setTimerRunning(false);
    startTimeRef.current = null;
    oppSolvedRef.current = false;
    lastDropMoveRef.current = 0;
    prevPlayerStepsRef.current = Infinity;
    lastOppStepsRef.current = Infinity;
    prevPlayerProgressRef.current = 0;
    bestPlayerProgressRef.current = 0;

    const seq: string[] = [];
    for (let i = 0; i < 10; i++) {
      const m = pool[Math.floor(Math.random() * pool.length)];
      seq.push(m);
      moveQueueRef.current.push({ move: m, durationMs: 80, recordMove: false });
      oppMoveQueueRef.current.push({ move: m, durationMs: 80, recordMove: false });
    }
    const rev = [...seq].reverse().map(invertMove);
    scrambleSeqRef.current = seq;
    oppMoveHistoryRef.current = [];
    oppSolutionRef.current = [...rev];
    playerSolutionRef.current = [...rev];
    setScrambled(true);
  };

  const resetPuzzleToSolved = useCallback((puzzleRef: React.MutableRefObject<{ root: THREE.Group; cubies: CubieRecord[] } | null>, unitSize: number) => {
    const p = puzzleRef.current;
    if (!p) return;
    while (p.root.children.length > 0) p.root.remove(p.root.children[0]);
    const fresh = buildPuzzleGroup(category, unitSize);
    while (fresh.root.children.length > 0) {
      p.root.add(fresh.root.children[0]);
    }
    p.cubies = fresh.cubies;
  }, [category]);

  const handleSolveInstantReset = () => {
    moveQueueRef.current = [];
    oppMoveQueueRef.current = [];
    activeAnimRef.current = null;
    oppActiveAnimRef.current = null;
    const mainUnit = mode === 'tutorial' ? 0.76 : 0.76;
    resetPuzzleToSolved(mainPuzzleRef, mainUnit);
    resetPuzzleToSolved(miniPuzzleRef, 0.14);
    resetPuzzleToSolved(oppMainPuzzleRef, mainUnit);
    resetPuzzleToSolved(oppMiniPuzzleRef, 0.14);
    oppSolutionRef.current = [];
    playerSolutionRef.current = [];
    oppSolvedRef.current = false;
    lastDropMoveRef.current = 0;
    prevPlayerStepsRef.current = Infinity;
    lastOppStepsRef.current = Infinity;
    prevPlayerProgressRef.current = 0;
    bestPlayerProgressRef.current = 0;
    coinDrops.clearCoins();
    setMoveHistory([]);
    setMovesCount(0);
    setElapsedMs(0);
    setTimerRunning(false);
    setScrambled(false);
    setOpponentWon(false);
    setAutoSolving(false);
    setAutoSolveQueue([]);
    setActiveHighlightMove(null);
    playerSolutionRef.current = [];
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
        ? ['U', "U'", 'R', "R'", 'L', "L'", 'B', "B'", 'Y', "Y'", 'u', "u'", 'r', "r'", 'l', "l'", 'b', "b'"]
        : ['R', "R'", 'L', "L'", 'U', "U'", 'D', "D'", 'F', "F'", 'B', "B'"],
    [category]
  );

  const debugAdminData = useMemo(() => {
    if (!showAdminDebug || (userData?.role !== 'admin' && userData?.role !== 'superadmin')) return null;
    const playerBusy = !!(activeAnimRef.current || moveQueueRef.current.length > 0);
    const oppBusy = !!(oppActiveAnimRef.current || oppMoveQueueRef.current.length > 0);
    const optPlayer = (!playerBusy && mainPuzzleRef.current?.cubies)
      ? computeOptimalSolution(category, mainPuzzleRef.current.cubies)
      : null;
    const optOpp = (!oppBusy && oppMainPuzzleRef.current?.cubies)
      ? computeOptimalSolution(category, oppMainPuzzleRef.current.cubies)
      : null;
    const playerSteps = optPlayer ? optPlayer.length : playerSolutionRef.current.length;
    const oppSteps = optOpp
      ? optOpp.length
      : (Number.isFinite(lastOppStepsRef.current) ? lastOppStepsRef.current : oppSolutionRef.current.length);
    const isAhead = !oppSolvedRef.current && playerSteps < oppSteps;
    return { playerSteps, oppSteps, isAhead };
  }, [showAdminDebug, userData?.role, category, movesCount, scrambled, solutionVersion, oppMoveHistoryRef.current.length]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', background: 'var(--bg-primary, #0f172a)', overflow: 'hidden', color: 'var(--text-primary)' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <LandscapeGuard />
      <ArenaDroppedCoins
        droppedCoins={coinDrops.droppedCoins}
        collectPopups={coinDrops.collectPopups}
        activeCoinImageUrl={coinDrops.activeCoinImageUrl}
        onCollect={coinDrops.collectCoin}
      />

      {/* Barra Superior */}
      <div style={{ position: 'fixed', top: '14px', left: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', zIndex: 10 }}>
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <button onClick={requestExit} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
            ← Sair
          </button>

          {(['3x3', '2x2', 'pyraminx'] as RubikCategory[])
            .filter(cat => !lockedCategory || lockedCategory === cat)
            .map(cat => {
            const disabled = !!lockedCategory && lockedCategory !== cat;
            return (
              <button
                key={cat}
                disabled={disabled}
                onClick={() => {
                  setCategory(cat);
                  onCategoryChange?.(cat);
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
                  background: category === cat ? '#a855f7' : 'var(--bg-panel)',
                  backdropFilter: 'blur(8px)',
                  color: category === cat ? '#fff' : 'var(--text-primary)',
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

        {/* Recorde no topo ao centro (estilo fliperama) */}
        {topRecord && (
          <div style={{ padding: '0.32rem 0.95rem', borderRadius: '999px', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid var(--gold-primary)', color: 'var(--text-primary)', fontWeight: 900, fontSize: '0.76rem', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.4rem', boxShadow: '0 2px 10px rgba(251,191,36,0.18)' }}>
            <Trophy size={14} color="var(--gold-primary)" /> RECORDE ({category === 'pyraminx' ? 'Pyraminx' : category}): {topRecord.studentName} • {formatStopwatchMs(topRecord.bestTimeMs)}
          </div>
        )}

        {/* Cronômetro + Modo Tutorial/Valendo */}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {!(mode === 'play' && (scrambled || timerRunning)) && (
            <div key="top-mode-buttons" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button
                onClick={() => { setMode('tutorial'); setTimerRunning(false); }}
                className="login-btn"
                style={{ padding: '0.5rem 0.9rem', background: mode === 'tutorial' ? 'var(--gold-primary)' : 'var(--bg-panel)', backdropFilter: 'blur(8px)', color: mode === 'tutorial' ? 'var(--text-on-gold, #000)' : 'var(--text-primary)', border: '1px solid var(--gold-primary)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <BookOpen size={15} /> <span>Tutorial</span>
              </button>
              <button
                onClick={() => {
                  setMode('play');
                  if (!scrambled && moveQueueRef.current.length === 0) {
                    handleScramble();
                  }
                }}
                className="login-btn"
                style={{ padding: '0.5rem 0.9rem', background: mode === 'play' ? '#22c55e' : 'var(--bg-panel)', backdropFilter: 'blur(8px)', color: mode === 'play' ? '#000' : 'var(--accent-green, #16a34a)', border: '1px solid rgba(34,197,94,0.55)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <Play size={15} /> <span>Jogar Valendo</span>
              </button>
            </div>
          )}
          {hasMusic && (
            <button onClick={toggleMute} className="login-btn" style={{ padding: '0.5rem 0.75rem', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid var(--border-glass)', color: muted ? 'var(--text-secondary)' : 'var(--gold-primary)', display: 'flex', alignItems: 'center', gap: '0.3rem' }} title={muted ? 'Ativar música' : 'Silenciar música'}>
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          )}
          <div style={{ padding: '0.5rem 0.95rem', borderRadius: '10px', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'monospace', fontSize: '1rem' }}>
            <Timer size={16} color="var(--gold-primary)" /> {formatStopwatchMs(elapsedMs)}
          </div>
          <button onClick={openRankingModal} className="login-btn" style={{ padding: '0.5rem 0.9rem', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid var(--gold-primary)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}>
            <Trophy size={15} color="var(--gold-primary)" /> Top 10 ({category})
          </button>
        </div>
      </div>

      {isPvp && (
        <div style={{ position: 'fixed', top: '66px', right: '16px', padding: '0.4rem 0.85rem', borderRadius: '999px', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '1px solid #a855f7', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', zIndex: 10 }}>
          <Users size={14} color="#a855f7" /> Duelo {category.toUpperCase()} vs {opponentName || 'Desafiante'}
        </div>
      )}

      {/* Painel do Tutorial */}
      {mode === 'tutorial' && (
        <div
          key={`tutorial-panel-${category}`}
          className="glass-panel"
          style={{
            position: 'fixed',
            left: isCompactScreen ? '10px' : '16px',
            top: isCompactScreen ? '62px' : undefined,
            bottom: isCompactScreen ? undefined : '84px',
            maxWidth: isCompactScreen ? '245px' : '390px',
            padding: isCompactScreen ? '0.6rem 0.75rem' : '1rem',
            border: '1px solid var(--gold-primary)',
            background: 'var(--bg-panel)',
            color: 'var(--text-primary)',
            backdropFilter: 'blur(10px)',
            zIndex: 12,
          }}
        >
          <div style={{ fontSize: isCompactScreen ? '0.64rem' : '0.75rem', color: 'var(--gold-primary)', fontWeight: 'bold' }}>
            <span>TUTORIAL {category.toUpperCase()} • {tutStep + 1}/{steps.length}</span>
          </div>
          <h4 style={{ margin: '0.2rem 0 0.3rem 0', color: 'var(--text-primary)', fontSize: isCompactScreen ? '0.84rem' : '1rem' }}><span>{currentStep.title}</span></h4>
          <p style={{ margin: 0, fontSize: isCompactScreen ? '0.72rem' : '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.38 }}><span>{currentStep.text}</span></p>
          <div style={{ display: 'flex', gap: '0.35rem', marginTop: isCompactScreen ? '0.5rem' : '0.75rem', flexWrap: 'wrap' }}>
            <button key="btn-prev" disabled={tutStep === 0} onClick={() => setTutStep(s => Math.max(0, s - 1))} className="login-btn" style={{ padding: isCompactScreen ? '0.28rem 0.5rem' : '0.4rem 0.65rem', fontSize: isCompactScreen ? '0.7rem' : '0.8rem', background: 'var(--btn-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)' }}>
              <ChevronLeft size={13} /> <span>Ant.</span>
            </button>
            {currentStep.suggestedMove && (
              <button key={`btn-test-${tutStep}`} onClick={() => executeMove(currentStep.suggestedMove!, false)} className="login-btn" style={{ padding: isCompactScreen ? '0.28rem 0.55rem' : '0.4rem 0.8rem', fontSize: isCompactScreen ? '0.7rem' : '0.8rem', background: '#eab308', color: '#000', fontWeight: 'bold', border: 'none' }}>
                <span>Testar {currentStep.suggestedMove}</span>
              </button>
            )}
            {tutStep < steps.length - 1 ? (
              <button key="btn-next" onClick={() => setTutStep(s => Math.min(steps.length - 1, s + 1))} className="login-btn" style={{ padding: isCompactScreen ? '0.28rem 0.5rem' : '0.4rem 0.7rem', fontSize: isCompactScreen ? '0.7rem' : '0.8rem', marginLeft: 'auto', background: 'var(--btn-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)' }}>
                <span>Próx.</span> <ChevronRight size={13} />
              </button>
            ) : (
              <button key="btn-finish" onClick={() => { setMode('play'); handleScramble(); }} className="login-btn" style={{ padding: isCompactScreen ? '0.28rem 0.55rem' : '0.4rem 0.85rem', fontSize: isCompactScreen ? '0.7rem' : '0.8rem', background: '#22c55e', color: '#000', fontWeight: 'bold', border: 'none', marginLeft: 'auto' }}>
                <span>Desafio!</span>
              </button>
            )}
          </div>
        </div>
      )}

      {debugAdminData && (
          <div style={{
            position: 'fixed',
            top: '68px',
            left: '16px',
            zIndex: 45,
            pointerEvents: 'none',
            padding: '0.6rem 0.85rem',
            borderRadius: '10px',
            background: 'rgba(15, 23, 42, 0.88)',
            border: '1px solid rgba(56, 189, 248, 0.55)',
            color: '#e2e8f0',
            fontSize: '0.75rem',
            lineHeight: 1.45,
            fontFamily: 'monospace',
            boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
            backdropFilter: 'blur(6px)',
          }}>
            <div style={{ color: '#38bdf8', fontWeight: 800, marginBottom: '0.2rem' }}>
              🔧 DEBUG ADMIN ({category.toUpperCase()} • {mode})
            </div>
            <div>Jogador: <strong style={{ color: '#4ade80' }}>{debugAdminData.playerSteps} passos</strong></div>
            <div>CPU: <strong style={{ color: '#f87171' }}>{debugAdminData.oppSteps} passos</strong></div>
            <div>Jogadas: {movesCount} • Embaralhado: {scrambled ? 'Sim' : 'Não'} • Timer: {timerRunning ? 'On' : 'Off'}</div>
            <div>
              Posição: <strong style={{ color: debugAdminData.isAhead ? '#4ade80' : '#fbbf24' }}>{debugAdminData.isAhead ? 'À frente da CPU' : 'Atrás / Empatado'}</strong> • Moedas na tela: {coinDrops.droppedCoins.length}
            </div>
            <div style={{ color: '#94a3b8', fontSize: '0.68rem', marginTop: '0.15rem' }}>CTRL+ALT+D para ocultar</div>
          </div>
      )}

      {solvedBanner && (
        <div style={{ position: 'fixed', top: '76px', left: '50%', transform: 'translateX(-50%)', padding: '0.65rem 1.2rem', borderRadius: '12px', background: '#22c55e', color: '#000', fontWeight: 800, zIndex: 20, display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '90vw' }}>
          <span>{solvedBanner}</span>
          {opponentWon && !autoSolving && playerSolutionRef.current.length > 0 && (
            <button
              type="button"
              onClick={handleStartGuidedSolve}
              className="login-btn"
              style={{ padding: '0.38rem 0.85rem', borderRadius: '8px', background: '#0f172a', color: '#fde047', border: '1px solid #facc15', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
            >
              ✨ Resolver Restante ({playerSolutionRef.current.length} passos)
            </button>
          )}
        </div>
      )}

      {autoSolving && activeHighlightMove && (
        <div style={{ position: 'fixed', top: '76px', left: '50%', transform: 'translateX(-50%)', padding: '0.65rem 1.35rem', borderRadius: '12px', background: 'var(--bg-panel)', backdropFilter: 'blur(8px)', border: '2px solid #facc15', color: 'var(--text-primary)', fontWeight: 800, zIndex: 22, display: 'flex', alignItems: 'center', gap: '0.75rem', boxShadow: '0 8px 24px rgba(250,204,21,0.35)' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Passo {Math.min(autoSolveStepIdx + 1, autoSolveQueue.length)} de {autoSolveQueue.length}:
          </span>
          <span style={{ fontSize: '1.15rem', padding: '0.15rem 0.65rem', borderRadius: '8px', background: '#facc15', color: '#000', fontWeight: 900 }}>
            {activeHighlightMove}
          </span>
        </div>
      )}

      {/* Controles de Rotação na Base */}
      <div style={{ position: 'fixed', bottom: '14px', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '94vw', padding: '0.55rem 0.85rem', borderRadius: '14px', background: 'var(--bg-panel)', backdropFilter: 'blur(10px)', border: '1px solid var(--border-glass)', zIndex: 12, boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
        {mode === 'play' && (
          <div key="play-action-buttons" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            {!scrambled && (
              <button key="btn-scramble" onClick={handleScramble} className="login-btn" style={{ padding: '0.4rem 0.75rem', background: '#a855f7', color: '#fff', fontWeight: 'bold', border: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.82rem' }}>
                <Shuffle size={14} /> <span>Embaralhar</span>
              </button>
            )}
            <button key="btn-reset" onClick={handleSolveInstantReset} className="login-btn" style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.25rem', background: 'var(--btn-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)', fontWeight: 700 }}>
              <RotateCcw size={14} /> <span>Zerar</span>
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => setDragMode(m => (m === 'layer' ? 'rotate' : 'layer'))}
          className="login-btn"
          style={{
            padding: isCompactScreen ? '0.28rem 0.5rem' : '0.4rem 0.72rem',
            fontSize: isCompactScreen ? '0.72rem' : '0.8rem',
            fontWeight: 'bold',
            background: dragMode === 'rotate' ? '#0ea5e9' : 'var(--btn-bg)',
            color: dragMode === 'rotate' ? '#042f2e' : 'var(--text-primary)',
            border: '1px solid rgba(56,189,248,0.5)',
          }}
          title="Alterna entre arrastar para girar camadas ou girar o cubo inteiro (ou use o botão direito do mouse)"
        >
          {dragMode === 'rotate' ? '🔄 Girar' : '✋ Camada'}
        </button>
        {moveButtons.map(mv => {
          const isHighlighted = activeHighlightMove === mv;
          return (
          <button
            key={mv}
            onClick={() => executeMove(mv, true)}
            className="login-btn"
            style={{
              padding: isCompactScreen ? '0.28rem 0.48rem' : '0.4rem 0.65rem',
              fontSize: isCompactScreen ? '0.74rem' : '0.84rem',
              fontWeight: 'bold',
              minWidth: isCompactScreen ? '28px' : '36px',
              background: isHighlighted ? '#facc15' : 'var(--btn-bg)',
              color: isHighlighted ? '#000' : 'var(--text-primary)',
              border: isHighlighted ? '2px solid #fef08a' : '1px solid var(--border-glass)',
              transform: isHighlighted ? 'scale(1.18)' : 'none',
              boxShadow: isHighlighted ? '0 0 16px rgba(250,204,21,0.75)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            {mv}
          </button>
          );
        })}
        {!isCompactScreen && (
          <span style={{ width: '100%', textAlign: 'center', fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Teclado: W/↑ U · S/↓ D · A/← L · D/→ R · E F · Q B · Z L&apos; · X R&apos; · Shift=Inverso | Botão direito ou 🔄 gira o cubo inteiro
          </span>
        )}
      </div>

      {/* Modal Top 10 Ranking */}
      {showRanking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowRanking(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px', width: '100%', padding: '1.4rem', border: '1px solid rgba(168,85,247,0.5)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#7e22ce', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trophy size={20} color="#d97706" /> Top 10 Cubo Mágico ({category.toUpperCase()})
              </h3>
              <button onClick={() => setShowRanking(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {rankings.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '1.5rem 0' }}>Nenhum tempo registrado nesta categoria ainda.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '360px', overflowY: 'auto' }}>
                {rankings.map((r, i) => (
                  <div key={r.studentId} style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontWeight: 800, color: i < 3 ? '#d97706' : 'var(--text-secondary)', width: '24px' }}>{i + 1}º</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.9rem', color: 'var(--text-primary)' }}>{r.studentName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{r.moves} movimentos</div>
                      </div>
                    </div>
                    <strong style={{ color: '#15803d', fontFamily: 'monospace', fontSize: '0.98rem' }}>{formatStopwatchMs(r.bestTimeMs)}</strong>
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
              Se sair agora, o progresso desta partida do Cubo Mágico será encerrado.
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
