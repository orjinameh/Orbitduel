# GAME.md — rules and match flow

## Rules (kept small so matches take 2–3 minutes)
- Board: 6x6 grid per player (36 cells).
- Fleet: 3 ships of length 3, 2, 2 = 7 ship cells. Ships are straight (horizontal/vertical), non-overlapping, inside the board. Constants live in `shared/board.json` and `contracts/game/src/lib.rs`.
- Players alternate firing at one cell. The defender answers hit or miss by opening the committed Merkle leaf for that cell.
- Fire again is not allowed on a cell already fired at.
- Turn timeout: if a player does not act within T (default 60s, configurable per match), the opponent can claim a forfeit win.
- At 7 hits, both players reveal their full board and salts. Illegal fleet, bad reveal, or missing reveal before timeout forfeits the whole pot.

## Modes
- **Practice:** local bot, no chain, no stake. Must be fun on its own. Used for first-time users and as the dev loop.
- **Agent match:** opponent is an AI agent service (see `docs/AGENT.md`). Optional stake.
- **Human match:** shareable invite link, both players have passkey accounts. Optional stake.
- **Judge Mode:** one tap, pre-set persona account, instant match vs a pre-set agent, no passkey needed.

## Match lifecycle
1. **Create:** player A creates a match (asset, stake amount, timeout). Stake escrowed.
2. **Join:** player B joins, matching stake escrowed.
3. **Commit:** each player places ships locally and computes a 64-leaf SHA-256 Merkle commitment over the 36 cells + 28 zero padding leaves with random 32-byte salts (`docs/CRYPTO.md`). Only the 32-byte root goes on-chain; board and salts stay on the device.
4. **Play:** attacker calls `fire(x, y)`. Defender calls `respond(result, salt, merkle_path)`; the contract recomputes the root and **panics on any mismatch**. Contract updates hit counters and turn.
5. **Reveal:** at 7 hits both players call `reveal(board, salts)`. Contract checks the commitment, fleet legality (3,2,2 straight, non-overlapping, in bounds), and that every earlier response matches the revealed board. An invalid reveal forfeits immediately; a missing reveal before timeout is a forfeit via `claim_timeout`.
6. **Payout:** the contract transfers the whole pot to the winner only after valid reveals or a timeout forfeit.
7. **Replay:** move list is on-chain, so anyone can inspect the match afterward.

## Anti-cheat properties to demonstrate
- Defender cannot lie about hit/miss: the Merkle opening fails and `respond` panics.
- Defender cannot change board mid-game: the commitment root is fixed at commit time.
- Defender cannot use an illegal fleet: reveal checks the 3,2,2 fleet and forfeits the pot if invalid.
- Defender cannot hide an earlier lie: reveal checks every recorded response against the revealed board.
- Neither side can stall forever: timeout forfeit pays the opponent.
- This is **provably fair via commitments**, not zero-knowledge.
