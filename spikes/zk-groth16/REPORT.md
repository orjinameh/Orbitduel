# Groth16 fleet-legality ZK spike — report

> **Post-integration note (2026-12-18):** this report describes the archived feasibility spike on `zk-spike` (Poseidon chain commitment, 22,263 constraints, caller-supplied VK demo). The integrated game on `zk-integrate` now uses a 64-leaf Poseidon Merkle root, a 52,701-constraint circuit, a constructor-pinned VK, and the new testnet contract `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS` (Gate 4 match #0). See `zk/README.md` and `docs/CRYPTO.md` for the current architecture, ceremony caveats and evidence. The statements below about the game still using SHA-256/reveal apply to the historical spike context only.

**Date:** 2026-12-18
**Branch:** `zk-spike` (not merged to `main`)
**Scope:** Strictly time-boxed spike: can a Soroban contract verify a Groth16 proof that a committed 6x6 board is a legal 3/2/2 fleet, with board and salt private and only the commitment public?

## Verdict: **WORKS (spike, not production-ready)**

- A minimal Circom circuit (`circuit/fleet.circom`) proves that a private 6x6 board and private salt open to a public Poseidon commitment, and that the board is a legal 3/2/2 fleet.
- Proof generation and local verification with `snarkjs` succeed.
- A Soroban BN254 Groth16 verifier contract is deployed to Stellar testnet (`CDHXZ25ATHKKFHNCCT7KXABEXMQ77TC3AM5FYB5RVMKIVRVEQJ2YYNRA`).
- Accepted proof tx: `2d092be065966f41a0c778c696eb7eed2776d67d33b0f0c2f749b0015c100274` (returns `true`).
- Tampered proof (valid proof, changed public commitment): `a60d39589f10a76fd7fcaafd3a31167e255c18663dd097028423485f792fa4c2` (returns `false`).
- An illegal fleet cannot produce a witness (`snarkjs wtns calculate` fails on the illegal test board).

**Honesty caveats:**
1. The spike commitment is **Poseidon** (chain of `Poseidon(2)` hashes over `salt || board[0..35]`), not the game's existing SHA-256 Merkle root. The current game contract and browser still use SHA-256 Merkle commitments. This spike proves the **verifier pipeline is feasible**, not that the existing game commitment is ZK-proven.
2. Trusted setup is a local testnet-only `powersOfTau` power-15 ceremony with a single contribution, generated in this spike. It is **not** a secure production ceremony.
3. The verifier contract is a minimal demo verifier (passes VK as an argument, based on Stellar's unaudited `soroban-examples` BN254 verifier). Production needs a pinned/audited VK and verifier, plus zero/infinity-point checks.
4. This report is on the `zk-spike` branch only. No UI, README or main-branch wording changed. The main game's honest wording remains **"provably fair: commitments verified on Stellar"** (not zero-knowledge).
5. The demo `verify_proof` accepts the VK as a caller argument, so an all-zero dummy VK/proof trivially returns `true` (confirmed with a dummy CLI call). A production verifier must pin the VK in contract storage and reject zero/infinity/malformed points.

## 1. Read-only findings (Soroban / soroban-sdk 30)

- Soroban Protocol 25 (X-Ray) added native BN254 host functions for Groth16-style verification: `bn254_g1_add`, `bn254_g1_mul`, `bn254_multi_pairing_check` (CAP-0074), plus Poseidon/Poseidon2 permutations.
- `soroban-sdk = 30.0.0` exposes `env.crypto().bn254()` with `g1_add`, `g1_mul`, `pairing_check`, `g1_msm`, `g1_is_on_curve`, and Fr arithmetic (`fr_add`, `fr_sub`, `fr_mul`, `fr_pow`, `fr_inv`). `Bn254G1Affine` is 64 bytes (`x||y`), `Bn254G2Affine` is 128 bytes (`x1||x0||y1||y0`), `Bn254Fr` is a 32-byte big-endian scalar.
- Stellar's `stellar/soroban-examples` repo has a `groth16_verifier/contracts/bn254_verifier` example using `pairing_check` and `g1_mul`/`g1_add`. It is explicitly unaudited and demonstration-only.
- Stellar developer docs have a "ZK Proofs on Stellar" page covering these primitives. There is no built-in Groth16 verifier precompile; the pairing-based verifier is a small Soroban contract (the spike verifier compiled to 18 KB WASM).

**Feasibility estimate at step 1:** feasible for a minimal circuit using a Poseidon commitment. Existing SHA-256 Merkle commitment in-circuit would be far larger (99 SHA-256 hashes, roughly millions of constraints) and was not attempted.

## 2. Circuit

Source: `circuit/fleet.circom`.

- Private inputs: `board[36]` bits, `salt`, and private placement hints `shipX[3]`, `shipY[3]`, `shipDir[3]` for ships of lengths 3, 2, 2.
- Public output: `commitment` only.
- Constraints:
  - every `board[i]` and `shipDir[s]` is boolean;
  - each ship placement stays in the 6x6 grid;
  - cell coverage is the union of the three placements, equal to `board`, with no overlap (`board[i] === ship0.on + ship1.on + ship2.on`);
  - exactly 7 covered cells (guarantees every ship of length 3/2/2 lies fully in bounds);
  - `commitment` is the Poseidon chain `h0 = Poseidon(salt, board[0])`, `hi = Poseidon(h(i-1), board[i])` for `i = 1..35`.
- This matches the contract's `is_legal_fleet` partition semantics (one straight length-3 ship plus two straight length-2 ships, non-overlapping; touching ships are allowed).
- Circom 2 (`circom2 0.2.23`), `circomlib 2.0.5`, `snarkjs 0.7.5`.
- `snarkjs r1cs info`: 22,263 constraints, 46 private inputs, **0 public inputs**, **1 public output** (commitment), 22,222 wires.

## 3. Local proof

- Trusted setup: `powersOfTau` bn128 power 15 generated locally (single contribution; testnet spike only), Groth16 setup + one zkey contribution, verification key exported to `build/vk.json`.
- Valid input (`generate.mjs`): legal 3/2/2 board; commitment `18010705509711639682790108188440952054632036741641625236038494865391721181220`.
- Witness generation succeeds; `snarkjs groth16 prove` produces `build/proof.json` and `build/public.json`; `snarkjs groth16 verify` returns `OK`.
- Illegal board test (`generate-bad.mjs`, 6 in a row + 1 isolated cell): witness generation fails (constraint not satisfied), so an illegal fleet cannot be proven.

## 4. Soroban verifier on testnet

- Contract source: `contract/src/lib.rs` (raw-bytes interface for easy CLI invocation; `verify_proof` returns bool, `verify_or_panic` panics on invalid proof).
- Build: `STELLAR_CLI_VERSION=30.0.1 cargo build --release --target wasm32v1-none --manifest-path contract/Cargo.toml` -> 18 KB WASM.
- Deploy:
  - upload tx: `7d44f1999b35084dabff9f7163df23ea9f508744a0176e407ec4ecbe8581eefd`
  - deploy tx: `07e6a633a68e2ea9dbe6c1861f960a8512c485080e72d386d89766c3d7006b5b`
  - contract ID: `CDHXZ25ATHKKFHNCCT7KXABEXMQ77TC3AM5FYB5RVMKIVRVEQJ2YYNRA`
- Accepted proof tx: `2d092be065966f41a0c778c696eb7eed2776d67d33b0f0c2f749b0015c100274` -> returns `true` (RPC `getTransaction`: `SUCCESS`, ledger 6311943).
- Tampered proof (changed public commitment): `a60d39589f10a76fd7fcaafd3a31167e255c18663dd097028423485f792fa4c2` -> returns `false` (RPC `getTransaction`: `SUCCESS`, ledger 6311945; proof rejected by verifier).
- Also tested `verify_or_panic` with a tampered proof point (`args-tampered-point.json`): simulation rejected it with `HostError: Error(Crypto, InvalidInput)`.

## 5. Private inputs are not public signals

- `snarkjs r1cs info build/fleet.r1cs`: `# of Public Inputs: 0`, `# of Private Inputs: 46`, `# of Outputs: 1`.
- `build/public.json` contains exactly one value: the commitment `18010705509711639682790108188440952054632036741641625236038494865391721181220`. The 36 board bits, salt and ship placement hints never appear in public signals.
- `build/vk.json` has `nPublic = 1` (one public output signal).
- The on-chain call takes only the commitment in `public_inputs`; board/salt are not passed to the contract.

## 6. What a "ZK-verified fleet" mode would need to ship

1. **Commitment scheme decision:** either move the game's board commitment to Poseidon Merkle leaves/root (new contract + browser/app changes, new testnet matches) or build a SHA-256-in-circuit proof (much larger circuit/proving time) or use a different proving stack. The current SHA-256 Merkle contract cannot verify this Poseidon proof directly.
2. **Integrate verifier into the game contract:** verify the Groth16 proof at `commit_board` (or store a pinned VK in contract storage / a verifier contract), reject invalid proofs, and keep shot openings compatible (Poseidon leaf/path verification on-chain or full reveal at end). Soroban has Poseidon host functions for this.
3. **Production trusted setup and audit:** a real multi-party ceremony (or a setup with no toxic waste), audited circuit and audited verifier contract, pinned verifying key, canonical field-element checks, and rejection of malformed/infinity proof points. The current local single-contribution ptau and demo verifier are not safe for stakes.
4. **Client prover:** bundle Circom WASM + zkey (currently proof generation is local Node; wasm size ~1.4 MB plus zkey) or a server prover; measure mobile proving time; keep local practice mode unaffected.
5. **Honest wording only after testnet verification:** only after this is integrated and a ZK-capable verifier accepts a real proof on testnet for the game commitment may UI/README use "zero-knowledge"; until then keep "provably fair: commitments verified on Stellar".

## 7. Time spent

Approximately ~30 minutes from read-only check through testnet accepted/tampered verification (within the 90-minute box).
