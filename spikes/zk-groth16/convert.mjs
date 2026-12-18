import { readFileSync, writeFileSync } from "node:fs";

const vk = JSON.parse(readFileSync("build/vk.json", "utf8"));
const proof = JSON.parse(readFileSync("build/proof.json", "utf8"));
const pub = JSON.parse(readFileSync("build/public.json", "utf8"));

const hex32 = (dec) => {
  let h = BigInt(dec).toString(16);
  if (h.length > 64) throw new Error("coordinate too large: " + dec);
  return h.padStart(64, "0");
};
const g1 = (p) => hex32(p[0]) + hex32(p[1]);
// snarkjs G2 [x0, x1] -> Soroban x1||x0||y1||y0
const g2 = (p) => hex32(p[0][1]) + hex32(p[0][0]) + hex32(p[1][1]) + hex32(p[1][0]);

const args = {
  alpha: g1(vk.vk_alpha_1),
  beta: g2(vk.vk_beta_2),
  gamma: g2(vk.vk_gamma_2),
  delta: g2(vk.vk_delta_2),
  ic: vk.IC.map(g1),
  a: g1(proof.pi_a),
  b: g2(proof.pi_b),
  c: g1(proof.pi_c),
  public_inputs: pub.map(hex32),
};
writeFileSync("build/args.json", JSON.stringify(args, null, 2));

// Tampered proof: keep the valid proof but change the public commitment.
const mod = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const tampered = { ...args, public_inputs: [(BigInt("0x" + args.public_inputs[0]) + 1n) % mod].map((x) => x.toString(16).padStart(64, "0")) };
writeFileSync("build/args-tampered.json", JSON.stringify(tampered, null, 2));

// Tampered proof 2: flip a byte in proof A (still valid field coords, invalid pairing).
const badA = (BigInt("0x" + args.a) ^ 1n).toString(16).padStart(128, "0");
const tampered2 = { ...args, a: badA };
writeFileSync("build/args-tampered-point.json", JSON.stringify(tampered2, null, 2));
console.log("wrote build/args.json, args-tampered.json, args-tampered-point.json");
