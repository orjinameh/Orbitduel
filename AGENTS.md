# AGENTS.md — Orbit Duel

You are building **Orbit Duel** for the Stellar Hacks: Full Orbit hackathon (DoraHacks). Read this file first, then `docs/`.

## One-line pitch
A mobile-first Battleship game where every shot is provably fair: the board is committed with a Poseidon Merkle root on Stellar, each shot response is verified on-chain by opening the committed leaf, and at commit a Groth16 zero-knowledge proof enforces that the hidden fleet is legal and bound to the match and player. The full board is never revealed on-chain. Play humans or AI agents for stablecoin stakes. Passkey login, no seed phrase, no cheating, no trusted server.

**Wording rule:** zero-knowledge claims are allowed only with the exact scope verified on testnet (current contract `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS`): fleet legality at commit and board never revealed on-chain. Not ZK: each shot opening reveals the fired cell's hit/miss bit (the shot answer); the verifier follows an unaudited Stellar example; the trusted setup is a development ceremony, not production. Use **"provably fair: commitments verified on Stellar"** as the headline. See `docs/CRYPTO.md` and `zk/README.md`.

## Judging (this is what we are optimized for)
- Working product 30: it builds, runs, and does what the README says. Ties break on this.
- Innovation 25: new for Stellar. The commitment-verified hidden-information game with on-chain Groth16 fleet-legality IS the innovation.
- Market fit 25: who plays it and why they come back.
- Code quality 20: another dev would trust it and build on it.
- "Anything the judges can't confirm counts as not done." Only work done during the hackathon is scored (window opened Dec 14, 2026). Deadline Dec 29, 2026; aim to submit a day early.

## Hard rules
1. **Never fake it silently.** Every feature is real, partial, or mocked, and `REAL_VS_MOCKED.md` must say which, with a tx hash or contract ID as proof. A truthful "mocked" costs little; a fake "done" can cost the whole score.
2. **Verify, don't assume.** Stellar APIs, verifier contracts, Smart Account Kit, x402/MPP and oracle details changed during 2026. Check the official docs and the hackathon Resources tab before coding against any of them. Pin exact versions in the repo. If you are unsure an API exists, test it with a tiny spike before building on it.
3. **Always runnable.** `main` must always build and `pnpm demo` must always start something playable. Land work in small commits; never leave the repo broken.
4. **No secrets in the repo.** Provide `.env.example`. Testnet only unless told otherwise.
5. **Fun first.** See `docs/UI.md`. The game must be fun against a dumb local bot with zero blockchain. If it is not, fix that before adding chain features.
6. **Work in priority order** from `docs/TRACKS.md`. Do not start a lower tier while a higher tier is broken. There is no calendar plan on purpose: move as fast as you can, but respect the order and the acceptance checks.
7. When a track cannot be made to work after a reasonable effort, cut it, record it honestly in `REAL_VS_MOCKED.md`, and continue.
8. **ZK honesty:** keep the verifier pinned-key, canonical/zero/malformed point checks, and duplicate-root rejection. Do not call the shot openings zero-knowledge; they reveal the fired cell's hit/miss answer. Do not describe the development ceremony or unaudited Stellar-example-based verifier as production-ready.

## Repo layout
```
contracts/        Soroban (Rust): game contract (escrow + Groth16 commit + Poseidon respond + timeout/payout, no reveal)
zk/               Circom fleet circuit, scripts, ceremony notes, Gate 1–4 evidence (zk/README.md)
app/public/zk/    Canonical browser/Node prover artifacts: fleet.wasm, fleet.zkey
spikes/           Archived time-boxed experiments (noir-ultrahonk, passkey, x402, risc0, zk-groth16)
shared/           Shared game config (board.json) + Poseidon vectors
scripts/          Deploy, testnet match runner, board/prover helpers
app/              Mobile-first PWA (Vite + React + TypeScript)
docs/             specs (this folder)
REAL_VS_MOCKED.md honesty matrix with tx hashes / contract IDs
README.md         what / who / How to run (one command)
```

## Definition of done for the submission
- Public repo, clear README: what it does, who it is for, How to run (one command: `pnpm demo`).
- Contract IDs and sample tx hashes in a table (testnet).
- Live link with Judge Mode (one tap, no passkey device needed).
- `REAL_VS_MOCKED.md` complete and honest.
- Optional demo video.

## Visual and interaction reference
`app/prototype/orbit-duel-ui.html` is a playable single-file prototype (local bot, simulated proofs) that defines the target look and feel: isometric ocean board, green phosphor HUD, radar-sweep verification moment, "verified" badge, agent character with wallet pill, haptics and sound. Port its design language into the real app; do not replace it with a generic component-library look. Keep the "simulated" labelling honest until each piece is real: the proof moment says "proving fleet…" then "verifying on-chain" only for real chain transactions; in local practice mode it says "verifying commitment" and "verified locally".
Load ship, explosion, splash and water art through one asset config (`assets/manifest.json`), so images can be swapped in without touching game code. Default to the built-in vector art.
