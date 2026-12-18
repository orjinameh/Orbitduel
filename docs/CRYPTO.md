# CRYPTO.md — commitments, openings, and honest fairness

**We do not claim zero-knowledge anywhere unless a ZK-capable verifier is verified on testnet.** The Tier 1 scheme is a SHA-256 Merkle commitment + selective openings during play + full reveal at game end. The user-facing claim is:

> **Provably fair: commitments verified on Stellar.**

## Board commitment (36 cells, padded to 64 leaves)

- Grid: 6×6 = 36 cells, each a bit (`0` water, `1` ship).
- Leaves: 64 total. Leaves `0..35` are board cells; leaves `36..63` are zero-padding.
- Each leaf has a random 32-byte salt `salt_i`:
  - `leaf_i = sha256(cell_bit_i || salt_i)` where `cell_bit_i` is one byte (`0x00` or `0x01`) and `salt_i` is 32 bytes.
  - Padding leaves use `cell_bit_i = 0` with their own random salts.
- Internal node: `sha256(left_32 || right_32)`.
- Commitment: the 32-byte Merkle root (6 levels).
- All hashing uses Soroban's built-in `sha256`; the browser uses Web Crypto SHA-256 and scripts use Node `crypto`.

Implementation: `contracts/game/src/lib.rs` (contract) and `scripts/lib/board.mjs` (Node helpers). The same leaf/node format must be used by the app.

## Shot response (no proofs)

1. Attacker calls `fire(match_id, x, y)`.
2. Defender calls `respond(match_id, result, salt, merkle_path)` where `merkle_path` is 6 × 32 = 192 bytes (siblings from leaf level up).
3. Contract computes `leaf = sha256(result_byte || salt)`, folds it with the path to the root, and requires the root to equal the defender's stored commitment.
4. Contract also requires the path index to be `y * 6 + x` and `result` to be `0` or `1`.
5. **Any mismatch panics** (the transaction reverts). `respond` never returns a silent boolean.

Security of the opening: a defender cannot lie about a cell without finding a SHA-256 collision/preimage against the committed root. Salt secrecy and random salts keep unopened cells hidden from other players until reveal (this is computational hiding from SHA-256, **not** zero-knowledge).

## Fleet legality via reveal at end

- At game end (first player reaches 7 hits), both players reveal:
  - `board`: 36 bytes of `0`/`1`.
  - `salts`: 64 × 32 = 2048 bytes.
- Contract recomputes the Merkle root and requires it to equal the stored commitment.
- Contract checks the fleet is exactly lengths **3, 2, 2**, straight horizontal/vertical, non-overlapping, in bounds, total 7 ship cells.
- Contract checks every earlier `respond` result against the revealed board (`board[y*6+x] == result`).
- If a reveal is invalid, that player forfeits the whole pot immediately to the opponent.
- If a player does not reveal before the timeout, the opponent calls `claim_timeout` and receives the whole pot.
- Payout happens only after both valid reveals, an invalid reveal, or a timeout forfeit.

## What is NOT claimed

- No zero-knowledge proof is used in Tier 1.
- The board is hidden during play by salted SHA-256 commitments and selective openings, not by a ZK verifier.
- The Noir/UltraHonk spike under `spikes/noir-ultrahonk/` is archived evidence only. Its verifier works on testnet but only supports the **non-ZK `UltraKeccakFlavor`** (no witness hiding), so it is **not used for hidden data**.
- RISC Zero Groth16 on testnet (`NethermindEth/stellar-risc0-verifier`) is an unaudited stretch spike only: it mechanically verified an upstream 3.0.0 fixture on testnet, but the repo is pinned to superseded parameters with known 3.1.0/3.2.0 soundness fixes and no fresh proof was generated. Do not use it for stakes or claim ZK.

## UI wording

- Proof moment: **"verifying on-chain"** animation, then a **"verified"** badge.
- Do not use "zero-knowledge", "ZK", or "proven fair" in the UI unless a ZK-capable verifier is actually verified on testnet. Use "provably fair: commitments verified on Stellar".
