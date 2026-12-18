// Drives the browser spike with a Chromium CDP virtual WebAuthn authenticator.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME =
  process.env.CHROME_PATH ||
  path.join(os.homedir(), ".cache/ms-playwright/chromium-1259/chrome-linux64/chrome");
const VITE_URL = "http://localhost:5199/";
const RELAYER_URL = "http://127.0.0.1:8787";

function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const r = await fetch(url);
        if (r.ok) return resolve();
      } catch {}
      if (Date.now() - start > timeoutMs) return reject(new Error(`timeout waiting for ${url}`));
      setTimeout(tick, 500);
    };
    tick();
  });
}

const relayer = spawn("node", ["relayer.mjs"], { stdio: ["ignore", "pipe", "pipe"] });
relayer.stdout.on("data", (d) => process.stdout.write(`[relayer] ${d}`));
relayer.stderr.on("data", (d) => process.stderr.write(`[relayer-err] ${d}`));

// Production build + static preview (also verifies the SDK bundles for browsers without Node polyfills)
const build = spawn("npx", ["vite", "build"], { stdio: "inherit" });
await new Promise((resolve, reject) =>
  build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`vite build exited ${code}`))))
);
const vite = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "5199", "--strictPort"], {
  stdio: ["ignore", "pipe", "pipe"],
});
vite.stdout.on("data", (d) => process.stdout.write(`[vite] ${d}`));
vite.stderr.on("data", (d) => process.stderr.write(`[vite-err] ${d}`));

const cleanup = () => {
  try { relayer.kill("SIGTERM"); } catch {}
  try { vite.kill("SIGTERM"); } catch {}
};
process.on("exit", cleanup);

try {
  await waitForHttp("http://127.0.0.1:8787/");
  await waitForHttp(VITE_URL, 60000);
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      console.log(`[page-${msg.type()}] ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => console.log(`[pageerror] ${err.message}`));

  // Attach a virtual WebAuthn authenticator via CDP (simulates platform passkey)
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  console.log(`[driver] virtual authenticator: ${authenticatorId}`);

  await page.goto(VITE_URL, { waitUntil: "load" });
  await page.waitForFunction(() => typeof window.__runMain === "function");

  const ttlLedgers = Number(process.env.TTL_LEDGERS || 720);
  const main = await page.evaluate((ttl) => window.__runMain({ ttlLedgers: ttl }), ttlLedgers);
  console.log("[driver] MAIN RESULT:");
  console.log(JSON.stringify(main, null, 2));

  let expiry = null;
  if (process.env.RUN_EXPIRY === "1" && main.sessionRule) {
    console.log("[driver] waiting for session rule expiry (polling RPC from Node)...");
    const { validUntil, ruleId } = main.sessionRule;
    let ledger = 0;
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      const res = await fetch("https://soroban-testnet.stellar.org", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
      }).then((r) => r.json());
      ledger = res.result?.sequence || 0;
      console.log(`[driver] latest ledger ${ledger} / validUntil ${validUntil}`);
      if (ledger > validUntil) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
    expiry = await page.evaluate((id) => window.__tryExpiredTransfer(id), ruleId);
    expiry.ledgerObserved = ledger;
    expiry.validUntil = validUntil;
    console.log("[driver] EXPIRY RESULT:");
    console.log(JSON.stringify(expiry, null, 2));
  }

  // Count credentials stored in virtual authenticator
  const creds = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  console.log(`[driver] virtual authenticator credentials: ${creds.credentials.length}`);

  const outputPath = process.env.OUTPUT || "result.json";
  writeFileSync(outputPath, JSON.stringify({ main, expiry, logs: await page.evaluate(() => window.__spike?.logs || []), credentials: creds.credentials.length }, null, 2));
  console.log(`[driver] wrote ${outputPath}`);
  await browser.close();
} finally {
  cleanup();
  setTimeout(() => process.exit(0), 500);
}
