// Measures Node proving time and artifact sizes for Gate 1b bookkeeping.
import { statSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBoard,
  legalBoardA,
  merklePath,
} from "../../scripts/lib/board.mjs";
import {
  FLEET_WASM_PATH,
  FLEET_ZKEY_PATH,
  proveFleet,
} from "../../scripts/lib/prover.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const salts = [];
for (let i = 0; i < 64; i++) {
  const s = Buffer.alloc(32);
  for (let j = 0; j < 31; j++) s[j] = (1 + i * 7 + j) & 0xff;
  salts.push(s);
}
const board = buildBoard(legalBoardA(), { salts });
const address = "GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO";
const t0 = performance.now();
const out = await proveFleet({ board, matchId: 0, address });
const ms = performance.now() - t0;
console.log(
  JSON.stringify(
    {
      wasmBytes: statSync(FLEET_WASM_PATH).size,
      zkeyBytes: statSync(FLEET_ZKEY_PATH).size,
      nodeProveMs: Math.round(ms),
      root: Buffer.from(out.root).toString("hex"),
      proofBytes: out.proof.length,
      openingPathBytes: merklePath(board, 0).length,
    },
    null,
    2,
  ),
);
// snarkjs/ffjavascript leaves worker handles open in Node; exit explicitly.
process.exit(0);
