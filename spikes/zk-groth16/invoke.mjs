import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const contract = process.argv[2];
const argsFile = process.argv[3];
const fn = process.argv[4] ?? "verify_proof";
const send = process.argv[5] ?? "yes";
if (!contract || !argsFile) {
  console.error("usage: node invoke.mjs <contract_id> <args.json> [fn] [send]");
  process.exit(2);
}
const a = JSON.parse(readFileSync(argsFile, "utf8"));
const cliArgs = [
  "contract", "invoke",
  "--network", "testnet",
  "--source", "orbit-spike",
  "--id", contract,
  `--send=${send}`,
  "--", fn,
  "--alpha", a.alpha,
  "--beta", a.beta,
  "--gamma", a.gamma,
  "--delta", a.delta,
  "--ic", JSON.stringify(a.ic),
  "--a", a.a,
  "--b", a.b,
  "--c", a.c,
  "--public_inputs", JSON.stringify(a.public_inputs),
];
const r = spawnSync("stellar", cliArgs, { encoding: "utf8" });
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
process.exit(r.status ?? 1);
