# Passkey smart account + ephemeral session key spike — REPORT

**Verdict: REAL on Stellar testnet.** A browser created a WebAuthn passkey, deployed an OpenZeppelin Smart Account via fee-sponsored OpenZeppelin Channels, added an expiring `CallContract` session-key rule signed by the passkey, and then submitted a contract call using only a browser-generated ephemeral Ed25519 session key with **zero WebAuthn prompts**. The same session key was rejected outside its rule scope and rejected after the rule's `valid_until` ledger passed.

This is a spike in `spikes/passkey/` only; no app code was changed.

## Packages and versions tested (exact)

| Package | Version | Role |
|---|---|---|
| `smart-account-kit` | `0.11.1` | Official Stellar SDK for OpenZeppelin smart accounts, passkeys, context rules, Ed25519/delegated signers, relayer submissions |
| `@stellar/stellar-sdk` | `17.4.0` | XDR/transaction/keypair primitives (deduped inside `smart-account-kit`) |
| `@openzeppelin/relayer-plugin-channels` | `0.21.1` | `ChannelsClient` used by the local spike relayer to submit to OpenZeppelin Channels testnet |
| `vite` | `7.2.4` | Production browser bundle of the spike page (dev dependency) |
| `playwright-core` | `1.66.0` | Drives Chromium + CDP virtual WebAuthn authenticator (dev dependency) |

Node `v24.22.2` (kit requires `>=22.12.0`), npm `11.19.1`.

Docs / sources consulted:

- Smart Account Kit repo & README: https://github.com/stellar/smart-account-kit
- `smart-account-kit@0.11.1`: https://www.npmjs.com/package/smart-account-kit/v/0.11.1
- Changelog (API changes through 0.11.1): https://github.com/stellar/smart-account-kit/blob/main/CHANGELOG.md
- Deployment manifest used for all IDs/hashes (stellar-accounts v0.8.0, 2026-10-25): https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md
- OpenZeppelin Smart Accounts docs: https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account
- OpenZeppelin Relayer Channels docs: https://docs.openzeppelin.com/relayer/1.3.x/plugins/channels
- Relayer proxy README (origin allowlist, fee sponsorship): https://github.com/stellar/smart-account-kit/blob/main/relayer-proxy/README.md
- Stellar ecosystem wallet-integration note: https://github.com/stellar/ecosystem-resources/blob/main/wallet-integration/smart-account-kit.md

Testnet constants used (from the deployment manifest / demo `.env.example`):

- Smart account WASM hash: `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`
- WebAuthn verifier: `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`
- Ed25519 verifier: `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`
- Native XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- RPC: `https://soroban-testnet.stellar.org`, passphrase `Test SDF Network ; September 2015`
- Relayer: `https://channels.openzeppelin.com/testnet` (API key minted at runtime via `GET /gen`; never stored in repo)

## What was actually executed

Command (run in a scratch copy with its own `package.json`, then source copied here):

```bash
cd spikes/passkey
npm install
npm run spike:expiry   # RUN_EXPIRY=1 TTL_LEDGERS=14 node driver.mjs
```

What `driver.mjs` did:

1. Started a local Node relayer on `127.0.0.1:8787` that mints a Channels API key (`GET https://channels.openzeppelin.com/testnet/gen`) and forwards `{func, auth}` / `{xdr}` to `ChannelsClient.submitSorobanTransaction` / `submitTransaction` (with friendbot retry for missing channel accounts, matching the reference proxy).
2. Built the spike with `vite build` (693 modules, production bundle ~831 kB / 190 kB gzip; no Node `Buffer` polyfill required) and served it with `vite preview` on `http://localhost:5199`.
3. Launched Chromium headless and attached a **CDP virtual WebAuthn authenticator** (`WebAuthn.enable` + `WebAuthn.addVirtualAuthenticator`, `ctap2`, `internal`, resident key, user verification, automatic presence simulation).
4. In the real browser page (using `@simplewebauthn/browser` inside `smart-account-kit`, not a mock), executed:
   - `navigator.credentials.create()` registration (1 WebAuthn create ceremony)
   - `kit.createWallet('Orbit Duel Spike', 'orbit-spike-user', { autoSubmit: true, autoFund: true, nativeTokenContract: XLM_SAC })` → deployed via Channels relayer + funded via Friendbot
   - Generated an ephemeral `Keypair.random()` in the page, stored its secret only in `sessionStorage` (not committed, not the passkey)
   - `kit.externalSigners.addEd25519FromSecret(sessionSecret)` and `createEd25519Signer(ED25519_VERIFIER, pubkey)`
   - `kit.rules.add(createCallContractContext(XLM_SAC), 'orbit-session', [ed25519Signer], new Map(), validUntil)` + `kit.signAndSubmitAdmin(tx)` → **1 WebAuthn authentication ceremony** (passkey prompt) to add the session rule
   - Read the rule back on-chain with `kit.rules.get(1)`: `context_type = CallContract(XLM SAC)`, `signers = [External(Ed25519 verifier, pubkey)]`, `valid_until = 6308291`
   - `kit.multiSigners.transfer(XLM_SAC, recipient, 0.1, selectedSigners, { resolveContextRuleIds: () => [1] })` with `selectedSigners = [{ type: 'ed25519', ed25519PublicKey, signer }]` → **0 new WebAuthn ceremonies** (`create:1, get:1` unchanged before/after transfer)
   - Negative scope check: same session key attempted a smart-account admin mutation (`rules.add` via `multiSigners.adminOperation` with rule `[1]`) → rejected at re-simulation with `HostError: Error(Auth, InvalidAction)`
   - Expiry check: waited until ledger `6308292 > valid_until 6308291`, then attempted the same session transfer → rejected at re-simulation with `HostError: Error(Auth, InvalidAction)` (SDK code `5001`), still `0` new WebAuthn ceremonies.

### On-chain evidence (Stellar testnet, final run)

- Smart account (deployed wallet): `CDJGPA4TVEZMXKJS5V3NN5HO2IRWS5C547VENBGD6FJKTTIZSCNAFQ65`
- Passkey credential ID: `nJzWaIpaUdYFE1IySFtuHnes7TD6Ujmdv0OwoXpznpw`
- Ephemeral session key G-address: `GCOP3UYHQZI36VIBEJ7BKTT2DE5QZP5XM64JLLXXW4LLMS6KIH33WGZ4`
- Session rule: rule id `1`, `CallContract(CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC)`, `valid_until = 6308291`

| Step | Tx hash | RPC status / ledger |
|---|---|---|
| Deploy smart account (passkey) via Channels relayer | `1882e27ad42ebc38f41cd37432ce9d066cae2fdcdf75b47dc8e2295032ac240c` | `SUCCESS`, ledger `6308274` |
| Fund smart account via Friendbot (`autoFund`) | `736b3dcb7cd01a0803e89268f68bb7ebe19a37d90f98f55c94ca7e71e4bbe8cc` | `SUCCESS` (fundResult) |
| Add expiring `CallContract` session rule (passkey admin auth) | `3d97091bde29285f83ebbd85622a4ad4caec2da74687c9b3f49d4d8c70abd086` | `SUCCESS`, ledger `6308278` |
| Session-key transfer 0.1 XLM, no WebAuthn prompt | `650dfa7b1e031b9be1b6a595b3fa82239db7c85b08d7cfa5729193ef6e8ca34c` | `SUCCESS`, ledger `6308280` |
| Session key outside scope / after expiry | no tx (re-simulation rejected) | `Error(Auth, InvalidAction)` at ledger `6308292` |

Earlier successful run also exists in the scratch log: wallet `CDLKJZOMJVA7QLVRTFFZ4P4GBRXQHBUWSQ3FBYUZ5VUCZBFWO4GSAG3K`, deploy `50f8abed9efe78de4b82b43509ab492acbc0a93a9757df78a6f1ae8e2804922c`, rule `fe83cf15872145d68b2f1ed4b48db871127c4baf7d868ad09479575819141666`, transfer `b667c20c8242eab4bf7572c8bb64be92a1883939eef2fc9e5630f7bbf255c98e`.

The virtual authenticator contained exactly `1` credential (the passkey). No passkey private material is in the repo; the ephemeral session key was generated per run and only placed in browser `sessionStorage`.

## What was NOT executed / caveats (honest)

- **Not a real hardware/platform passkey tap.** WebAuthn registration and assertion were executed for real by Chromium's WebAuthn stack and `@simplewebauthn/browser`, but against a CDP virtual authenticator (automatic presence/user verification). A physical Touch ID/Face ID/security key was not used. The on-chain WebAuthn verifier contract validated the actual P-256 signature produced by the virtual authenticator.
- **Session rule target was the XLM SAC, not the game contract.** The tested mechanism is the same `createCallContractContext(target)` rule type; for the app, pass the game contract ID instead. A game-contract function call with the session key was not executed in this spike (we tested `multiSigners.transfer`, the generic `multiSigners.operation` path was inspected but not executed against the game contract).
- **Hosted SDF relayer proxy rejects localhost origins.** `POST https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev/` from `Origin: http://localhost:5173` returns `403 {"success":false,"error":"Origin is not allowed"}` because its `ALLOWED_ORIGINS` is only `https://smart-account-kit.pages.dev`. The spike therefore ran its own minimal local relayer using a Channels testnet API key; the app must deploy its own relayer proxy with its origin allowlisted (or proxy Channels server-side).
- **`createWallet({ autoSubmit: true })` does not throw on relayer failure.** It returns `{ submitResult: { success: false, error } }` and leaves the wallet disconnected (`WalletNotConnectedError` on next call). The first run hit CORS (`X-Client-Name`/`X-Client-Version` not allowed by the local relayer) and failed this way; the app must check `submitResult.success` (and `fundResult.success` when `autoFund` is set).
- **No game/app integration.** No files outside `spikes/passkey/` were modified.

## Recommended minimal integration path for the app

1. **Dependencies:** pin `smart-account-kit@0.11.1` + `@stellar/stellar-sdk@17.4.0` (one deduped SDK 17 copy). Use the v0.8.0 account WASM hash `c514d35e…`, WebAuthn verifier `CC7EKIHQ…`, Ed25519 verifier `CAAVTMCB…` from the deployment manifest. Configure `rpId` to the app hostname and `allowedOrigins` to the app origin.
2. **Relayer:** deploy the reference `relayer-proxy/` Cloudflare Worker (or a small server-side proxy) with `ALLOWED_ORIGINS` including the app origin, `ALLOWED_ACCOUNT_WASM_HASHES` including `c514d35e…`, and `RELAYER_BASE_URL=https://channels.openzeppelin.com/testnet`. Point `SmartAccountKit({ relayerUrl })` at it. This gives fee-sponsored deploy and game calls without exposing the Channels API key in the browser. (For a pure local demo, the spike's `relayer.mjs` pattern works, but never ship an unrestricted key-minting proxy.)
3. **Login (one passkey prompt):** on first visit call `kit.createWallet(appName, userName, { autoSubmit: true, autoFund: true, nativeTokenContract: XLM_SAC })` (testnet funding; on mainnet fund via relayer/transfer). On return visits call `kit.connectWallet({ prompt: true })` or silent `connectWallet()` with a persistent storage adapter (`IndexedDBStorage`/`LocalStorageAdapter`). Always check `submitResult.success`.
4. **Create the session rule once after login (one more passkey prompt):**
   - `const session = Keypair.random()` in the browser; keep `session.secret()` in `sessionStorage` (ephemeral, clear on tab close) and register it in memory with `kit.externalSigners.addEd25519FromSecret(secret)`.
   - Read `const ledger = (await kit.rpc.getLatestLedger()).sequence` and set `validUntil = ledger + 720` (~1 hour; use a shorter TTL if desired, e.g. match length or 30 min).
   - `const signer = createEd25519Signer(ED25519_VERIFIER, hexToBytes(pubHex))`
   - `const tx = await kit.rules.add(createCallContractContext(GAME_CONTRACT_ID), 'orbit-session', [signer], new Map(), validUntil)` (name ≤ 20 bytes). Optionally attach a spending-limit policy for token stakes; for the game contract, an empty policy map means the session key alone authorizes calls to that contract.
   - `await kit.signAndSubmitAdmin(tx)` — this is the last passkey prompt until the session expires or the user logs out. Resolve the new rule id from `kit.rules.count()` before the add (rule id = previous count) or from `kit.rules.getAll(createCallContractContext(GAME_CONTRACT_ID))`; store it with the session metadata.
5. **Per shot (zero prompts):** build the game-contract invocation (existing `app-lib` game client / `AssembledTransaction`), then submit with
   `kit.multiSigners.operation(assembledTx, [{ type: 'ed25519', ed25519PublicKey: pubHex, signer }], { resolveContextRuleIds: () => [sessionRuleId] })`
   (or `kit.multiSigners.transfer(...)` for XLM/USDC moves under a `CallContract(token)` rule). The SDK signs the auth digest with the ephemeral key and posts `{func, auth}` to the relayer. If the game client cannot produce an `AssembledTransaction` directly, use `signAuthEntryWithSigners(entryXdr, [Ed25519Signer.fromSecret(secret, ED25519_VERIFIER)], { networkPassphrase, authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[ACCOUNT_WASM_HASH], contextRuleIds: [sessionRuleId], expiration })` and submit the signed entry through the relayer/any funded source (same headless helper documented in the kit README).
6. **Expiry / rotation:** the on-chain rule stops authorizing once the ledger passes `valid_until` (observed `Error(Auth, InvalidAction)`). On that failure, prompt the passkey once to add a fresh rule with a new ephemeral key (and optionally remove the expired rule with an admin tx). On page reload, re-import the session secret from `sessionStorage` into `kit.externalSigners` (the SDK keeps external keys in memory only).
7. **Fallback (only if WebAuthn is unavailable or relayer is down):** generate a browser `Keypair.random()` in `sessionStorage` and sign transactions directly with it, clearly labelled in UI as a **"browser session key (not a passkey)"**. In this repo the primary path is viable, so the fallback is only for unsupported browsers/environments; do not silently present it as a passkey account.

## Files in this spike

- `package.json` / `package-lock.json` — pinned dependencies
- `main.js` — browser flow (passkey create/connect, session rule, Ed25519 session transfer, scope + expiry checks)
- `relayer.mjs` — minimal local Channels relayer proxy (mints `/gen` key, forwards `{func,auth}`)
- `driver.mjs` — builds with Vite, launches Chromium + CDP virtual authenticator, runs flow, polls ledger for expiry test
- `index.html` — Vite entry page
- `result-expiry.json` — captured output of the final run (including expiry rejection)
- `README.md` — how to reproduce
