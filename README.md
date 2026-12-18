# Orbit Duel

**One-line pitch:** Orbit Duel is a mobile-first Battleship game on Stellar where every shot is **provably fair: commitments verified on Stellar** — each fleet is committed with a Poseidon Merkle root plus a Groth16 zero-knowledge proof that the hidden fleet is legal, verified on-chain by the Soroban game contract. Every shot opens one committed leaf; the full board is never revealed on-chain. No trusted server, no seed phrase; play local practice free or stake testnet USDC (or XLM) against humans or Commander Nova.

**Honesty first:** the on-chain game now uses real Groth16 zero-knowledge fleet-legality proofs on Stellar testnet (contract `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS`). Exactly what is ZK: **fleet legality at commit, and the board is never revealed on-chain**. What is not ZK: **each shot opening reveals the fired cell's hit/miss bit** (that is the shot answer), the Groth16 verifier follows an **unaudited Stellar example**, and the trusted setup is a **development ceremony, not production**. See [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md) and [`zk/README.md`](./zk/README.md) for exact evidence, timings and caveats.

**Live link:** _TBD — add your Vercel deployment URL here after following [Deploying to Vercel](#deploying-to-vercel). Judge Mode is one tap from the home screen._

## Play in 30 seconds — Judge Mode

1. Open the live link (or run `pnpm install && pnpm demo` and open `http://localhost:5173/`).
2. Tap **Judge mode · one tap (testnet vs Nova)**. No wallet, seed phrase, or passkey device is needed.
3. Watch the managed testnet demo account play Commander Nova in the browser: create, join, commit (both sides prove their fleet with Groth16 and commit a Poseidon root on-chain), fire, respond with a Poseidon leaf opening, and payout are real Stellar testnet transactions streamed with stellar.expert links. Both fleet proofs are verified on-chain; **there is no reveal call and boards are never revealed on-chain**. The match ends `Finished` immediately at 7 hits.

If the server env is not configured, the Judge Mode screen says which variables are missing and offers the free **Local judge** match instead. Judge Mode waives the x402 agent entry fee (labelled in the UI); normal player-vs-Nova entry is x402-paywalled.

## What is zero-knowledge and what is not

- **Zero-knowledge (fleet legality at commit):** before committing, each player generates a Groth16 proof for the circuit in [`zk/circuit/fleet.circom`](./zk/circuit/fleet.circom). The private witness is the 36-cell board, 36 salts and ship-placement hints; the proof shows the board is a legal 3/2/2 fleet (one length-3 and two length-2 straight, in-bounds, non-overlapping ships, exactly 7 ship cells) and that the public root is the Poseidon Merkle root over 64 leaves. The proof is bound to the public `match_id` and a hash of the player address, so it cannot be replayed in another match or by another player. The contract verifies it on-chain with a verifying key pinned in the constructor; an invalid proof or illegal fleet is rejected and the board/salts/hints never leave the player's device.
- **Board is never revealed on-chain:** the contract has no `reveal` function and no `Reveal` phase. It settles immediately when a defender reaches 7 hits (or by timeout/forfeit).
- **Not zero-knowledge (shot openings):** to answer a shot, the defender submits `result`, that cell's salt, and the 6-level Merkle path. The contract recomputes the Poseidon leaf and root and panics on any mismatch. This opening **reveals the fired cell's hit/miss bit** — which is exactly the answer to the shot — but nothing about the other 35 cells.
- **Verifier caveat:** the BN254 Groth16 verifier follows the unaudited `stellar/soroban-examples` BN254 verifier pattern. It validates canonical coordinates, rejects zero/infinity/off-curve points, pins the verifying key at deploy time, and rejects malformed G1/G2 points. It has **not been independently audited**; testnet only.
- **Trusted-setup caveat:** the circuit uses a local power-16 powers-of-tau and a four-contribution Groth16 ceremony (`fleet_0001.zkey` … `fleet_0004.zkey`, each with fresh entropy; `snarkjs zkey verify` passed). This is a **development ceremony, not a production ceremony**, and must not be used for real-money stakes.
- **Timeout = forfeit.** Missing commit, fire or respond before the deadline lets the opponent call `claim_timeout` and take the pot. An unjoined match can be cancelled by its creator for a refund.

The user-facing claim is **"provably fair: commitments verified on Stellar"**, and — now that the ZK verifier accepted real proofs in the Gate 4 testnet match — zero-knowledge claims are limited to the exact scope above.

## Match state machine

```mermaid
stateDiagram-v2
    [*] --> Open: create_match (escrow stake)
    Open --> Cancelled: cancel_unjoined (refund creator)
    Open --> Committing: join_match (escrow matching stake)
    Committing --> Playing: both players commit_board(root, Groth16 proof)
    Committing --> Finished: claim_timeout (missing commit = forfeit)
    Playing --> Playing: fire -> respond (Poseidon leaf opening verified on-chain)
    Playing --> Finished: 7 hits -> pot paid immediately (no reveal)
    Playing --> Finished: claim_timeout (missing fire/respond = forfeit)
    Cancelled --> [*]
    Finished --> [*]
```

## Features

- **Groth16 fleet-legality proofs at commit** — private board/salts/placement hints; public signals `[root, matchId, addressHash]`; 52,701 constraints; verifying key pinned in contract storage at deploy time and never caller-supplied.
- **Poseidon Merkle commitments + openings** — 64 leaves (36 salted cells + 28 constant-zero padding leaves), depth 6; Soroban's native Poseidon host function matches circomlib on BN254 (6 shared vectors).
- **No reveal, boards never revealed on-chain** — settle at 7 hits; timeouts, escrow, payouts and cancel-unjoined preserved.
- **Turn timeouts and forfeit** — commit/fire/respond deadlines with on-chain `claim_timeout`; cancel-unjoined refunds the creator.
- **Passkey session keys** — OpenZeppelin Smart Account Kit passkey wallet with an expiring Ed25519 session rule: one passkey approval, zero prompts per shot; clearly-labelled browser keypair fallback too. Boards, salts and match id persist in `localStorage` with a **Resume match** path across refresh/browser restart.
- **USDC escrow** — canonical testnet USDC (or native XLM) stake escrowed by the Soroban contract and paid to the winner on-chain; testnet USDC faucet with per-IP/session rate limits and a hard 10 USDC per-request cap.
- **x402 entry** — entering a paid agent match goes through an x402-paywalled endpoint (0.001 USDC default, OpenZeppelin testnet facilitator).
- **AI agent with its own wallet** — Commander Nova is a server-side testnet player with her own keypair, real USDC/XLM balance, on-chain win/loss record, deterministic Poseidon board, Groth16 fleet proof, probability-map firing, personas and trash-talk.
- **Tests** — 27 Soroban contract unit tests (including Poseidon parity and all Gate 2 proof/VK/opening/timeout/escrow/no-reveal tests), 6 Node unit tests (`pnpm test:unit`), Playwright smoke tests, and real testnet match evidence in [`deployments/`](./deployments).

## What works right now

- **Playable game in the browser** (`pnpm demo`, `http://localhost:5173/`):
  - **Play on Stellar testnet** — create a staked match in **canonical testnet USDC** (default) or native XLM, or join by match id. Fleet setup runs the Groth16 prover in the browser: the UI shows **"proving fleet…"**, then **"verifying on-chain"**, then **"verified on-chain"** with the real commit transaction link. The commit sends the Poseidon root + 256-byte proof; every fire, respond (Poseidon leaf opening), timeout claim and cancel is a real Soroban testnet transaction. There is no reveal call. The tx log lists every action.
  - **Browser proving performance** — measured in a 390×844 @3x mobile-viewport headless Chromium on a desktop host (2 cores, no CPU throttle): cold download+import+prove **20,393 ms**, warm prove **17,966 ms**; wasm **2,011,115 bytes** + zkey **23,264,436 bytes** = **25,275,551 bytes (~25.3 MB)**, lazy-loaded via a separate `snarkjs` chunk. Cold proving is slightly over the ~20 s target on this measurement, and this is **not a real-phone timing**; treat mobile proving as borderline. Node proving took **9,766 ms**. Details in [`zk/README.md`](./zk/README.md).
  - **Testnet USDC faucet** — one click in the wallet card calls the app's `/api/faucet` route, which sends 5 testnet USDC from a server-side testnet faucet account (secret in `TESTNET_FAUCET_SECRET`, never in the browser/repo). Browser keypair fallback accounts add a USDC trustline automatically first; passkey smart-account contract addresses can hold USDC SAC directly.
  - **Passkey smart account + expiring session key** — OpenZeppelin Smart Account Kit wallet with one WebAuthn registration and one passkey approval for the session rule, then **zero passkey prompts per shot** (the ephemeral Ed25519 session key in `sessionStorage` signs match actions through the app's `/api/relayer` proxy). A clearly-labelled **browser keypair fallback** is also available and is marked "NOT A PASSKEY".
  - **Real AI agent opponent — Commander Nova** — a server-side stateless agent (`server/agent.mjs`) with its own Stellar testnet keypair (`AGENT_SECRET`, never in the browser/repo). Nova creates or joins a match, escrows the same stake, proves her legal fleet with Groth16 and commits the Poseidon root, answers shots with real Poseidon leaf openings, fires with probability-map logic, and receives winnings in her own wallet. Choose a persona (`cautious` / `aggressive` / `bluffer`) with live trash-talk; the UI shows her real testnet USDC/XLM wallet pill and on-chain win/loss record read from contract storage. **Caveat:** her code path was updated for the new ZK contract and the build passes, but no full Nova match was re-run on the new contract (the one Gate 4 full testnet match used the scripted demo accounts). Historical Nova matches (#35, #38–#40) were on the previous SHA-256/reveal contract and are listed below as historical evidence.
  - **x402-paywalled agent entry** — entering a paid match vs Commander Nova (`POST /api/agent/start`) is wrapped in x402 v2 `exact` payment on Stellar testnet (canonical testnet USDC, default 0.001 USDC) via the OpenZeppelin hosted testnet facilitator (`server/x402.mjs`). An unpaid request returns HTTP 402 with `PAYMENT-REQUIRED`; the browser signs with `@x402/fetch@2.34.0` + `@x402/stellar@2.34.0` and retries; the server verifies/settles and returns `PAYMENT-RESPONSE` with the real settlement tx hash. Historical match #40 (previous contract) proved the full flow end to end. **Payer caveat:** the x402 payer is a browser keypair fallback wallet (clearly labelled, funded from the app faucet) because passkey smart accounts cannot yet sign x402 `exact` payments.
  - **On-chain Judge Mode (Stellar testnet)** — one tap on **Judge mode · one tap (testnet vs Nova)** starts a full real match with no wallet or passkey device in the browser. A managed demo account whose testnet-only secret lives only in server env (`JUDGE_SECRET`) joins Nova's match, escrows the same USDC stake, proves its fleet with Groth16, commits the Poseidon root, fires with probability-map logic, responds with real Poseidon openings, and receives the pot if it wins. The browser drives `/api/judge/step` (one small step per request, so it works on Vercel serverless) and streams every real tx hash with a stellar.expert link. **Caveat:** the Judge Mode path was updated for the new ZK contract and the build passes, but it was not re-run as a full testnet match on the new contract; historical Judge matches #38/#39 were on the previous SHA-256/reveal contract. Judge Mode waives the x402 entry fee; normal player agent entry stays x402-paywalled.
  - **Play Nova / Practice** — free local match vs Commander Nova with drag-and-drop fleet setup, isometric ocean board, sonar HUD, sound/haptics, and real **Poseidon Merkle commitments verified in your browser** on every shot and at end-of-game local reveal. Local practice is **not** on-chain and does **not** use a Groth16 proof; it says **"verifying commitment"** and **"verified locally"**, never "on-chain".
  - **Local judge mode** — free local practice match with auto-deployed fleet, no wallet, no passkey, no chain (labelled local).
  - Ship, explosion, splash and water art load through one config, [`assets/manifest.json`](./assets/manifest.json); default is built-in vector/CSS art.
- **Soroban `game` contract** (`contracts/game/`): escrow, `create_match`, `join_match`, `commit_board(player, match_id, root, proof)`, `fire`, `respond`, `claim_timeout`, `cancel_unjoined`, payouts. Verifying key is pinned in the constructor and cannot be overridden; there is no `reveal` function or `Reveal` phase. **27 unit tests** cover Poseidon host parity, bad/replayed/wrong-match/wrong-player proofs, tampered root, duplicate root, all-zero/malformed proofs and VK, pinned VK, malformed VK, valid/tampered/truncated Poseidon openings, wrong turn/bounds/duplicate fire, timeouts, cancel refund, and no-reveal settlement.
- **Gate 4 full staked match on Stellar testnet (new ZK contract):**
  - **Match #0** (`deployments/testnet-match-0.json`), native XLM SAC, 1 XLM each, **30 transactions**, 13 moves, 7 hits, winner player A. Both Groth16 commits accepted on-chain (`13e88660…` A, `422a5070…` B); 13 Poseidon openings verified on-chain; final respond `f262a189…` settled the pot immediately at 7 hits; no reveal call exists. Commitments: A `1d70f5e280e7e7bdcb61ec8b3de0b52df850547ccbe72ffeb9a337f87b94ae16`, B `0c72358715c11b8ac62519377e27c30a9896ece66c70c89a2e90fc6380012ddd`.
- **Historical matches from the previous SHA-256/reveal contract** (old contract `CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2`; kept as evidence of passkey, USDC, x402, agent and Judge Mode integrations, **not** the current ZK contract):
  - **USDC match #28** (two browser keypair fallback wallets, canonical testnet USDC SAC, 1 USDC each, 36 transactions): phase `Finished`, both reveals accepted, winner A paid 2 USDC; payout tx `755102fd3fcd52c9f3e179d9aede2925a46250945875e7d6edb7c3a0ae9b3601`. All hashes in [`deployments/testnet-usdc-match-28.json`](./deployments/testnet-usdc-match-28.json).
  - **USDC with a passkey smart account**: match #30 created with 1 USDC stake via the session key (`5e1d30134929112d140af845145d71055d17c4bdcf785d507a8b0fbdf149215e`), then cancelled/refunded on-chain (`phase=Cancelled`).
  - **Browser match #22** (two passkey smart accounts, native XLM SAC, 1 XLM each, 31 transactions): phase `Finished`, winner A; 1 WebAuthn registration + 1 session-rule assertion per wallet, **0 assertions per shot**. Hashes in [`deployments/testnet-browser-match-22.json`](./deployments/testnet-browser-match-22.json).
  - **Edge cases in the browser UI**: timeout win claim match #27 and cancel-unjoined refund match #26 in [`deployments/testnet-browser-edge-cases.json`](./deployments/testnet-browser-edge-cases.json).
  - **Scripted match #2** (native XLM SAC, 1 XLM each, 32 transactions, including old reveal calls) in [`deployments/testnet-match-2.json`](./deployments/testnet-match-2.json).
  - **Agent match #35**, **x402 match #40**, **Judge matches #38/#39** in their `deployments/` JSON files; all were played on the previous contract with end-of-game reveal.
- **Docs** in [`docs/`](./docs): [`CRYPTO.md`](./docs/CRYPTO.md), [`GAME.md`](./docs/GAME.md), [`CONTRACTS.md`](./docs/CONTRACTS.md), [`UI.md`](./docs/UI.md), [`TRACKS.md`](./docs/TRACKS.md), [`AGENT.md`](./docs/AGENT.md), plus [`zk/README.md`](./zk/README.md) for circuit, ceremony, measurements and Gate 1–4 evidence.
- **Spikes** under [`spikes/`](./spikes): archived non-ZK Noir/UltraHonk verifier experiment, x402 testnet payment spike, plus passkey/session-key, RISC Zero and Groth16 experiments (status recorded in `REAL_VS_MOCKED.md`).

**Not built / cut for this submission:** multi-asset stakes (EURC/PYUSD/USDT0), oracle fiat display, replay/spectator page, alternate wallets, and production-grade ZK (audited verifier + production ceremony + real-phone proving benchmark are still needed; see caveats above). The local practice bot has no wallet and no stake; it is separate from the real testnet Commander Nova service. Passkey smart-account x402 payment is not supported yet (x402 entry uses the browser keypair fallback). The live Vercel deployment is performed manually by the user; this repo is Vercel-ready (see [Deploying to Vercel](#deploying-to-vercel)).

## How to run

One command (requires `pnpm` and Node >= 22.12; pinned here to Node 24.22.2 / pnpm 12.16.1):

```bash
pnpm install
pnpm demo
```

Open `http://localhost:5173/` for passkey play (WebAuthn rejects the IP `127.0.0.1`; the app disables passkey buttons and shows a hint there, while local practice and the browser keypair fallback still work). Tap **Play on Stellar testnet** for a real staked match, or **Play Nova** / **Judge mode** to start immediately.

The browser prover artifacts are already checked in at `app/public/zk/fleet.wasm` (2.0 MB) and `app/public/zk/fleet.zkey` (23.3 MB), so no extra proving build step is needed to run the app. The first commit downloads them once and proves in the browser (see measured timings above).

Testnet play uses bundled server routes (same code path in Vite dev/preview and on Vercel):

- `/api/relayer` forwards `{ func, auth }` / `{ xdr }` to OpenZeppelin Channels testnet without exposing an API key to the browser. Optional server env: `OZ_API_KEY` (if absent, a testnet key is minted via `/gen`), `CHANNELS_BASE_URL`, `ALLOWED_ORIGINS` (comma-separated extra origins; same-origin and local dev origins are allowed automatically).
- `/api/faucet` sends 5 canonical testnet USDC per request from the server-side faucet account. It requires `TESTNET_FAUCET_SECRET` (testnet-only secret key of an account holding USDC) and optionally `TESTNET_FAUCET_USDC_AMOUNT` / `TESTNET_FAUCET_MAX_USDC`. Safety limits: hard 10 USDC per-request ceiling, 30s per-address cooldown, 3 requests per 10 minutes per IP, and 2 per 10 minutes per optional `X-Orbit-Session`/`sessionId`. Without `TESTNET_FAUCET_SECRET`, the endpoint returns a clear 503 and you can fund addresses manually.
- `/api/agent/*` (`server/agent.mjs`, Vercel `api/agent/{status,start,act}.ts`) runs Commander Nova. Requires `AGENT_SECRET` (testnet-only secret key of the agent's own wallet with a USDC trustline and XLM for fees); optional `AGENT_NAME`, `AGENT_PERSONA` (`cautious|aggressive|bluffer`), `AGENT_BOARD_SECRET`. The agent proves its fleet with Groth16 at commit using `scripts/lib/prover.mjs` and `app/public/zk/*`. Without `AGENT_SECRET`, agent routes return a clear 503 and the UI says so.
- `POST /api/agent/start` is x402-paywalled (`server/x402.mjs`). It uses `OZ_API_KEY` (free testnet key from `https://channels.openzeppelin.com/testnet/gen`; if unset the server mints a temporary key via `/testnet/gen`), `CHANNELS_BASE_URL` (default `https://channels.openzeppelin.com/testnet`), optional `X402_AGENT_ENTRY_AMOUNT` (atomic USDC, 7 decimals, default `10000` = 0.001 USDC), `X402_AGENT_PAY_TO` (default: the agent wallet), `X402_FACILITATOR_URL` (default derived OpenZeppelin testnet facilitator). The paying browser wallet must hold canonical testnet USDC (use the app faucet).
- `/api/judge/*` (`server/judge.mjs`, Vercel `api/judge/{status,start,step}.ts`) runs on-chain Judge Mode. Requires `JUDGE_SECRET` (testnet-only secret key of the managed demo account, funded with XLM + canonical testnet USDC and a USDC trustline) and `AGENT_SECRET`; optional `JUDGE_NAME`, `JUDGE_BOARD_SECRET`. Keys stay server-side and never reach the browser. Judge work is serialized through a queue and only one unfinished Judge Mode match may run at a time (`409 JUDGE_BUSY` for a second concurrent start), so two judges cannot collide on the managed account's sequence number. Without these env vars, the Judge Mode screen shows which ones are missing and offers the free local judge match. Judge Mode proves its fleet with Groth16 at commit too.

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

Unit tests (board persistence + Poseidon vectors/openings):

```bash
pnpm test:unit
```

Contract tests (requires Rust 1.92.0 + `wasm32v1-none`):

```bash
STELLAR_CLI_VERSION=30.0.1 cargo test -p game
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
| Functions | `api/**/*.ts` (Node runtime, `maxDuration: 60`, `includeFiles: "app/public/zk/**"`) — `api/relayer.ts`, `api/faucet.ts`, `api/agent/{status,start,act}.ts`, `api/judge/{status,start,step}.ts` |

SPA routes (`/`, `/debug`) are rewritten to `/index.html`; `/api/*` routes are handled by the Node functions. All env vars are **server-only**: none are prefixed `PUBLIC_`, none are inlined into the client bundle, and the browser talks only to same-origin `/api/*` routes. The managed Judge Mode key and agent key are used only inside those functions and never sent to the browser. `app/public/zk/fleet.wasm` and `fleet.zkey` are included in the build output and in the function bundles so server-side proving works on Vercel.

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
- `POST /api/judge/step` performs one small batch of transactions and returns; the browser loops it, which keeps each request inside the function timeout (60s configured in `vercel.json`). Each side proves its fleet once per match, which adds a few seconds of serverless CPU (Node proving ~10 s on the dev machine).
- On-chain Judge Mode waives the x402 entry fee (the managed demo account calls `/api/judge/start` directly, server-side). Normal player entry via `/api/agent/start` is x402-paywalled and requires the paying browser wallet to hold testnet USDC.
- The coding agent did not deploy to Vercel; add the deployed URL to the **Live link** placeholder at the top of this README.

## Testnet evidence (current ZK contract)

| Item | Value |
|---|---|
| `game` contract | `CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS` |
| Wasm upload tx / deploy tx | `f5e0dd32996585bd75d33f5dec1b3d2b16ac214dc954152e749400178f98a2ef` / `8c4d0064aba2e4f494839567da14b70a2ac48b3539fe0d368d22f93457ca2b5f` |
| Wasm hash / size | `52fd57550b881e0bd0622308fd39775ac3328957b5ae627d39a348bc0888ec81` / 54,795 bytes |
| Circuit | `zk/circuit/fleet.circom`: 52,701 constraints, public signals `[root, matchId, addressHash]` |
| Prover artifacts | `app/public/zk/fleet.wasm` 2,011,115 bytes + `fleet.zkey` 23,264,436 bytes (25,275,551 bytes total) |
| Gate 1b browser timing | cold 20,393 ms / warm 17,966 ms (390×844 @3x mobile headless Chromium, desktop host, 2 cores, no CPU throttle; not a real phone) |
| Gate 2 contract tests | `STELLAR_CLI_VERSION=30.0.1 cargo test -p game`: **27 passed, 0 failed** |
| Unit tests | `pnpm test:unit`: **6 passed, 0 failed** |
| Gate 4 match #0 | `Finished`, winner A, 1 XLM each, 30 txs, 13 moves, 7 hits, boards never revealed |
| Match #0 commitments A / B | `1d70f5e280e7e7bdcb61ec8b3de0b52df850547ccbe72ffeb9a337f87b94ae16` / `0c72358715c11b8ac62519377e27c30a9896ece66c70c89a2e90fc6380012ddd` |
| Match #0 `create_match` / `join_match` | `9efcae0cfe2a1e836ad0692ccb2f7462e1ec3def2894dc3e177489da25b00c7e` / `cfc92a67b5fe54c97476667faa2217711764aa080d3e4b844538e27a73dcc024` |
| Match #0 `commit_board` A / B (Groth16 proof) | `13e88660d4853f74855b5c3c4d569015db018c524b79feb3a690b2255222fb5b` / `422a5070eb1c5caaf6bd8803fa08ccba03ae284d0c817b0de440ae71cbe88c1e` |
| Match #0 first `fire` A / `respond` B | `673a406bc2e99cdb52ccdc9b0d50320c3fbc2e2c41a3a2889e74d3911141f501` / `03d7bb1a9766870df7d5014567efdf1cce9a7d907de032840d909c3fae4bda4e` |
| Match #0 final `respond` B (7th hit, pot paid) | `f262a1890bca2a44dbf2424865f6a6275a1b988fd156e90977adc01aedbf0866` |
| Match #0 full evidence | [`deployments/testnet-match-0.json`](./deployments/testnet-match-0.json) (all 30 tx hashes) |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Canonical testnet USDC SAC | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) |
| Managed demo account / agent wallet | `GBI5NNENZQ4LO2KJ7XU6IVE4ABD3GUB3UJZUDU3NCRORPEKUPMUSBX5T` / `GDR7O4CDNFDYMI4WXL4M5MIDIJKZ2TIFQITEFGFE54K4IHFI6YXVQV3T` |

Links: `https://stellar.expert/explorer/testnet/contract/CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS` and `https://stellar.expert/explorer/testnet/tx/<hash>`.

Historical evidence from the previous SHA-256/reveal contract (`CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2`, deploy tx `6e1dfb9c9300a74bc9f271264a3a45049ed38944a0cf623e275904c96fbca199`) is preserved in [`deployments/`](./deployments) and `REAL_VS_MOCKED.md`, including match #2 (scripted), #22 (passkey smart accounts), #26/#27 (cancel/timeout), #28/#30 (USDC), #35 (agent), #38/#39 (Judge Mode) and #40 (x402). Those matches used SHA-256 commitments and end-of-game reveal; they are not evidence for the new ZK contract.

## How the fairness works

- **Board:** 6×6 (36 cells), fleet 3,2,2 = 7 ship cells. 36 cells + 28 constant-zero padding leaves = 64 leaves, depth 6.
- **Commitment:** `leaf_i = Poseidon(cell_bit_i, salt_i)` for `i < 36`; leaves `36..63 = 0`; `node = Poseidon(left, right)`; root is a 32-byte canonical BN254 field element. Poseidon(2) uses circomlib BN254 t=3 constants; the Soroban host permutation matches all 6 shared vectors in [`shared/poseidon_vectors.json`](./shared/poseidon_vectors.json).
- **Fleet proof:** `commit_board(player, match_id, root, proof)` verifies a 256-byte Groth16 proof against the constructor-pinned 704-byte verifying key with public signals `[root, matchId, addressHash]`. `addressHash = 0x00 || sha256(address_string)[0..31]` (248-bit canonical field element). Invalid proof, wrong match, wrong player, tampered root, duplicate opponent root, or malformed/zero points are rejected. There is no caller-supplied verifying key and no setter.
- **Shot response:** defender submits `(result, salt, 192-byte Merkle path)`. The contract computes `Poseidon(result, salt)`, folds the 6 siblings according to `y*6+x`, and requires the result to equal the stored root; **any mismatch panics**. This reveals the fired cell's bit (the hit/miss answer), not the rest of the board.
- **No end reveal:** the contract has no `reveal` function or `Reveal` phase; reaching 7 hits pays the pot immediately. Missing commit/fire/respond is a timeout forfeit via `claim_timeout`.
- **Local practice** uses the same Poseidon commitments and openings in the browser, with a local full-board check at the end; it is not on-chain and does not use Groth16.
- **Circuit, ceremony, timings and Gate 1–4 details:** [`zk/README.md`](./zk/README.md). Full crypto spec: [`docs/CRYPTO.md`](./docs/CRYPTO.md).

## Repo layout

```
contracts/game/      Soroban game contract (Rust, soroban-sdk =30.0.0) + 27 tests + Poseidon host wrapper
zk/circuit/          Circom fleet-legality + Poseidon Merkle circuit (52,701 constraints)
zk/scripts/          Fixture generation, Node/browser measurement scripts
zk/README.md         Circuit, trusted-setup ceremony, measurements, Gate 1–4 evidence
app/public/zk/       Canonical prover artifacts served by the PWA: fleet.wasm, fleet.zkey
app/                 Mobile-first PWA (Vite + React + TypeScript); game in app/src/game/
app/src/game/chain/  Browser chain layer (Smart Account Kit wallet, game client, Groth16 prover, tx helpers)
scripts/lib/         Node Poseidon/board/prover helpers (Poseidon Merkle tree, Groth16 proof packing)
server/relayer.mjs   Origin-allowlisted OpenZeppelin Channels relayer proxy (testnet)
server/faucet.mjs    Testnet-only USDC faucet (server-side secret, no client keys)
server/agent.mjs     Commander Nova: real testnet agent player (wallet, Poseidon board, Groth16 commit, openings, firing, personas, record)
server/x402.mjs      x402 v2 exact-payment paywall for agent entry (OpenZeppelin testnet facilitator)
server/judge.mjs     On-chain Judge Mode orchestration for the managed demo account (server-signed, Groth16 commit)
server/gameClient.mjs Generated Soroban game contract client (Node signer)
api/relayer.ts       Vercel Node entry for the relayer handler
api/faucet.ts        Vercel Node entry for the faucet handler
api/agent/           Vercel Node entries: status, start (x402-paywalled), act
api/judge/           Vercel Node entries: status, start, step
.env.example         All server env var names (no real values)
assets/manifest.json Single art config (ship/explosion/splash/water overrides; null = vector art)
shared/board.json    Shared board/fleet constants
shared/poseidon_vectors.json  Circomlib Poseidon(2) vectors shared by Rust and JS tests
scripts/             Board helpers, deploy, testnet match runner
deployments/         Testnet deployment + match evidence (tx hashes)
docs/                Specs
spikes/              Time-boxed experiments (archived Noir, x402, passkey, RISC Zero, Groth16 spike)
e2e/                 Playwright smoke tests
REAL_VS_MOCKED.md    Honest real/partial/mocked/cut matrix
```

## Spikes

- **Groth16 fleet-legality spike** — the original `zk-spike` feasibility work (Poseidon chain commitment, 22,263 constraints, caller-supplied VK demo) is archived in [`spikes/zk-groth16/`](./spikes/zk-groth16/REPORT.md). The integrated version on this branch uses a 64-leaf Poseidon Merkle root, 52,701 constraints, a constructor-pinned VK, and the real game contract `CDU3…3SCWCS`; see [`zk/README.md`](./zk/README.md).
- **x402 on Stellar testnet** — REAL and **wired into the app** as the paywall on `POST /api/agent/start` (`server/x402.mjs`, browser `app/src/game/chain/x402.ts`). Standalone spike evidence: 0.001 USDC settled on-chain, tx `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386`; historical live app match #40 entry settlement tx `ca99dd1490300fec8203cb83b1a053b3fb5f34406959060793ba4cf3c6351dc6`, followed by a full `Finished` match on the previous contract. See [`spikes/x402/REPORT.md`](./spikes/x402/REPORT.md). Payer must be a browser keypair wallet today (passkey smart accounts cannot sign x402 exact payments yet).
- **Noir/UltraHonk verifier (archived)** — REAL on testnet but **non-ZK** (`UltraKeccakFlavor`, no witness hiding), therefore **not used for hidden boards**. Evidence in `REAL_VS_MOCKED.md` and `spikes/noir-ultrahonk/`.
- **Passkey smart account + session key** — REAL and wired into the app (`smart-account-kit@0.11.1` + OpenZeppelin Channels relayer proxy). Historical browser match #22 (previous contract) ran two passkey smart accounts end-to-end on testnet: 1 WebAuthn registration + 1 session-rule approval per wallet, zero passkey prompts for all actions. The session rule uses an expiring `Default` context (needed because escrow calls include token SAC sub-invocations), so its scope is limited by the ~720-ledger expiry and `sessionStorage` lifetime rather than a per-contract allowlist; documented in `REAL_VS_MOCKED.md`. Original spike: [`spikes/passkey/REPORT.md`](./spikes/passkey/REPORT.md).
- **RISC Zero Groth16** — PARTIAL standalone spike: deployed the unaudited `stellar-risc0-verifier` stack on testnet and verified the upstream **RISC Zero 3.0.0** fixture directly and through the router, with tampered inputs rejected. **Blocked for any ZK claim:** the repo is pinned to superseded 3.0.0 parameters affected by RISC Zero 3.1.0/3.2.0 soundness fixes; no fresh proof or Orbit Duel circuit was built. See [`spikes/risc0/REPORT.md`](./spikes/risc0/REPORT.md).

## Credits / built with

Stellar Scaffold 0.0.34, Stellar CLI 30.0.1, Soroban SDK 30.0.0 (`hazmat` Poseidon host feature), Circom 2 / circomlib 2.0.5 / circomlibjs 0.1.7, `snarkjs 0.7.5` (Groth16 BN254), powers-of-tau power 16 (development ceremony), React 19, Vite 8, Playwright, OpenZeppelin `smart-account-kit@0.11.1`, `@openzeppelin/relayer-plugin-channels@0.21.1`, `@stellar/stellar-sdk@17.4.0`, `@x402/core@2.34.0`, `@x402/fetch@2.34.0`, `@x402/stellar@2.34.0`, OpenZeppelin testnet x402 facilitator. The Groth16 verifier follows the unaudited `stellar/soroban-examples` BN254 verifier pattern. The archived verifier spike used Noir + Barretenberg and Nethermind `rs-soroban-ultrahonk`.
