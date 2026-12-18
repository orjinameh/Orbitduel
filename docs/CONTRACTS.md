# CONTRACTS.md — Soroban design

Use `soroban-sdk = 30.0.0` only. Keep contracts small and auditable. The Tier 1 game contract lives in `contracts/game/`.

## `game` (match state + escrow)
State per match: players, asset, stake, timeout, phase (`Open`, `Committing`, `Playing`, `Reveal`, `Finished`, `Cancelled`), turn, pending shot, commitments, revealed flags, hit counters, fired-cell bitmaps, pending winner, winner, deadline, moves.

Functions (implemented in `contracts/game/src/lib.rs`):
- `create_match(creator, asset, stake, timeout) -> match_id` — escrows creator stake.
- `join_match(player, match_id)` — escrows matching stake.
- `commit_board(player, match_id, commitment)` — 32-byte SHA-256 Merkle root.
- `fire(attacker, match_id, x, y)` — records pending shot; checks turn, bounds, duplicate cell.
- `respond(defender, match_id, result, salt, merkle_path)` — recomputes leaf/root; **panics on any mismatch** (bad root, wrong bit, bad path/length, wrong actor). Records move, updates hits/turn.
- `reveal(player, match_id, board, salts) -> bool` — verifies commitment, legal 3,2,2 fleet, and consistency with all earlier responses. Invalid reveal returns `false` and forfeits pot to opponent immediately.
- `claim_timeout(caller, match_id, inactive)` — after deadline, if `inactive` failed to commit/fire/respond/reveal, pays whole pot to caller.
- `cancel_unjoined(creator, match_id)` — refunds creator if no one joined.
- views: `get_match(match_id)`, `get_moves(match_id)`.

Invariants:
- Stakes only released to the winner, or refunded on cancel; payout only after both reveals, an invalid reveal, or a timeout forfeit.
- A cell can be fired at once.
- Only the player whose turn it is can fire; only the defender can respond; only a player can commit/reveal.
- `respond` never returns a silent bool; mismatch aborts.
- Contract uses Soroban built-in `sha256` and fixed 64-leaf tree format documented in `docs/CRYPTO.md`.

## Accounts
Players use smart accounts (Smart Account Kit) with passkeys. A delegated session key (delegated auth) signs game moves so users are not prompted for a passkey on every shot. The session key is scoped to the game contract and match, and expires. Fallback if passkey tooling is blocked: browser-generated session keypair, clearly labelled.

## Assets
Escrow works with any Stellar asset contract. Start with testnet USDC; the testnet demo currently uses the native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) because it is immediately available. Multi-asset support is by configuration; if a testnet asset is unavailable, say so honestly.

## Tests
Unit tests in `contracts/game/src/lib.rs` cover the happy path and every cheating path: wrong salt/bit/path in `respond`, attacker responding, out-of-turn fire, out-of-bounds fire, duplicate fire, illegal fleet reveal, bad-commitment reveal, missing commit/fire/respond/reveal timeouts, early timeout claim, and cancel-unjoined refund. Full-match testnet run: `deployments/testnet-match-2.json`.
