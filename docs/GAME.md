# GAME.md — rules and match flow

## Rules (kept small so matches take 2–3 minutes)
- Board: 6x6 grid per player (36 cells).
- Fleet: 3 ships of length 3, 2, 2 = 7 ship cells. Ships are straight (horizontal/vertical), non-overlapping, inside the board. Constants live in `shared/board.json` and `contracts/game/src/lib.rs`.
- Players alternate firing at one cell. The defender answers hit or miss by opening the committed Poseidon Merkle leaf for that cell.
- Fire again is not allowed on a cell already fired at.
- Turn timeout: if a player does not act within T (default 60s, configurable per match), the opponent can claim a forfeit win.
- At 7 hits, the match settles immediately and the pot is paid to the winner. There is **no end-of-game reveal** on-chain; fleet legality was already proven in zero-knowledge at commit and the board is never revealed.

## Modes
- **Practice:** local bot, no chain, no stake. Uses local Poseidon commitments/openings in the browser with a local full-board check at the end; not on-chain and no Groth16 proof. Must be fun on its own. Used for first-time users and as the dev loop.
- **Agent match:** opponent is an AI agent service (see `docs/AGENT.md`). Optional stake. Nova proves her fleet with Groth16 at commit and opens Poseidon leaves for shots.
- **Human match:** shareable invite link, both players have passkey accounts. Optional stake.
- **Judge Mode:** one tap, pre-set persona account, instant match vs a pre-set agent, no passkey needed. The managed account also proves its fleet at commit.

## Match lifecycle
1. **Create:** player A creates a match (asset, stake amount, timeout). Stake escrowed.
2. **Join:** player B joins, matching stake escrowed.
3. **Commit:** each player places ships locally and computes a 64-leaf Poseidon Merkle commitment over the 36 cells + 28 constant-zero padding leaves with random canonical salts (`docs/CRYPTO.md`). In the browser the prover shows **"proving fleet…"**, then submits the 32-byte root plus a 256-byte Groth16 proof that the hidden board is a legal 3/2/2 fleet and that the root is bound to this `match_id` and the player's address hash. The contract verifies the proof against its constructor-pinned verifying key and rejects bad/replayed/wrong-match/wrong-player/tampered/duplicate-root commits. Only the root and proof go on-chain; board, salts and placement hints stay on the device. UI shows **"verifying on-chain"** then **"verified on-chain"** with the tx link.
4. **Play:** attacker calls `fire(x, y)`. Defender calls `respond(result, salt, merkle_path)`; the contract recomputes `Poseidon(result, salt)` and folds the 6-level path to the stored root, **panicking on any mismatch**. Contract updates hit counters and turn. The opening reveals the fired cell's hit/miss bit (the shot answer), not the rest of the board.
5. **Settlement at 7 hits:** when the defender's ship cells have all been hit, `respond` immediately finishes the match and transfers the whole pot to the winner. There is no `Reveal` phase or `reveal` call.
6. **Timeout:** if a player misses the commit, fire, or respond deadline, the opponent calls `claim_timeout` and receives the whole pot. An unjoined match can be cancelled by its creator for a refund.
7. **Replay:** move list is on-chain, so anyone can inspect the match afterward; the boards themselves are never published on-chain.

## Anti-cheat properties to demonstrate
- **Illegal fleet cannot be committed:** the Groth16 circuit enforces a legal 3/2/2 fleet (in bounds, straight, non-overlapping, exactly 7 cells) and the contract verifies the proof at `commit_board`; a bad or illegal proof panics.
- **Proof cannot be replayed or copied:** public signals bind the proof to `root`, `match_id` and the player's address hash; a proof for another match/player or a tampered root is rejected. A commit whose root equals the opponent's root is also rejected.
- **Defender cannot lie about hit/miss:** the Poseidon leaf opening fails and `respond` panics.
- **Defender cannot change board mid-game:** the commitment root is fixed at commit time.
- **Board stays hidden:** no reveal function/phase exists; only the fired cell's bit is revealed per shot, and the full board is never submitted.
- **Neither side can stall forever:** timeout forfeit pays the opponent.
- **Verifier pinned:** the verifying key is set in the constructor and cannot be overridden by callers.
- **Honest caveats:** the Groth16 verifier follows an unaudited Stellar example; the trusted setup is a development ceremony, not production; each shot opening reveals the fired cell's hit/miss answer (not zero-knowledge for the shot answer); local practice uses local Poseidon verification, not Groth16.
