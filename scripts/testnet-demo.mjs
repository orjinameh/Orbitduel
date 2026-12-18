// Runs a full Orbit Duel match on Stellar testnet via the stellar CLI.
// Usage: node scripts/testnet-demo.mjs [timeoutSeconds]
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import {
  buildBoard, merklePath,
  legalBoardA, legalBoardB, GRID,
} from "./lib/board.mjs";
import { proveFleet } from "./lib/prover.mjs";

const GAME = process.env.GAME_CONTRACT_ID || "CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS";
const ASSET = process.env.ASSET_CONTRACT_ID || "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"; // native XLM SAC
const STAKE = process.env.STAKE || "10000000"; // 1 XLM
const TIMEOUT = process.argv[2] || "3600";
const SOURCE_A = "orbit-spike";
const SOURCE_B = "orbit-spike-2";

function stellar(args) {
  const res = spawnSync("stellar", args, { encoding: "utf8" });
  const out = `${res.stdout || ""}${res.stderr || ""}`;
  if (res.status !== 0) {
    const err = new Error(`stellar exited ${res.status}: ${out}`);
    err.stderr = res.stderr;
    err.stdout = res.stdout;
    throw err;
  }
  return out;
}
function addr(alias) {
  return execFileSync("stellar", ["keys", "address", alias], { encoding: "utf8" }).trim();
}
function txHash(out) {
  const m = out.match(/Signing transaction: ([0-9a-f]{64})/);
  return m ? m[1] : null;
}
function invoke(source, method, args) {
  const full = [
    "contract", "invoke", "--id", GAME, "--source-account", source,
    "--network", "testnet", "--send=yes", "--", method, ...args,
  ];
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = stellar(full);
      const hash = txHash(out);
      console.log(`${method}: ${hash}`);
      return hash;
    } catch (e) {
      lastErr = e;
      const stderr = (e.stderr || "").toString();
      if (!/simulation failed|not found|not playing|already|timeout/i.test(stderr) || attempt === 2) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
  }
  console.error(`FAILED ${method}:`, lastErr?.stderr?.toString() || lastErr?.message);
  throw lastErr;
}

const a1 = addr(SOURCE_A);
const a2 = addr(SOURCE_B);
console.log("players:", a1, a2);

const boardA = buildBoard(legalBoardA(), { seed: 1 });
const boardB = buildBoard(legalBoardB(), { seed: 50 });
const rootA = boardA.root.toString("hex");
const rootB = boardB.root.toString("hex");
console.log("commitmentA:", rootA);
console.log("commitmentB:", rootB);

const txs = {};
txs.create_match = invoke(SOURCE_A, "create_match", [
  "--creator", a1, "--asset", ASSET, "--stake", STAKE, "--timeout", TIMEOUT,
]);
// Parse match id from simulation output? We know next id; get via get_match loop? Instead read from output.
// invoke() doesn't return output value. Query match count by trying get_match from 0 upward.
let matchId = 0;
for (let i = 0; i < 50; i++) {
  try {
    const out = execFileSync("stellar", [
      "contract", "invoke", "--id", GAME, "--source-account", SOURCE_A,
      "--network", "testnet", "--send=no", "--", "get_match", "--match_id", String(i),
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    if (out.includes("phase")) {
      // find first match in Open phase with player_a == a1? We need latest.
      // Keep scanning; we'll pick the highest id whose creator is a1.
      if (out.includes(a1)) matchId = i;
    }
  } catch {}
}
console.log("matchId:", matchId);
txs.join_match = invoke(SOURCE_B, "join_match", ["--player", a2, "--match_id", String(matchId)]);
console.log("proving fleet A…");
const proofA = await proveFleet({ board: boardA, matchId: BigInt(matchId), address: a1 });
console.log("proving fleet B…");
const proofB = await proveFleet({ board: boardB, matchId: BigInt(matchId), address: a2 });
console.log("proofA:", proofA.proof.toString("hex").slice(0, 32) + "…");
console.log("proofB:", proofB.proof.toString("hex").slice(0, 32) + "…");
txs.commit_a = invoke(SOURCE_A, "commit_board", [
  "--player", a1, "--match_id", String(matchId),
  "--root", rootA, "--proof", proofA.proof.toString("hex"),
]);
txs.commit_b = invoke(SOURCE_B, "commit_board", [
  "--player", a2, "--match_id", String(matchId),
  "--root", rootB, "--proof", proofB.proof.toString("hex"),
]);

function openAndRespond(source, defenderAddr, board, x, y) {
  const idx = y * GRID + x;
  const result = board.cells[idx];
  const salt = board.salts[idx].toString("hex");
  const path = merklePath(board, idx).toString("hex");
  return invoke(source, "respond", [
    "--defender", defenderAddr, "--match_id", String(matchId),
    "--result", String(result), "--salt", salt, "--merkle_path", path,
  ]);
}

const hitCells = [5, 11, 17, 18, 19, 26, 32]; // boardB ship cells
const waterCells = [3, 4, 5, 6, 7, 8]; // water on boardA
for (let k = 0; k < 7; k++) {
  const hc = hitCells[k];
  txs[`fire_a_${k}`] = invoke(SOURCE_A, "fire", ["--attacker", a1, "--match_id", String(matchId), "--x", String(hc % 6), "--y", String(Math.floor(hc / 6))]);
  txs[`respond_b_${k}`] = openAndRespond(SOURCE_B, a2, boardB, hc % 6, Math.floor(hc / 6));
  if (k < 6) {
    const wc = waterCells[k];
    txs[`fire_b_${k}`] = invoke(SOURCE_B, "fire", ["--attacker", a2, "--match_id", String(matchId), "--x", String(wc % 6), "--y", String(Math.floor(wc / 6))]);
    txs[`respond_a_${k}`] = openAndRespond(SOURCE_A, a1, boardA, wc % 6, Math.floor(wc / 6));
  }
}

const finalState = stellar([
  "contract", "invoke", "--id", GAME, "--source-account", SOURCE_A,
  "--network", "testnet", "--send=no", "--", "get_match", "--match_id", String(matchId),
]);
console.log("FINAL STATE:\n", finalState);
mkdirSync("deployments", { recursive: true });
const record = {
  gameContractId: GAME,
  assetContractId: ASSET,
  stakeStroops: STAKE,
  matchId,
  players: { a: a1, b: a2 },
  commitments: { a: rootA, b: rootB },
  txHashes: txs,
};
writeFileSync(`deployments/testnet-match-${matchId}.json`, JSON.stringify(record, null, 2));
console.log("saved deployments/testnet-match-" + matchId + ".json");
// snarkjs/ffjavascript leaves worker handles open in Node; exit explicitly.
process.exit(0);
