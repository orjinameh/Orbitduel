# RISC Zero Groth16 verification on Stellar — spike report

**Date:** 2026-12-18
**Time spent:** ~20 minutes (build + deploy + verify)
**Scope:** Determine whether `NethermindEth/stellar-risc0-verifier` can be built, deployed, and used to verify a real RISC Zero Groth16 receipt on Stellar testnet within the hackathon constraints.

## Verdict: **PARTIAL**

- **REAL (mechanically):** We built the Groth16 verifier WASM, deployed the full verifier stack (timelock + router + verifier + emergency stop) to Stellar testnet, and verified a **real RISC Zero Groth16 receipt** (the upstream test fixture, generated with RISC Zero 3.0.0) both directly and through the router. Tampered seals and wrong journal digests are rejected. On-chain tx status is `SUCCESS`.
- **BLOCKED (as a basis for Orbit Duel's "ZK" claim):**
  1. The upstream repo is **unaudited** and has **no releases/tags**.
  2. Its embedded verifier parameters are **RISC Zero 3.0.0** (Apr 2026). RISC Zero **3.1.0 (2026-11-10)** and **3.2.0 (2026-12-15)** fixed multiple soundness and zero-knowledge vulnerabilities affecting all receipt kinds including Groth16 and on-chain verification. The repo has not been updated for either release. **The verifier we deployed accepts the known-vulnerable 3.0.0 proof system and should not be used for real stakes.**
  3. We did **not** generate a fresh Groth16 proof for an Orbit Duel guest program. The RISC Zero prover toolchain (`rzup`, `cargo-risczero`, `r0vm`, `risc0-groth16` / Docker prover image) was not installed or tested.
  4. Build friction: upstream's pinned `ethnum 1.5.2` fails to compile for `wasm32v1-none` on Rust 1.92; updating to `ethnum 1.5.3` fixes it. Upstream's `rust-toolchain.toml` says `stable`, which lacks the wasm target in this environment; we built with `+1.92.0`.

**Do not claim "ZK" in Orbit Duel based on this spike.** The Tier 1 commitments + openings + end reveal scheme remains the honest, working claim ("provably fair: commitments verified on Stellar").

---

## 1. Upstream repo, version, audit status

| Item | Value |
|---|---|
| Repo | https://github.com/NethermindEth/stellar-risc0-verifier |
| Default branch | `main` |
| Pinned commit | `e8ff6ea202db195352c0141ecc533ff649393fe4` (2026-04-11, "Add deployment management workflow and documentation (#21)") |
| Releases / tags | **None** (`GET /releases` returned `[]`) |
| License | Apache-2.0 |
| Audit status | **Unaudited** — README: "This project has **not been audited**." |
| Soroban SDK | `soroban-sdk 25.1.0` |
| Embedded RISC Zero params | `contracts/groth16-verifier/parameters.json`: `version: "3.0.0"`, selector `73c457ba`, control root `a54dc85a…`, BN254 control ID `04446e66…` |
| Latest RISC Zero release at time of spike | **v3.2.0 (2026-12-15)**, selector `0x2f34b762`, verifier version `3.2.0` |

Relevant upstream docs read:
- `README.md`, `docs/verifying-risc0-proofs.md`, `docs/upgrading-groth16-verifier.md`, `scripts/README.md`
- `contracts/groth16-verifier/{Cargo.toml,src/lib.rs,src/test.rs,parameters.json}`, `contracts/risc0-router/src/lib.rs`, `contracts/emergency-stop/src/lib.rs`
- Issue/PR #22 and #23 (discarded verification result in router/estop; PR #23 closed unmerged). Current router `verify()` still calls `verifier.verify(...); Ok(())` without using the `Result`, but Soroban cross-contract panic semantics do revert on failure — confirmed by our tampered-seal test.

## 2. Environment and toolchain requirements

Checked in this workspace:
- `rustc 1.92.0`, `cargo 1.92.0`, target `wasm32v1-none` installed for `1.92.0`
- `stellar 30.0.1` (stellar-xdr 30.0.0)
- x86_64 Linux, 2 vCPU, 8 GB RAM, ~12 GB free disk
- Docker client/daemon present (`docker ps` works, empty container list)
- Testnet identity `orbit-spike` (`GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO`), funded with testnet XLM

For **verifying** an existing proof, only the Stellar/Rust toolchain and the verifier repo are needed (no RISC Zero toolchain).
For **generating** a Groth16 proof, upstream docs require:
- `rzup` + `cargo-risczero` + `r0vm`
- Docker and an **x86_64** machine (Apple Silicon needs an x86_64 box/CI)
- For current RISC Zero 3.2.0: `rzup install cargo-risczero 3.2.0`, `rzup install r0vm 3.2.0`, and either the Docker image `risczero/risc0-groth16-prover:v2026-12-01.1` (no CUDA) or `rzup install risc0-groth16` 0.3.0 with CUDA. The `cargo-risczero` x86_64 tarball alone is ~53 MB; total toolchain + Docker image size and proving RAM/time were **not tested**.

## 3. What was actually executed (commands + results)

### 3.1 Clone and build

```bash
git clone --depth 1 https://github.com/NethermindEth/stellar-risc0-verifier.git spikes/risc0/upstream
# HEAD = e8ff6ea202db195352c0141ecc533ff649393fe4

# First build attempt with upstream's rust-toolchain.toml ("stable"):
cargo build --release --target wasm32v1-none -p groth16-verifier
# FAILED: error[E0512] in ethnum-1.5.2/src/error.rs: transmute(()) -> TryFromIntError (8 bits)

# Fix: update ethnum in the spike clone only:
cargo update -p ethnum --precise 1.5.3

# Second attempt failed because "stable" toolchain has no wasm32v1-none target installed.
# Use the repo's pinned 1.92.0 toolchain (which has the target):
cargo +1.92.0 build --release --target wasm32v1-none -p groth16-verifier
# SUCCESS in ~1m52s. Unoptimized wasm: 27,744 bytes
#   sha256 6849d2ccf56649bf218472641f72efad4427d02f12ea4d4cadc815a4ca0250f8

# Optimized build via upstream deploy tooling:
RUSTUP_TOOLCHAIN=1.92.0 ./scripts/manage.sh deploy-router ...
# `stellar contract build --optimize` produced:
#   groth16_verifier.wasm  16,090 bytes  (sha256 ceafa319775473fda8085648aebb413b00ff886f498b4042d9afa7359d6e5476)
#   emergency_stop.wasm    20,052 bytes
#   risc0_router.wasm      19,329 bytes
#   timelock.wasm          37,283 bytes
#   mock_verifier.wasm     11,031 bytes
# All well within Soroban WASM size limits. Build output reported:
#   SELECTOR 73c457ba, VERSION 3.0.0,
#   VERIFIER_KEY_DIGEST 21c5fdd9b4d576b17581f50b755482ba7a2134a3b5186e8e454acfa1f69511ab
```

### 3.2 Local unit tests

```bash
cargo +1.92.0 test -p groth16-verifier --release
# 4 passed; 0 failed: test_verify_proof, bench_verify, bench_verify_integrity, bench_receipt_claim_digest
```

The test fixture in `contracts/groth16-verifier/src/test.rs` is a real 260-byte Groth16 seal (selector `73c457ba`) for image ID `a77e5491…`, journal `[0x01,0x00,0x00,0x78]` (journal digest `0975cd92…`). Full hex values are in `evidence/fixture.env`.

### 3.3 Direct verifier deploy + real verification on testnet (REAL)

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/groth16_verifier.wasm \
  --source orbit-spike --network testnet --alias orbit-risc0-groth16-spike
# Contract ID: CD3YFNRZ2G7YFNVRSMSFIRUGYF4AZVOI43YVHCF4BXNDALJ6LSVU3FOX
# Upload tx:  58bca5e2c621bb3da5d20a6ca4b67108e9357f722aadadb0ac606d86e348f9d2
# Deploy tx:  7b892824e720c73bc7b5299a6208a5a97b59c8321f7e0fde6a4e66a257130efb (RPC: SUCCESS, ledger 6308213)

stellar contract invoke --network testnet --source orbit-spike \
  --id CD3YFNRZ2G7YFNVRSMSFIRUGYF4AZVOI43YVHCF4BXNDALJ6LSVU3FOX --send=no -- version
# "3.0.0"
stellar contract invoke ... --send=no -- selector
# "73c457ba"

# Positive: verify the real Groth16 seal (from upstream fixture)
stellar contract invoke --network testnet --source orbit-spike \
  --id CD3YFNRZ2G7YFNVRSMSFIRUGYF4AZVOI43YVHCF4BXNDALJ6LSVU3FOX --send=yes -- \
  verify --seal "$SEAL_HEX" --image_id "$IMAGE_ID_HEX" --journal "$JOURNAL_DIGEST_HEX"
# Tx: e2cffba7d81ddd572483b456e789296599f7dd3ddc9c699855aba800ab0661f8
# RPC getTransaction: status SUCCESS, ledger 6308253; returned null (Ok(()))
# Fee charged: 12,469 stroops

# Negative 1: flip one byte of seal (simulate only)
# ❌ transaction simulation failed: HostError: Error(Crypto, InvalidInput)
# Negative 2: zero journal digest (simulate only)
# ❌ transaction simulation failed: HostError: Error(Contract, #0)
```

### 3.4 Full router stack via upstream `manage.sh` (REAL)

```bash
RUSTUP_TOOLCHAIN=1.92.0 ./scripts/manage.sh deploy-router -n testnet -a orbit-spike --min-delay 0
RUSTUP_TOOLCHAIN=1.92.0 ./scripts/manage.sh deploy-verifier -n testnet -a orbit-spike
RUSTUP_TOOLCHAIN=1.92.0 ./scripts/manage.sh schedule-add-verifier -n testnet -a orbit-spike --selector 73c457ba
RUSTUP_TOOLCHAIN=1.92.0 ./scripts/manage.sh execute-add-verifier -n testnet -a orbit-spike --selector 73c457ba
```

Deployed testnet contracts (all confirmed by `deployment.toml` in `evidence/deployment.toml`):

| Role | Contract ID |
|---|---|
| TimelockController | `CCAHFGIMK7PHHTRREAVCKA2VEMXYDEWTLGJYT7CNWNA43XSM4D3G4LLQ` |
| VerifierRouter | `CA6JXPANNSHNIVFSQRL3YTY34LJTGPYKXYCNRBYXX4XFQDTVQV6DY4VK` |
| Groth16Verifier (optimized) | `CDQRWCAYEYF4IVX52H3KBROMX4LO5C4NE52E3CKOXQLSM7UNE3DRMEPH` |
| EmergencyStop | `CBKV34QRP2HCAWJFMSQBP7R2IQ2WUW2YGSGWBHXEJIKHUQQ5VQV5NJBX` |
| Direct verifier (unoptimized) | `CD3YFNRZ2G7YFNVRSMSFIRUGYF4AZVOI43YVHCF4BXNDALJ6LSVU3FOX` |

Deployment / management txs observed on Horizon for `orbit-spike` (all `successful: true`; role mapping inferred from operation order and `host_function_type`):

| Tx hash | Ledger | What |
|---|---|---|
| `44ba25b3bce8a8d13dba24cc3cdeb11bafec0b610a6989cfd1ded1697fd2d0f3` | 6308285 | Upload WASM (timelock) |
| `86ea6a50bde2a136946e98df47a6a4ac43928a6590614cc288f3a8bddb866df0` | 6308286 | Create timelock |
| `341269ffb82768c000ed4f1e647cfced89cd6a15a5736d4ab403348e1dbcba4e` | 6308287 | Upload WASM (router) |
| `4cc93e338342bd1fb75cd8a8d6b213de56df269691195ed88e82c0d17110d937` | 6308288 | Create router (owner = timelock) |
| `18452c2de5cc98807fb5481c27b5beec79db375d8f7f311492af64f93755c510` | 6308291 | Upload WASM (groth16 verifier) |
| `587bda2cdba8d166ca35788734e39b9016284c0b0c2060a7dd1ffa8dfbfd3156` | 6308292 | Create groth16 verifier |
| `9ca9efa0b88502676264352738e912f107f66c35b1ed07653c2fd21119014fb9` | 6308293 | Upload WASM (emergency stop) |
| `521ea2bfdee0ffe445bffd6d1a9e510b0ca76f0418c8bcd55b25f7d1111c773a` | 6308294 | Create emergency stop |
| `c24909a605acd68e6a8eff55821739398eb5bd94a617f593c27c912c90b8602f` | 6308297 | Timelock `schedule_op(add_verifier, 73c457ba)` |
| `87df6c868f95a36e12cba5da4c559639b18a8233ffe3c8ee7fdc6d6786ef6a33` | 6308298 | Timelock `execute_op(add_verifier, 73c457ba)` |

Router verification of the same real Groth16 seal:

```bash
stellar contract invoke --network testnet --source orbit-spike \
  --id CA6JXPANNSHNIVFSQRL3YTY34LJTGPYKXYCNRBYXX4XFQDTVQV6DY4VK --send=yes -- \
  verify --seal "$SEAL_HEX" --image_id "$IMAGE_ID_HEX" --journal "$JOURNAL_DIGEST_HEX"
# Tx: f4850d44c9e7ccc265b5913b2e167d5d4cf30b1fafd38e36c56b85705081aa51
# RPC getTransaction: status SUCCESS, ledger 6308300; returned null (Ok(()))
# Fee charged: 1,146,790 stroops
# Tampered seal through router (simulate):
# ❌ transaction simulation failed: HostError: Error(Crypto, InvalidInput)
```

Raw logs are in `evidence/`.

## 4. What was only read (NOT executed)

- **No fresh Groth16 proof was generated.** We did not install `rzup`, `cargo-risczero`, `r0vm`, or the `risc0-groth16` prover/Docker image. All on-chain verification used the upstream repo's existing 3.0.0 fixture seal/image ID/journal.
- No Orbit Duel game-logic guest program was written or proven.
- No proof-generation benchmark (time/RAM) on this 2-core/8 GB machine.
- No audit of the verifier contracts; no fuzzing beyond the two negative simulations.
- No mainnet deployment (testnet only).
- RISC Zero 3.1.0/3.2.0 release notes and advisories were read via GitHub API, not tested.

## 5. Critical security findings (must be reflected in any future claim)

RISC Zero upstream release notes (read 2026-12-18):

- **v3.1.0 (2026-11-10)** — fixes multiple soundness and zero-knowledge issues affecting every receipt format (composite, succinct, Groth16, on-chain), including Groth16 receipt claim substitution and a Poseidon254 S-box collision issue. Introduces a new control root and trusted setup (2026-10-20.1, `risc0-groth16 3.0.6`), verifier version 3.1.0 / selector `0xe71e6620`. Upstream says: "**Upgrade to 3.1.0 and regenerate any receipts you rely on.**" Advisories: GHSA-g6qg-9j8p-7j87, GHSA-qvmf-qrrq-p2w4, GHSA-mm6c-35cm-g4x2.
- **v3.2.0 (2026-12-15, three days before this spike)** — fixes three more soundness issues affecting all receipt kinds including Groth16 and on-chain verification (paging index, recursion result addresses, Groth16 wrapper field-element range checks). New trusted setup (2026-12-01.1, `risc0-groth16 3.0.7`), verifier version 3.2.0 / selector `0x2f34b762`. Upstream says: "**Upgrade to 3.2.0 and regenerate any receipts you rely on.**" Advisories: GHSA-2hwm-f3w3-mqh4, GHSA-ch2h-hq7p-7w22, GHSA-q269-jqj2-29mg.

The Nethermind verifier repo's last commit is **2026-04-11** and its `parameters.json` is still **3.0.0** (`73c457ba`). Therefore:
- The contract we deployed verifies 3.0.0 receipts, which are affected by the above soundness bugs. A malicious prover could potentially forge receipts accepted by this verifier.
- It is **not** safe to use for real stakes or to claim ZK security, even though it mechanically verifies the upstream fixture.
- Upgrading requires replacing `parameters.json` with RISC Zero 3.2.0 parameters (new control root, BN254 control ID, verification key, version), redeploying the verifier (new selector `0x2f34b762`), and generating new proofs with the 3.2.0 toolchain. The repo docs (`docs/upgrading-groth16-verifier.md`) describe this parameter swap, but the 3.2.0 parameters were not sourced or tested in this spike.
- The verifier contract remains unaudited regardless.

## 6. Recommendation

**Do not pursue RISC Zero Groth16 for the Orbit Duel hackathon submission, and do not claim ZK.**

Reasons:
1. Upstream verifier is unaudited and pinned to the superseded/vulnerable 3.0.0 RISC Zero parameters; 3.1.0/3.2.0 soundness fixes landed after the repo's last commit.
2. Generating proofs requires the RISC Zero toolchain + Groth16 prover (Docker/x86_64) and writing/proving an Orbit Duel-specific guest circuit — substantial work and untested on this 2-core/8 GB machine.
3. Tier 1 (commitments + openings + end reveal) is already working and honestly described as "provably fair: commitments verified on Stellar". Adding ZK is not needed for the hackathon's innovation/market-fit story and introduces a false-claim risk.

If revisited later (post-hackathon, with audit budget):
- Port to RISC Zero 3.2.0 parameters/selector `0x2f34b762`, regenerate all receipts with `rzup install cargo-risczero 3.2.0` / `r0vm 3.2.0` and the 2026-12-01.1 Groth16 prover.
- Measure proving time/RAM and build an actual game-logic guest.
- Get an audit before accepting real stakes; until then, label any demo proof as experimental and testnet-only.

## 7. Artifacts

- `spikes/risc0/upstream/` — shallow clone at `e8ff6ea…` (`.git` and `target/` removed). Local modifications: `Cargo.lock` (`ethnum 1.5.2 -> 1.5.3`), `deployment.toml` (testnet IDs above).
- `spikes/risc0/evidence/` — raw logs (`deploy-verifier-direct.log`, `verify-direct.log`, `verify-router.log`, `deploy-router-manage.log`, `deploy-verifier-manage.log`, `schedule-add-verifier.log`, `execute-add-verifier.log`), `fixture.env`, `deployment.toml`, and the optimized `groth16_verifier.optimized.wasm` (16,090 bytes).

No files outside `spikes/risc0/` were modified by this spike. No commits were made.
