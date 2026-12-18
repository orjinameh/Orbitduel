# CONTRACTS.md — Soroban design

Use `soroban-sdk = 30.0.0` only. Keep contracts small and auditable. The current game contract lives in `contracts/game/` and is deployed on Stellar testnet at `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS` (wasm 54,795 bytes; deploy tx `8c4d0064aba2e4f494839567da14b70a2ac48b3539fe0d368d22f93457ca2b5f`).

## `game` (Groth16 fleet commit + escrow + Poseidon openings)

State per match (`MatchState`): players, asset, stake, timeout, phase (`Open`, `Committing`, `Playing`, `Finished`, `Cancelled` — **no `Reveal`**), turn, pending shot (`has_pending`, `pending_attacker`, `pending_x`, `pending_y`), commitments (`commitment_a`, `commitment_b`: 32-byte Poseidon roots), hit counters (`hits_on_a`, `hits_on_b`), fired-cell bitmaps, winner, deadline, moves. There are no revealed flags and no pending winner.

Constructor:
- `__constructor(verifying_key: BytesN<704>)` — parses and validates the Groth16 verifying key and pins it in instance storage under `DataKey::VerifyingKey`. There is no setter and no function accepts a caller-supplied VK.
  - VK blob layout: `alpha(64) || beta(128) || gamma(128) || delta(128) || 4*IC(64)`.
  - Validation rejects zero/non-canonical/off-curve G1 points, zero/non-canonical G2 coordinates, wrong IC length, and forces host G2 validation with pairing identities `e(-alpha, Q) * e(alpha, Q) = 1` for beta/gamma/delta.

Functions (implemented in `contracts/game/src/lib.rs`):
- `create_match(creator, asset, stake, timeout) -> match_id` — escrows creator stake; `timeout = 0` defaults to 60s.
- `join_match(player, match_id)` — escrows matching stake; moves `Open` -> `Committing`.
- `commit_board(player, match_id, root, proof)` — `root: BytesN<32>` Poseidon Merkle root; `proof: BytesN<256>` packed Groth16 proof `A(64)||B(128)||C(64)`.
  - Requires `Committing` phase and player auth; rejects a root equal to the opponent's committed root.
  - Loads the pinned VK, validates canonical root `< Fr`, validates proof points (non-zero, canonical coordinates, G1 on curve; G2 validated by host pairing), computes public signals `[root, match_id, address_hash(player)]`, and runs the BN254 Groth16 pairing check.
  - **Panics on verification false** (`"invalid Groth16 proof"`), on malformed/zero points, wrong match, wrong player, duplicate root, or replayed commit.
  - Stores the root; moves to `Playing` when both players committed.
- `fire(attacker, match_id, x, y)` — records pending shot; checks `Playing`, no pending shot, attacker == turn, bounds `x,y < 6`, cell not already fired.
- `respond(defender, match_id, result, salt, merkle_path)` — defender opens the pending cell's Poseidon leaf. Requires `result <= 1`, `merkle_path.len() == 192` (6 × 32 bytes), canonical salt/path field elements, defender == other player, and recomputes `Poseidon(result, salt)` folded with the 6 siblings at index `y*6+x` using Soroban's native Poseidon host permutation; **panics on any mismatch** (`"merkle opening mismatch"`). Updates fired bitmap/hits, records move, clears pending shot, updates turn. On the 7th hit, immediately calls `finish` and transfers the whole pot to the attacker; no reveal step.
- `claim_timeout(caller, match_id, inactive)` — after deadline, if `inactive` failed to commit, fire, or respond, pays whole pot to caller.
- `cancel_unjoined(creator, match_id)` — refunds creator if nobody joined; phase -> `Cancelled`.
- views: `get_match(match_id)`, `get_moves(match_id)`.

Poseidon host wrapper (`contracts/game/src/poseidon.rs`):
- Uses `env.crypto_hazmat().poseidon_permutation(...)` with `soroban-sdk` feature `hazmat`.
- circomlib BN254 `Poseidon(2)` parameters: `t=3`, `d=5`, `rounds_f=8`, `rounds_p=57`, MDS matrix `M[1]` (row-major), 65×3 round constants, state `[0, a, b]`, output lane 0.
- Constants in `poseidon_constants.rs` are generated from circomlibjs 0.1.7 and shared test vectors live in `shared/poseidon_vectors.json`; Rust test `soroban_poseidon_matches_circomlib_vectors` checks all 6 vectors.

Invariants:
- Stakes only released to the winner, or refunded on cancel; payout only at 7 hits, timeout forfeit, or cancel refund.
- A cell can be fired at once; only the current player can fire; only the defender can respond; only a player can commit.
- `commit_board` cannot succeed without a valid Groth16 proof for a legal fleet bound to `(root, match_id, player)`.
- `respond` never returns a silent bool; mismatch aborts.
- The board is never revealed on-chain: there is no reveal function, no `Reveal` phase, and no full-board parameter anywhere in the ABI.
- The contract uses Soroban's native Poseidon host function and the fixed 64-leaf tree format documented in `docs/CRYPTO.md`.

## Accounts
Players use smart accounts (Smart Account Kit) with passkeys. A delegated session key (delegated auth) signs game moves so users are not prompted for a passkey on every shot. The session key is scoped by an expiring `Default` rule (see `REAL_VS_MOCKED.md` for the scope caveat) and stored in `sessionStorage`. Fallback if passkey tooling is blocked: browser-generated keypair, clearly labelled "NOT A PASSKEY".

## Assets
Escrow works with any Stellar asset contract. Start with testnet USDC; the Gate 4 testnet match #0 used the native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) because it is immediately available. Multi-asset support is by configuration; if a testnet asset is unavailable, say so honestly.

## Tests
Unit tests in `contracts/game/src/tests.rs` (with deterministic fixtures in `test_fixtures.rs` generated by `zk/scripts/gen-fixtures.mjs`) cover **27 passing tests**:
- Gate 2 proof/VK tests: bad proof rejected, replay same proof in second match rejected, replay commit same match rejected, wrong-match proof rejected, wrong-player proof rejected, tampered root rejected, duplicate root rejected, all-zero/malformed proof rejected, all-zero VK rejected, VK pinned at construction and cannot be overridden, malformed G1/G2 VK rejected.
- Poseidon opening tests: valid opening accepted, wrong salt/bit/tampered path/bad path length panic, attacker responding panics.
- Gameplay/edge tests: happy path settles at 7 hits with payout, out-of-turn/out-of-bounds/duplicate fire panic, missing commit/respond/fire timeouts forfeit pot, early timeout claim panics, cancel-unjoined refunds creator, and `reveal_removed_and_board_never_revealed`.
- Poseidon parity test `soroban_poseidon_matches_circomlib_vectors`.

Run with `STELLAR_CLI_VERSION=30.0.1 cargo test -p game`. Gate 4 full testnet match: `deployments/testnet-match-0.json`. Historical matches from the previous SHA-256/reveal contract are in `deployments/` (not the current contract).
