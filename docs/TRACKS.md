# TRACKS.md — what to build, in priority order, with acceptance checks

No calendar on purpose. Move as fast as you can. Do not start a tier while the one above is broken. Every item gets a row in `REAL_VS_MOCKED.md` (real / partial / mocked) with proof.
Mixtape references are from the hackathon description; check the Resources tab for current versions and testnet availability before each integration.

## Tier 1 — the core (this alone is a complete submission)
- [ ] Local playable game with bot (Practice mode), fun and juiced. Accept: a stranger enjoys 3 matches in a row.
- [ ] Circuits: board-validity + shot-response, proven and verified locally. Accept: tests pass, proving time measured and recorded.
- [ ] Soroban `game` contract with escrow, full match flow, timeouts. Accept: full-match integration test on testnet with tx hashes.
- [ ] On-chain verification of proofs via the Noir (or RISC Zero) verifier. Accept: a bad proof is rejected on testnet.
- [ ] Passkey smart-account login (Smart Account Kit) AND delegated session keys together, from the first playable chain build. Accept: new user plays a full staked match with one passkey tap and zero per-shot prompts. A passkey prompt on every shot kills the game, so this is Tier 1, not Tier 2.
- [ ] USDC stake and payout. Accept: payout tx hash in the README.
- [ ] Deployed live link, `pnpm demo`, Judge Mode, README, `REAL_VS_MOCKED.md`.

## Tier 2 — differentiators
- [ ] AI agent as a character, not a bot: name, persona, live trash-talk feed, public win rate and entry price (e.g. "Commander Nova, 0.50 USDC per match, 68% win rate"), and a live Agent Wallet Balance pill that visibly moves when she collects entry/winnings on Soroban. See `app/prototype/orbit-duel-ui.html` for the target feel.
- [ ] x402 / MPP paywalled agent entry.
- [ ] Multi-asset stakes (EURC, PYUSD, USDT0 etc.) via config.
- [ ] Oracle display of stakes in local currency (Reflector / Pyth / RedStone; pick one that works on testnet).
- [ ] Replay/verify page; spectator link; agent leaderboard.
- [ ] Alternate wallets (Varial/Freighter, MetaMask) as optional login.
- [ ] README credits and uses Scaffold Stellar, OpenZeppelin Contracts, Stellar Skills, Raven MCP, Stellar CLI agent commands where actually used.

## Tier 3 — ambitious, only if Tiers 1–2 are 100% locked and bug-free
Be ruthless here. Tiers 1 and 2 already cover ZK, passkeys/smart accounts, stablecoins, x402/agent wallets, agent tooling (Stellar Skills/Raven MCP/CLI) and oracle quotes. Do not dilute the core. Pick only the Tier 3 items that do not complicate multi-asset escrow (USDC/EURC/PYUSD/USDT0 staying clean is higher value than any single Tier 3 item). Skip Confidential Tokens if it complicates escrow.
- [ ] RISC Zero whole-match proof / verified-match certificate (second verifier in use).
- [ ] Confidential Tokens for hidden stake amounts, if the library fits.
- [ ] Idle pot earns yield (Blend v2.1) or swap-on-payout (Curve/Sushi).
- [ ] Fund a wager cross-chain (CCTP / Axelar / LayerZero).
- [ ] Prize pool in a tokenized treasury asset, if available on testnet.

Cutting rule: if a Tier 2/3 item is not working after a reasonable effort, cut it, label it honestly, and move on. Four real tracks beat ten mocked ones.
