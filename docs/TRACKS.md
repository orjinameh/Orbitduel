# TRACKS.md — what to build, in priority order, with acceptance checks

No calendar on purpose. Move as fast as you can. Do not start a tier while the one above is broken. Every item gets a row in `REAL_VS_MOCKED.md` (real / partial / mocked) with proof.
Mixtape references are from the hackathon description; check the Resources tab for current versions and testnet availability before each integration.

**Wording rule:** do not claim zero-knowledge anywhere unless a ZK-capable verifier is verified on testnet. Use **"provably fair: commitments verified on Stellar"**.

## Tier 1 — the core (this alone is a complete submission)
- [x] Local playable game with bot (Practice mode), fun and juiced (local play real; "stranger enjoys 3 matches" not user-tested yet). Accept: a stranger enjoys 3 matches in a row.
- [x] Commitment scheme: 64-leaf SHA-256 Merkle board commitment + shot openings (`docs/CRYPTO.md`), shared by app and contract. Accept: tests pass, leaf/path vectors match between JS and Rust.
- [x] Soroban `game` contract with escrow, commit/fire/respond/reveal/timeout/payout. Accept: full-match integration test on testnet with tx hashes (done for testnet match 2; keep updated).
- [x] Cheating-path tests: bad opening panics, illegal fleet forfeits, missing reveal/timeout forfeits, wrong turn/duplicate fire rejected. Accept: unit tests + testnet evidence.
- [x] Passkey smart-account login (Smart Account Kit) AND delegated session keys together, from the first playable chain build. Accept: new user plays a full staked match with one passkey tap and zero per-shot prompts. Fallback: browser session keypair, clearly labelled.
- [x] USDC stake and payout. Accept: payout tx hash in the README.
- [ ] Live deployed Vercel link (user deploys manually) — `pnpm demo`, on-chain testnet Judge Mode, README, `REAL_VS_MOCKED.md` are done; Vercel config + env docs ready.

## Tier 2 — differentiators
- [x] AI agent as a character, not a bot: Commander Nova with server-side testnet wallet, personas (cautious/aggressive/bluffer), live trash-talk feed (template lines, no LLM dependency), public on-chain win/loss record, entry price shown in UI, and live Agent Wallet Balance pill that moves on testnet when she escrows/collects entry/winnings. Matches #35/#38/#39/#40.
- [x] x402 paywalled agent entry wired into app (`POST /api/agent/start`, 0.001 USDC default, OpenZeppelin testnet facilitator; match #40). Caveat: payer is the browser keypair fallback wallet; passkey smart-account x402 payments not supported yet. MPP not implemented.
- [ ] Multi-asset stakes (EURC, PYUSD, USDT0 etc.) via config.
- [ ] Oracle display of stakes in local currency (Reflector / Pyth / RedStone; pick one that works on testnet).
- [ ] Replay/verify page; spectator link; agent leaderboard.
- [ ] Alternate wallets (Varial/Freighter, MetaMask) as optional login.
- [ ] README credits and uses Scaffold Stellar, OpenZeppelin Contracts, Stellar Skills, Raven MCP, Stellar CLI agent commands where actually used.

## Tier 3 — ambitious, only if Tiers 1–2 are 100% locked and bug-free
Be ruthless here. Tiers 1 and 2 already cover provably-fair commitments, passkeys/smart accounts, stablecoins, x402/agent wallets, agent tooling (Stellar Skills/Raven MCP/CLI) and oracle quotes. Do not dilute the core. Pick only the Tier 3 items that do not complicate multi-asset escrow (USDC/EURC/PYUSD/USDT0 staying clean is higher value than any single Tier 3 item). Skip Confidential Tokens if it complicates escrow.
- [ ] Stretch: RISC Zero Groth16 receipt verified on testnet (`NethermindEth/stellar-risc0-verifier`). Attempted in `spikes/risc0/`: upstream 3.0.0 fixture verified on testnet, but repo is unaudited and pinned to superseded 3.0.0 params (3.1.0/3.2.0 soundness fixes). Cut for submission; no ZK claim.
- [ ] Confidential Tokens for hidden stake amounts, if the library fits.
- [ ] Idle pot earns yield (Blend v2.1) or swap-on-payout (Curve/Sushi).
- [ ] Fund a wager cross-chain (CCTP / Axelar / LayerZero).
- [ ] Prize pool in a tokenized treasury asset, if available on testnet.

Cutting rule: if a Tier 2/3 item is not working after a reasonable effort, cut it, label it honestly, and move on. Four real tracks beat ten mocked ones.
