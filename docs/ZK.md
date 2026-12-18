# ZK.md — circuits and verification

**Verify the current state of the Noir and RISC Zero verifiers on Stellar from official docs before designing around them.** Pick the primary proving system based on what is actually deployable on testnet. The design below is system-agnostic.

## Circuit 1: board validity
- Private inputs: board (36 cells as bits), salt.
- Public inputs: commitment.
- Constraints: board encodes exactly the legal fleet (ship lengths, straightness, no overlap, in bounds); `commitment == Hash(board, salt)`.

## Circuit 2: shot response
- Private inputs: board, salt.
- Public inputs: commitment, x, y, result (hit/miss bit).
- Constraints: `commitment == Hash(board, salt)`; `board[y*6+x] == result`.
- Must be fast enough to prove in a phone browser. Measure real proving time early; if too slow, shrink the board, simplify the hash, or move proving to a service and record that in `REAL_VS_MOCKED.md`.

## Hash choice
Use a ZK-friendly hash (e.g. Poseidon) that the chosen verifier and circuit toolchain support consistently on both the client and contract side. Confirm compatibility before writing contracts.

## Optional: RISC Zero
Candidate use: a whole-match proof that replays all moves and proves the declared winner is correct, as a stronger end-of-match check or a "verified match" certificate. Only attempt after Tier 1 works. If it works, show both verifiers in use; if not, drop it and say so.

## Browser proving
Use the toolchain's JS/WASM prover in a Web Worker so the UI never freezes. Show the proving moment as an animation (see `docs/UI.md`).
