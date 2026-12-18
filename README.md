# Orbit Duel

**One-line pitch:** Orbit Duel is a mobile-first Battleship game on Stellar where every shot is **provably fair: commitments verified on Stellar** — boards are committed with a SHA-256 Merkle root on Soroban, every shot opens one committed leaf, and the full fleet is revealed at game end. No trusted server, no seed phrase; play local practice free or stake testnet USDC (or XLM).

**Honesty first:** this build uses commitments + openings + end-of-game reveal, **not** zero-knowledge proofs. See [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md) for exactly what is real, partial, mocked or cut, with testnet tx hashes.

**Live link:** _TBD — add your Vercel deployment URL here after following [Deploying to Vercel](#deploying-to-vercel). Judge Mode is one tap from the home screen._

## Play in 30 seconds — Judge Mode

1. Open the live link (or run `pnpm install && pnpm demo` and open `http://localhost:5173/`).
2. Tap **Judge mode · one tap (testnet vs Nova)**. No wallet, seed phrase, or passkey device is needed.
3. Watch the managed testnet demo account play Commander Nova in the browser: every create, join, commit, fire, respond, reveal and payout is a real Stellar testnet transaction streamed with a stellar.expert link. Both fleets are revealed and the match ends `Finished`.

If the server env is not configured, the Judge Mode screen says which variables are missing and offers the free **Local judge** match instead. Judge Mode waives the x402 agent entry fee (labelled in the UI); normal player-vs-Nova entry is x402-paywalled.

## Why commitments, not ZK

- **During play, only the fired cell is opened.** Each shot response reveals one leaf: the hit/miss bit, that cell's salt, and its Merkle path. The contract recomputes the leaf and root and panics on any mismatch. Nothing about any other cell leaks — but note this reveals the fired cell's bit, which is exactly the hit/miss result.
- **Full boards are revealed at game end.** The `reveal` call checks the full 36-cell board + 64 salts against the committed root, enforces the legal 3/2/2 fleet, and verifies every earlier shot response against the revealed board. An invalid or illegal reveal **forfeits the pot immediately** to the opponent.
- **Timeout = forfeit.** If a player misses the deadline for commit, fire, respond, or reveal, the opponent can call `claim_timeout` and take the pot. An unjoined match can be cancelled by its creator for a refund.
- **This is not zero-knowledge.** There is no ZK verifier on testnet in this build, and at game end both full boards become public. The accurate wording is **"provably fair: commitments verified on Stellar"**. See [`docs/CRYPTO.md`](./docs/CRYPTO.md).

## Match state machine

```mermaid
stateDiagram-v2
    [*] --> Open: create_match (escrow stake)
    Open --> Cancelled: cancel_unjoined (refund creator)
    Open --> Committing: join_match (escrow matching stake)
    Committing --> Playing: both players commit_board (SHA-256 Merkle root)
    Committing --> Finished: claim_timeout (missing commit = forfeit)
    Playing --> Playing: fire -> respond (opened leaf verified on-chain)
    Playing --> Reveal: 7 hits -> fleet sunk
    Playing --> Finished: claim_timeout (missing fire/respond = forfeit)
    Reveal --> Finished: both reveal valid (winner paid)
    Reveal --> Finished: invalid reveal = immediate forfeit
    Reveal --> Finished: claim_timeout (missing reveal = forfeit)
    Cancelled --> [*]
    Finished --> [*]
```

## Features

- **Turn timeouts and forfeit** — commit/fire/respond/reveal deadlines with on-chain `claim_timeout`; invalid reveal forfeits immediately; cancel-unjoined refunds the creator.
- **Passkey session keys** — OpenZeppelin Smart Account Kit passkey wallet with an expiring Ed25519 session rule: one passkey approval, zero prompts per shot; clearly-labelled browser keypair fallback too. Boards, salts and match id persist in `localStorage` with a **Resume match** path across refresh/browser restart.
- **USDC escrow** — canonical testnet USDC (or native XLM) stake escrowed by the Soroban contract and paid to the winner on-chain; testnet USDC faucet with per-IP/session rate limits and a hard 10 USDC per-request cap.
- **x402 entry** — entering a paid agent match goes through an x402-paywalled endpoint (0.001 USDC default, OpenZeppelin testnet facilitator).
- **AI agent with its own wallet** — Commander Nova is a server-side testnet player with her own keypair, real USDC/XLM balance, on-chain win/loss record, deterministic Merkle board, probability-map firing, personas and trash-talk.
- **Tests** — 16 Soroban contract unit tests, board-persistence unit tests (`pnpm test:unit`), Playwright smoke tests, and real testnet match evidence in [`deployments/`](./deployments).

## What works right now

- **Playable game in the browser** (`pnpm demo`, `http://localhost:5173/`):
  - **Play on Stellar testnet** — create a staked match in **canonical testnet USDC** (default) or native XLM, or join by match id. Fleet setup commits the SHA-256 Merkle root on-chain; every fire, respond (opened cell + salt + Merkle path), reveal, timeout claim and cancel is a real Soroban testnet transaction. The proof moment says **"verifying on-chain"** / **"verified on Stellar"** and links the real tx on stellar.expert; the tx log lists every action.
  - **Testnet USDC faucet** — one click in the wallet card calls the app's `/api/faucet` route, which sends 5 testnet USDC from a server-side testnet faucet account (secret in `TESTNET_FAUCET_SECRET`, never in the browser/repo). Browser keypair fallback accounts add a USDC trustline automatically first; passkey smart-account contract addresses can hold USDC SAC directly.
  - **Passkey smart account + expiring session key** — OpenZeppelin Smart Account Kit wallet with one WebAuthn registration and one passkey approval for the session rule, then **zero passkey prompts per shot** (the ephemeral Ed25519 session key in `sessionStorage` signs match actions through the app's `/api/relayer` proxy). A clearly-labelled **browser keypair fallback** is also available and is marked "NOT A PASSKEY".
  - **Real AI agent opponent — Commander Nova** — a server-side stateless agent (`server/agent.mjs`) with its own Stellar testnet keypair (`AGENT_SECRET`, never in the browser/repo). Nova creates or joins a match, escrows the same stake, commits its own SHA-256 Merkle board root, answers shots with real Merkle openings, fires with probability-map logic, reveals at game end and receives winnings in her own wallet. Choose a persona (`cautious` / `aggressive` / `bluffer`) with live trash-talk; the UI shows her real testnet USDC/XLM wallet pill and on-chain win/loss record read from contract storage. Match #35: 1 USDC, 29 moves, `Finished`, Nova won, both reveals verified, 64 game txs.
  - **x402-paywalled agent entry** — entering a paid match vs Commander Nova (`POST /api/agent/start`) is wrapped in x402 v2 `exact` payment on Stellar testnet (canonical testnet USDC, default 0.001 USDC) via the OpenZeppelin hosted testnet facilitator (`server/x402.mjs`). An unpaid request returns HTTP 402 with `PAYMENT-REQUIRED`; the browser signs with `@x402/fetch@2.34.0` + `@x402/stellar@2.34.0` and retries; the server verifies/settles and returns `PAYMENT-RESPONSE` with the real settlement tx hash. Match #40 proved the full flow end to end (settlement tx `ca99dd1490300fec8203cb83b1a053b3fb5f34406959060793ba4cf3c6351dc6`, then match `Finished`, both reveals, Nova won). **Payer caveat:** the x402 payer is a browser keypair fallback wallet (clearly labelled, funded from the app faucet) because passkey smart accounts cannot yet sign x402 `exact` payments.
  - **On-chain Judge Mode (Stellar testnet)** — one tap on **Judge mode · one tap (testnet vs Nova)** starts a full real match with no wallet or passkey device in the browser. A managed demo account whose testnet-only secret lives only in server env (`JUDGE_SECRET`) joins Nova's match, escrows the same USDC stake, commits its board, fires with probability-map logic, responds with real Merkle openings, reveals and receives the pot if it wins. The browser drives `/api/judge/step` (one small step per request, so it works on Vercel serverless) and streams every real tx hash with a stellar.expert link. Matches #38 (server-driven, 0.1 USDC, managed account won 7–6) and #39 (browser one-tap, 1 USDC, Nova won 7–6) are `Finished` with both reveals verified. Judge Mode waives the x402 entry fee; normal player agent entry stays x402-paywalled.
  - **Play Nova / Practice** — free local match vs Commander Nova with drag-and-drop fleet setup, isometric ocean board, sonar HUD, sound/haptics, and real **SHA-256 Merkle commitments verified in your browser** on every shot and at end-of-game reveal.
  - **Local judge mode** — free local practice match with auto-deployed fleet, no wallet, no passkey, no chain (labelled local).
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

**Not built / cut for this submission:** multi-asset stakes (EURC/PYUSD/USDT0), oracle fiat display, replay/spectator page, alternate wallets, and RISC Zero ZK verification (see `REAL_VS_MOCKED.md`). The local practice bot has no wallet and no stake; it is separate from the real testnet Commander Nova service. Passkey smart-account x402 payment is not supported yet (x402 entry uses the browser keypair fallback). The live Vercel deployment is performed manually by the user; this repo is Vercel-ready (see [Deploying to Vercel](#deploying-to-vercel)).

## How to run

One command (requires `pnpm` and Node >= 22.12; pinned here to Node 24.22.2 / pnpm 12.16.1):

```bash
pnpm install
pnpm demo
```

Open `http://localhost:5173/` for passkey play (WebAuthn rejects the IP `127.0.0.1`; the app disables passkey buttons and shows a hint there, while local practice and the browser keypair fallback still work). Tap **Play on Stellar testnet** for a real staked match, or **Play Nova** / **Judge mode** to start immediately.

Testnet play uses bundled server routes (same code path in Vite dev/preview and on Vercel):

- `/api/relayer` forwards `{ func, auth }` / `{ xdr }` to OpenZeppelin Channels testnet without exposing an API key to the browser. Optional server env: `OZ_API_KEY` (if absent, a testnet key is minted via `/gen`), `CHANNELS_BASE_URL`, `ALLOWED_ORIGINS` (comma-separated extra origins; same-origin and local dev origins are allowed automatically).
- `/api/faucet` sends 5 canonical testnet USDC per request from the server-side faucet account. It requires `TESTNET_FAUCET_SECRET` (testnet-only secret key of an account holding USDC) and optionally `TESTNET_FAUCET_USDC_AMOUNT` / `TESTNET_FAUCET_MAX_USDC`. Safety limits: hard 10 USDC per-request ceiling, 30s per-address cooldown, 3 requests per 10 minutes per IP, and 2 per 10 minutes per optional `X-Orbit-Session`/`sessionId`. Without `TESTNET_FAUCET_SECRET`, the endpoint returns a clear 503 and you can fund addresses manually.
- `/api/agent/*` (`server/agent.mjs`, Vercel `api/agent/{status,start,act}.ts`) runs Commander Nova. Requires `AGENT_SECRET` (testnet-only secret key of the agent's own wallet with a USDC trustline and XLM for fees); optional `AGENT_NAME`, `AGENT_PERSONA` (`cautious|aggressive|bluffer`), `AGENT_BOARD_SECRET`. Without `AGENT_SECRET`, agent routes return a clear 503 and the UI says so.
- `POST /api/agent/start` is x402-paywalled (`server/x402.mjs`). It uses `OZ_API_KEY` (free testnet key from `https://channels.openzeppelin.com/testnet/gen`; if unset the server mints a temporary key via `/testnet/gen`), `CHANNELS_BASE_URL` (default `https://channels.openzeppelin.com/testnet`), optional `X402_AGENT_ENTRY_AMOUNT` (atomic USDC, 7 decimals, default `10000` = 0.001 USDC), `X402_AGENT_PAY_TO` (default: the agent wallet), `X402_FACILITATOR_URL` (default derived OpenZeppelin testnet facilitator). The paying browser wallet must hold canonical testnet USDC (use the app faucet).
- `/api/judge/*` (`server/judge.mjs`, Vercel `api/judge/{status,start,step}.ts`) runs on-chain Judge Mode. Requires `JUDGE_SECRET` (testnet-only secret key of the managed demo account, funded with XLM + canonical testnet USDC and a USDC trustline) and `AGENT_SECRET`; optional `JUDGE_NAME`, `JUDGE_BOARD_SECRET`. Keys stay server-side and never reach the browser. Judge work is serialized through a queue and only one unfinished Judge Mode match may run at a time (`409 JUDGE_BUSY` for a second concurrent start), so two judges cannot collide on the managed account's sequence number. Without these env vars, the Judge Mode screen shows which ones are missing and offers the free local judge match.

Copy [`.env.example`](./.env.example) to `.env` at the repo root and fill server-side values for local `pnpm demo`; `.env` is gitignored. Never put secrets in `PUBLIC_*` variables or commit them.

### Funding testnet accounts

- **XLM**: passkey wallet creation auto-funds via friendbot; browser keypair fallback calls friendbot on creation. You can also use `https://friendbot.stellar.org/?addr=<G...>`.
- **USDC for browser keypair (`G...`)**: the app adds the canonical USDC trustline (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) automatically when you tap **Fund testnet USDC (faucet)**, then requests 5 USDC from `/api/faucet`.
- **USDC for passkey smart account (`C...`)**: no trustline is needed; `/api/faucet` transfers canonical testnet USDC SAC directly to the contract address (verified on testnet, e.g. tx `c741305cf4e145117af9d545e765bd0b32f8eb85def936f7cf9ae840d1bdbcd0`).
- **Agent wallet (`AGENT_SECRET`) and Judge Mode managed demo account (`JUDGE_SECRET`)**: each is a normal testnet `G...` account that needs XLM for fees, the canonical USDC trustline, and testnet USDC. Use `https://friendbot.stellar.org/?addr=<G...>`, add the trustline, then send USDC from your funded faucet account (CLI example below) or the Circle testnet faucet. The agent needs enough USDC to cover the match stake it escrows; the judge account needs enough for the Judge Mode stake (default 1 USDC).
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
# Send 25 USDC from the faucet account to the agent or judge account (atomic 7 decimals):
stellar tx new payment --source-account "$TESTNET_FAUCET_SECRET" --network testnet \
  --destination <AGENT_OR_JUDGE_PUBLIC_KEY> \
  --asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 --amount 250000000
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

## Deploying to Vercel

The repo is ready to import into Vercel **from the repository root** (do not set a Root Directory of `app/`; the serverless functions live in root `api/` and share root `server/` modules). `vercel.json` sets the build settings below, so the dashboard defaults are overridden:

| Setting | Value |
|---|---|
| Framework | Vite |
| Install command | `pnpm install` |
| Build command | `pnpm --filter @stellar-scaffold/ui-react build` |
| Output directory | `app/dist` |
| Node.js version | 22.x or newer (developed on Node 24.22.2, pnpm 12.16.1) |
| Functions | `api/**/*.ts` (Node runtime, `maxDuration: 60`) — `api/relayer.ts`, `api/faucet.ts`, `api/agent/{status,start,act}.ts`, `api/judge/{status,start,step}.ts` |

SPA routes (`/`, `/debug`) are rewritten to `/index.html`; `/api/*` routes are handled by the Node functions. All env vars are **server-only**: none are prefixed `PUBLIC_`, none are inlined into the client bundle, and the browser talks only to same-origin `/api/*` routes. The managed Judge Mode key and agent key are used only inside those functions and never sent to the browser.

Set these environment variables in **Vercel → Project → Settings → Environment Variables** (same names as [`.env.example`](./.env.example); never commit values):

| Env var | Required? | Server-only | Description |
|---|---|---|---|
| `OZ_API_KEY` | Recommended | Yes | Free testnet key from `https://channels.openzeppelin.com/testnet/gen`; used by `/api/relayer` and the x402 facilitator client. If unset, the server mints a temporary testnet key via `/testnet/gen`. |
| `CHANNELS_BASE_URL` | Optional | Yes | OpenZeppelin Channels base URL; defaults to `https://channels.openzeppelin.com/testnet`. |
| `ALLOWED_ORIGINS` | Optional | Yes | Comma-separated extra browser origins allowed to call `/api/*`; same-origin Vercel requests and local dev origins are allowed automatically. |
| `TESTNET_FAUCET_SECRET` | Required for faucet | Yes | Testnet-only secret key (`S...`) of a testnet account holding canonical USDC; funds `/api/faucet` transfers (5 USDC default). |
| `TESTNET_FAUCET_USDC_AMOUNT` | Optional | Yes | USDC sent per faucet request (default `5`). |
| `TESTNET_FAUCET_MAX_USDC` | Optional | Yes | Per-request faucet cap in USDC (default `10`). |
| `AGENT_SECRET` | Required for agent + Judge Mode | Yes | Testnet-only secret key (`S...`) of Commander Nova's own wallet (XLM for fees, USDC trustline + USDC stake). |
| `AGENT_NAME` | Optional | Yes | Display name for the agent (default `Commander Nova`). |
| `AGENT_PERSONA` | Optional | Yes | Default persona: `cautious`, `aggressive` or `bluffer`. |
| `AGENT_BOARD_SECRET` | Optional (recommended) | Yes | Extra server secret mixed into deterministic board/salt derivation for the agent; if unset, `AGENT_SECRET` is used. |
| `X402_AGENT_ENTRY_AMOUNT` | Optional | Yes | Agent entry fee in atomic canonical testnet USDC (7 decimals); default `10000` = 0.001 USDC. |
| `X402_AGENT_PAY_TO` | Optional | Yes | Payee address for the x402 entry fee; defaults to the agent wallet (`AGENT_SECRET`). |
| `X402_FACILITATOR_URL` | Optional | Yes | x402 facilitator URL override; defaults to the OpenZeppelin testnet facilitator derived from `CHANNELS_BASE_URL`. |
| `JUDGE_SECRET` | Required for on-chain Judge Mode | Yes | Testnet-only secret key (`S...`) of the managed demo account (XLM + USDC trustline + USDC stake). Never sent to the browser. |
| `JUDGE_NAME` | Optional | Yes | Display label for the managed demo account (default `Judge Demo Account`). |
| `JUDGE_BOARD_SECRET` | Optional (recommended) | Yes | Extra server secret mixed into deterministic Judge Mode board/salt derivation; if unset, `JUDGE_SECRET` is used. |

There are **no `PUBLIC_*` environment variables** in this build. Do not put secret keys in any variable starting with `PUBLIC_` — Vite would expose it to the browser.

Operational notes for the hosted demo:

- The agent and Judge Mode wallets are single testnet accounts. Requests are serialized in-process (`withAgentLock` / `withJudgeLock`) and Judge Mode allows only one unfinished match at a time (`409 JUDGE_BUSY`), which prevents collisions on one instance. On multi-instance serverless deployments, two simultaneous matches on the same account across different instances could still race on sequence numbers; if that happens, retry the step or run a single instance.
- `POST /api/judge/step` performs one small batch of transactions and returns; the browser loops it, which keeps each request inside the function timeout (60s configured in `vercel.json`).
- On-chain Judge Mode waives the x402 entry fee (the managed demo account calls `/api/judge/start` directly, server-side). Normal player entry via `/api/agent/start` is x402-paywalled and requires the paying browser wallet to hold testnet USDC.
- The coding agent did not deploy to Vercel; add the deployed URL to the **Live link** placeholder at the top of this README.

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
| Agent match #35 (Commander Nova vs browser keypair, 1 USDC) | `Finished`, Nova won, both reveals verified, 29 moves, 64 game txs (+ funding) |
| Agent match #35 create / join | `52fdacae099f4ffa91e6c764131127655ecc781d37a94e3ea13aaf3be7d96bfc` / `98f85374d59f287f8b5185af418d1f94acff56e2ffe6d4772612fdd76416fd5f` |
| Agent match #35 commit agent / player | `f396380bb4588a3aa00f7851dbf4a05ca4a088c438a5d9e43b5a86d2cfb0d4eb` / `0d351881411c4d631bc375e9fa6746a823424e2c5418f7a40d2ad36be0b76e3b` |
| Agent match #35 sample fire agent / respond agent | `1aa0d5b129b45a8848aad790acb42926f796d5db077f93a1fb9029d6b5015c64` / `6995d82269ed1d697cb22f61f33b8e79394cd4d24ccbd3aa8c57d2965e58a020` |
| Agent match #35 reveal agent / player | `b2936ed02d758bdf7facbd806b36b268817a24b71875877c954fcb90be84f303` / `e0c92c6bfb7a8dd2306489925bede865a99bd46738a337ff22a39bc5a3225111` |
| x402 match #40 settlement (0.001 USDC entry fee) | `ca99dd1490300fec8203cb83b1a053b3fb5f34406959060793ba4cf3c6351dc6` |
| x402 match #40 create / join / commit player | `fbf9107006f8e1ca38c994346e095590d1da1225b09f4ba0c440b868d7e966aa` / `6400b0a7836b7c0c88e70a92a5aaa989a80d4fe03a3204d030a98bc12f325ed9` / `b4cc5da085cbcc8d6ae16dafdaf3b61fa4a61a4835a636231cca34e6e27f9bcc` |
| x402 match #40 result | `Finished`, Nova won, both reveals verified, 47 moves, 104 txs incl. faucet/trustline/x402; all hashes in `deployments/testnet-x402-agent-match-40.json` |
| Judge match #38 (managed demo account, 0.1 USDC) | `Finished`, managed demo account won 7–6, both reveals verified, 26 moves, 58 txs |
| Judge match #38 create / join / commit judge | `447b26e87b7e9fd4cba31d7b541a6b2c85985f1295cbe8ceda4dfb5381b7856f` / `984cbc1d6f900c7ce0d4f7e2b6b1b329f6cc6112be1c0d2554cd67293fa071d9` / `5634cd765f07ea73b2abfb54e5312b3d93f3f45c752eccbd372cee4347e1b87f` |
| Judge match #39 (browser one-tap, 1 USDC) | `Finished`, Nova won 7–6, both reveals verified, 29 moves, 64 txs |
| Judge match #39 create / join / commit judge | `953d193bcf6c44216499e0c344f3e975792c3ceaa54b68cc64fd3d05b7b006e2` / `193ba324aa1d8802fa8818c9ea93254c69bc37addaa0c3a1da66458182e19611` / `5ee37815a125d9b2376e08177a8d486fa72931d0d23d8e7c9544d2851f8ca0a5` |
| Managed demo account / agent wallet | `GBI5NNENZQ4LO2KJ7XU6IVE4ABD3GUB3UJZUDU3NCRORPEKUPMUSBX5T` / `GDR7O4CDNFDYMI4WXL4M5MIDIJKZ2TIFQITEFGFE54K4IHFI6YXVQV3T` |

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
server/agent.mjs     Commander Nova: real testnet agent player (wallet, board, Merkle openings, probability-map firing, personas, record)
server/x402.mjs      x402 v2 exact-payment paywall for agent entry (OpenZeppelin testnet facilitator)
server/judge.mjs     On-chain Judge Mode orchestration for the managed demo account (server-signed)
server/gameClient.mjs Generated Soroban game contract client (Node signer)
api/relayer.ts       Vercel Node entry for the relayer handler
api/faucet.ts        Vercel Node entry for the faucet handler
api/agent/           Vercel Node entries: status, start (x402-paywalled), act
api/judge/           Vercel Node entries: status, start, step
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

- **x402 on Stellar testnet** — REAL and **now wired into the app** as the paywall on `POST /api/agent/start` (`server/x402.mjs`, browser `app/src/game/chain/x402.ts`). Standalone spike evidence: 0.001 USDC settled on-chain, tx `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386`; live app match #40 entry settlement tx `ca99dd1490300fec8203cb83b1a053b3fb5f34406959060793ba4cf3c6351dc6`, followed by a full `Finished` match. See [`spikes/x402/REPORT.md`](./spikes/x402/REPORT.md). Payer must be a browser keypair wallet today (passkey smart accounts cannot sign x402 exact payments yet).
- **Noir/UltraHonk verifier (archived)** — REAL on testnet but **non-ZK** (`UltraKeccakFlavor`, no witness hiding), therefore **not used for hidden boards**. Evidence in `REAL_VS_MOCKED.md` and `spikes/noir-ultrahonk/`.
- **Passkey smart account + session key** — REAL and now wired into the app (`smart-account-kit@0.11.1` + OpenZeppelin Channels relayer proxy). Browser match #22 ran two passkey smart accounts end-to-end on testnet: 1 WebAuthn registration + 1 session-rule approval per wallet, zero passkey prompts for all shots/responses/reveals. The session rule uses an expiring `Default` context (needed because escrow calls include token SAC sub-invocations), so its scope is limited by the ~720-ledger expiry and `sessionStorage` lifetime rather than a per-contract allowlist; documented in `REAL_VS_MOCKED.md`. Original spike: [`spikes/passkey/REPORT.md`](./spikes/passkey/REPORT.md).
- **RISC Zero Groth16** — PARTIAL standalone spike: deployed the unaudited `stellar-risc0-verifier` stack on testnet and verified the upstream **RISC Zero 3.0.0** fixture directly and through the router, with tampered inputs rejected. **Blocked for any ZK claim:** the repo is pinned to superseded 3.0.0 parameters affected by RISC Zero 3.1.0/3.2.0 soundness fixes; no fresh proof or Orbit Duel circuit was built. See [`spikes/risc0/REPORT.md`](./spikes/risc0/REPORT.md).

## Credits / built with

Stellar Scaffold 0.0.34, Stellar CLI 30.0.1, Soroban SDK 30.0.0, React 19, Vite 8, Web Crypto SHA-256, Playwright, OpenZeppelin `smart-account-kit@0.11.1`, `@openzeppelin/relayer-plugin-channels@0.21.1`, `@stellar/stellar-sdk@17.4.0`, `@x402/core@2.34.0`, `@x402/fetch@2.34.0`, `@x402/stellar@2.34.0`, OpenZeppelin testnet x402 facilitator. The archived verifier spike used Noir + Barretenberg and Nethermind `rs-soroban-ultrahonk`.
