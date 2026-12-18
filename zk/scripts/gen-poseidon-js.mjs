// Generates the JS/TS Poseidon(2) constant modules from circomlibjs 0.1.7
// (BN254, t=3, d=5, rounds_f=8, rounds_p=57). Run once; outputs are committed.
import { writeFileSync } from "node:fs";
import constants from "../../spikes/zk-groth16/node_modules/circomlibjs/src/poseidon_constants.js";

const C = constants.C[1];
const M = constants.M[1];
const FIELD = "21888242871839275222246405745257275088548364400416034343698204186575808495617";

const fmt = (xs) => xs.map((x) => `\t"${x}",`).join("\n");
const fmtM = (rows) =>
  rows.map((row) => `\t[${row.map((x) => `"${x}"`).join(", ")}],`).join("\n");

const body = `// Auto-generated from circomlibjs 0.1.7 poseidon_constants.js (C[1], M[1]).
// Do not edit by hand; regenerate with zk/scripts/gen-poseidon-js.mjs.
export const POSEIDON_FIELD = ${FIELD}n;

export const POSEIDON_C: readonly string[] = [
${fmt(C)}
];

export const POSEIDON_M: readonly (readonly string[])[] = [
${fmtM(M)}
];
`;

writeFileSync("app/src/game/poseidonConstants.ts", body);
writeFileSync("scripts/lib/poseidonConstants.mjs", body.replace(/export const (\w+): [^=]+ =/g, "export const $1 ="));
console.log(`wrote C[1]=${C.length}, M[1]=${M.length}x${M[0].length}`);
