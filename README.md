# Orbit Duel

Mobile-first Battleship where every shot is **provably fair: commitments verified on Stellar**. Each player commits a SHA-256 Merkle root of their hidden 6×6 board on Soroban, every shot response opens one committed leaf (the contract panics on any mismatch), and both fleets are revealed at game end so the whole match is auditable. No trusted server, no seed phrase. Play local practice for free, or stake XLM on Stellar testnet.

**Honesty first:** this build uses commitments + openings + end-of-game reveal, **not** zero-knowledge proofs. See [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md) for exactly what is real, partial, mocked or cut, with testnet tx hashes.

## What works right now

- **Playable game in the browser** (`pnpm demo`, `http://127.0.0.1:5173/`):
  - **Play Nova / Practice** — free local match vs Commander Nova with drag-and-drop fleet setup, isometric ocean board, sonar HUD, sound/haptics, and real **SHA-256 Merkle commitments verified in your browser** on every shot and at end-of-game reveal.
  - **Judge mode** — one tap, auto-deployed fleet, no wallet, no passkey.
  - The proof moment says **"verifying commitment"** and **"verified locally"** for local play. It never claims on-chain verification for local matches.
  - Ship, explosion, splash and water art load through one config, [`assets/manifest.json`](./assets/manifest.json); default is built-in vector/CSS art.
- **Soroban `game` contract** (`contracts/game/`): escrow, `create_match`, `join_match`, `commit_board`, `fire`, `respond`, `reveal`, `claim_timeout`, `cancel_unjoined`, payouts. 16 unit tests cover the happy path and cheating paths (bad salt/bit/path, wrong actor, out-of-turn, duplicate fire, illegal fleet reveal, bad commitment reveal, missing reveal/fire/respond timeouts, cancel refund).
- **Full staked match on Stellar testnet** (match #2, native XLM SAC, 1 XLM each, 32 transactions): phase `Finished`, both reveals accepted, pot paid. All tx hashes are in [`deployments/testnet-match-2.json`](./deployments/testnet-match-2.json), run by [`scripts/testnet-demo.mjs`](./scripts/testnet-demo.mjs).
- **Docs** in [`docs/`](./docs): [`CRYPTO.md`](./docs/CRYPTO.md), [`GAME.md`](./docs/GAME.md), [`CONTRACTS.md`](./docs/CONTRACTS.md), [`UI.md`](./docs/UI.md), [`TRACKS.md`](./docs/TRACKS.md), [`AGENT.md`](./docs/AGENT.md).
- **Spikes** under [`spikes/`](./spikes): archived non-ZK Noir/UltraHonk verifier experiment, x402 testnet payment spike, plus passkey/session-key and RISC Zero experiments (status recorded in `REAL_VS_MOCKED.md`).

**Not wired yet:** browser wallet play on testnet (passkey/session key + contract calls from the app), USDC stake/payout (contract supports any asset; testnet demo used native XLM SAC), and x402 agent entry inside the game. The local practice bot has no wallet and no stake. These are labelled honestly in `REAL_VS_MOCKED.md`.

## How to run

One command (requires `pnpm` and Node >= 22.12; pinned here to Node 24.22.2 / pnpm 12.16.1):

```bash
pnpm install
pnpm demo
```

Open `http://127.0.0.1:5173/`. Tap **Play Nova** or **Judge mode** to start immediately.

Production build check:

```bash
pnpm --filter @stellar-scaffold/ui-react build
```

Contract tests (requires Rust 1.92.0 + `wasm32v1-none`):

```bash
cargo test --workspace
```

Playwright smoke tests:

```bash
cd e2e && npx playwright test tests/smoke.spec.ts
```

## Testnet evidence

| Item | Value |
|---|---|
| `game` contract | `CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2` |
| Deploy tx | `6e1dfb9c9300a74bc9f271264a3a45049ed38944a0cf623e275904c96fbca199` |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Match #2 result | `Finished`, winner player A, 1 XLM each stake, 32 txs |
| Match #2 create / join | `78036b585198959a1626fbb858c1b035808e7b43ac6c04b2553cee0e733e6b22` / `b20468a51da85d60795de667d01755236aa6bdec550a761fb72105da72f3a37c` |
| Match #2 reveal A / B | `64a217280b53786a85be0c3faa3259611fced44c87f7e35e370c1486819083d3` / `5ef9bfdd6943abe7b190ad405a14ca3437e4c65f8e38a27a75980eedebbd00fe` |

Links: `https://stellar.expert/explorer/testnet/contract/CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2` and `https://stellar.expert/explorer/testnet/tx/<hash>`.

## How the fairness works

- Board: 6×6 (36 cells), fleet 3,2,2 = 7 ship cells. 36 cells padded with 28 zero leaves → 64 leaves, depth 6.
- `leaf_i = sha256(byte(cell_bit) || salt_i[32])`, `node = sha256(left[32] || right[32])`, root is 32 bytes.
- Shot response: defender opens `(result, salt, path)` for that cell. The contract recomputes the root and **panics on any mismatch**.
- End reveal: both players submit their 36-byte board + 2048-byte salts. The contract checks the commitment root, exact 3,2,2 straight non-overlapping in-bounds fleet, and that every earlier response matches the revealed board. Invalid or missing reveal forfeits the pot.
- The browser implements the identical scheme with Web Crypto SHA-256 (`app/src/game/board.ts`). Unit and testnet vectors match the Rust contract.

Full spec: [`docs/CRYPTO.md`](./docs/CRYPTO.md).

## Repo layout

```
contracts/game/      Soroban game contract (Rust, soroban-sdk =30.0.0) + tests
app/                 Mobile-first PWA (Vite + React + TypeScript); game in app/src/game/
assets/manifest.json Single art config (ship/explosion/splash/water overrides; null = vector art)
shared/board.json    Shared board/fleet constants
scripts/             Board helpers, deploy, testnet match runner
deployments/         Testnet deployment + match evidence (tx hashes)
docs/                Specs
spikes/              Time-boxed experiments (archived Noir, x402, passkey, RISC Zero)
e2e/                 Playwright smoke tests
REAL_VS_MOCKED.md    Honest real/partial/mocked/cut matrix
```

## Spikes

- **x402 on Stellar testnet** — REAL standalone spike via OpenZeppelin's testnet facilitator with canonical testnet USDC (0.001 USDC payment settled on-chain, tx `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386`). See [`spikes/x402/REPORT.md`](./spikes/x402/REPORT.md). Not wired into the app.
- **Noir/UltraHonk verifier (archived)** — REAL on testnet but **non-ZK** (`UltraKeccakFlavor`, no witness hiding), therefore **not used for hidden boards**. Evidence in `REAL_VS_MOCKED.md` and `spikes/noir-ultrahonk/`.
- **Passkey smart account + session key** — REAL standalone spike on testnet via `smart-account-kit@0.11.1` + OpenZeppelin Channels: passkey-deployed smart account, expiring `CallContract` session rule, ephemeral Ed25519 key sent 0.1 XLM with zero WebAuthn prompts, rejected outside scope/after expiry. See [`spikes/passkey/REPORT.md`](./spikes/passkey/REPORT.md). Not wired into the app yet.
- **RISC Zero Groth16** — PARTIAL standalone spike: deployed the unaudited `stellar-risc0-verifier` stack on testnet and verified the upstream **RISC Zero 3.0.0** fixture directly and through the router, with tampered inputs rejected. **Blocked for any ZK claim:** the repo is pinned to superseded 3.0.0 parameters affected by RISC Zero 3.1.0/3.2.0 soundness fixes; no fresh proof or Orbit Duel circuit was built. See [`spikes/risc0/REPORT.md`](./spikes/risc0/REPORT.md).

## Credits / built with

Stellar Scaffold 0.0.34, Stellar CLI 30.0.1, Soroban SDK 30.0.0, React 19, Vite 8, Web Crypto SHA-256, Playwright. The archived verifier spike used Noir + Barretenberg and Nethermind `rs-soroban-ultrahonk`; x402 spike used `@x402/stellar` + OpenZeppelin testnet facilitator.
