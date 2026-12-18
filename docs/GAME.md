# GAME.md — rules and match flow

## Rules (kept small so matches take 2–3 minutes)
- Board: 6x6 grid per player (36 cells).
- Fleet: 3 ships of length 3, 2, 2 = 7 ship cells. Ships are straight (horizontal/vertical), non-overlapping, inside the board. (Tunable constants; keep them in one shared config used by app, circuit and contract.)
- Players alternate firing at one cell. The defender answers hit or miss. First to 7 hits wins.
- Fire again is not allowed on a cell already fired at.
- Turn timeout: if a player does not act within T (e.g. 60s of ledger time, configurable), the opponent can claim a forfeit win.

## Modes
- **Practice:** local bot, no chain, no stake. Must be fun on its own. Used for first-time users and as the dev loop.
- **Agent match:** opponent is an AI agent service (see `docs/AGENT.md`). Optional stake.
- **Human match:** shareable invite link, both players have passkey accounts. Optional stake.
- **Judge Mode:** one tap, pre-set persona account, instant match vs a pre-set agent, no passkey needed.

## Match lifecycle
1. **Create:** player A creates a match (asset, stake amount, board config). Stake escrowed.
2. **Join:** player B joins, matching stake escrowed.
3. **Commit:** each player places ships locally, computes `commitment = Hash(board, salt)`, produces a **board-validity proof** (fleet is legal), submits commitment + proof. Board never leaves the device.
4. **Play:** attacker calls `fire(x, y)`. Defender calls `respond(result, proof)` where the proof shows `result` is correct for that cell under the committed board. Contract updates hit counters and turn.
5. **Finish:** at 7 hits the contract marks the winner and releases the pot (minus optional tiny fee). Or timeout forfeit.
6. **Replay:** full move list + proofs are on-chain, so anyone can verify the match afterward (replay page in the UI).

## Anti-cheat properties to demonstrate
- Defender cannot lie about hit/miss (proof would fail).
- Defender cannot change board mid-game (commitment fixed).
- Defender cannot use an illegal fleet (board-validity proof).
- Neither side can stall forever (timeout).
