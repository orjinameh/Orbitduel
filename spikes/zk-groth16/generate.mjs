import { buildPoseidon } from "circomlibjs";
import { writeFileSync } from "node:fs";

const poseidon = await buildPoseidon();
const F = poseidon.F;

// Legal 3/2/2 fleet:
// ship 0: length 3, horizontal, anchor (0,0) -> cells (0,0),(1,0),(2,0)
// ship 1: length 2, vertical,   anchor (4,1) -> cells (4,1),(4,2)
// ship 2: length 2, horizontal, anchor (0,4) -> cells (0,4),(1,4)
const ships = [
  { x: 0, y: 0, len: 3, dir: 0 },
  { x: 4, y: 1, len: 2, dir: 1 },
  { x: 0, y: 4, len: 2, dir: 0 },
];
const board = new Array(36).fill(0);
for (const s of ships) {
  for (let k = 0; k < s.len; k++) {
    const cx = s.dir === 0 ? s.x + k : s.x;
    const cy = s.dir === 1 ? s.y + k : s.y;
    board[cy * 6 + cx] = 1;
  }
}
const salt = 123456789012345678901234567890n;
let h = poseidon([F.e(salt), F.e(board[0])]);
for (let i = 1; i < 36; i++) {
  h = poseidon([h, F.e(board[i])]);
}
const commitment = F.toString(h);
const input = {
  board,
  salt: salt.toString(),
  shipX: ships.map((s) => s.x),
  shipY: ships.map((s) => s.y),
  shipDir: ships.map((s) => s.dir),
};
writeFileSync("build/input.json", JSON.stringify(input, null, 2));
writeFileSync("build/meta.json", JSON.stringify({ commitment, board, ships, salt: salt.toString() }, null, 2));
console.log("commitment", commitment);
