# CONTRACTS.md — Soroban design

Use OpenZeppelin Stellar Contracts (v0.8 or the version on the Resources tab) where it fits (access control, pausable, token helpers). Check current SDK/CLI versions first. Keep contracts small and auditable.

## `game` (match state + escrow; may be split into two contracts if cleaner)
State per match: players, asset (any Stellar asset contract address), stake, config, commitments, turn, pending shot, hit counters, fired-cell bitmaps, status, last-action ledger/time, winner.

Functions (names indicative):
- `create_match(creator, asset, stake, config) -> match_id`
- `join_match(player, match_id)`
- `commit_board(player, match_id, commitment, validity_proof)`
- `fire(attacker, match_id, x, y)`
- `respond(defender, match_id, result, proof)`
- `claim_timeout(caller, match_id)`
- `cancel_unjoined(creator, match_id)` refund path
- views: `get_match`, `get_moves`

Invariants: stakes only released to the winner (or refunded on cancel); a cell can be fired at once; only the player whose turn it is can act; proofs are always verified before state changes.

## Verifier glue
Call the deployed Noir / RISC Zero verifier contracts from the game contract. Do not re-implement verification. Record verifier contract IDs in `REAL_VS_MOCKED.md`.

## Accounts
Players use smart accounts (Smart Account Kit) with passkeys. A delegated session key (delegated auth) signs game moves so users are not prompted for a passkey on every shot. The session key is scoped to the game contract and match, and expires.

## Assets
Escrow works with any Stellar asset contract. Start with USDC on testnet. Support the other stablecoins from the mixtape (EURC, PYUSD, USDT0, etc.) by configuration only; if a testnet asset is unavailable, say so honestly.

## Tests
Unit tests for every function and each invariant; at least one full-match integration test on testnet or a local network; a test for each cheating path (bad proof, wrong turn, double fire, timeout).
