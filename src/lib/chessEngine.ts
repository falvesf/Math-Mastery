export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'r' | 'n' | 'b' | 'q' | 'k';

export interface ChessPiece {
  color: PieceColor;
  type: PieceType;
  moved?: boolean;
}

export interface ChessCoord {
  r: number; // 0 (rank 8 - black back rank) .. 7 (rank 1 - white back rank)
  c: number; // 0 (file a) .. 7 (file h)
}

export interface ChessMove {
  from: ChessCoord;
  to: ChessCoord;
  promotion?: PieceType;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
  captured?: ChessPiece | null;
}

export interface ChessGameState {
  board: (ChessPiece | null)[][];
  turn: PieceColor;
  enPassantTarget: ChessCoord | null;
  status: 'playing' | 'check' | 'checkmate' | 'stalemate';
  winner: PieceColor | null;
  capturedByWhite: ChessPiece[];
  capturedByBlack: ChessPiece[];
  lastMove: ChessMove | null;
}

const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

export function createInitialChessState(): ChessGameState {
  const backRank: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const board: (ChessPiece | null)[][] = Array.from({ length: 8 }, () => Array(8).fill(null));

  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: 'b', type: backRank[c], moved: false };
    board[1][c] = { color: 'b', type: 'p', moved: false };
    board[6][c] = { color: 'w', type: 'p', moved: false };
    board[7][c] = { color: 'w', type: backRank[c], moved: false };
  }

  return {
    board,
    turn: 'w',
    enPassantTarget: null,
    status: 'playing',
    winner: null,
    capturedByWhite: [],
    capturedByBlack: [],
    lastMove: null,
  };
}

function cloneBoard(board: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
  return board.map(row => row.map(cell => (cell ? { ...cell } : null)));
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function getPseudoMovesForPiece(
  board: (ChessPiece | null)[][],
  r: number,
  c: number,
  enPassantTarget: ChessCoord | null
): ChessMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const moves: ChessMove[] = [];
  const color = piece.color;
  const enemy: PieceColor = color === 'w' ? 'b' : 'w';

  if (piece.type === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promoRow = color === 'w' ? 0 : 7;

    // 1 step forward
    if (inBounds(r + dir, c) && !board[r + dir][c]) {
      moves.push({
        from: { r, c },
        to: { r: r + dir, c },
        promotion: r + dir === promoRow ? 'q' : undefined,
      });
      // 2 steps forward
      if (r === startRow && !board[r + dir * 2][c]) {
        moves.push({ from: { r, c }, to: { r: r + dir * 2, c } });
      }
    }

    // Captures + En Passant
    for (const dc of [-1, 1]) {
      const nr = r + dir;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (target && target.color === enemy) {
        moves.push({
          from: { r, c },
          to: { r: nr, c: nc },
          captured: target,
          promotion: nr === promoRow ? 'q' : undefined,
        });
      } else if (enPassantTarget && enPassantTarget.r === nr && enPassantTarget.c === nc) {
        const epPawn = board[r][nc];
        if (epPawn && epPawn.color === enemy && epPawn.type === 'p') {
          moves.push({
            from: { r, c },
            to: { r: nr, c: nc },
            isEnPassant: true,
            captured: epPawn,
          });
        }
      }
    }
  } else if (piece.type === 'n') {
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const t = board[nr][nc];
      if (!t || t.color === enemy) {
        moves.push({ from: { r, c }, to: { r: nr, c: nc }, captured: t });
      }
    }
  } else if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
    const dirs: number[][] = [];
    if (piece.type === 'b' || piece.type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (piece.type === 'r' || piece.type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const t = board[nr][nc];
        if (!t) {
          moves.push({ from: { r, c }, to: { r: nr, c: nc } });
        } else {
          if (t.color === enemy) {
            moves.push({ from: { r, c }, to: { r: nr, c: nc }, captured: t });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (piece.type === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const t = board[nr][nc];
        if (!t || t.color === enemy) {
          moves.push({ from: { r, c }, to: { r: nr, c: nc }, captured: t });
        }
      }
    }
    // Roque (Castling)
    if (!piece.moved && !isKingInCheck(board, color)) {
      const row = color === 'w' ? 7 : 0;
      if (r === row && c === 4) {
        // Kingside
        const rookK = board[row][7];
        if (rookK && rookK.type === 'r' && rookK.color === color && !rookK.moved) {
          if (!board[row][5] && !board[row][6] && !isSquareAttacked(board, row, 5, enemy) && !isSquareAttacked(board, row, 6, enemy)) {
            moves.push({ from: { r, c }, to: { r: row, c: 6 }, isCastle: 'K' });
          }
        }
        // Queenside
        const rookQ = board[row][0];
        if (rookQ && rookQ.type === 'r' && rookQ.color === color && !rookQ.moved) {
          if (!board[row][1] && !board[row][2] && !board[row][3] && !isSquareAttacked(board, row, 3, enemy) && !isSquareAttacked(board, row, 2, enemy)) {
            moves.push({ from: { r, c }, to: { r: row, c: 2 }, isCastle: 'Q' });
          }
        }
      }
    }
  }

  return moves;
}

export function isSquareAttacked(board: (ChessPiece | null)[][], targetR: number, targetC: number, byColor: PieceColor): boolean {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== byColor) continue;
      if (p.type === 'p') {
        const dir = byColor === 'w' ? -1 : 1;
        if (r + dir === targetR && (c - 1 === targetC || c + 1 === targetC)) return true;
      } else if (p.type === 'k') {
        if (Math.abs(r - targetR) <= 1 && Math.abs(c - targetC) <= 1) return true;
      } else {
        const pseudo = getPseudoMovesForPiece(board, r, c, null);
        if (pseudo.some(m => m.to.r === targetR && m.to.c === targetC)) return true;
      }
    }
  }
  return false;
}

export function isKingInCheck(board: (ChessPiece | null)[][], color: PieceColor): boolean {
  let kr = -1;
  let kc = -1;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') {
        kr = r;
        kc = c;
        break;
      }
    }
  }
  if (kr < 0) return false;
  return isSquareAttacked(board, kr, kc, color === 'w' ? 'b' : 'w');
}

function applyMoveOnBoard(board: (ChessPiece | null)[][], move: ChessMove): (ChessPiece | null)[][] {
  const next = cloneBoard(board);
  const moving = next[move.from.r][move.from.c];
  if (!moving) return next;

  next[move.from.r][move.from.c] = null;
  if (move.isEnPassant) {
    next[move.from.r][move.to.c] = null;
  }
  if (move.isCastle === 'K') {
    const rook = next[move.from.r][7];
    next[move.from.r][7] = null;
    if (rook) next[move.from.r][5] = { ...rook, moved: true };
  } else if (move.isCastle === 'Q') {
    const rook = next[move.from.r][0];
    next[move.from.r][0] = null;
    if (rook) next[move.from.r][3] = { ...rook, moved: true };
  }

  next[move.to.r][move.to.c] = {
    color: moving.color,
    type: move.promotion || moving.type,
    moved: true,
  };
  return next;
}

export function getLegalMovesForSquare(state: ChessGameState, r: number, c: number): ChessMove[] {
  const p = state.board[r][c];
  if (!p || p.color !== state.turn) return [];
  const pseudo = getPseudoMovesForPiece(state.board, r, c, state.enPassantTarget);
  return pseudo.filter(m => {
    const nextBoard = applyMoveOnBoard(state.board, m);
    return !isKingInCheck(nextBoard, p.color);
  });
}

export function getAllLegalMoves(state: ChessGameState, color: PieceColor): ChessMove[] {
  const all: ChessMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (p && p.color === color) {
        const pseudo = getPseudoMovesForPiece(state.board, r, c, state.enPassantTarget);
        for (const m of pseudo) {
          const nb = applyMoveOnBoard(state.board, m);
          if (!isKingInCheck(nb, color)) all.push(m);
        }
      }
    }
  }
  return all;
}

export function applyChessMove(state: ChessGameState, move: ChessMove): ChessGameState {
  const moving = state.board[move.from.r][move.from.c];
  if (!moving) return state;

  const captured = move.isEnPassant
    ? state.board[move.from.r][move.to.c]
    : state.board[move.to.r][move.to.c];

  const nextBoard = applyMoveOnBoard(state.board, move);
  const nextTurn: PieceColor = state.turn === 'w' ? 'b' : 'w';

  let nextEnPassant: ChessCoord | null = null;
  if (moving.type === 'p' && Math.abs(move.to.r - move.from.r) === 2) {
    nextEnPassant = { r: (move.from.r + move.to.r) / 2, c: move.from.c };
  }

  const capturedByWhite = [...state.capturedByWhite];
  const capturedByBlack = [...state.capturedByBlack];
  if (captured) {
    if (state.turn === 'w') capturedByWhite.push(captured);
    else capturedByBlack.push(captured);
  }

  const tempState: ChessGameState = {
    board: nextBoard,
    turn: nextTurn,
    enPassantTarget: nextEnPassant,
    status: 'playing',
    winner: null,
    capturedByWhite,
    capturedByBlack,
    lastMove: { ...move, captured },
  };

  const nextLegal = getAllLegalMoves(tempState, nextTurn);
  const inCheck = isKingInCheck(nextBoard, nextTurn);

  if (nextLegal.length === 0) {
    tempState.status = inCheck ? 'checkmate' : 'stalemate';
    tempState.winner = inCheck ? state.turn : null;
  } else if (inCheck) {
    tempState.status = 'check';
  }

  return tempState;
}

function evaluateBoard(board: (ChessPiece | null)[][], perspective: PieceColor): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const centerBonus = (3.5 - Math.abs(3.5 - r)) * 4 + (3.5 - Math.abs(3.5 - c)) * 4;
      const val = PIECE_VALUES[p.type] + centerBonus;
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

export function chooseBestCpuMove(state: ChessGameState): ChessMove | null {
  const cpuColor = state.turn;
  const moves = getAllLegalMoves(state, cpuColor);
  if (moves.length === 0) return null;

  // Ordena capturas primeiro para poda eficiente
  moves.sort((a, b) => (b.captured ? PIECE_VALUES[b.captured.type] : 0) - (a.captured ? PIECE_VALUES[a.captured.type] : 0));

  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const m of moves) {
    const afterCpu = applyChessMove(state, m);
    if (afterCpu.status === 'checkmate') return m;

    // Resposta do oponente (profundidade 2)
    const oppMoves = getAllLegalMoves(afterCpu, afterCpu.turn);
    let worstForCpu = Infinity;
    if (oppMoves.length === 0) {
      worstForCpu = evaluateBoard(afterCpu.board, cpuColor);
    } else {
      for (const om of oppMoves.slice(0, 18)) {
        const afterOpp = applyChessMove(afterCpu, om);
        const s = evaluateBoard(afterOpp.board, cpuColor);
        if (s < worstForCpu) worstForCpu = s;
      }
    }

    const jitter = Math.random() * 6;
    if (worstForCpu + jitter > bestScore) {
      bestScore = worstForCpu + jitter;
      bestMove = m;
    }
  }

  return bestMove;
}
