# REAL vs MOCKED

Status: REAL (works on Stellar, proof attached), PARTIAL (works with caveats, explained), MOCKED (simulated), CUT (attempted or planned, not shipped).

This file records STEP 0 (setup/API verification) and STEP 1 (Spike A: on-chain proof verification; Spike B: browser proving) only. The game itself has not been built yet.

| Feature | Status | Proof (contract ID / tx hash / link) | Notes |
|---|---|---|---|
| Board-validity ZK proof | CUT (not built yet) | — | Circuit 1 from `docs/ZK.md` was not part of STEP 1. Only the shot-response circuit exists. |
| Shot-response ZK proof | PARTIAL | Testnet tx `162c8592798af0f679eb2fc910dc7deb08a3efbf2c0941af39e8c798d9ffb57f` (browser-generated proof accepted) | Circuit proves `commitment == Poseidon2(board || salt)`, `board[y*6+x] == result`, grid bounds, bit constraints. **NOT ZK**: the only deployable Noir verifier supports `UltraKeccakFlavor` (non-zero-knowledge, no witness hiding). A proof leaks witness-dependent protocol messages, so it must not be used for hidden boards as-is. See caveat below. |
| On-chain proof verification | REAL | Contract `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B`; deploy tx `0bc13414d92a4badc7d67d5b1513a8919e9f2b3bc21cb9cb20adeb17dfd0a1e3`; valid proof tx `e1ae2b6bd23293341e29259bc8291ce55d0193d73b2efb141bbefd07f69f1a60` → `true` | Minimal `proof_gate` contract wrapping vendored Nethermind `ultrahonk-soroban-verifier` v0.1.1 (UltraHonk, BN254, non-ZK UltraKeccak). VK fixed at deploy time in instance storage. |
| On-chain rejection of bad proof | REAL | Tampered proof (1 byte flipped) tx `656a6b35d1ee7548b878ce0f5d53ada1f91516f10bd7a7191fb4263b2059ecbb` → `false`; false claim (public result 1→0 with valid proof) tx `940297d09c05081f137e9608e12d46ec876e19718331442e222753efbec9c4d7` → `false` | Uses `is_valid(...) -> bool` so rejected proofs still land as successful testnet transactions. |
| Browser proving | REAL | Browser-generated proof accepted on testnet: tx `162c8592798af0f679eb2fc910dc7deb08a3efbf2c0941af39e8c798d9ffb57f` → `true`; JS/noir_js proof: tx `3408d774d9c02996af5c3ae3675b4d9dd2c5cd6202ecf58f9239478a6faecab9` → `true` | `noir_js@1.0.0-beta.9` + `@aztec/bb.js@0.87.0` in a Web Worker (`app/spike.html`). Proves a 36-cell board shot response in ~1.4–2.3 s on desktop-class headless Chromium. Not yet measured on a real phone. |
| Escrow + payout (USDC) | CUT (not built yet) | — | Tier 1, STEP 2+. |
| Passkey smart account | CUT (not built yet) | — | Researched only: Smart Account Kit requires `@stellar/stellar-sdk@^17.4.0`, Node >=22.12; integration software is unaudited. |
| Delegated session key | CUT (not built yet) | — | — |
| AI agent opponent | CUT (not built yet) | — | — |
| x402 / MPP agent entry | CUT (not built yet) | — | Researched only: `@x402/stellar`, `@stellar/mpp`; facilitators `https://channels.openzeppelin.com/x402/testnet` and `https://x402.org/facilitator`; Stellar CLI has no x402 command. |
| Multi-asset stakes | CUT (not built yet) | — | — |
| Oracle local-currency display | CUT (not built yet) | — | — |
| Judge Mode | CUT (not built yet) | — | — |
| RISC Zero whole-match proof | CUT (not built yet) | — | Alternative verifier `NethermindEth/stellar-risc0-verifier` (Groth16 BN254) exists but is explicitly unaudited; not chosen for Spike A. |
| Other tracks attempted | — | — | — |

## CRITICAL CAVEAT: the Noir verifier is non-ZK

`NethermindEth/rs-soroban-ultrahonk` (audited by OpenZeppelin, report 2026-09-18) implements **only `UltraKeccakFlavor`** — non-zero-knowledge, non-recursive. `UltraZKFlavor` is not implemented. The verifier README explicitly says:

> It provides **no witness-hiding guarantee**: a proof carries witness-dependent protocol messages, and on-chain wrappers accept the full proof as public transaction input. Do not use it for privacy-sensitive circuits, and do not treat a private circuit input as secret merely because it is not a public input.

Orbit Duel's hidden-board premise requires witness hiding. This is an architectural blocker for using this verifier for the hidden board / shot response as designed. See the final STEP 1 report for options (RISC Zero Groth16, finding a ZK-capable Soroban verifier, or changing the privacy/commit-reveal architecture).

## Spike B timing measurements (real, not mocked)

Circuit: `circuits/shot_response` (36-cell board, Poseidon2 sponge over 37 fields, 4 public inputs). Proof size 14,592 bytes; VK 1,760 bytes.

| Environment | Run | Witness | Prove | Verify | Total |
|---|---|---:|---:|---:|---:|
| Node 24.22.2 (desktop container, `threads: 1`) | once | 84.5 ms | 1541 ms | 288 ms | 1914 ms |
| Headless Chromium 160.0.8195.19 via Playwright, 390×844@3x, 2 cores, no CPU throttle | cold | 143.6 ms | 1754 ms | 297.4 ms | 2195 ms |
| same | warm | 23.8 ms | 1400.1 ms | 287.4 ms | 1711.3 ms |
| same, CDP 4× CPU throttle | cold | 177 ms | 2272.6 ms | 343.6 ms | 2793.2 ms |
| same, CDP 4× CPU throttle | warm | 26.6 ms | 1612 ms | 328.3 ms | 1966.9 ms |

Notes:
- Browser: Chrome Headless Shell 160.0.8195.19, Linux x86_64, 2 logical cores, `hardwareConcurrency = 2`, `isMobile: true` viewport 390×844@3x. This is a desktop CPU in a mobile viewport, **not** a real phone.
- One initial cold debug run took 4911 ms prove because Vite was pre-bundling dependencies on first load; steady-state cold is ~2.2 s unthrottled.
- All runs returned `verified: true`.
- `bb.js` runs with `threads: 1`; multi-threading in a browser worker was not tested.
- Node timings and browser timings were measured with the same circuit and `keccak: true`.

## Contract IDs (testnet)

| Contract | ID |
|---|---|
| game | not built yet |
| verifier(s) | `proof_gate`: `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B` (wraps vendored `ultrahonk_soroban_verifier` v0.1.1; VK fixed at deploy) |

## Sample transactions (testnet)

| Action | Tx hash |
|---|---|
| Deploy `proof_gate` with VK | `0bc13414d92a4badc7d67d5b1513a8919e9f2b3bc21cb9cb20adeb17dfd0a1e3` |
| Valid bb CLI proof → `true` | `e1ae2b6bd23293341e29259bc8291ce55d0193d73b2efb141bbefd07f69f1a60` |
| Tampered proof (1 byte flipped) → `false` | `656a6b35d1ee7548b878ce0f5d53ada1f91516f10bd7a7191fb4263b2059ecbb` |
| Valid proof + false public claim (result 1→0) → `false` | `940297d09c05081f137e9608e12d46ec876e19718331442e222753efbec9c4d7` |
| JS (`noir_js` + `bb.js`) proof → `true` | `3408d774d9c02996af5c3ae3675b4d9dd2c5cd6202ecf58f9239478a6faecab9` |
| Browser Web Worker proof → `true` | `162c8592798af0f679eb2fc910dc7deb08a3efbf2c0941af39e8c798d9ffb57f` |

Explorer links: prefix with `https://stellar.expert/explorer/testnet/tx/` or `https://stellar.expert/explorer/testnet/contract/`.
