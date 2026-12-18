// Gate 1b: measure browser Groth16 proving time in a mobile-sized headless
// browser and verify the returned proof with snarkjs. Requires the Vite dev
// server to be running at BASE_URL (default http://127.0.0.1:5173) and the
// artifacts in app/public/zk/.
import { readFileSync, statSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { groth16 } from "snarkjs";
import { chromium } from "../../e2e/node_modules/@playwright/test/index.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:5173";
const ADDRESS = "GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO";
const cpuThrottle = Number(process.env.CPU_THROTTLE || "0");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const client = await context.newCDPSession(page);
if (cpuThrottle > 1) {
  await client.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
}

const downloads = {};
page.on("response", (res) => {
  const url = res.url();
  if (url.includes("/zk/")) {
    const len = Number(res.headers()["content-length"] || 0);
    downloads[new URL(url).pathname] = len;
  }
});

await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
const result = await page.evaluate(async (address) => {
  const boardMod = await import("/src/game/board.ts");
  const proverMod = await import("/src/game/chain/prover.ts");
  const cells = boardMod.shipsToCells([
    { t: 0, len: 3, x: 0, y: 0, v: 0 },
    { t: 1, len: 2, x: 1, y: 2, v: 0 },
    { t: 2, len: 2, x: 4, y: 4, v: 1 },
  ]);
  const salts = Array.from({ length: 64 }, (_, i) => {
    const s = new Uint8Array(32);
    for (let j = 0; j < 31; j++) s[j] = (1 + i * 7 + j) & 0xff;
    return s;
  });
  const board = await boardMod.buildBoard(cells, salts);
  const t0 = performance.now();
  const out = await proverMod.proveFleet(board, 0n, address);
  const coldMs = performance.now() - t0;
  const t1 = performance.now();
  const out2 = await proverMod.proveFleet(board, 0n, address);
  const warmMs = performance.now() - t1;
  return {
    coldMs,
    warmMs,
    root: boardMod.toHex(board.root),
    proofHex: boardMod.toHex(out.proof),
    proofHex2: boardMod.toHex(out2.proof),
    publicSignals: out.publicSignals,
    ua: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
  };
}, ADDRESS);

await browser.close();

const vk = JSON.parse(
  readFileSync(resolve(ROOT, "zk/build/vk.json"), "utf8"),
);
const proofBytes = Buffer.from(result.proofHex, "hex");
const hex32 = (v) => BigInt("0x" + v).toString();
const g1 = (off) => [
  hex32(proofBytes.subarray(off, off + 32).toString("hex")),
  hex32(proofBytes.subarray(off + 32, off + 64).toString("hex")),
  "1",
];
const a = g1(0);
const b = [
  [
    hex32(proofBytes.subarray(96, 128).toString("hex")),
    hex32(proofBytes.subarray(64, 96).toString("hex")),
  ],
  [
    hex32(proofBytes.subarray(160, 192).toString("hex")),
    hex32(proofBytes.subarray(128, 160).toString("hex")),
  ],
];
const c = g1(192);
const valid = await groth16.verify(vk, result.publicSignals, {
  pi_a: a,
  pi_b: b,
  pi_c: c,
  protocol: "groth16",
  curve: "bn128",
});

const out = {
  viewport: "390x844 @3x mobile headless chromium",
  cpuThrottle: cpuThrottle > 1 ? `${cpuThrottle}x` : "none",
  browserProveColdMs: Math.round(result.coldMs),
  browserProveWarmMs: Math.round(result.warmMs),
  proofValidWithVk: valid,
  publicSignals: result.publicSignals,
  rootMatchesExpected: result.root,
  wasmBytes: statSync(resolve(ROOT, "app/public/zk/fleet.wasm")).size,
  zkeyBytes: statSync(resolve(ROOT, "app/public/zk/fleet.zkey")).size,
  downloadedBytes: downloads,
  userAgent: result.ua,
  hardwareConcurrency: result.hardwareConcurrency,
};
console.log(JSON.stringify(out, null, 2));
if (!valid) process.exit(1);
// snarkjs/ffjavascript leaves worker handles open in Node; exit explicitly.
process.exit(0);
