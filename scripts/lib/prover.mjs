// Orbit Duel fleet-legality prover (Node side).
// Generates a Groth16 proof for the 64-leaf Poseidon Merkle commitment and
// legal 3/2/2 fleet circuit (zk/circuit/fleet.circom), bound to match id and
// player address hash. Shared by the agent, Judge Mode and testnet scripts.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { groth16 } from "snarkjs";
import { buildBoard, findPlacementHints } from "./board.mjs";
import { bigIntToBytes32, bytesToBigInt } from "./poseidon.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Public prover artifacts are served by the PWA at /zk/* and also read by the
// Node prover (agent, Judge Mode, scripts). Keep one canonical copy.
export const FLEET_WASM_PATH =
  process.env.FLEET_WASM_PATH || resolve(ROOT, "app/public/zk/fleet.wasm");
export const FLEET_ZKEY_PATH =
  process.env.FLEET_ZKEY_PATH || resolve(ROOT, "app/public/zk/fleet.zkey");
export const FLEET_VK_PATH =
  process.env.FLEET_VK_PATH || resolve(ROOT, "zk/build/vk.json");

/** Leading zero byte + sha256(address_string)[0..31] -> canonical 248-bit field element. */
export function addressHashBytes(address) {
  const digest = createHash("sha256").update(String(address), "utf8").digest();
  const out = Buffer.alloc(32);
  out[0] = 0;
  digest.copy(out, 1, 0, 31);
  return out;
}

export function addressHashDecimal(address) {
  return bytesToBigInt(addressHashBytes(address)).toString();
}

/** Circuit input object (private board/salts/hints + public matchId/addressHash). */
export function fleetInput({ board, cells, salts, hints, matchId, address }) {
  const useCells = cells ?? board?.cells;
  const useSalts = salts ?? board?.salts;
  if (!Array.isArray(useCells) || useCells.length !== 36) {
    throw new Error("fleetInput: expected 36 board cells");
  }
  if (!Array.isArray(useSalts) || useSalts.length < 36) {
    throw new Error("fleetInput: expected at least 36 salts");
  }
  const useHints = hints ?? findPlacementHints(useCells);
  if (!useHints) throw new Error("fleetInput: board is not a legal 3/2/2 fleet");
  return {
    board: useCells.map((b) => Number(b) & 1),
    salts: useSalts.slice(0, 36).map((s) => bytesToBigInt(s).toString()),
    shipX: useHints.shipX.map(Number),
    shipY: useHints.shipY.map(Number),
    shipDir: useHints.shipDir.map(Number),
    matchId: String(matchId),
    addressHash: addressHashDecimal(address),
  };
}

function hex32(value) {
  return Buffer.from(bigIntToBytes32(BigInt(value))).toString("hex");
}

export function g1Hex(point) {
  return hex32(point[0]) + hex32(point[1]);
}

/** snarkjs G2 [x0, x1] -> Soroban x1||x0||y1||y0. */
export function g2Hex(point) {
  return hex32(point[0][1]) + hex32(point[0][0]) + hex32(point[1][1]) + hex32(point[1][0]);
}

export function packProof(proof) {
  const hex = g1Hex(proof.pi_a) + g2Hex(proof.pi_b) + g1Hex(proof.pi_c);
  return Buffer.from(hex, "hex");
}

export function packVk(vk) {
  if (!Array.isArray(vk.IC) || vk.IC.length !== 4) {
    throw new Error(`packVk: expected 4 IC points (3 public signals), got ${vk.IC?.length}`);
  }
  const hex =
    g1Hex(vk.vk_alpha_1) +
    g2Hex(vk.vk_beta_2) +
    g2Hex(vk.vk_gamma_2) +
    g2Hex(vk.vk_delta_2) +
    vk.IC.map(g1Hex).join("");
  const bytes = Buffer.from(hex, "hex");
  if (bytes.length !== 704) throw new Error(`packVk: bad length ${bytes.length}`);
  return bytes;
}

export function loadVk(path = FLEET_VK_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export async function proveFleet({
  board,
  cells,
  salts,
  hints,
  matchId,
  address,
  wasmPath = FLEET_WASM_PATH,
  zkeyPath = FLEET_ZKEY_PATH,
  root,
}) {
  const input = fleetInput({ board, cells, salts, hints, matchId, address });
  const { proof, publicSignals } = await groth16.fullProve(input, wasmPath, zkeyPath);
  const expectedRoot = root
    ? bytesToBigInt(root)
    : board?.root
      ? bytesToBigInt(board.root)
      : null;
  if (publicSignals.length !== 3) {
    throw new Error(`unexpected public signal count: ${publicSignals.length}`);
  }
  if (BigInt(publicSignals[1]) !== BigInt(matchId)) {
    throw new Error("prover public signal mismatch: matchId");
  }
  if (BigInt(publicSignals[2]) !== BigInt(input.addressHash)) {
    throw new Error("prover public signal mismatch: addressHash");
  }
  if (expectedRoot !== null && BigInt(publicSignals[0]) !== expectedRoot) {
    throw new Error("prover public signal mismatch: root");
  }
  return {
    root: Buffer.from(bigIntToBytes32(BigInt(publicSignals[0]))),
    proof: packProof(proof),
    publicSignals,
    input,
  };
}

/** Convenience for deterministic boards: build board from cells/salts then prove. */
export async function proveBoard({ cells, salts, ships, matchId, address, wasmPath, zkeyPath }) {
  const board = buildBoard(cells, { salts, ships });
  const hints = ships ? {
    shipX: [...ships].sort((a, b) => b.len - a.len).map((s) => s.x),
    shipY: [...ships].sort((a, b) => b.len - a.len).map((s) => s.y),
    shipDir: [...ships].sort((a, b) => b.len - a.len).map((s) => (s.v || s.dir ? 1 : 0)),
  } : undefined;
  return proveFleet({ board, hints, matchId, address, wasmPath, zkeyPath });
}
