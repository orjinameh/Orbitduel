# CRYPTO.md — Poseidon commitments, Groth16 fleet proofs, and honest fairness

The on-chain game contract (`CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS`) uses a real Groth16 proof verified on Stellar testnet. The user-facing claim is:

> **Provably fair: commitments verified on Stellar.**

Zero-knowledge wording is allowed only with the exact scope and caveats below:

- **What is zero-knowledge:** at commit, a player proves that their hidden 6×6 board is a legal 3/2/2 fleet and that the public Poseidon Merkle root commits to that board, using private salts and placement hints. The board, salts and hints never reach the contract or the opponent, and the contract has no reveal step.
- **What is not zero-knowledge:** each shot response opens one committed leaf (`result`, salt, Merkle path). This reveals the fired cell's hit/miss bit — exactly the shot answer — and nothing else about the other 35 cells.
- **Caveats:** the BN254 Groth16 verifier follows the **unaudited** `stellar/soroban-examples` BN254 verifier example; the trusted setup is a **development ceremony, not production**; mobile proving measured cold 20.4 s / warm 18.0 s in a desktop-hosted mobile-viewport headless Chromium (not a real phone). Testnet only.

## Board commitment (36 cells, 64 leaves, Poseidon)

- Grid: 6×6 = 36 cells, each a bit (`0` water, `1` ship).
- Leaves: 64 total, depth 6.
  - Leaves `0..35`: `leaf_i = Poseidon(cell_bit_i, salt_i)` where `salt_i` is a 32-byte canonical BN254 scalar (`salt_i < Fr`).
  - Leaves `36..63`: constant `0` padding (not a hash).
  - Internal node: `node = Poseidon(left, right)` with big-endian 32-byte field elements.
  - Commitment: the 32-byte Merkle root (the top node).
- Poseidon parameters: circomlib BN254 `Poseidon(2)` with `t=3`, `d=5`, `rounds_f=8`, `rounds_p=57`, MDS matrix `M[1]` (row-major) and 65×3 round constants. The state input is `[0, a, b]` and the output is lane 0.
- Soroban host parity: `contracts/game/src/poseidon.rs` calls `env.crypto_hazmat().poseidon_permutation(...)` (`soroban-sdk` feature `hazmat`) with the circomlib constants in `poseidon_constants.rs`. The shared vectors in `shared/poseidon_vectors.json` (6 vectors generated from the circomlib Poseidon(2) circuit and cross-checked against circomlibjs 0.1.7) pass in Rust (`soroban_poseidon_matches_circomlib_vectors`) and Node (`tests/poseidon.test.ts`).
- Browser and Node implementations (`app/src/game/poseidon.ts`, `app/src/game/poseidonConstants.ts`, `scripts/lib/poseidon.mjs`, `scripts/lib/poseidonConstants.mjs`) are pure JS/TS using constants generated from the same circomlibjs source, so no runtime circomlibjs dependency is needed.
- Salts: browser generates 31 random bytes + a zero last byte (248-bit canonical field element); any 32-byte salt is reduced mod `Fr` canonically. The contract rejects non-canonical salts/path elements.

Implementation: `contracts/game/src/lib.rs` + `poseidon.rs`, `zk/circuit/fleet.circom`, `scripts/lib/board.mjs`, `app/src/game/board.ts`. All four must agree.

## Fleet legality via Groth16 at commit

Source: `zk/circuit/fleet.circom` (52,701 constraints; 52,708 wires; 81 private inputs; 2 public inputs; 1 public output).

- **Private witness:** `board[36]`, `salts[36]`, placement hints `shipX[3]`, `shipY[3]`, `shipDir[3]` for ships of lengths 3, 2, 2.
- **Public signals (order):** `[root, matchId, addressHash]` where `root` is the circuit's public output and `matchId`/`addressHash` are public inputs.
  - `matchId`: `u64` encoded as 32-byte big-endian field element (left-padded with 24 zero bytes).
  - `addressHash`: **leading zero byte + first 31 bytes of `sha256(address_string)`** = 248-bit big-endian field element `< Fr`. This avoids field overflow; implemented identically in the Rust contract (`address_hash`), Node (`addressHashBytes`/`addressHashDecimal`) and browser (`addressHashDecimal`).
- **Circuit constraints:**
  - every `board[i]` is 0/1; every `shipDir[s]` is 0/1;
  - coordinates are constrained to 3 bits before comparisons so a malicious witness cannot smuggle a large field element past `LessThan`;
  - each ship's start is in bounds and the ship fits horizontally/vertically (`x + (1-dir)*(L-1) < 6`, `y + dir*(L-1) < 6`);
  - each covered cell's board bit is 1; all 7 ship cell indices are pairwise distinct (non-overlapping);
  - total board sum is exactly 7 (so the board is exactly the union of the three ships);
  - the 64-leaf Poseidon Merkle tree over `Poseidon(board[i], salts[i])` for `i < 36` and `0` for `36..63` hashes to `root`.
- **Proof encoding (256 bytes):** `A(64) || B(128) || C(64)`; G1 is `x||y`; G2 is `x1||x0||y1||y0` (snarkjs `pi_b` `[x0,x1]` is swapped to `x1||x0`; see `scripts/lib/prover.mjs` `packProof` / `g2Hex`).
- **Verifying key:** packed blob 704 bytes = `alpha(64) || beta(128) || gamma(128) || delta(128) || 4*IC(64)`; pinned in contract instance storage by `__constructor(verifying_key)` and never caller-supplied. There is no setter.
  - `validate_vk` checks IC length 4, rejects all-zero/non-canonical/off-curve G1 points, rejects all-zero/non-canonical G2 coordinates, and forces host G2 on-curve/subgroup validation with pairing identities `e(-alpha, Q) * e(alpha, Q) = 1` for beta/gamma/delta (Soroban has no BN254 G2 on-curve helper).
- **`commit_board(player, match_id, root, proof)`:**
  1. requires `player` auth and `Committing` phase;
  2. rejects a root equal to the opponent's already-committed root;
  3. loads the pinned VK;
  4. validates `root < Fr`, parses/validates proof points (non-zero, canonical coordinates, G1 on curve; G2 validated by host pairing), computes public signals `[root, match_id, address_hash(player)]`;
  5. runs the Groth16 pairing check `e(-A, B) * e(alpha, beta) * e(vk_x, gamma) * e(C, delta) == 1` using Soroban BN254 `g1_mul`/`g1_add`/`pairing_check`;
  6. **panics on false**; stores root and moves to `Playing` when both have committed.
- A proof is bound to `(root, match_id, player address hash)`, so it cannot be replayed in another match or by another player, and a tampered root is rejected.

## Shot response (Poseidon leaf opening)

1. Attacker calls `fire(match_id, x, y)`.
2. Defender calls `respond(match_id, result, salt, merkle_path)` where `merkle_path` is 6 × 32 = 192 bytes (siblings from leaf level up).
3. Contract computes `leaf = Poseidon(result, salt)` with the native Poseidon host permutation, folds the 6 siblings according to `index = y*6 + x` (left/right order by index bit), and requires the recomputed root to equal the defender's stored commitment.
4. Contract requires `result` ∈ {0,1}, `merkle_path.len() == 192`, canonical field elements, pending shot, and defender == other player.
5. **Any mismatch panics** (transaction reverts). `respond` never returns a silent boolean.

Security of the opening: the defender cannot lie about the fired cell without finding a Poseidon collision/preimage against the committed root. Because the opening includes the fired cell's bit, it reveals that cell's hit/miss answer — this is the deliberate shot answer, **not** zero-knowledge. The rest of the board stays hidden by the salts and Merkle tree; the contract never receives the full board.

## No reveal; settlement at 7 hits

- There is **no `reveal` function, no `Reveal` phase, and no revealed flags** in the current contract.
- Fleet legality is enforced at commit by the Groth16 proof (illegal fleets cannot be proven or committed).
- At the 7th hit, `respond` immediately calls `finish` and transfers the whole pot to the winner.
- If a player misses a commit/fire/respond deadline, the opponent calls `claim_timeout` and receives the whole pot.
- `cancel_unjoined` refunds the creator if nobody joined.
- Payout happens only at 7 hits, timeout forfeit, or cancel refund.

## Trusted setup ceremony (development only)

- Powers of tau: local BN254 power-16 `pot16_final.ptau` (generated with `snarkjs powersoftau`; power 16 because the circuit exceeds the power-15 spike ptau).
- Groth16 setup: `snarkjs groth16 setup fleet.r1cs pot16_final.ptau fleet_0000.zkey`.
- **Four contributions** (`fleet_0001.zkey` … `fleet_0004.zkey`), each made with fresh 32-byte `openssl rand -hex 32` entropy; `snarkjs zkey verify fleet.r1cs pot16_final.ptau fleet_0004.zkey` passed (`ZKey Ok!`).
- Final artifacts: `zk/build/fleet.zkey` copied to `app/public/zk/fleet.zkey` (23,264,436 bytes); `zk/build/fleet_js/fleet.wasm` copied to `app/public/zk/fleet.wasm` (2,011,115 bytes); verification key `zk/build/vk.json` (`nPublic: 3`).
- **This is a development ceremony, not a production ceremony.** The ptau and contributions were run locally on one machine; do not use these keys for real-money stakes. A production launch needs an independent multi-party ceremony and an audit.
- Contribution hashes and reproduction commands are recorded in [`zk/README.md`](../zk/README.md).

## Performance (Gate 1b)

Measured with `zk/scripts/measure-browser.mjs` against a Vite dev server:

- Environment: 390×844 @3x mobile-viewport headless Chromium, 2 CPU cores, no CPU throttle, desktop host (not a real phone).
- Cold (download + import + prove): **20,393 ms**. Warm prove: **17,966 ms**.
- Artifact sizes: wasm **2,011,115 bytes** + zkey **23,264,436 bytes** = **25,275,551 bytes (~25.3 MB)**.
- Node prove (`zk/scripts/measure-prove.mjs`): **9,766 ms**.
- The returned proof verified with the exported VK; the public root matched the expected Poseidon root.
- Cold proving is slightly over the ~20 s target; treat mobile proving as borderline. `snarkjs` is lazy-imported in a separate chunk so it does not bloat the initial bundle.

## UI wording

- On-chain commit: **"proving fleet…"** while the browser proves, then **"verifying on-chain"** while the commit transaction is submitted, then **"verified on-chain"** with the real stellar.expert transaction link. Never show "verified on-chain" for a local match.
- On-chain shots: the contract verifies the Poseidon opening on Stellar; the UI can say "verifying on-chain" / "verified on-chain" only for the real tx.
- Local practice: **"verifying commitment"** then **"verified locally"** — local Poseidon Merkle verification in the browser, no chain, no Groth16 proof.
- Zero-knowledge wording is allowed only with the exact scope: fleet legality at commit and the board is never revealed on-chain; shot openings reveal the fired cell's hit/miss bit; verifier based on an unaudited Stellar example; development ceremony, not production.
- Archived non-ZK spikes (Noir/UltraHonk `UltraKeccakFlavor`, RISC Zero 3.0.0) are not used for hidden data and are not part of the current claim.
