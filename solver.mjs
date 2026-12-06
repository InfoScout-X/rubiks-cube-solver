// Rubik's Cube solver: Kociemba's two-phase method, written from the
// published description of the algorithm (cubie coordinates, move tables,
// pruning tables, iterative-deepening search). The public surface is:
//   solveFacelets(facelets, nodeBudget, targetLength) -> { moves, nodes }
//   verifyFacelets(facelets, moveNames) -> boolean
//   solveCube(cube, nodeBudget, targetLength) -> { moves, nodes }
// Everything here is a pure function of its arguments: no clock, no
// randomness, no I/O, no environment reads. Search effort is counted in
// visited nodes, so a fixed budget always yields the same answer.

export const FACES = 'URFDLB';
export const solvedFacelets =
  'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// ------------------------------------------------------------ cubie model
// Corners sit at URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges at UR UF UL
// UB DR DF DL DB FR FL BL BR (0..11). Each face turn is one permutation of
// the pieces plus one orientation delta per piece. Move number m means face
// m/3, turned (m%3)+1 quarter turns: 0 = quarter, 1 = half, 2 = prime.

const CORNER_PERM = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const CORNER_TWIST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EDGE_PERM = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const EDGE_FLIP = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

function freshCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// One quarter turn of `face` on the corners / edges of cube `c` in place.
function quarterCorners(c, face) {
  const perm = CORNER_PERM[face];
  const twist = CORNER_TWIST[face];
  const nextCp = new Array(8);
  const nextCo = new Array(8);
  for (let slot = 0; slot < 8; slot++) {
    const src = perm[slot];
    nextCp[slot] = c.cp[src];
    nextCo[slot] = (c.co[src] + twist[slot]) % 3;
  }
  c.cp = nextCp;
  c.co = nextCo;
}

function quarterEdges(c, face) {
  const perm = EDGE_PERM[face];
  const flip = EDGE_FLIP[face];
  const nextEp = new Array(12);
  const nextEo = new Array(12);
  for (let slot = 0; slot < 12; slot++) {
    const src = perm[slot];
    nextEp[slot] = c.ep[src];
    nextEo[slot] = (c.eo[src] + flip[slot]) % 2;
  }
  c.ep = nextEp;
  c.eo = nextEo;
}

function applyMove(c, move) {
  const face = (move / 3) | 0;
  const quarters = (move % 3) + 1;
  for (let k = 0; k < quarters; k++) {
    quarterCorners(c, face);
    quarterEdges(c, face);
  }
}

export function isSolvedCube(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

export function moveNumber(name) {
  const parsed = /^([URFDLB])([2']?)$/.exec(name);
  if (parsed === null) return -1;
  const power = parsed[2] === '' ? 0 : parsed[2] === '2' ? 1 : 2;
  return FACES.indexOf(parsed[1]) * 3 + power;
}

// ------------------------------------------------- facelets, Kociemba order
const slotIndex = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_SLOTS = [
  [slotIndex('U', 9), slotIndex('R', 1), slotIndex('F', 3)],
  [slotIndex('U', 7), slotIndex('F', 1), slotIndex('L', 3)],
  [slotIndex('U', 1), slotIndex('L', 1), slotIndex('B', 3)],
  [slotIndex('U', 3), slotIndex('B', 1), slotIndex('R', 3)],
  [slotIndex('D', 3), slotIndex('F', 9), slotIndex('R', 7)],
  [slotIndex('D', 1), slotIndex('L', 9), slotIndex('F', 7)],
  [slotIndex('D', 7), slotIndex('B', 9), slotIndex('L', 7)],
  [slotIndex('D', 9), slotIndex('R', 9), slotIndex('B', 7)],
];
const EDGE_SLOTS = [
  [slotIndex('U', 6), slotIndex('R', 2)],
  [slotIndex('U', 8), slotIndex('F', 2)],
  [slotIndex('U', 4), slotIndex('L', 2)],
  [slotIndex('U', 2), slotIndex('B', 2)],
  [slotIndex('D', 6), slotIndex('R', 8)],
  [slotIndex('D', 2), slotIndex('F', 8)],
  [slotIndex('D', 4), slotIndex('L', 8)],
  [slotIndex('D', 8), slotIndex('B', 8)],
  [slotIndex('F', 6), slotIndex('R', 4)],
  [slotIndex('F', 4), slotIndex('L', 6)],
  [slotIndex('B', 6), slotIndex('L', 4)],
  [slotIndex('B', 4), slotIndex('R', 6)],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function toFacelets(c) {
  const out = new Array(54);
  for (let face = 0; face < 6; face++) out[9 * face + 4] = FACES[face];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_SLOTS[i][(n + c.co[i]) % 3]] = CORNER_COLORS[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_SLOTS[i][(n + c.eo[i]) % 2]] = EDGE_COLORS[c.ep[i]][n];
    }
  }
  return out.join('');
}

export function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let face = 0; face < 6; face++) {
    if (s[9 * face + 4] !== FACES[face]) return null;
  }
  const c = freshCube();
  const seenCorners = new Set();
  for (let i = 0; i < 8; i++) {
    // The orientation is the slot holding a U/D colour.
    let ori = 0;
    while (ori < 3 && s[CORNER_SLOTS[i][ori]] !== 'U' && s[CORNER_SLOTS[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const first = s[CORNER_SLOTS[i][ori]];
    const second = s[CORNER_SLOTS[i][(ori + 1) % 3]];
    const third = s[CORNER_SLOTS[i][(ori + 2) % 3]];
    const piece = CORNER_COLORS.findIndex(
      (cc) => cc[0] === first && cc[1] === second && cc[2] === third,
    );
    if (piece < 0 || seenCorners.has(piece)) return null;
    seenCorners.add(piece);
    c.cp[i] = piece;
    c.co[i] = ori;
  }
  const seenEdges = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_SLOTS[i][0]];
    const b = s[EDGE_SLOTS[i][1]];
    let piece = EDGE_COLORS.findIndex((ec) => ec[0] === a && ec[1] === b);
    let flipped = 0;
    if (piece < 0) {
      piece = EDGE_COLORS.findIndex((ec) => ec[0] === b && ec[1] === a);
      flipped = 1;
    }
    if (piece < 0 || seenEdges.has(piece)) return null;
    seenEdges.add(piece);
    c.ep[i] = piece;
    c.eo[i] = flipped;
  }
  // Reject strings that name no reachable cube (wrong parity / twist sum).
  if (toFacelets(c) !== s) return null;
  return c;
}

/** Applies move names to a facelet string; returns the resulting facelets. */
export function applyMoves(facelets, moveNames) {
  const c = parseFacelets(facelets);
  if (c === null) throw new Error('not a cube facelet string');
  for (const name of moveNames) {
    const m = moveNumber(name);
    if (m < 0) throw new Error(`not a move: ${name}`);
    applyMove(c, m);
  }
  return toFacelets(c);
}

// ------------------------------------------------------------ coordinates
// A coordinate packs one aspect of the cube into a single integer, so a
// whole position becomes a few small numbers and a move becomes a table
// lookup. Combination/permutation ranks follow Kociemba's convention.

function choose(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n / 2) k = n - k;
  let result = 1;
  for (let top = n, bottom = 1; top !== n - k; top--, bottom++) {
    result *= top;
    result /= bottom;
  }
  return result;
}

function factorial(n) {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function rotateLeft(arr, lo, hi) {
  const saved = arr[lo];
  for (let i = lo; i < hi; i++) arr[i] = arr[i + 1];
  arr[hi] = saved;
}

function rotateRight(arr, lo, hi) {
  const saved = arr[hi];
  for (let i = hi; i > lo; i--) arr[i] = arr[i - 1];
  arr[lo] = saved;
}

// Rank of the cubies `lo..hi` inside `perm`: a combination rank (where
// those cubies sit) times the permutation rank of the cubies themselves.
// Scanning from the end ranks the E-slice edges the way the slice
// coordinate needs them. Slots holding other cubies are left as -1 by the
// inverse below; the getters only ever look at the ranked cubies, so -1
// entries are never read as pieces.
function rankPermutation(perm, lo, hi, fromEnd) {
  const count = hi - lo;
  const last = perm.length - 1;
  const ours = new Array(count + 1).fill(-1);
  let combination = 0;
  let placed = 0;
  if (fromEnd) {
    for (let j = last; j >= 0; j--) {
      if (perm[j] >= lo && perm[j] <= hi) {
        combination += choose(last - j, placed + 1);
        ours[count - placed] = perm[j];
        placed++;
      }
    }
  } else {
    for (let j = 0; j <= last; j++) {
      if (perm[j] >= lo && perm[j] <= hi) {
        combination += choose(j, placed + 1);
        ours[placed] = perm[j];
        placed++;
      }
    }
  }
  let permutation = 0;
  for (let j = count; j >= 0; j--) {
    let turns = 0;
    while (ours[j] !== lo + j) {
      rotateLeft(ours, 0, j);
      turns++;
    }
    permutation = (j + 1) * permutation + turns;
  }
  return combination * factorial(count + 1) + permutation;
}

function unrankPermutation(perm, index, lo, hi, fromEnd) {
  const count = hi - lo;
  const last = perm.length - 1;
  const ours = new Array(count + 1);
  for (let i = 0; i <= count; i++) ours[i] = i + lo;
  const permModulus = factorial(count + 1);
  let permutation = index % permModulus;
  let combination = (index / permModulus) | 0;
  for (let i = 0; i <= last; i++) perm[i] = -1;
  for (let j = 1; j <= count; j++) {
    let turns = permutation % (j + 1);
    permutation = (permutation / (j + 1)) | 0;
    while (turns > 0) {
      rotateRight(ours, 0, j);
      turns--;
    }
  }
  let remaining = count;
  if (fromEnd) {
    for (let j = 0; j <= last; j++) {
      const ways = choose(last - j, remaining + 1);
      if (combination - ways >= 0) {
        perm[j] = ours[count - remaining];
        combination -= ways;
        remaining--;
      }
    }
  } else {
    for (let j = last; j >= 0; j--) {
      const ways = choose(j, remaining + 1);
      if (combination - ways >= 0) {
        perm[j] = ours[remaining];
        combination -= ways;
        remaining--;
      }
    }
  }
}

// Corner twist: base-3 number of the first seven corners (the eighth is
// forced by the twist sum). Edge flip: same idea, base 2, first eleven.
function twistOf(c) {
  let value = 0;
  for (let i = 0; i <= 6; i++) value = 3 * value + c.co[i];
  return value;
}

function setTwist(c, value) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    const digit = value % 3;
    value = (value / 3) | 0;
    c.co[i] = digit;
    sum += digit;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
}

function flipOf(c) {
  let value = 0;
  for (let i = 0; i <= 10; i++) value = 2 * value + c.eo[i];
  return value;
}

function setFlip(c, value) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    const digit = value % 2;
    value = (value / 2) | 0;
    c.eo[i] = digit;
    sum += digit;
  }
  c.eo[11] = (2 - (sum % 2)) % 2;
}

const COORDS = {
  twist: { get: twistOf, set: setTwist, corner: true },
  flip: { get: flipOf, set: setFlip, corner: false },
  FRtoBR: { get: (c) => rankPermutation(c.ep, 8, 11, true), set: (c, v) => unrankPermutation(c.ep, v, 8, 11, true), corner: false },
  URFtoDLF: { get: (c) => rankPermutation(c.cp, 0, 5, false), set: (c, v) => unrankPermutation(c.cp, v, 0, 5, false), corner: true },
  URtoDF: { get: (c) => rankPermutation(c.ep, 0, 5, false), set: (c, v) => unrankPermutation(c.ep, v, 0, 5, false), corner: false },
  URtoUL: { get: (c) => rankPermutation(c.ep, 0, 2, false), set: (c, v) => unrankPermutation(c.ep, v, 0, 2, false), corner: false },
  UBtoDF: { get: (c) => rankPermutation(c.ep, 3, 5, false), set: (c, v) => unrankPermutation(c.ep, v, 3, 5, false), corner: false },
};

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE = 495; // C(12,4): where the four E-slice edges sit
const N_SLICE2 = 24; // permutations of the four E-slice edges
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;

function cornerParity(c) {
  let inversions = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) {
      if (c.cp[j] > c.cp[i]) inversions++;
    }
  }
  return inversions % 2;
}

// ------------------------------------------------------------------ tables
const T = {};
let tablesReady = false;

// For every value of coordinate `name`, the value after each of the 18
// moves. Built by setting the coordinate, turning the scratch cube once
// per power, and reading the coordinate back; a fourth quarter turn
// restores the scratch cube for the next face.
function buildMoveTable(name, size) {
  const coord = COORDS[name];
  const table = new Int32Array(size * 18);
  const scratch = freshCube();
  for (let i = 0; i < size; i++) {
    coord.set(scratch, i);
    for (let face = 0; face < 6; face++) {
      for (let power = 0; power < 3; power++) {
        if (coord.corner) quarterCorners(scratch, face);
        else quarterEdges(scratch, face);
        table[i * 18 + face * 3 + power] = coord.get(scratch);
      }
      if (coord.corner) quarterCorners(scratch, face);
      else quarterEdges(scratch, face);
    }
  }
  return table;
}

// Breadth-first distances from state 0 over `moves`; `step(state, move)`
// gives the successor state. One queue pass, one expansion per state.
function buildPruning(size, moves, step) {
  const dist = new Int16Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (let k = 0; k < moves.length; k++) {
      const nxt = step(cur, moves[k]);
      if (dist[nxt] === -1) {
        dist[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return dist;
}

export function initTables() {
  if (tablesReady) return;
  T.twist = buildMoveTable('twist', N_TWIST);
  T.flip = buildMoveTable('flip', N_FLIP);
  T.FRtoBR = buildMoveTable('FRtoBR', N_FRtoBR);
  T.URFtoDLF = buildMoveTable('URFtoDLF', N_URFtoDLF);
  T.URtoDF = buildMoveTable('URtoDF', N_URtoDF);
  T.URtoUL = buildMoveTable('URtoUL', N_URtoUL);
  T.UBtoDF = buildMoveTable('UBtoDF', N_UBtoDF);
  // Slice-only move table, read off FRtoBR with permutation part 0: where
  // the slice edges land depends only on the slice and the move.
  T.slice = new Int16Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) {
      T.slice[s * 18 + m] = (T.FRtoBR[s * 24 * 18 + m] / 24) | 0;
    }
  }
  const everyMove = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: (twist, slice) and (flip, slice) distances to the subgroup.
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, everyMove, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, everyMove, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  // Phase 2 moves only: U U2 U' R2 F2 D D2 D' L2 B2.
  const phase2Moves = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
  // Parity change per move, indexed [parity][move]: a quarter turn of
  // U/D/F/B flips corner parity, a half turn or an R/L quarter does not.
  const parityMove = [
    [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
    [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  ];
  T.parityMove = parityMove;
  T.moves2 = phase2Moves;
  // Phase 2: (corner perm, slice perm, parity) and (edge perm, slice
  // perm, parity) distances. In phase 2 the slice edges stay in the
  // slice, so the FRtoBR coordinate is just its permutation part (0..23).
  T.sliceURFtoDLFParity = buildPruning(N_SLICE2 * N_URFtoDLF * 2, phase2Moves, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const coord = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[coord * 18 + m] * N_SLICE2 + (T.FRtoBR[slice * 18 + m] % 24)) * 2 + parityMove[parity][m];
  });
  T.sliceURtoDFParity = buildPruning(N_SLICE2 * N_URtoDF * 2, phase2Moves, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const coord = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[coord * 18 + m] * N_SLICE2 + (T.FRtoBR[slice * 18 + m] % 24)) * 2 + parityMove[parity][m];
  });
  tablesReady = true;
}

// ------------------------------------------------------ move-order pruning
// After a move of face f, the next face may not be f, and may not be the
// opposite face when that would repeat the pair in reverse order (U after
// D, R after L, F after B are dropped; the other order is kept). Face 6
// means "no previous move", i.e. the start of a phase.
function successorsFor(lastFace, moves) {
  return moves.filter((m) => {
    const face = (m / 3) | 0;
    return lastFace === 6 || (face !== lastFace && face !== lastFace - 3);
  });
}

const PHASE1_MOVES = Array.from({ length: 18 }, (_, m) => m);
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const NEXT1 = Array.from({ length: 7 }, (_, last) => successorsFor(last, PHASE1_MOVES));
const NEXT2 = Array.from({ length: 7 }, (_, last) => successorsFor(last, PHASE2_MOVES));
const IN_PHASE2 = new Uint8Array(18);
for (const m of PHASE2_MOVES) IN_PHASE2[m] = 1;

// ------------------------------------------------------------------ search
/**
 * Solves one cube. Returns { moves: number[] | null, nodes } where moves
 * is the shortest solution found within `nodeBudget` search nodes (at
 * most 22 moves), or null when none was found in budget. `targetLength`:
 * stop early once a solution this short is found (0 disables).
 * Deterministic in the budget: the same cube and budget always give the
 * same moves and the same node count.
 */
export function solveCube(cube, nodeBudget, targetLength = 0) {
  initTables();
  const flip0 = COORDS.flip.get(cube);
  const twist0 = COORDS.twist.get(cube);
  const frtobr0 = COORDS.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORDS.URFtoDLF.get(cube);
  const urtoul0 = COORDS.URtoUL.get(cube);
  const ubtodf0 = COORDS.UBtoDF.get(cube);
  const ep0 = cube.ep.slice();

  const path = new Int8Array(64);
  let best = null;
  let bestLen = 23; // accept at most 22; keep improving while nodes remain
  let spent = 0;
  let stop = false;

  // Lower bounds on the moves still needed, from the pruning tables.
  const phase1Bound = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  // Here `slicePerm` is the FRtoBR value inside phase 2, which is < 24
  // there because the slice edges never leave the slice.
  const phase2Bound = (urtodf, urftodlf, slicePerm, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + slicePerm) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + slicePerm) * 2 + parity],
    );

  // Depth-first phase 2: finish the cube in `togo` phase-2 moves.
  // Returns true when the tail of `path` from `depth` solves it.
  function searchPhase2(depth, togo, urtodf, urftodlf, slicePerm, parity, lastFace) {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return phase2Bound(urtodf, urftodlf, slicePerm, parity) === 0;
    if (phase2Bound(urtodf, urftodlf, slicePerm, parity) > togo) return false;
    for (const m of NEXT2[lastFace]) {
      path[depth] = m;
      const solved = searchPhase2(
        depth + 1,
        togo - 1,
        T.URtoDF[urtodf * 18 + m],
        T.URFtoDLF[urftodlf * 18 + m],
        T.FRtoBR[slicePerm * 18 + m],
        T.parityMove[parity][m],
        (m / 3) | 0,
      );
      if (solved) return true;
      if (stop) return false;
    }
    return false;
  }

  // Given a phase-1 prefix of length `d1` already in `path`, try every
  // phase-2 length (shortest first) that could still beat the best
  // solution so far, and record the first success.
  function finishFromPhase1(d1) {
    let urftodlf = urftodlf0;
    let slicePerm = frtobr0;
    let parity = parity0;
    const ep = ep0.slice();
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      const face = (m / 3) | 0;
      const quarters = (m % 3) + 1;
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      slicePerm = T.FRtoBR[slicePerm * 18 + m];
      parity = T.parityMove[parity][m];
      for (let k = 0; k < quarters; k++) {
        const nextEp = new Array(12);
        for (let slot = 0; slot < 12; slot++) nextEp[slot] = ep[EDGE_PERM[face][slot]];
        for (let slot = 0; slot < 12; slot++) ep[slot] = nextEp[slot];
      }
    }
    // The URtoDF coordinate after the prefix, read off the scratch edge
    // permutation the prefix was applied to (no merge table needed).
    const urtodf = rankPermutation(ep, 0, 5, false);
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const shortestTail = phase2Bound(urtodf, urftodlf, slicePerm, parity);
    for (let d2 = shortestTail; d1 + d2 < bestLen; d2++) {
      if (searchPhase2(d1, d2, urtodf, urftodlf, slicePerm, parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (targetLength > 0 && bestLen <= targetLength) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  // Depth-first phase 1: reach the subgroup in `togo` moves, then hand
  // each subgroup position to finishFromPhase1. The last phase-1 move
  // must not already be a phase-2 move, or the two phases would overlap.
  function searchPhase1(depth, togo, flip, twist, slice, lastFace) {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (phase1Bound(flip, twist, slice) === 0 && (depth === 0 || !IN_PHASE2[path[depth - 1]])) {
        finishFromPhase1(depth);
      }
      return;
    }
    if (phase1Bound(flip, twist, slice) > togo) return;
    for (const m of NEXT1[lastFace]) {
      path[depth] = m;
      searchPhase1(
        depth + 1,
        togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        T.slice[slice * 18 + m],
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  // Iterative deepening on the phase-1 length; every new best shortens
  // the ceiling for the phases that follow.
  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    searchPhase1(0, d1, flip0, twist0, slice0, 6);
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

/** Solves a 54-letter facelet string. Throws when it names no cube. */
export function solveFacelets(facelets, nodeBudget, targetLength = 0) {
  const cube = parseFacelets(facelets);
  if (cube === null) throw new Error('facelets name no cube');
  if (isSolvedCube(cube)) return { moves: [], nodes: 0 };
  const { moves, nodes } = solveCube(cube, nodeBudget, targetLength);
  return { moves: moves === null ? null : moves.map(moveName), nodes };
}

/** True when the move names solve the facelet string. Independent replay. */
export function verifyFacelets(facelets, moveNames) {
  const c = parseFacelets(facelets);
  if (c === null) return false;
  for (const name of moveNames) {
    const m = moveNumber(name);
    if (m < 0) return false;
    applyMove(c, m);
  }
  return isSolvedCube(c);
}
