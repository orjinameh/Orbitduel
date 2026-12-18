# Orbit Duel ZK integration (Groth16 fleet legality)

This directory contains the Circom circuit, Node/browser proving helpers and evidence for the Groth16 integration on `zk-integrate` (current testnet contract `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS`).

## Honest summary

- **What is ZK:** at commit, a Groth16 proof shows that the player's hidden 6×6 board is a legal 3/2/2 fleet and that the public Poseidon Merkle root commits to that board. Private inputs: `board[36]`, `salts[36]`, placement hints `shipX[3]`, `shipY[3]`, `shipDir[3]`. Public signals (order): `[root, matchId, addressHash]`. The board, salts and hints are never sent to the contract or opponent; the contract has no reveal function or `Reveal` phase.
- **What is not ZK:** each shot `respond` opens one committed leaf (`result`, `salt`, 192-byte Merkle path), which reveals the fired cell's hit/miss bit — the shot answer — and nothing about the other 35 cells.
- **Verifier caveat:** the BN254 Groth16 verifier in `contracts/game/src/lib.rs` follows the **unaudited** `stellar/soroban-examples` BN254 verifier pattern. It adds constructor-pinned VK storage, canonical field-element checks, zero/infinity/on-curve checks, malformed G1/G2 rejection (G2 validated via pairing identities) and duplicate-root rejection. It has not been independently audited.
- **Trusted-setup caveat:** power-16 ptau generated locally; Groth16 setup plus **4 contributions** with fresh entropy; `snarkjs zkey verify` passed. This is a **development ceremony, not production** — do not use for real-money stakes.
- **Performance caveat:** measured in a 390×844 @3x mobile-viewport headless Chromium on a desktop host (2 cores, no CPU throttle): cold 20,393 ms, warm 17,966 ms; wasm 2,011,115 bytes + zkey 23,264,436 bytes = 25,275,551 bytes (~25.3 MB). Cold is slightly over the ~20 s target and this is not a real-phone benchmark.

## Circuit

`zk/circuit/fleet.circom` (Circom 2.1.6 + circomlib 2.0.5 Poseidon/Comparators/Bitify):

- 64-leaf Poseidon Merkle tree, depth 6:
  - `leaf_i = Poseidon(board[i], salts[i])` for `i < 36`;
  - `leaves[36..63] = 0`;
  - `node = Poseidon(left, right)`.
- Legal fleet constraints:
  - `board[i]` and `shipDir[s]` are booleans;
  - ship start coordinates constrained to 3 bits, in bounds `0..5`;
  - horizontal/vertical fit checks (`hEnd`, `vEnd` < 6);
  - each of the 7 covered cells has board bit 1 (36-to-1 selector);
  - all 7 cell indices pairwise distinct (non-overlapping);
  - total board sum == 7 (so board is exactly the union of lengths 3, 2, 2).
- Public signals: `[root, matchId, addressHash]` where `root` is the public output and `matchId`/`addressHash` are public inputs. `matchId` is a u64 in a 32-byte big-endian field element; `addressHash` is **leading zero byte + first 31 bytes of `sha256(address_string)`** (248-bit field element `< Fr`), matching the Rust contract and JS helpers.
- `snarkjs r1cs info`: **52,701 constraints**, 52,708 wires, 81 private inputs, 2 public inputs, 1 public output, 78,797 labels.

## Poseidon parity (Gate 1a)

- `shared/poseidon_vectors.json` holds 6 vectors generated from the circomlib `Poseidon(2)` circuit and cross-checked against circomlibjs 0.1.7 (BN254, t=3, d=5, rounds_f=8, rounds_p=57).
- `contracts/game/src/poseidon.rs` calls Soroban's raw host permutation via `env.crypto_hazmat().poseidon_permutation(...)` (`soroban-sdk` feature `hazmat`) with circomlib's MDS `M[1]` (row-major), 65×3 round constants, state `[0, a, b]`, output lane 0.
- `contracts/game/src/poseidon_constants.rs` and `app/src/game/poseidonConstants.ts` / `scripts/lib/poseidonConstants.mjs` are generated from circomlibjs 0.1.7 `poseidon_constants.js` (`zk/scripts/gen-poseidon-js.mjs`).
- Passing checks:
  - `STELLAR_CLI_VERSION=30.0.1 cargo test -p game poseidon` → `soroban_poseidon_matches_circomlib_vectors`;
  - `pnpm test:unit` → `Node Poseidon(2) matches every shared circomlib vector`.

## Artifacts and trusted setup

Canonical prover artifacts served by the PWA and used by Node (agent, Judge Mode, scripts):

- `app/public/zk/fleet.wasm` — 2,011,115 bytes
- `app/public/zk/fleet.zkey` — 23,264,436 bytes
- `zk/build/vk.json` — exported verification key (`nPublic: 3`, `groth16`, `bn128`)

Ceremony (development only):

- `pot16_final.ptau` — BN254 power-16 powers of tau generated locally (the 52,701-constraint circuit exceeds the spike's power-15 ptau).
- `snarkjs groth16 setup fleet.r1cs pot16_final.ptau fleet_0000.zkey`.
- Four contributions (`fleet_0001.zkey` … `fleet_0004.zkey`), each with fresh 32-byte `openssl rand -hex 32` entropy. Contribution hashes:

| Contribution | Hash |
|---|---|
| #1 `orbit-duel-dev-contribution-1` | `65dc4d9d 7729826c aa4cafba c3e0e562 d3b87ba8 61cc81fa 76c23627 ec16444a 92e9c83b 688cd51a de63f8f9 519844c5 57e23f86 c65c6bba e0ac278d f4e21859` |
| #2 `orbit-duel-dev-contribution-2` | `8a3a0853 5f1752a7 9da8550b 0507dfc7 f555e443 4141570e 09e65aa2 5851696b 506604a3 11222150 1e414bfa 86ac0b34 466a69e1 66c06a84 d7fc0666 1216f5d6` |
| #3 `orbit-duel-dev-contribution-3` | `f1db6c60 5a282744 a48b2c67 b4285393 53c6d8a7 6bd61ef5 92e31b1b 6bcb7910 2a25b1cb bc97e880 1fb5c662 6b1fc8d1 d0f4f399 5d2f8a0b 6ba995f3 fa17690f` |
| #4 `orbit-duel-dev-contribution-4` | `96c64708 45ff1a5e eb66f9c8 70d270a3 978df65b 368a88bd 9e5cac98 7fd73819 1adf417a 2861d4b1 b373fd29 9d91aa5b 65dbbe4c 9e6d7599 c34938f3 a488fdfc` |

- Circuit hash: `d86a4289 cdefa439 6cbdc060 ec2beb08 c690d9e4 bfb612b6 7f53caaa 6cdf621a a07a2937 f4698411 4534f701 962f8755 c210cfe6 75cb388b 2ce79bf1 1a67d77f`.
- `snarkjs zkey verify fleet.r1cs pot16_final.ptau fleet_0004.zkey` → `ZKey Ok!`.
- `snarkjs zkey export verificationkey fleet_0004.zkey vk.json`.

Reproduction outline (requires Circom 2 / circomlib 2.0.5, `snarkjs 0.7.5`, Node 24; intermediate ptau/zkeys are gitignored, only canonical artifacts + `vk.json` are tracked):

```bash
# 1. Compile circuit
circom zk/circuit/fleet.circom --r1cs --wasm --sym -l <path-to-circomlib>/circuits -o zk/build
# 2. Powers of tau (power 16), Groth16 setup, 4 fresh-entropy contributions, verify, export VK
snarkjs powersoftau new bn128 16 zk/build/pot16_0000.ptau
# ... contribute with fresh openssl rand -hex 32 entropy and prepare/contribute phases ...
snarkjs groth16 setup zk/build/fleet.r1cs zk/build/pot16_final.ptau zk/build/fleet_0000.zkey
snarkjs zkey contribute zk/build/fleet_0000.zkey zk/build/fleet_0001.zkey --name="orbit-duel-dev-contribution-1" -e="$(openssl rand -hex 32)"
# repeat for 0002..0004 with fresh entropy
snarkjs zkey verify zk/build/fleet.r1cs zk/build/pot16_final.ptau zk/build/fleet_0004.zkey
snarkjs zkey export verificationkey zk/build/fleet_0004.zkey zk/build/vk.json
cp zk/build/fleet_0004.zkey app/public/zk/fleet.zkey
cp zk/build/fleet_js/fleet.wasm app/public/zk/fleet.wasm
```

The exact intermediate ptau commands used locally are not preserved as a script; the ceremony is a development artifact, not a production setup.

## Gate 1b measurements

`zk/scripts/measure-browser.mjs` (Vite dev server at `http://127.0.0.1:5173`, proof verified with exported `vk.json`):

```json
{
  "viewport": "390x844 @3x mobile headless chromium",
  "cpuThrottle": "none",
  "browserProveColdMs": 20393,
  "browserProveWarmMs": 17966,
  "proofValidWithVk": true,
  "wasmBytes": 2011115,
  "zkeyBytes": 23264436,
  "downloadedBytes": {
    "/zk/fleet.wasm": 2011115,
    "/zk/fleet.zkey": 23264436
  },
  "hardwareConcurrency": 2
}
```

`zk/scripts/measure-prove.mjs` (Node): `nodeProveMs: 9766`, root `1d70f5e280e7e7bdcb61ec8b3de0b52df850547ccbe72ffeb9a337f87b94ae16`, proof 256 bytes, opening path 192 bytes.

Cold proving is slightly over ~20 s on this desktop-hosted mobile-viewport measurement; real-phone timing is not benchmarked. The browser prover lazy-imports `snarkjs` (split chunk ~465 kB) and fetches `/zk/fleet.wasm` + `/zk/fleet.zkey` once.

## Gate 2 contract tests

`zk/scripts/gen-fixtures.mjs` generates deterministic fixtures (`contracts/game/src/test_fixtures.rs`, `zk/build/fixtures.json`) from the compiled circuit + final zkey:

- VK blob (704 bytes): `alpha(64) || beta(128) || gamma(128) || delta(128) || 4*IC(64)`; G2 order `x1||x0||y1||y0`.
- Proof (256 bytes): `A(64) || B(128) || C(64)`.
- Fixtures include proofs for match 0 (A/B), match 1 wrong-match, and a duplicate-root case.

`STELLAR_CLI_VERSION=30.0.1 cargo test -p game` → **27 passed, 0 failed**:

- `bad_proof_rejected`
- `replay_same_proof_second_match_rejected`
- `replay_commit_same_match_rejected`
- `wrong_match_proof_rejected`
- `wrong_player_proof_rejected`
- `tampered_root_rejected`
- `duplicate_root_rejected`
- `all_zero_and_malformed_proofs_rejected`
- `verifying_key_is_pinned_at_construction_and_cannot_be_overridden`
- `malformed_g1_g2_in_verifying_key_rejected`
- `respond_accepts_valid_poseidon_openings`
- `respond_wrong_salt_panics`, `respond_wrong_bit_panics`, `respond_tampered_path_panics`, `respond_bad_path_length_panics`, `respond_by_attacker_panics`
- `fire_out_of_turn_panics`, `fire_out_of_bounds_panics`, `fire_duplicate_cell_panics`
- `missing_commit_timeout_forfeits_pot`, `missing_respond_timeout_forfeits_pot`, `missing_fire_timeout_forfeits_pot`, `early_timeout_claim_panics`
- `cancel_unjoined_refunds_creator`
- `happy_path_proves_commits_and_settles_at_seven_hits`
- `reveal_removed_and_board_never_revealed`
- `poseidon::tests::soroban_poseidon_matches_circomlib_vectors`

## Gate 3 integration

- Browser: `app/src/game/chain/prover.ts` (`proveFleet`), `ChainPlay.tsx` (`withProvenCommit`), `chainApi.ts` (`commitBoard` sends root + 256-byte proof; `respondOpening` sends Poseidon opening; `revealBoard` removed). UI shows **"proving fleet…"** → **"verifying on-chain"** → **"verified on-chain"** with stellar.expert tx link.
- Agent Nova: `server/agent.mjs` proves with `scripts/lib/prover.mjs` at commit, sends root + proof, opens Poseidon leaves with `board.salts[idx]` + `merklePath(board, idx)`, no reveal.
- Judge Mode: `server/judge.mjs` proves at commit, sends root + proof, opens Poseidon leaves, no reveal; `JudgeTestnet.tsx` shows proving state and "fleet proofs verified on-chain".
- Persistence: `boardPersistence.ts` + `chainApi.ts` save/load cells, 64 salts, Poseidon root, ships and active match id; `loadBoard` rebuilds the Poseidon tree and rejects a mismatched root. `pnpm test:unit`: **6 passed**.
- `pnpm --filter @stellar-scaffold-ui-react build` passes, producing `app/dist/zk/fleet.wasm` + `fleet.zkey` and a split `snarkjs` browser chunk.

## Gate 4 testnet match (exactly one full match on the new contract)

- Contract: `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS`
- Wasm upload tx: `f5e0dd32996585bd75d33f5dec1b3d2b16ac214dc954152e749400178f98a2ef`
- Deploy tx: `8c4d0064aba2e4f494839567da14b70a2ac48b3539fe0d368d22f93457ca2b5f`
- Wasm hash: `52fd57550b881e0bd0622308fd39775ac3328957b5ae627d39a348bc0888ec81` (54,795 bytes)
- Match #0 evidence: `deployments/testnet-match-0.json`
  - players A `GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO`, B `GDR7O4CDNFDYMI4WXL4M5MIDIJKZ2TIFQITEFGFE54K4IHFI6YXVQV3T`
  - commitments A `1d70f5e280e7e7bdcb61ec8b3de0b52df850547ccbe72ffeb9a337f87b94ae16`, B `0c72358715c11b8ac62519377e27c30a9896ece66c70c89a2e90fc6380012ddd`
  - create_match `9efcae0cfe2a1e836ad0692ccb2f7462e1ec3def2894dc3e177489da25b00c7e`
  - join_match `cfc92a67b5fe54c97476667faa2217711764aa080d3e4b844538e27a73dcc024`
  - commit_board A `13e88660d4853f74855b5c3c4d569015db018c524b79feb3a690b2255222fb5b`
  - commit_board B `422a5070eb1c5caaf6bd8803fa08ccba03ae284d0c817b0de440ae71cbe88c1e`
  - fire/respond pairs (13 moves): first fire `673a406bc2e99cdb52ccdc9b0d50320c3fbc2e2c41a3a2889e74d3911141f501`, first respond `03d7bb1a9766870df7d5014567efdf1cce9a7d907de032840d909c3fae4bda4e`; final respond `f262a1890bca2a44dbf2424865f6a6275a1b988fd156e90977adc01aedbf0866`
  - final state: `Finished`, winner A, 7 hits on B, 13 moves, 30 transactions, pot paid immediately at 7 hits; no reveal call.
- Script: `scripts/testnet-demo.mjs` (uses `scripts/lib/prover.mjs` and `scripts/lib/board.mjs`); `process.exit(0)` added because snarkjs/ffjavascript leaves worker handles open in Node.

## What still needs work for production

- Independent multi-party trusted-setup ceremony and audit of the circuit and verifier contract.
- Real-phone proving benchmark and optimization; current cold proving on a desktop-hosted mobile viewport is ~20.4 s and artifacts are ~25.3 MB.
- Re-run Nova, Judge Mode, browser passkey and USDC flows as full matches on the new ZK contract when additional testnet matches are allowed (only Gate 4 scripted match was run on the new contract).
- Vercel live deployment (manual by user) and verification that function bundles include `app/public/zk/**` and can prove within function limits.
