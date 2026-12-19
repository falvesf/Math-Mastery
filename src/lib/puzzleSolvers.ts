import * as THREE from 'three';

export interface SolverCubie {
  mesh: { quaternion: THREE.Quaternion; position?: THREE.Vector3 };
  gx: number;
  gy: number;
  gz: number;
}

function invertMove(m: string): string {
  return m.includes("'") ? m.replace("'", '') : `${m}'`;
}

// ============================================================================
// 1. PYRAMINX OPTIMAL SOLVER (Bidirectional BFS, <= 11 body + <= 4 tips)
// ============================================================================

const PYR_AXES = {
  U: new THREE.Vector3(0, 1, 0),
  L: new THREE.Vector3(-Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).normalize(),
  R: new THREE.Vector3(Math.sqrt(6) / 3, -1 / 3, Math.sqrt(2) / 3).normalize(),
  B: new THREE.Vector3(0, -1 / 3, (-2 * Math.sqrt(2)) / 3).normalize(),
};

const PYR_BODY_MOVES = ['U', "U'", 'R', "R'", 'L', "L'", 'B', "B'"] as const;
const PYR_TIP_MOVES = ['u', "u'", 'r', "r'", 'l', "l'", 'b', "b'"] as const;

// 12 orientation-preserving symmetries of a regular tetrahedron
const TETRA_QUATS: THREE.Quaternion[] = (() => {
  const list: THREE.Quaternion[] = [];
  const axes = [PYR_AXES.U, PYR_AXES.L, PYR_AXES.R, PYR_AXES.B];
  const pushUnique = (q: THREE.Quaternion) => {
    if (!list.some(e => Math.abs(e.dot(q)) > 0.999)) list.push(q.clone());
  };
  pushUnique(new THREE.Quaternion());
  // 8 rotations of ±120° around the 4 vertex axes
  for (const ax of axes) {
    pushUnique(new THREE.Quaternion().setFromAxisAngle(ax, (2 * Math.PI) / 3));
    pushUnique(new THREE.Quaternion().setFromAxisAngle(ax, (-2 * Math.PI) / 3));
  }
  // 3 rotations of 180° around the 3 edge-to-opposite-edge axes
  const edgeMidPairs: [THREE.Vector3, THREE.Vector3][] = [
    [PYR_AXES.U, PYR_AXES.L],
    [PYR_AXES.U, PYR_AXES.R],
    [PYR_AXES.U, PYR_AXES.B],
  ];
  for (const [a, b] of edgeMidPairs) {
    const mid = new THREE.Vector3().addVectors(a, b).normalize();
    pushUnique(new THREE.Quaternion().setFromAxisAngle(mid, Math.PI));
  }
  return list;
})();

// All 12 * 3^4? No, each piece in Pyraminx can only have orientations reachable by
// tetrahedral rotations + 120° vertex twists — which is actually a subset of SO(3):
// Any piece orientation is a product of vertex rotations (±120°) and edge flips,
// totaling 12 tetrahedral * ... actually let's generate all reachable orientations of Pyraminx pieces!
const PYR_ALL_QUATS: THREE.Quaternion[] = (() => {
  const list: THREE.Quaternion[] = [...TETRA_QUATS];
  const moveQuats = PYR_BODY_MOVES.map(mv => {
    const base = mv.replace("'", '') as keyof typeof PYR_AXES;
    const prime = mv.includes("'");
    return new THREE.Quaternion().setFromAxisAngle(PYR_AXES[base], ((2 * Math.PI) / 3) * (prime ? 1 : -1));
  });
  let added = true;
  while (added && list.length < 120) {
    added = false;
    const snap = [...list];
    for (const q of snap) {
      for (const mq of moveQuats) {
        const nq = mq.clone().multiply(q);
        if (!list.some(e => Math.abs(e.dot(nq)) > 0.995)) {
          list.push(nq);
          added = true;
        }
      }
    }
  }
  return list;
})();

function matchPyrQuat(q: THREE.Quaternion): number {
  let bestIdx = 0;
  let bestDot = -1;
  for (let i = 0; i < PYR_ALL_QUATS.length; i++) {
    const d = Math.abs(q.dot(PYR_ALL_QUATS[i]));
    if (d > bestDot) {
      bestDot = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

// Canonical positions of the 14 Pyraminx pieces in unitSize=1 space (computed once)
const PYR_CANONICAL_POS: THREE.Vector3[] = (() => {
  const R = 1.75;
  const V = [
    PYR_AXES.U.clone().multiplyScalar(R),
    PYR_AXES.L.clone().multiplyScalar(R),
    PYR_AXES.R.clone().multiplyScalar(R),
    PYR_AXES.B.clone().multiplyScalar(R),
  ];
  const bary = (a: number, b: number, c: number, d: number) =>
    new THREE.Vector3()
      .addScaledVector(V[0], a / 3)
      .addScaledVector(V[1], b / 3)
      .addScaledVector(V[2], c / 3)
      .addScaledVector(V[3], d / 3);

  const pos: THREE.Vector3[] = [];
  for (let a = 0; a <= 2; a++) {
    for (let b = 0; b <= 2 - a; b++) {
      for (let c = 0; c <= 2 - a - b; c++) {
        const d = 2 - a - b - c;
        const sum = new THREE.Vector3()
          .add(bary(a + 1, b, c, d))
          .add(bary(a, b + 1, c, d))
          .add(bary(a, b, c + 1, d))
          .add(bary(a, b, c, d + 1))
          .divideScalar(4);
        pos.push(sum);
      }
    }
  }
  for (let a = 0; a <= 1; a++) {
    for (let b = 0; b <= 1 - a; b++) {
      for (let c = 0; c <= 1 - a - b; c++) {
        const d = 1 - a - b - c;
        const verts = [
          bary(a + 1, b + 1, c, d),
          bary(a + 1, b, c + 1, d),
          bary(a + 1, b, c, d + 1),
          bary(a, b + 1, c + 1, d),
          bary(a, b + 1, c, d + 1),
          bary(a, b, c + 1, d + 1),
        ];
        const sum = new THREE.Vector3();
        verts.forEach(v => sum.add(v));
        sum.divideScalar(6);
        pos.push(sum);
      }
    }
  }
  return pos;
})();

// In 0..9: tips have length ~ 1.167, edges have length ~ 0.476
const { pyrTips, pyrEdges, pyrCenters } = (() => {
  const tips: number[] = [];
  const edges: number[] = [];
  const centers: number[] = [10, 11, 12, 13];
  for (let i = 0; i < 10; i++) {
    if (PYR_CANONICAL_POS[i].length() > 0.9) tips.push(i);
    else edges.push(i);
  }
  return { pyrTips: tips, pyrEdges: edges, pyrCenters: centers };
})();

function matchPyrPos(v: THREE.Vector3): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 14; i++) {
    const d = v.distanceToSquared(PYR_CANONICAL_POS[i]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

const PYR_MOVE_SPECS = PYR_BODY_MOVES.map(mv => {
  const base = mv.replace("'", '') as keyof typeof PYR_AXES;
  const prime = mv.includes("'");
  const axis = PYR_AXES[base];
  const angle = ((2 * Math.PI) / 3) * (prime ? 1 : -1);
  const qRot = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const affectsPos = new Uint8Array(14);
  const posMap = new Int8Array(14);
  for (let p = 0; p < 14; p++) {
    if (PYR_CANONICAL_POS[p].dot(axis) > 0.1 * 1.75) {
      affectsPos[p] = 1;
      posMap[p] = matchPyrPos(PYR_CANONICAL_POS[p].clone().applyQuaternion(qRot));
    } else {
      affectsPos[p] = 0;
      posMap[p] = p;
    }
  }
  const quatStep = new Int16Array(PYR_ALL_QUATS.length);
  for (let qi = 0; qi < PYR_ALL_QUATS.length; qi++) {
    quatStep[qi] = matchPyrQuat(qRot.clone().multiply(PYR_ALL_QUATS[qi]));
  }
  return { mv, affectsPos, posMap, quatStep };
});

export function solvePyraminxOptimal(cubies: SolverCubie[]): string[] | null {
  if (!cubies || cubies.length !== 14) return null;

  // Recover unitSize from max tip radius (canonical tip radius = 2/3 * 1.75 = 7/6)
  let maxR = 0;
  for (const c of cubies) {
    if (c.mesh.position) maxR = Math.max(maxR, c.mesh.position.length());
  }
  const unitScale = maxR > 0.1 ? (7 / 6) / maxR : 1;
  const getPos = (c: SolverCubie) =>
    c.mesh.position
      ? c.mesh.position.clone().multiplyScalar(unitScale)
      : new THREE.Vector3(c.gx, c.gy, c.gz);

  // Determine the whole-puzzle solved orientation T from the 4 axial centers (indices 10..13)
  // Note: U/R/L/B never move axial centers' positions, only Y does.
  const c10Pos = getPos(cubies[10]);
  const c11Pos = getPos(cubies[11]);
  let solvedT = TETRA_QUATS[0];
  let bestErr = Infinity;
  for (const t of TETRA_QUATS) {
    const p10 = PYR_CANONICAL_POS[10].clone().applyQuaternion(t);
    const p11 = PYR_CANONICAL_POS[11].clone().applyQuaternion(t);
    const err = p10.distanceToSquared(c10Pos) + p11.distanceToSquared(c11Pos);
    if (err < bestErr) {
      bestErr = err;
      solvedT = t;
    }
  }
  const solvedQIdx = matchPyrQuat(solvedT);

  // Track the 10 body pieces (6 edges + 4 axial centers)
  const BODY_IDXS = [...pyrEdges, ...pyrCenters]; // length 10
  const startState = new Uint16Array(20);
  const solvedState = new Uint16Array(20);

  for (let k = 0; k < BODY_IDXS.length; k++) {
    const ci = BODY_IDXS[k];
    const c = cubies[ci];
    startState[k * 2] = matchPyrPos(getPos(c));
    startState[k * 2 + 1] = matchPyrQuat(c.mesh.quaternion);
    solvedState[k * 2] = matchPyrPos(PYR_CANONICAL_POS[ci].clone().applyQuaternion(solvedT));
    solvedState[k * 2 + 1] = solvedQIdx;
  }

  const encode = (st: Uint16Array): string => {
    let s = '';
    for (let i = 0; i < 20; i++) s += String.fromCharCode(65 + st[i]);
    return s;
  };

  const applyBodyMove = (st: Uint16Array, mIdx: number): Uint16Array => {
    const spec = PYR_MOVE_SPECS[mIdx];
    const next = new Uint16Array(st);
    for (let k = 0; k < 10; k++) {
      const p = st[k * 2];
      if (spec.affectsPos[p]) {
        next[k * 2] = spec.posMap[p];
        next[k * 2 + 1] = spec.quatStep[st[k * 2 + 1]];
      }
    }
    return next;
  };

  const startKey = encode(startState);
  const solvedKey = encode(solvedState);
  let bodyMoves: string[] = [];

  if (startKey !== solvedKey) {
    type Node = { state: Uint16Array; lastAxis: number; parent: string | null; moveIdx: number };
    const fwdVisited = new Map<string, Node>();
    const bwdVisited = new Map<string, Node>();
    let fwdFrontier: string[] = [startKey];
    let bwdFrontier: string[] = [solvedKey];
    fwdVisited.set(startKey, { state: startState, lastAxis: -1, parent: null, moveIdx: -1 });
    bwdVisited.set(solvedKey, { state: solvedState, lastAxis: -1, parent: null, moveIdx: -1 });

    const reconstruct = (meetKey: string): string[] => {
      const left: string[] = [];
      let cur: string | null = meetKey;
      while (cur) {
        const n = fwdVisited.get(cur)!;
        if (n.moveIdx >= 0) left.push(PYR_BODY_MOVES[n.moveIdx]);
        cur = n.parent;
      }
      left.reverse();
      const right: string[] = [];
      cur = meetKey;
      while (cur) {
        const n = bwdVisited.get(cur)!;
        if (n.moveIdx >= 0) right.push(invertMove(PYR_BODY_MOVES[n.moveIdx]));
        cur = n.parent;
      }
      return [...left, ...right];
    };

    let found: string[] | null = null;
    let fwdDepth = 0;
    let bwdDepth = 0;
    // God's number for Pyraminx body is 11 -> 6 + 5 covers 100%
    while (!found && (fwdDepth < 6 || bwdDepth < 6)) {
      const expandFwd = fwdDepth < 6 && (bwdDepth >= 6 || fwdFrontier.length <= bwdFrontier.length);
      if (expandFwd) {
        fwdDepth++;
        const nextF: string[] = [];
        for (const k of fwdFrontier) {
          const node = fwdVisited.get(k)!;
          for (let m = 0; m < 8; m++) {
            const ax = m >> 1;
            if (ax === node.lastAxis) continue;
            const ns = applyBodyMove(node.state, m);
            const nk = encode(ns);
            if (!fwdVisited.has(nk)) {
              fwdVisited.set(nk, { state: ns, lastAxis: ax, parent: k, moveIdx: m });
              if (bwdVisited.has(nk)) {
                found = reconstruct(nk);
                break;
              }
              nextF.push(nk);
            }
          }
          if (found) break;
        }
        fwdFrontier = nextF;
        if (fwdFrontier.length === 0) break;
      } else {
        bwdDepth++;
        const nextF: string[] = [];
        for (const k of bwdFrontier) {
          const node = bwdVisited.get(k)!;
          for (let m = 0; m < 8; m++) {
            const ax = m >> 1;
            if (ax === node.lastAxis) continue;
            const ns = applyBodyMove(node.state, m);
            const nk = encode(ns);
            if (!bwdVisited.has(nk)) {
              bwdVisited.set(nk, { state: ns, lastAxis: ax, parent: k, moveIdx: m });
              if (fwdVisited.has(nk)) {
                found = reconstruct(nk);
                break;
              }
              nextF.push(nk);
            }
          }
          if (found) break;
        }
        bwdFrontier = nextF;
        if (bwdFrontier.length === 0) break;
      }
    }
    if (!found) return null;
    bodyMoves = found;
  }

  // Simulate bodyMoves on the 4 tips to see which tips still need u/r/l/b
  const tipMoves: string[] = [];
  const tipStates = pyrTips.map(ti => ({
    pos: matchPyrPos(getPos(cubies[ti])),
    qIdx: matchPyrQuat(cubies[ti].mesh.quaternion),
  }));
  for (const mv of bodyMoves) {
    const mIdx = PYR_BODY_MOVES.indexOf(mv as any);
    const spec = PYR_MOVE_SPECS[mIdx];
    for (const ts of tipStates) {
      if (spec.affectsPos[ts.pos]) {
        ts.pos = spec.posMap[ts.pos];
        ts.qIdx = spec.quatStep[ts.qIdx];
      }
    }
  }

  // For each tip after bodyMoves, find which vertex axis it sits on and align its quaternion to solvedQIdx
  const axisKeys: ('U' | 'R' | 'L' | 'B')[] = ['U', 'R', 'L', 'B'];
  for (const ts of tipStates) {
    if (ts.qIdx === solvedQIdx) continue;
    const pVec = PYR_CANONICAL_POS[ts.pos];
    let bestAx: 'U' | 'R' | 'L' | 'B' = 'U';
    let bestDot = -Infinity;
    for (const ak of axisKeys) {
      const d = pVec.dot(PYR_AXES[ak]);
      if (d > bestDot) {
        bestDot = d;
        bestAx = ak;
      }
    }
    const lower = bestAx.toLowerCase();
    // Try +120° (lower) and -120° (lower')
    for (const mv of [lower, `${lower}'`]) {
      const mIdx = PYR_TIP_MOVES.indexOf(mv as any);
      const spec = PYR_MOVE_SPECS[mIdx];
      if (spec.quatStep[ts.qIdx] === solvedQIdx) {
        tipMoves.push(mv);
        break;
      }
    }
  }

  return [...bodyMoves, ...tipMoves];
}

// ============================================================================
// 2. 3x3 RUBIK'S CUBE SOLVER (Thistlethwaite 4-Phase IDA* — ~20-35 moves)
// ============================================================================

// Standard 3x3 cubie-level representation in the reference frame of the 6 centers
// Corners: 0..7 (URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB)
// Edges: 0..11 (UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR)
const C_POS: [number, number, number][] = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const E_POS: [number, number, number][] = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];

// 18 moves: U, U2, U', D, D2, D', R, R2, R', L, L2, L', F, F2, F', B, B2, B'
const ALL_3X3_MOVES = [
  'U', 'U2', "U'",
  'D', 'D2', "D'",
  'R', 'R2', "R'",
  'L', 'L2', "L'",
  'F', 'F2', "F'",
  'B', 'B2', "B'",
] as const;

interface Cube3State {
  cp: Uint8Array; // 8
  co: Uint8Array; // 8 (0,1,2)
  ep: Uint8Array; // 12
  eo: Uint8Array; // 12 (0,1)
}

function clone3(s: Cube3State): Cube3State {
  return {
    cp: new Uint8Array(s.cp),
    co: new Uint8Array(s.co),
    ep: new Uint8Array(s.ep),
    eo: new Uint8Array(s.eo),
  };
}

// Base quarter-turn tables (clockwise when looking at face, matching getMoveSpec angle = -PI/2)
const FACE_MOVES_BASE: Record<'U' | 'D' | 'R' | 'L' | 'F' | 'B', {
  cp: number[]; co: number[]; ep: number[]; eo: number[];
}> = {
  U: { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  D: { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  R: { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  L: { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  F: { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  B: { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
};

function applyBase3(s: Cube3State, face: 'U' | 'D' | 'R' | 'L' | 'F' | 'B', times: number): Cube3State {
  const f = FACE_MOVES_BASE[face];
  let cur = clone3(s);
  for (let t = 0; t < times; t++) {
    const nxt = clone3(cur);
    for (let i = 0; i < 8; i++) {
      nxt.cp[i] = cur.cp[f.cp[i]];
      nxt.co[i] = (cur.co[f.cp[i]] + f.co[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      nxt.ep[i] = cur.ep[f.ep[i]];
      nxt.eo[i] = cur.eo[f.ep[i]] ^ f.eo[i];
    }
    cur = nxt;
  }
  return cur;
}

const MOVE_3X3_FN = ALL_3X3_MOVES.map(mv => {
  const face = mv[0] as 'U' | 'D' | 'R' | 'L' | 'F' | 'B';
  const times = mv.length === 1 ? 1 : mv[1] === '2' ? 2 : 3;
  return { mv, faceIdx: ['U', 'D', 'R', 'L', 'F', 'B'].indexOf(face), face, times };
});

// Phase 4 (G3 -> G4) BFS table or IDA*:
// Allowed moves per phase (0..3):
const PHASE_MOVES: number[][] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], // G0->G1: all 18
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 16],                 // G1->G2: U*, D*, R*, L*, F2, B2
  [0, 1, 2, 3, 4, 5, 7, 10, 13, 16],                             // G2->G3: U*, D*, R2, L2, F2, B2
  [1, 4, 7, 10, 13, 16],                                         // G3->G4: U2, D2, R2, L2, F2, B2
];

// Precompute the 96 valid corner permutations in G3 = <U2, D2, R2, L2, F2, B2>
const G3_CORNER_SET: Set<string> = (() => {
  const set = new Set<string>();
  const id = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
  const g3Faces: ('U' | 'D' | 'R' | 'L' | 'F' | 'B')[] = ['U', 'D', 'R', 'L', 'F', 'B'];
  const q: Uint8Array[] = [id];
  set.add(Array.from(id).join(''));
  while (q.length > 0) {
    const cur = q.shift()!;
    for (const face of g3Faces) {
      const f = FACE_MOVES_BASE[face];
      // Apply face twice (180 deg)
      const t1 = new Uint8Array(8);
      const t2 = new Uint8Array(8);
      for (let i = 0; i < 8; i++) t1[i] = cur[f.cp[i]];
      for (let i = 0; i < 8; i++) t2[i] = t1[f.cp[i]];
      const key = Array.from(t2).join('');
      if (!set.has(key)) {
        set.add(key);
        q.push(t2);
      }
    }
  }
  return set;
})();

function phaseGoalId(s: Cube3State, phase: number): string {
  if (phase === 0) {
    // G1: all edge orientations === 0
    return Array.from(s.eo).join('');
  }
  if (phase === 1) {
    // G2: all corner orientations === 0 AND E-slice edges (8..11) are in slots 8..11
    let c = '';
    for (let i = 0; i < 8; i++) c += s.co[i];
    let e = '';
    for (let i = 0; i < 12; i++) e += s.ep[i] >= 8 ? '1' : '0';
    return `${c}|${e}`;
  }
  if (phase === 2) {
    // G3: corners in G3_CORNER_SET (96 valid perms) AND edges in their slice orbits
    const c = Array.from(s.cp).join('');
    let e = '';
    for (let i = 0; i < 12; i++) {
      const p = s.ep[i];
      e += p >= 8 ? '2' : (p & 1); // 0=S-slice, 1=M-slice, 2=E-slice
    }
    return `${G3_CORNER_SET.has(c) ? '1' : '0'}|${e}`;
  }
  // G4: solved!
  return `${Array.from(s.cp).join(',')}|${Array.from(s.ep).join(',')}`;
}

function phaseSolvedId(phase: number): string {
  const id: Cube3State = {
    cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Uint8Array(8),
    ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Uint8Array(12),
  };
  return phaseGoalId(id, phase);
}

// Bidirectional BFS for any Thistlethwaite phase (fast, guaranteed to solve small/medium phases)
function solvePhaseBidirectional(start: Cube3State, phase: number, maxHalfDepth: number): { moves: number[]; state: Cube3State } | null {
  const targetId = phaseSolvedId(phase);
  const startId = phaseGoalId(start, phase);
  if (startId === targetId && phase < 3) {
    return { moves: [], state: start };
  }
  if (phase === 3) {
    const solvedFull = phaseGoalId(
      {
        cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
        co: new Uint8Array(8),
        ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
        eo: new Uint8Array(12),
      },
      3
    );
    if (startId === solvedFull) return { moves: [], state: start };
  }

  const allowed = PHASE_MOVES[phase];
  type Node = { state: Cube3State; lastFace: number; parent: string | null; moveIdx: number };

  // Phase 0 (G0 -> G1): forward BFS on edge orientations (only 2,048 states total, max 7 moves)
  if (phase === 0) {
    const visited = new Map<string, Node>();
    let frontier: string[] = [startId];
    visited.set(startId, { state: start, lastFace: -1, parent: null, moveIdx: -1 });

    for (let d = 0; d < 8; d++) {
      const nextF: string[] = [];
      for (const k of frontier) {
        const node = visited.get(k)!;
        for (const mIdx of allowed) {
          const spec = MOVE_3X3_FN[mIdx];
          if (spec.faceIdx === node.lastFace) continue;
          if (node.lastFace !== -1 && (spec.faceIdx >> 1) === (node.lastFace >> 1) && spec.faceIdx < node.lastFace) continue;
          const ns = applyBase3(node.state, spec.face, spec.times);
          const nk = phaseGoalId(ns, 0);
          if (nk === targetId) {
            const path: number[] = [mIdx];
            let cur: string | null = k;
            while (cur) {
              const pn = visited.get(cur)!;
              if (pn.moveIdx >= 0) path.push(pn.moveIdx);
              cur = pn.parent;
            }
            path.reverse();
            return { moves: path, state: ns };
          }
          if (!visited.has(nk)) {
            visited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
            nextF.push(nk);
          }
        }
      }
      frontier = nextF;
      if (frontier.length === 0) break;
    }
    return null;
  }

  // Phase 1 (G1 -> G2): Bidirectional BFS on (co, eSlice) coset (covers all 10-move states in ~15ms)
  if (phase === 1) {
    const invMoveIdx1 = (mIdx: number) => {
      const spec = MOVE_3X3_FN[mIdx];
      if (spec.times === 2) return mIdx;
      return spec.times === 1 ? mIdx + 2 : mIdx - 2;
    };
    const solvedG2: Cube3State = {
      cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
      co: new Uint8Array(8),
      ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
      eo: new Uint8Array(12),
    };
    const fwdVisited = new Map<string, Node>();
    const bwdVisited = new Map<string, Node>();
    let fwdFrontier: string[] = [startId];
    let bwdFrontier: string[] = [targetId];
    fwdVisited.set(startId, { state: start, lastFace: -1, parent: null, moveIdx: -1 });
    bwdVisited.set(targetId, { state: solvedG2, lastFace: -1, parent: null, moveIdx: -1 });

    const reconstructG1 = (meet: string): { moves: number[]; state: Cube3State } => {
      const left: number[] = [];
      let cur: string | null = meet;
      while (cur) {
        const n = fwdVisited.get(cur)!;
        if (n.moveIdx >= 0) left.push(n.moveIdx);
        cur = n.parent;
      }
      left.reverse();
      const right: number[] = [];
      cur = meet;
      while (cur) {
        const n = bwdVisited.get(cur)!;
        if (n.moveIdx >= 0) right.push(invMoveIdx1(n.moveIdx));
        cur = n.parent;
      }
      const moves = [...left, ...right];
      let st = start;
      for (const m of moves) {
        const sp = MOVE_3X3_FN[m];
        st = applyBase3(st, sp.face, sp.times);
      }
      return { moves, state: st };
    };

    let fd = 0;
    let bd = 0;
    while (fd < maxHalfDepth || bd < maxHalfDepth) {
      const expandFwd = fd < maxHalfDepth && (bd >= maxHalfDepth || fwdFrontier.length <= bwdFrontier.length);
      if (expandFwd) {
        fd++;
        const nextF: string[] = [];
        for (const k of fwdFrontier) {
          const node = fwdVisited.get(k)!;
          for (const mIdx of allowed) {
            const spec = MOVE_3X3_FN[mIdx];
            if (spec.faceIdx === node.lastFace) continue;
            const ns = applyBase3(node.state, spec.face, spec.times);
            const nk = phaseGoalId(ns, 1);
            if (!fwdVisited.has(nk)) {
              fwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
              if (bwdVisited.has(nk)) return reconstructG1(nk);
              nextF.push(nk);
            }
          }
        }
        fwdFrontier = nextF;
        if (fwdFrontier.length === 0) break;
      } else {
        bd++;
        const nextF: string[] = [];
        for (const k of bwdFrontier) {
          const node = bwdVisited.get(k)!;
          for (const mIdx of allowed) {
            const spec = MOVE_3X3_FN[mIdx];
            if (spec.faceIdx === node.lastFace) continue;
            const ns = applyBase3(node.state, spec.face, spec.times);
            const nk = phaseGoalId(ns, 1);
            if (!bwdVisited.has(nk)) {
              bwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
              if (fwdVisited.has(nk)) return reconstructG1(nk);
              nextF.push(nk);
            }
          }
        }
        bwdFrontier = nextF;
        if (bwdFrontier.length === 0) break;
      }
    }
    return null;
  }

  // Phase 2 (G2 -> G3): Bidirectional BFS on (cp, ep_slice)
  if (phase === 2) {
    const g2Key = (s: Cube3State) => {
      let e = '';
      for (let i = 0; i < 8; i++) e += (s.ep[i] & 1);
      return `${Array.from(s.cp).join('')}|${e}`;
    };
    const isG3 = (s: Cube3State) => {
      if (!G3_CORNER_SET.has(Array.from(s.cp).join(''))) return false;
      for (let i = 0; i < 8; i++) if ((s.ep[i] & 1) !== (i & 1)) return false;
      return true;
    };
    if (isG3(start)) return { moves: [], state: start };

    const fwdVisited = new Map<string, Node>();
    const bwdVisited = new Map<string, Node>();
    const sKey = g2Key(start);
    let fwdFrontier: string[] = [sKey];
    fwdVisited.set(sKey, { state: start, lastFace: -1, parent: null, moveIdx: -1 });

    // Seed backward frontier with all 96 G3 corner permutations + solved edge slices
    const bwdFrontier: string[] = [];
    for (const cKey of G3_CORNER_SET) {
      const cp = new Uint8Array(8);
      for (let i = 0; i < 8; i++) cp[i] = Number(cKey[i]);
      const st: Cube3State = {
        cp,
        co: new Uint8Array(8),
        ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
        eo: new Uint8Array(12),
      };
      const k = g2Key(st);
      if (!bwdVisited.has(k)) {
        bwdVisited.set(k, { state: st, lastFace: -1, parent: null, moveIdx: -1 });
        bwdFrontier.push(k);
      }
    }

    const invMoveIdx = (mIdx: number) => {
      const spec = MOVE_3X3_FN[mIdx];
      if (spec.times === 2) return mIdx;
      return spec.times === 1 ? mIdx + 2 : mIdx - 2;
    };

    const reconstructG2 = (meet: string): { moves: number[]; state: Cube3State } => {
      const left: number[] = [];
      let cur: string | null = meet;
      while (cur) {
        const n = fwdVisited.get(cur)!;
        if (n.moveIdx >= 0) left.push(n.moveIdx);
        cur = n.parent;
      }
      left.reverse();
      const right: number[] = [];
      cur = meet;
      while (cur) {
        const n = bwdVisited.get(cur)!;
        if (n.moveIdx >= 0) right.push(invMoveIdx(n.moveIdx));
        cur = n.parent;
      }
      const moves = [...left, ...right];
      let st = start;
      for (const m of moves) {
        const sp = MOVE_3X3_FN[m];
        st = applyBase3(st, sp.face, sp.times);
      }
      return { moves, state: st };
    };

    let bwdF = bwdFrontier;
    let fd = 0;
    let bd = 0;
    while (fd < maxHalfDepth || bd < maxHalfDepth) {
      const expandFwd = fd < maxHalfDepth && (bd >= maxHalfDepth || fwdFrontier.length <= bwdF.length);
      if (expandFwd) {
        fd++;
        const nextF: string[] = [];
        for (const k of fwdFrontier) {
          const node = fwdVisited.get(k)!;
          for (const mIdx of allowed) {
            const spec = MOVE_3X3_FN[mIdx];
            if (spec.faceIdx === node.lastFace) continue;
            const ns = applyBase3(node.state, spec.face, spec.times);
            const nk = g2Key(ns);
            if (!fwdVisited.has(nk)) {
              fwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
              if (bwdVisited.has(nk)) return reconstructG2(nk);
              nextF.push(nk);
            }
          }
        }
        fwdFrontier = nextF;
        if (fwdFrontier.length === 0) break;
      } else {
        bd++;
        const nextF: string[] = [];
        for (const k of bwdF) {
          const node = bwdVisited.get(k)!;
          for (const mIdx of allowed) {
            const spec = MOVE_3X3_FN[mIdx];
            if (spec.faceIdx === node.lastFace) continue;
            const ns = applyBase3(node.state, spec.face, spec.times);
            const nk = g2Key(ns);
            if (!bwdVisited.has(nk)) {
              bwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
              if (fwdVisited.has(nk)) return reconstructG2(nk);
              nextF.push(nk);
            }
          }
        }
        bwdF = nextF;
        if (bwdF.length === 0) break;
      }
    }
    return null;
  }

  // Phase 3 (G3 -> G4): bidirectional BFS on full state
  const solvedState: Cube3State = {
    cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Uint8Array(8),
    ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Uint8Array(12),
  };
  const solvedKey = phaseGoalId(solvedState, 3);
  const fwdVisited = new Map<string, Node>();
  const bwdVisited = new Map<string, Node>();
  let fwdFrontier: string[] = [startId];
  let bwdFrontier: string[] = [solvedKey];
  fwdVisited.set(startId, { state: start, lastFace: -1, parent: null, moveIdx: -1 });
  bwdVisited.set(solvedKey, { state: solvedState, lastFace: -1, parent: null, moveIdx: -1 });

  const reconstruct = (meet: string): number[] => {
    const left: number[] = [];
    let cur: string | null = meet;
    while (cur) {
      const n = fwdVisited.get(cur)!;
      if (n.moveIdx >= 0) left.push(n.moveIdx);
      cur = n.parent;
    }
    left.reverse();
    const right: number[] = [];
    cur = meet;
    while (cur) {
      const n = bwdVisited.get(cur)!;
      if (n.moveIdx >= 0) {
        // In G3->G4 all moves are half turns (self-inverse!)
        right.push(n.moveIdx);
      }
      cur = n.parent;
    }
    return [...left, ...right];
  };

  let fd = 0;
  let bd = 0;
  while (fd < maxHalfDepth || bd < maxHalfDepth) {
    const expandFwd = fd < maxHalfDepth && (bd >= maxHalfDepth || fwdFrontier.length <= bwdFrontier.length);
    if (expandFwd) {
      fd++;
      const nextF: string[] = [];
      for (const k of fwdFrontier) {
        const node = fwdVisited.get(k)!;
        for (const mIdx of allowed) {
          const spec = MOVE_3X3_FN[mIdx];
          if (spec.faceIdx === node.lastFace) continue;
          const ns = applyBase3(node.state, spec.face, spec.times);
          const nk = phaseGoalId(ns, 3);
          if (!fwdVisited.has(nk)) {
            fwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
            if (bwdVisited.has(nk)) return { moves: reconstruct(nk), state: solvedState };
            nextF.push(nk);
          }
        }
      }
      fwdFrontier = nextF;
      if (fwdFrontier.length === 0) break;
    } else {
      bd++;
      const nextF: string[] = [];
      for (const k of bwdFrontier) {
        const node = bwdVisited.get(k)!;
        for (const mIdx of allowed) {
          const spec = MOVE_3X3_FN[mIdx];
          if (spec.faceIdx === node.lastFace) continue;
          const ns = applyBase3(node.state, spec.face, spec.times);
          const nk = phaseGoalId(ns, 3);
          if (!bwdVisited.has(nk)) {
            bwdVisited.set(nk, { state: ns, lastFace: spec.faceIdx, parent: k, moveIdx: mIdx });
            if (fwdVisited.has(nk)) return { moves: reconstruct(nk), state: solvedState };
            nextF.push(nk);
          }
        }
      }
      bwdFrontier = nextF;
      if (bwdFrontier.length === 0) break;
    }
  }
  return null;
}

export function solve3x3Optimal(cubies: SolverCubie[]): string[] | null {
  if (!cubies || cubies.length !== 27) return null;

  // Determine whole-cube orientation T from the POSITIONS of the +X center (idx 22) and +Y center (idx 16)
  // (immune to face turns spinning centers around their own normal axis!)
  const cX = cubies[22]; // originally (1, 0, 0)
  const cY = cubies[16]; // originally (0, 1, 0)
  const vx = new THREE.Vector3(cX.gx, cX.gy, cX.gz).normalize();
  const vy = new THREE.Vector3(cY.gx, cY.gy, cY.gz).normalize();
  const vz = new THREE.Vector3().crossVectors(vx, vy).normalize();
  const T = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(vx, vy, vz));
  const invT = T.clone().invert();

  // Map initial cubies (built in ix, iy, iz order -1..1) to their current slots
  const state: Cube3State = {
    cp: new Uint8Array(8),
    co: new Uint8Array(8),
    ep: new Uint8Array(12),
    eo: new Uint8Array(12),
  };

  // Identify initial position of each cubie by index (ix*9 + iy*3 + iz)
  const cubieInitPos = (idx: number): [number, number, number] => {
    const ix = Math.floor(idx / 9) - 1;
    const iy = Math.floor((idx % 9) / 3) - 1;
    const iz = (idx % 3) - 1;
    return [ix, iy, iz];
  };

  const findCornerIdx = (x: number, y: number, z: number) =>
    C_POS.findIndex(([cx, cy, cz]) => cx === x && cy === y && cz === z);
  const findEdgeIdx = (x: number, y: number, z: number) =>
    E_POS.findIndex(([ex, ey, ez]) => ex === x && ey === y && ez === z);

  for (let i = 0; i < 27; i++) {
    const [ix, iy, iz] = cubieInitPos(i);
    const absSum = Math.abs(ix) + Math.abs(iy) + Math.abs(iz);
    if (absSum <= 1) continue; // core or center

    const c = cubies[i];
    const relPos = new THREE.Vector3(c.gx, c.gy, c.gz).applyQuaternion(invT);
    const rx = Math.round(relPos.x);
    const ry = Math.round(relPos.y);
    const rz = Math.round(relPos.z);
    const relQ = invT.clone().multiply(c.mesh.quaternion);

    if (absSum === 3) {
      // Corner
      const origCorner = findCornerIdx(ix, iy, iz);
      const curSlot = findCornerIdx(rx, ry, rz);
      if (origCorner < 0 || curSlot < 0) return null;
      state.cp[curSlot] = origCorner;

      // Determine twist (0, 1, 2) by seeing where local +Y (0,1,0) of this corner points in relQ
      const upDir = new THREE.Vector3(0, 1, 0).applyQuaternion(relQ);
      if (Math.abs(upDir.y) > 0.7) {
        state.co[curSlot] = 0;
      } else {
        const [sx, sy, sz] = C_POS[curSlot];
        const p = sx * sy * sz;
        state.co[curSlot] = Math.abs(upDir.x) > 0.7 ? (p > 0 ? 1 : 2) : (p > 0 ? 2 : 1);
      }
    } else if (absSum === 2) {
      // Edge
      const origEdge = findEdgeIdx(ix, iy, iz);
      const curSlot = findEdgeIdx(rx, ry, rz);
      if (origEdge < 0 || curSlot < 0) return null;
      state.ep[curSlot] = origEdge;

      // Determine edge flip (0 or 1):
      // In G1, U/D stickers stay on U/D (for U/D-layer edges) and F/B stickers stay on F/B (for E-slice edges).
      const upDir = new THREE.Vector3(0, 1, 0).applyQuaternion(relQ);
      const fwdDir = new THREE.Vector3(0, 0, 1).applyQuaternion(relQ);
      const isOrigUd = origEdge < 8;
      const isSlotUd = curSlot < 8;
      if (isOrigUd) {
        // Original U/D sticker is on local Y
        state.eo[curSlot] = isSlotUd
          ? (Math.abs(upDir.y) > 0.7 ? 0 : 1)
          : (Math.abs(upDir.z) > 0.7 ? 0 : 1);
      } else {
        // Original F/B sticker is on local Z
        state.eo[curSlot] = isSlotUd
          ? (Math.abs(fwdDir.y) > 0.7 ? 0 : 1)
          : (Math.abs(fwdDir.z) > 0.7 ? 0 : 1);
      }
    }
  }

  let cur = state;
  const allMoves: number[] = [];
  const halfLimits = [4, 6, 7, 8];
  for (let p = 0; p < 4; p++) {
    const res = solvePhaseBidirectional(cur, p, halfLimits[p]);
    if (!res) return null;
    allMoves.push(...res.moves);
    cur = res.state;
  }

  // Convert move indices (including X2) into quarter-turn moves in world frame
  const FACE_NORMALS: Record<'U' | 'D' | 'R' | 'L' | 'F' | 'B', THREE.Vector3> = {
    U: new THREE.Vector3(0, 1, 0),
    D: new THREE.Vector3(0, -1, 0),
    R: new THREE.Vector3(1, 0, 0),
    L: new THREE.Vector3(-1, 0, 0),
    F: new THREE.Vector3(0, 0, 1),
    B: new THREE.Vector3(0, 0, -1),
  };
  const mapFaceToWorld = (f: 'U' | 'D' | 'R' | 'L' | 'F' | 'B'): 'U' | 'D' | 'R' | 'L' | 'F' | 'B' => {
    const v = FACE_NORMALS[f].clone().applyQuaternion(T);
    let best: 'U' | 'D' | 'R' | 'L' | 'F' | 'B' = f;
    let bestDot = -Infinity;
    for (const k of ['U', 'D', 'R', 'L', 'F', 'B'] as const) {
      const d = v.dot(FACE_NORMALS[k]);
      if (d > bestDot) {
        bestDot = d;
        best = k;
      }
    }
    return best;
  };

  const out: string[] = [];
  for (const mIdx of allMoves) {
    const spec = MOVE_3X3_FN[mIdx];
    const wf = mapFaceToWorld(spec.face);
    if (spec.times === 1) out.push(wf);
    else if (spec.times === 2) { out.push(wf); out.push(wf); }
    else out.push(`${wf}'`);
  }
  return out;
}
