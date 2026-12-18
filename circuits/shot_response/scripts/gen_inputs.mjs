// Generates Prover.toml for circuits/shot_response from a demo board.
// Uses the same Poseidon2 hash as the circuit (bb.js 0.87.0).
import { writeFileSync } from "node:fs";
import { Barretenberg, Fr } from "@aztec/bb.js";

const api = await Barretenberg.new({ threads: 1 });

// Legal 6x6 fleet: 3 ships of length 3, 2, 2.
const board = [
  1, 1, 1, 0, 0, 0, // length-3 horizontal at (0,0)
  0, 0, 0, 0, 0, 0,
  0, 1, 1, 0, 0, 0, // length-2 horizontal at (1,2)
  0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 1, 0, // length-2 vertical at (4,4)-(4,5)
  0, 0, 0, 0, 1, 0,
];
const salt = 123456789n;

const inputs = [...board.map((b) => BigInt(b)), salt].map((v) => new Fr(v));
const commitment = await api.poseidon2Hash(inputs);
await api.destroy();

const x = 1;
const y = 0;
const result = board[y * 6 + x]; // 1 = hit

const toml = `board = [${board.map((b) => `"${b}"`).join(", ")}]
salt = "${salt}"
commitment = "${commitment.toString()}"
x = "${x}"
y = "${y}"
result = "${result}"
`;
writeFileSync(new URL("../Prover.toml", import.meta.url), toml);
console.log("commitment =", commitment.toString());
console.log("shot (x,y) =", x, y, "result =", result);
