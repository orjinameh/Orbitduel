// Node-side Orbit Duel board commitment helpers (SHA-256 Merkle tree, 64 leaves).
// MUST match contracts/game/src/lib.rs exactly.
import { createHash, randomBytes } from "node:crypto";

export const GRID = 6;
export const CELLS = 36;
export const LEAVES = 64;
export const DEPTH = 6;

export function sha256(...parts) {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
}

export function leafHash(bit, salt) {
  return sha256(Buffer.from([bit]), salt);
}

export function buildBoard(cells, { salts, seed } = {}) {
  if (cells.length !== CELLS) throw new Error("board must have 36 cells");
  if (!salts) {
    salts = [];
    for (let i = 0; i < LEAVES; i++) {
      if (seed !== undefined) {
        const s = Buffer.alloc(32);
        for (let j = 0; j < 32; j++) s[j] = (seed + i * 7 + j) & 0xff;
        salts.push(s);
      } else {
        salts.push(randomBytes(32));
      }
    }
  }
  const levels = [];
  let level = [];
  for (let i = 0; i < LEAVES; i++) {
    const bit = i < CELLS ? cells[i] : 0;
    level.push(leafHash(bit, salts[i]));
  }
  levels.push(level);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(sha256(level[i], level[i + 1]));
    }
    levels.push(next);
    level = next;
  }
  return { cells: [...cells], salts, levels, root: levels[DEPTH][0] };
}

export function merklePath(board, index) {
  const out = [];
  let idx = index;
  for (let level = 0; level < DEPTH; level++) {
    out.push(board.levels[level][idx ^ 1]);
    idx >>= 1;
  }
  return Buffer.concat(out);
}

export function boardBytes(board) {
  return Buffer.from(board.cells);
}

export function saltsBytes(board) {
  return Buffer.concat(board.salts);
}

export function isLegalFleet(cells) {
  if (cells.length !== CELLS) return false;
  if (cells.some((b) => b !== 0 && b !== 1)) return false;
  if (cells.reduce((a, b) => a + b, 0) !== 7) return false;
  const clear = (rem, x, y, len, horizontal) => {
    for (let k = 0; k < len; k++) {
      const cx = horizontal ? x + k : x;
      const cy = horizontal ? y : y + k;
      if (rem[cy * 6 + cx] !== 1) return false;
    }
    for (let k = 0; k < len; k++) {
      const cx = horizontal ? x + k : x;
      const cy = horizontal ? y : y + k;
      rem[cy * 6 + cx] = 0;
    }
    return true;
  };
  const singleLen2 = (rem) => {
    const ones = [];
    for (let i = 0; i < 36; i++) if (rem[i] === 1) ones.push(i);
    if (ones.length !== 2) return false;
    const [a, b] = ones;
    const ax = a % 6, ay = Math.floor(a / 6);
    const bx = b % 6, by = Math.floor(b / 6);
    return (ay === by && bx === ax + 1) || (ax === bx && by === ay + 1);
  };
  const coverTwo = (rem) => {
    if (rem.reduce((a, b) => a + b, 0) !== 4) return false;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 5; x++) {
      const tmp = [...rem];
      if (clear(tmp, x, y, 2, true) && singleLen2(tmp)) return true;
    }
    for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) {
      const tmp = [...rem];
      if (clear(tmp, x, y, 2, false) && singleLen2(tmp)) return true;
    }
    return false;
  };
  for (let y = 0; y < 6; y++) for (let x = 0; x < 4; x++) {
    const rem = [...cells];
    if (clear(rem, x, y, 3, true) && coverTwo(rem)) return true;
  }
  for (let x = 0; x < 6; x++) for (let y = 0; y < 4; y++) {
    const rem = [...cells];
    if (clear(rem, x, y, 3, false) && coverTwo(rem)) return true;
  }
  return false;
}

export function legalBoardA() {
  const c = Array(36).fill(0);
  c[0] = c[1] = c[2] = 1; // length 3 row 0
  c[2 * 6 + 1] = c[2 * 6 + 2] = 1; // length 2 row 2
  c[4 * 6 + 4] = c[5 * 6 + 4] = 1; // length 2 col 4
  return c;
}

export function legalBoardB() {
  const c = Array(36).fill(0);
  c[5] = c[11] = c[17] = 1; // length 3 col 5
  c[18] = c[19] = 1; // length 2 row 3
  c[26] = c[32] = 1; // length 2 col 2
  return c;
}
