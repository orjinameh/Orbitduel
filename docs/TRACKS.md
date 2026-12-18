# TRACKS.md — what to build, in priority order, with acceptance checks

No calendar on purpose. Move as fast as you can. Do not start a tier while the one above is broken. Every item gets a row in `REAL_VS_MOCKED.md` (real / partial / mocked) with proof.
Mixtape references are from the hackathon description; check the Resources tab for current versions and testnet availability before each integration.

**Wording rule:** zero-knowledge claims are allowed only with the exact scope verified on testnet: fleet legality at commit and the board is never revealed on-chain. Shot openings reveal the fired cell's hit/miss answer (not ZK); the verifier follows an unaudited Stellar example; the trusted setup is a development ceremony, not production. Otherwise use **"provably fair: commitments verified on Stellar"**. See `docs/CRYPTO.md`.

## Tier 1 — the core (this alone is a complete submission)
- [x] Local playable game with bot (Practice mode), fun and juiced (local play real; "stranger enjoys 3 matches" not user-tested yet). Accept: a stranger enjoys 3 matches in a row.
- [x] Commitment scheme: 64-leaf Poseidon Merkle board commitment + shot openings (`docs/CRYPTO.md`), shared by app, circuit and contract. Accept: tests pass, leaf/path vectors match between JS and Rust; Soroban host Poseidon matches 6 circomlib vectors.
- [x] Soroban `game` contract with escrow, Groth16 `commit_board`, fire, Poseidon `respond`, timeout, payout, cancel; no reveal. Accept: full-match integration test on testnet with tx hashes (Gate 4 match #0 on contract `CDU3…3SCWCS`; historical match #2 on previous contract).
- [x] Cheating-path tests: bad/replayed/wrong-match/wrong-player proof rejected, tampered/duplicate root rejected, zero/malformed proof/VK rejected, VK pinned, bad Poseidon opening panics, missing commit/fire/respond timeout forfeits, wrong turn/duplicate fire rejected. Accept: 27 contract unit tests + Gate 4 testnet evidence.
- [x] ZK fleet-legality integration (Gates 1–4): 52,701-constraint circuit, power-16 ptau + 4 fresh-entropy contributions, browser/Node/agent/Judge proving paths, constructor-pinned VK, Gate 4 full testnet match #0. Accept: `zk/README.md` evidence; honest caveats on timing/ceremony/unaudited verifier.
- [x] Passkey smart-account login (Smart Account Kit) AND delegated session keys together, from the first playable chain build. Accept: new user plays a full staked match with one passkey tap and zero per-shot prompts. Fallback: browser session keypair, clearly labelled. (Historical passkey match #22 on previous contract; app code migrated.)
- [x] USDC stake and payout. Accept: payout tx hash in the README (historical match #28 on previous contract; new ZK contract preserves escrow/payout and Gate 4 exercised XLM payout).
- [ ] Live deployed Vercel link (user deploys manually) — `pnpm demo`, on-chain testnet Judge Mode, README, `REAL_VS_MOCKED.md` are done; Vercel config + env docs ready (including `includeFiles` for prover artifacts).

## Tier 2 — differentiators
- [x] AI agent as a character, not a bot: Commander Nova with server-side testnet wallet, personas (cautious/aggressive/bluffer), live trash-talk feed (template lines, no LLM dependency), public on-chain win/loss record, entry price shown in UI, and live Agent Wallet Balance pill that moves on testnet when she escrows/collects entry/winnings. Historical matches #35/#38/#39/#40 on previous contract; Nova code updated for Groth16 commit + Poseidon openings, not re-run as a full match on new contract.
- [x] x402 paywalled agent entry wired into app (`POST /api/agent/start`, 0.001 USDC default, OpenZeppelin testnet facilitator; historical match #40). Caveat: payer is the browser keypair fallback wallet; passkey smart-account x402 payments not supported yet. MPP not implemented.
- [ ] Multi-asset stakes (EURC, PYUSD, USDT0 etc.) via config.
- [ ] Oracle display of stakes in local currency (Reflector / Pyth / RedStone; pick one that works on testnet).
- [ ] Replay/verify page; spectator link; agent leaderboard.
- [ ] Alternate wallets (Varial/Freighter, MetaMask) as optional login.
- [ ] README credits and uses Scaffold Stellar, OpenZeppelin Contracts, Stellar Skills, Raven MCP, Stellar CLI agent commands where actually used.

## Tier 3 — ambitious, only if Tiers 1–2 are 100% locked and bug-free
Be ruthless here. Tiers 1 and 2 already cover provably-fair commitments, Groth16 fleet legality, passkeys/smart accounts, stablecoins, x402/agent wallets, agent tooling (Stellar Skills/Raven MCP/CLI) and oracle quotes. Do not dilute the core. Pick only the Tier 3 items that do not complicate multi-asset escrow (USDC/EURC/PYUSD/USDT0 staying clean is higher value than any single Tier 3 item). Skip Confidential Tokens if it complicates escrow.
- [ ] Production-grade ZK: independent multi-party ceremony, audited circuit/verifier, real-phone proving benchmark. Current setup is a development ceremony with an unaudited Stellar-example-based verifier and borderline cold browser proving (~20.4 s desktop-hosted mobile viewport).
- [ ] Stretch: RISC Zero Groth16 receipt verified on testnet (`NethermindEth/stellar-risc0-verifier`). Attempted in `spikes/risc0/`: upstream 3.0.0 fixture verified on testnet, but repo is unaudited and pinned to superseded 3.0.0 params (3.1.0/3.2.0 soundness fixes). Cut for submission; no ZK claim.
- [ ] Confidential Tokens for hidden stake amounts, if the library fits.
- [ ] Idle pot earns yield (Blend v2.1) or swap-on-payout (Curve/Sushi).
- [ ] Fund a wager cross-chain (CCTP / Axelar / LayerZero).
- [ ] Prize pool in a tokenized treasury asset, if available on testnet.

Cutting rule: if a Tier 2/3 item is not working after a reasonable effort, cut it, label it honestly, and move on. Four real tracks beat ten mocked ones.
