import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";

const rate = Number(process.argv[2] ?? "1");
const label = process.argv[3] ?? `rate${rate}`;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[console.${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
const cdp = await context.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate });
await page.goto("http://127.0.0.1:5173/spike.html", { waitUntil: "networkidle" });
await page.click("#run");
await page.waitForFunction(() => (window).__spikeResult, null, { timeout: 300000 });
const res = await page.evaluate(() => (window).__spikeResult);
const ua = await page.evaluate(() => navigator.userAgent);
const cores = await page.evaluate(() => navigator.hardwareConcurrency);
const out = { label, cpuThrottle: rate, ua, cores, viewport: "390x844@3x", ...res };
delete out.coldProof; delete out.warmProof;
writeFileSync(`/tmp/opencode/bench-${label}.json`, JSON.stringify(out, null, 2));
if (res.coldProof) {
  writeFileSync(`/tmp/opencode/browser_cold_proof.bin`, Buffer.from(res.coldProof));
  writeFileSync(`/tmp/opencode/browser_warm_proof.bin`, Buffer.from(res.warmProof));
}
console.log(JSON.stringify(out, null, 2));
if (logs.length) console.log("LOGS:", logs.join("\n"));
await browser.close();
