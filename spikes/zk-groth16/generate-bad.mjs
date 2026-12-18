import { buildPoseidon } from "circomlibjs";
import { writeFileSync } from "node:fs";

const poseidon = await buildPoseidon();
const F = poseidon.F;
// Illegal board: 6 in a row + 1 isolated cell (cannot be partitioned into 3/2/2).
const board = new Array(36).fill(0);
for (let x = 0; x < 6; x++) board[x] = 1;
board[35] = 1;
const salt = 123456789012345678901234567890n;
let h = poseidon([F.e(salt), F.e(board[0])]);
for (let i = 1; i < 36; i++) h = poseidon([h, F.e(board[i])]);
const input = {
  board,
  salt: salt.toString(),
  shipX: [0, 0, 5],
  shipY: [0, 0, 5],
  shipDir: [0, 0, 0],
};
writeFileSync("build/input-bad.json", JSON.stringify(input, null, 2));
console.log("illegal board commitment", F.toString(h));
