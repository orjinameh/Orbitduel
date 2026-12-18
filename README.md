# Orbit Duel

Mobile-first Battleship where every shot is **provably fair: commitments verified on Stellar**. Each player commits a SHA-256 Merkle root of their hidden 6×6 board on Soroban, every shot response opens one committed leaf (the contract panics on any mismatch), and both fleets are revealed at game end so the whole match is auditable. No trusted server, no seed phrase. Play local practice for free, or stake testnet USDC (or XLM) on Stellar testnet.

**Honesty first:** this build uses commitments + openings + end-of-game reveal, **not** zero-knowledge proofs. See [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md) for exactly what is real, partial, mocked or cut, with testnet tx hashes.

## What works right now

- **Playable game in the browser** (`pnpm demo`, `http://localhost:5173/`):
  - **Play on Stellar testnet** — create a staked match in **canonical testnet USDC** (default) or native XLM, or join by match id. Fleet setup commits the SHA-256 Merkle root on-chain; every fire, respond (opened cell + salt + Merkle path), reveal, timeout claim and cancel is a real Soroban testnet transaction. The proof moment says **"verifying on-chain"** / **"verified on Stellar"** and links the real tx on stellar.expert; the tx log lists every action.
  - **Testnet USDC faucet** — one click in the wallet card calls the app's `/api/faucet` route, which sends 5 testnet USDC from a server-side testnet faucet account (secret in `TESTNET_FAUCET_SECRET`, never in the browser/repo). Browser keypair fallback accounts add a USDC trustline automatically first; passkey smart-account contract addresses can hold USDC SAC directly.
  - **Passkey smart account + expiring session key** — OpenZeppelin Smart Account Kit wallet with one WebAuthn registration and one passkey approval for the session rule, then **zero passkey prompts per shot** (the ephemeral Ed25519 session key in `sessionStorage` signs match actions through the app's `/api/relayer` proxy). A clearly-labelled **browser keypair fallback** is also available and is marked "NOT A PASSKEY".
  - **Play Nova / Practice** — free local match vs Commander Nova with drag-and-drop fleet setup, isometric ocean board, sonar HUD, sound/haptics, and real **SHA-256 Merkle commitments verified in your browser** on every shot and at end-of-game reveal.
  - **Judge mode** — one tap, auto-deployed fleet, no wallet, no passkey (local only for now).
  - Local practice says **"verifying commitment"** and **"verified locally"**; it never claims on-chain verification for local matches.
  - Ship, explosion, splash and water art load through one config, [`assets/manifest.json`](./assets/manifest.json); default is built-in vector/CSS art.
- **Soroban `game` contract** (`contracts/game/`): escrow, `create_match`, `join_match`, `commit_board`, `fire`, `respond`, `reveal`, `claim_timeout`, `cancel_unjoined`, payouts. 16 unit tests cover the happy path and cheating paths (bad salt/bit/path, wrong actor, out-of-turn, duplicate fire, illegal fleet reveal, bad commitment reveal, missing reveal/fire/respond timeouts, cancel refund).
- **Full staked matches on Stellar testnet**:
  - **USDC match #28** (two browser keypair fallback wallets, canonical testnet USDC SAC, 1 USDC each, 36 transactions incl. funding/trustline and one concurrent-reveal retry): phase `Finished`, both reveals accepted, winner player A paid **2 USDC**; balances after: A 6 USDC, B 4 USDC. Payout/settlement tx `755102fd3fcd52c9f3e179d9aede2925a46250945875e7d6edb7c3a0ae9b3601`. All hashes in [`deployments/testnet-usdc-match-28.json`](./deployments/testnet-usdc-match-28.json).
  - **USDC with a passkey smart account**: match #30 created with 1 USDC stake via the session key (`5e1d30134929112d140af845145d71055d17c4bdcf785d507a8b0fbdf149215e`) after a faucet transfer, then cancelled/refunded on-chain (`phase=Cancelled`). Smart-account USDC balance + escrow verified; WebAuthn counts: 1 registration, 1 session-rule assertion, 0 per action.
  - **Browser match #22** (two passkey smart accounts, native XLM SAC, 1 XLM each, 31 transactions): phase `Finished`, both reveals accepted, winner player A paid. Played through the real app UI; each wallet used 1 WebAuthn registration + 1 session-rule assertion and **0 assertions per shot**. All actions/hashes in [`deployments/testnet-browser-match-22.json`](./deployments/testnet-browser-match-22.json).
  - **Edge cases in the browser UI**: timeout win claim match #27 (`claim_timeout` tx `60dda8a3…18db`) and cancel-unjoined refund match #26 (`cancel_unjoined` tx `9819a109…2971`) in [`deployments/testnet-browser-edge-cases.json`](./deployments/testnet-browser-edge-cases.json).
  - **Scripted match #2** (native XLM SAC, 1 XLM each, 32 transactions): phase `Finished`, both reveals accepted, pot paid. All tx hashes are in [`deployments/testnet-match-2.json`](./deployments/testnet-match-2.json), run by [`scripts/testnet-demo.mjs`](./scripts/testnet-demo.mjs).
- **Docs** in [`docs/`](./docs): [`CRYPTO.md`](./docs/CRYPTO.md), [`GAME.md`](./docs/GAME.md), [`CONTRACTS.md`](./docs/CONTRACTS.md), [`UI.md`](./docs/UI.md), [`TRACKS.md`](./docs/TRACKS.md), [`AGENT.md`](./docs/AGENT.md).
- **Spikes** under [`spikes/`](./spikes): archived non-ZK Noir/UltraHonk verifier experiment, x402 testnet payment spike, plus passkey/session-key and RISC Zero experiments (status recorded in `REAL_VS_MOCKED.md`).

**Not wired yet:** the server-side AI agent opponent with its own wallet, x402 entry to agent matches, and on-chain Judge Mode. The local practice bot has no wallet and no stake. These are labelled honestly in `REAL_VS_MOCKED.md`.

## How to run

One command (requires `pnpm` and Node >= 22.12; pinned here to Node 24.22.2 / pnpm 12.16.1):

```bash
pnpm install
pnpm demo
```

Open `http://localhost:5173/` for passkey play (WebAuthn rejects the IP `127.0.0.1`; the app disables passkey buttons and shows a hint there, while local practice and the browser keypair fallback still work). Tap **Play on Stellar testnet** for a real staked match, or **Play Nova** / **Judge mode** to start immediately.

Testnet play uses two bundled server routes (same code path in Vite dev/preview and on Vercel):

- `/api/relayer` forwards `{ func, auth }` / `{ xdr }` to OpenZeppelin Channels testnet without exposing an API key to the browser. Optional server env: `OZ_API_KEY` (if absent, a testnet key is minted via `/gen`), `CHANNELS_BASE_URL`, `ALLOWED_ORIGINS` (comma-separated extra origins; same-origin and local dev origins are allowed automatically).
- `/api/faucet` sends 5 canonical testnet USDC per request (30s cooldown per address) from the server-side faucet account. It requires `TESTNET_FAUCET_SECRET` (testnet-only secret key of an account holding USDC) and optionally `TESTNET_FAUCET_USDC_AMOUNT` / `TESTNET_FAUCET_MAX_USDC`. Without it, the endpoint returns a clear 503 and you can fund addresses manually.

Copy [`.env.example`](./.env.example) to `.env` and fill server-side values for local `pnpm demo`; `.env` is gitignored. Never put secrets in `PUBLIC_*` variables or commit them.

### Funding testnet accounts

- **XLM**: passkey wallet creation auto-funds via friendbot; browser keypair fallback calls friendbot on creation. You can also use `https://friendbot.stellar.org/?addr=<G...>`.
- **USDC for browser keypair (`G...`)**: the app adds the canonical USDC trustline (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) automatically when you tap **Fund testnet USDC (faucet)**, then requests 5 USDC from `/api/faucet`.
- **USDC for passkey smart account (`C...`)**: no trustline is needed; `/api/faucet` transfers canonical testnet USDC SAC directly to the contract address (verified on testnet, e.g. tx `c741305cf4e145117af9d545e765bd0b32f8eb85def936f7cf9ae840d1bdbcd0`).
- **Funding the faucet account itself**: use the Circle testnet USDC faucet (`https://faucet.circle.com/`, select Stellar testnet and USDC) or swap testnet XLM→USDC on the Stellar DEX. CLI example (replace `<FAUCET_SECRET>` via an env var, never commit it):

```bash
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"
# Add the canonical testnet USDC trustline (once):
stellar tx new change-trust --source-account "$TESTNET_FAUCET_SECRET" --network testnet \
  --line USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
# Swap 50 XLM to at least 1 USDC (path payment strict send):
stellar tx new path-payment-strict-send --source-account "$TESTNET_FAUCET_SECRET" --network testnet \
  --send-asset native --send-amount 500000000 \
  --destination <FAUCET_PUBLIC_KEY> \
  --dest-asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 \
  --dest-min 10000000
```

Set `TESTNET_FAUCET_SECRET` to that account's secret key in `.env` locally or in Vercel env. It is testnet-only demo money; the faucet never signs game moves or controls player funds.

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
| Canonical testnet USDC SAC | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) |
| USDC match #28 result | `Finished`, winner A, both reveals verified, 1 USDC each, pot 2 USDC paid; balances A 6 / B 4 USDC |
| USDC match #28 create / join | `38b9a3289bb7b87f48fa00d90ec3ea363ceee3335333ef50171e2b3288028b8c` / `ed1e258acd12ce5bfd7694852350bd80501758a625dfdf1649d5c6bfeac779d3` |
| USDC match #28 commit A / B | `92aeba77c27a16a91088b8ede8c3f90dccb07c1110e017bf9fbe0e947916a9ef` / `1805b1c1440f0a1170899b8f5bbb847a488beaca9326cc516d79c6c1d577cf04` |
| USDC match #28 payout/settlement (B reveal) | `755102fd3fcd52c9f3e179d9aede2925a46250945875e7d6edb7c3a0ae9b3601` |
| USDC match #28 faucet A / B | `684d2a8b1f7a7da3cf9deb84f1514fbeadf079fd6195fca0467d5182d3727f77` / `539645530d74ddef1c8cb64350833e879b247de0c13033698ec77a6dd092204e` |
| Match #2 result | `Finished`, winner player A, 1 XLM each stake, 32 txs |
| Match #2 create / join | `78036b585198959a1626fbb858c1b035808e7b43ac6c04b2553cee0e733e6b22` / `b20468a51da85d60795de667d01755236aa6bdec550a761fb72105da72f3a37c` |
| Match #2 reveal A / B | `64a217280b53786a85be0c3faa3259611fced44c87f7e35e370c1486819083d3` / `5ef9bfdd6943abe7b190ad405a14ca3437e4c65f8e38a27a75980eedebbd00fe` |
| Browser match #22 (passkey, 2 smart accounts) | `Finished`, winner A, both reveals verified, 1 XLM each, 31 txs |
| Match #22 create / join | `244aa05ab942bd03ca27a2ee615fa8c9c42386e056fc8b05aa73bc9ce7dd4087` / `afb131783a975a32341731f6b74531492cc611bece1213306cc934b53b125824` |
| Match #22 commit A / B | `a3bfdc2a0d94b802f930d40f701648867ccbbaf4e06771a2af3dadad6cc047b4` / `683cf81735ba8d778c6d27bbd887b37954baced14df9cbf4efe34ac05da03184` |
| Match #22 sample fire / respond | `5b8187c0bc998160c53f4a6f0e35468249e158a4345fdd80cb26d61ff75774de` / `43b350403066f70f43c4680fe738c586078500cb4ec9ad99b08e75b548af5d51` |
| Match #22 reveal A / B | `41af9146c67fe320337e93a3b842fde32d5d23c35fc69e37e7cb0e4e7d738063` / `dd1a719273ccdfa3e9727639e345f4e41f0d79b4cfb53a65903df754f1886aad` |
| Browser timeout win match #27 | `claim_timeout` tx `60dda8a39f105dc26a80ed5e5d10a455e6db0f05008a1910b11be25034eb18db` |
| Browser cancel-unjoined match #26 | `cancel_unjoined` tx `9819a1092ffc5930640550b99b27fc0b2846209e0968256c9c9a4bc824ee2971` |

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
app/src/game/chain/  Browser chain layer (Smart Account Kit wallet, game contract client, tx helpers)
server/relayer.mjs   Origin-allowlisted OpenZeppelin Channels relayer proxy (testnet)
server/faucet.mjs    Testnet-only USDC faucet (server-side secret, no client keys)
api/relayer.ts       Vercel Node entry for the same relayer handler
api/faucet.ts        Vercel Node entry for the same faucet handler
.env.example         All server env var names (no real values)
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
- **Passkey smart account + session key** — REAL and now wired into the app (`smart-account-kit@0.11.1` + OpenZeppelin Channels relayer proxy). Browser match #22 ran two passkey smart accounts end-to-end on testnet: 1 WebAuthn registration + 1 session-rule approval per wallet, zero passkey prompts for all shots/responses/reveals. The session rule uses an expiring `Default` context (needed because escrow calls include token SAC sub-invocations), so its scope is limited by the ~720-ledger expiry and `sessionStorage` lifetime rather than a per-contract allowlist; documented in `REAL_VS_MOCKED.md`. Original spike: [`spikes/passkey/REPORT.md`](./spikes/passkey/REPORT.md).
- **RISC Zero Groth16** — PARTIAL standalone spike: deployed the unaudited `stellar-risc0-verifier` stack on testnet and verified the upstream **RISC Zero 3.0.0** fixture directly and through the router, with tampered inputs rejected. **Blocked for any ZK claim:** the repo is pinned to superseded 3.0.0 parameters affected by RISC Zero 3.1.0/3.2.0 soundness fixes; no fresh proof or Orbit Duel circuit was built. See [`spikes/risc0/REPORT.md`](./spikes/risc0/REPORT.md).

## Credits / built with

Stellar Scaffold 0.0.34, Stellar CLI 30.0.1, Soroban SDK 30.0.0, React 19, Vite 8, Web Crypto SHA-256, Playwright, OpenZeppelin `smart-account-kit@0.11.1`, `@openzeppelin/relayer-plugin-channels@0.21.1`, `@stellar/stellar-sdk@17.4.0`. The archived verifier spike used Noir + Barretenberg and Nethermind `rs-soroban-ultrahonk`; x402 spike used `@x402/stellar` + OpenZeppelin testnet facilitator.
