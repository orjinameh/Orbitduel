// Node-side Orbit Duel board commitment helpers (Poseidon Merkle tree, 64 leaves).
// MUST match contracts/game/src/lib.rs, zk/circuit/fleet.circom and
// app/src/game/board.ts.
import { createHash, randomBytes } from "node:crypto";
import {
  bigIntToBytes32,
  bytesToBigInt,
  poseidon2,
} from "./poseidon.mjs";
import { POSEIDON_FIELD } from "./poseidonConstants.mjs";

export const GRID = 6;
export const CELLS = 36;
export const LEAVES = 64;
export const DEPTH = 6;

export function sha256(...parts) {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
}

/** Canonical BN254 scalar (reduce mod Fr if needed; valid salts are unchanged). */
export function canonicalSalt(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.length !== 32) throw new Error("salt must be 32 bytes");
  const n = bytesToBigInt(buf);
  if (n < POSEIDON_FIELD) return buf;
  return Buffer.from(bigIntToBytes32(n % POSEIDON_FIELD));
}

export function leafHash(bit, salt) {
  return Buffer.from(
    bigIntToBytes32(poseidon2(BigInt(bit & 1), bytesToBigInt(canonicalSalt(salt)))),
  );
}

export function buildBoard(cells, { salts, seed, ships } = {}) {
  if (cells.length !== CELLS) throw new Error("board must have 36 cells");
  if (!salts) {
    salts = [];
    for (let i = 0; i < LEAVES; i++) {
      if (seed !== undefined) {
        const s = Buffer.alloc(32);
        for (let j = 0; j < 31; j++) s[j] = (seed + i * 7 + j) & 0xff;
        salts.push(s);
      } else {
        const s = Buffer.alloc(32);
        randomBytes(31).copy(s);
        salts.push(s);
      }
    }
  }
  if (salts.length !== LEAVES) throw new Error("expected 64 salts");
  const useSalts = salts.map((s) => canonicalSalt(s));
  const levels = [];
  let level = [];
  for (let i = 0; i < LEAVES; i++) {
    if (i < CELLS) level.push(leafHash(cells[i], useSalts[i]));
    else level.push(Buffer.alloc(32));
  }
  levels.push(level);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const l = bytesToBigInt(level[i]);
      const r = bytesToBigInt(level[i + 1]);
      next.push(Buffer.from(bigIntToBytes32(poseidon2(l, r))));
    }
    levels.push(next);
    level = next;
  }
  return { cells: [...cells], salts: useSalts, levels, root: levels[DEPTH][0], ships };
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

/** Placement hints in fixed [length 3, 2, 2] order, or null. */
export function placementHintsFromShips(ships) {
  if (!Array.isArray(ships) || ships.length !== 3) return null;
  const ordered = [...ships].sort((a, b) => b.len - a.len);
  if (ordered.map((s) => s.len).join(",") !== "3,2,2") return null;
  if (ordered.some((s) => s.x < 0 || s.y < 0)) return null;
  return {
    shipX: ordered.map((s) => s.x),
    shipY: ordered.map((s) => s.y),
    shipDir: ordered.map((s) => (s.v || s.dir ? 1 : 0)),
  };
}

/** Recover one valid placement-hint witness from a legal board's cells. */
export function findPlacementHints(cells) {
  if (!isLegalFleet(cells)) return null;
  const placements = (len) => {
    const out = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        for (const v of [0, 1]) {
          const cs = [];
          let ok = true;
          for (let k = 0; k < len; k++) {
            const cx = v ? x : x + k;
            const cy = v ? y + k : y;
            if (cx >= GRID || cy >= GRID || cells[cy * GRID + cx] !== 1) {
              ok = false;
              break;
            }
            cs.push(cy * GRID + cx);
          }
          if (ok) out.push({ x, y, v, cells: cs });
        }
      }
    }
    return out;
  };
  const p2s = placements(2);
  for (const p3 of placements(3)) {
    const rem1 = [...cells];
    for (const c of p3.cells) rem1[c] = 0;
    for (let i = 0; i < p2s.length; i++) {
      const a = p2s[i];
      if (a.cells.some((c) => rem1[c] !== 1)) continue;
      const rem2 = [...rem1];
      for (const c of a.cells) rem2[c] = 0;
      for (let j = i + 1; j < p2s.length; j++) {
        const b = p2s[j];
        if (b.cells.some((c) => rem2[c] !== 1)) continue;
        const rem3 = [...rem2];
        for (const c of b.cells) rem3[c] = 0;
        if (rem3.every((v) => v === 0)) {
          return {
            shipX: [p3.x, a.x, b.x],
            shipY: [p3.y, a.y, b.y],
            shipDir: [p3.v, a.v, b.v],
          };
        }
      }
    }
  }
  return null;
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
