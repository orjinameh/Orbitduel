# REAL vs MOCKED

Status: REAL (works on Stellar / in browser, proof attached), PARTIAL (works with caveats, explained), MOCKED (simulated), CUT (attempted or planned, not shipped).

**Headline wording:** Orbit Duel is **provably fair: commitments verified on Stellar**. Tier 1 uses SHA-256 Merkle board commitments + shot openings + full reveal at game end. **No zero-knowledge proof is used in the game.** See "Noir/UltraHonk spike (archived)" below.

| Feature | Status | Proof (contract ID / tx hash / link) | Notes |
|---|---|---|---|
| Soroban `game` contract (escrow, commit, fire, respond, reveal, timeout, payout) | REAL | Testnet contract `CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2`; deploy tx `6e1dfb9c9300a74bc9f271264a3a45049ed38944a0cf623e275904c96fbca199` | `contracts/game/src/lib.rs`, `soroban-sdk = 30.0.0`. Wasm 14,083 bytes. |
| Full staked match on testnet (native XLM SAC, 1 XLM each, match #2) | REAL | `deployments/testnet-match-2.json`: create `78036b585198959a1626fbb858c1b035808e7b43ac6c04b2553cee0e733e6b22`, join `b20468a51da85d60795de667d01755236aa6bdec550a761fb72105da72f3a37c`, commit A `6add95fab41cb90d1d302a484372ef9b1e5c71e87d6fa58d447b62f1ae20fb7c`, commit B `0b8437780a7d7148227a9a534d89b1597c173b62d2f6dcfc6bfaa79dd9898b0c`, fire `8b967cebeeb309863ae459752881b8817a84b41aa96985d183d5f4e54aa188be`, respond `9c47643d1f1956bd2dccdcd356c5931db08c83b176371d2bd01ae0e42ecdf1eb`, reveal A `64a217280b53786a85be0c3faa3259611fced44c87f7e35e370c1486819083d3`, reveal B `5ef9bfdd6943abe7b190ad405a14ca3437e4c65f8e38a27a75980eedebbd00fe` | All 32 txs in `deployments/testnet-match-2.json`. Final on-chain state: phase `Finished`, winner player A, both reveals accepted, pot paid. Uses native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) because it is immediately available on testnet. |
| Merkle commitment/open scheme (36 cells padded to 64 leaves, SHA-256) | REAL | `contracts/game/src/lib.rs` + `scripts/lib/board.mjs`; commitment roots `00d668e8…26a8` (A) and `df808071…c130` (B) accepted on testnet | Leaf = `sha256(byte(cell_bit) || salt[32])`; node = `sha256(left||right)`; path 6×32 = 192 bytes. `respond` panics on any mismatch. |
| Cheating-path tests (bad salt/bit/path, wrong actor, out-of-turn, out-of-bounds, duplicate fire, illegal fleet reveal, bad commitment reveal, missing commit/fire/respond/reveal timeouts, early timeout, cancel refund) | REAL | `cargo test -p game`: 16 passed, 0 failed | Every path asserts panic or forfeit + payout balances. |
| Local playable game (practice mode, local bot, real Merkle commitment/opening verification in browser, end reveal) | REAL | `app/src/game/` (see README) | No wallet, no stake, no chain. The UI says "verifying commitment" / "verified locally" — never "on-chain" for local play. |
| Playable chain match in the browser (passkey/session key + wallet contract calls) | REAL | Browser match #22 (`deployments/testnet-browser-match-22.json`): two passkey smart accounts `CC46WMGK2IMGHLOAWK5ICMZZ35UWJENYVCYE2P4SRDCS4XXT2PLO4VH2` (A) and `CC5YW6T4KYA5EK72XWPWBCWISDO6BLKMA3KIVSMW7CHMLMPHLF3KBZLT` (B), 1 XLM each, 31 testnet txs, final phase `Finished`, winner A, `revealed_a=true`, `revealed_b=true`. Sample txs: create `244aa05a…d4087`, join `afb13178…25824`, commit A `a3bfdc2a…047b4`, commit B `683cf817…03184`, fire `5b8187c0…574de`, respond `43b35040…5d51`, reveal A `41af9146…38063`, reveal B `dd1a7192…6aad`. | App UI `ChainPlay.tsx` + `app/src/game/chain/*`; all actions submitted through `/api/relayer` (origin-allowlisted proxy in `server/relayer.mjs`, same handler on Vercel at `api/relayer.ts`). Proof badge says "verifying on-chain" / "verified on Stellar" only for real txs and links stellar.expert. Browser keypair fallback is clearly labelled "NOT A PASSKEY". Played with Chromium CDP virtual authenticators (not physical hardware passkeys). Concurrent reveal submissions can conflict; UI allows retry and a failed tx is shown as failed. |
| Passkey smart account + ephemeral session key in app | REAL (with scope caveat) | Match #22 above: each wallet used `credentialAdded=1` (createWallet registration) and `credentialAsserted=1` (approve session rule) total, with **0 WebAuthn assertions for all match actions**. Smart Account Kit `0.11.1`, `@stellar/stellar-sdk@17.4.0`, OpenZeppelin Channels relayer plugin `0.21.1`. Historical spike evidence: `spikes/passkey/REPORT.md`; smart account `CDJGPA4T…FQ65`, deploy tx `1882e27a…ac240c`, rule tx `3d97091b…abd086`, session transfer tx `650dfa7b…ca34c`. | **Scope caveat:** the session rule uses an expiring `Default` context (`validUntil = latestLedger + 720`) because `create_match`/`join_match` auth entries include token SAC sub-invocations and the kit supports one operation per passkey approval. It is therefore not restricted to game-contract calls during the session window; the key lives only in `sessionStorage`, expires in ~720 ledgers (~1 hour), and the UI blocks expired sessions. A stricter two-rule `CallContract` setup would require two passkey prompts at session setup. Passkey host must be a domain/localhost (`127.0.0.1` is rejected by WebAuthn; UI disables passkeys with a hint). |
| Testnet USDC faucet + funding docs | REAL (testnet demo funds only) | `/api/faucet` on testnet; match #28 faucet txs `684d2a8b…27f77` (A) and `53964553…9204e` (B), each 5 USDC; match #30 faucet tx `7ec8484f…69ab1` to passkey smart account. | Requires `TESTNET_FAUCET_SECRET` server env (testnet-only). README documents Circle testnet faucet / DEX swap to fund the faucet account, friendbot for XLM, and automatic trustline for browser keypair. No real money; no secret in repo or client bundle. |
| Browser timeout/forfeit + cancel refund paths | REAL | Timeout win match #27 (`deployments/testnet-browser-edge-cases.json`): `fire` tx `0478eb85…037ec`, `claim_timeout` tx `60dda8a39f105dc26a80ed5e5d10a455e6db0f05008a1910b11be25034eb18db`, final phase `Finished`, winner A. Cancel-unjoined match #26: `create_match` `dc2dfe74…1fd89`, `cancel_unjoined` `9819a1092ffc5930640550b99b27fc0b2846209e0968256c9c9a4bc824ee2971`, final phase `Cancelled`. | Tested through the app UI with browser keypair fallback. Timeout match used 15s timeout and player B left after committing. |
| x402 / MPP agent entry | REAL standalone spike, NOT wired into app | `spikes/x402/REPORT.md`; settlement tx `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386` (Horizon `successful: true`, ledger `6308189`), 0.001 testnet USDC `GDOAYV…SXBO` → `GDR7O…VQV3T`, fees sponsored by OpenZeppelin facilitator | HTTP 402 → signed `@x402/stellar` payment → HTTP 200 with `PAYMENT-RESPONSE success:true`. Requires free `OZ_API_KEY` from `channels.openzeppelin.com/testnet/gen`; custom SAC was rejected (`unsupported_asset`), canonical testnet USDC worked. No game/agent integration yet. |
| RISC Zero Groth16 on testnet (stretch) | PARTIAL — mechanically real, BLOCKED for any ZK claim | `spikes/risc0/REPORT.md`; verifier `CDQRWCAYEYF4IVX52H3KBROMX4LO5C4NE52E3CKOXQLSM7UNE3DRMEPH`, router `CA6JXPANNSHNIVFSQRL3YTY34LJTGPYKXYCNRBYXX4XFQDTVQV6DY4VK`; direct verify tx `e2cffba7d81ddd572483b456e789296599f7dd3ddc9c699855aba800ab0661f8` (ledger 6308253), router verify tx `f4850d44c9e7ccc265b5913b2e167d5d4cf30b1fafd38e36c56b85705081aa51` (ledger 6308300); tampered seal/wrong journal rejected in simulation | Built/deployed unaudited `NethermindEth/stellar-risc0-verifier` (`e8ff6ea…`) and verified only the upstream **RISC Zero 3.0.0** fixture; repo is pinned to superseded 3.0.0 params affected by 3.1.0/3.2.0 soundness fixes. No fresh proof generated, no Orbit Duel guest circuit, not used for stakes, **no ZK claim**. |
| AI agent opponent with own wallet | MOCKED in local practice | — | Commander Nova is a local browser bot with persona/trash-talk. No wallet, no server, no x402 entry in the game UI yet. |
| USDC stake and payout in the app | REAL | `deployments/testnet-usdc-match-28.json`: canonical testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, match #28, 1 USDC each, 36 txs (incl. 2 trustlines, 2 faucet transfers, 1 failed concurrent reveal retry). Final phase `Finished`, winner A, both reveals accepted; payout/settlement tx `755102fd3fcd52c9f3e179d9aede2925a46250945875e7d6edb7c3a0ae9b3601`; balances after: A 6 USDC, B 4 USDC (5 faucet − 1 stake + 2 pot; 5 − 1). Passkey smart-account USDC path: match #30 create tx `5e1d30134929112d140af845145d71055d17c4bdcf785d507a8b0fbdf149215e` (1 USDC escrow via session key) then `phase=Cancelled` refund; faucet tx `7ec8484f976d3da10908c100f557f394b45810a68d873fa4e4932275c4e69ab1`; 1 WebAuthn registration + 1 session-rule assertion, 0 per action. | App UI offers USDC (default) or XLM stakes; contract already supported any Stellar asset. Testnet-only faucet route `/api/faucet` (`server/faucet.mjs`, Vercel `api/faucet.ts`) sends 5 USDC from a server-side testnet account configured by `TESTNET_FAUCET_SECRET` (never in repo/browser); 30s cooldown per address. Browser keypair (`G...`) adds USDC trustline automatically before faucet; passkey smart account (`C...`) receives USDC SAC directly with no trustline (verified tx `c741305c…bcd0`). Match #28 used the browser keypair fallback; passkey USDC create/cancel verified separately (not a full passkey USDC match yet). Concurrent reveal submissions can conflict; failed tx is shown as failed and retry succeeds. |
| Multi-asset stakes, oracle fiat display, spectator/replay page, alternate wallets | CUT (not built yet) | — | — |
| Judge Mode | PARTIAL | — | One-tap "Judge mode" button starts a free local practice match with no wallet/passkey. No on-chain Judge Mode yet (planned in a later step). |
| Noir/UltraHonk proof verification (archived spike) | REAL (spike, non-ZK) | `spikes/noir-ultrahonk/`; verifier wrapper `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B`; deploy tx `0bc13414d92a4badc7d67d5b1513a8919e9f2b3bc21cb9cb20adeb17dfd0a1e3`; valid proof tx `e1ae2b6bd23293341e29259bc8291ce55d0193d73b2efb141bbefd07f69f1a60` → `true`; tampered proof tx `656a6b35d1ee7548b878ce0f5d53ada1f91516f10bd7a7191fb4263b2059ecbb` → `false`; false claim tx `940297d09c05081f137e9608e12d46ec876e19718331442e222753efbec9c4d7` → `false`; browser proof tx `162c8592798af0f679eb2fc910dc7deb08a3efbf2c0941af39e8c798d9ffb57f` → `true` | **NOT USED FOR HIDDEN DATA.** Only `UltraKeccakFlavor` is implemented — non-ZK, no witness hiding. Kept as evidence under `spikes/`. |

## No ZK claim

We do **not** claim zero-knowledge anywhere. The Noir verifier we tested supports only the non-ZK `UltraKeccakFlavor`. Exact README lines (`spikes/noir-ultrahonk/ultrahonk-soroban-verifier/README.md`):

> **Supported flavor: UltraKeccakFlavor — non-ZK, non-recursive.**
>
> It provides **no witness-hiding guarantee**: a proof carries witness-dependent protocol messages, and on-chain wrappers accept the full proof as public transaction input. Do not use it for privacy-sensitive circuits, and do not treat a private circuit input as secret merely because it is not a public input.
>
> `UltraZKFlavor` is not implemented.

The game therefore uses commitments + openings + end-of-game reveal (`docs/CRYPTO.md`), which are real, auditable and verified on Stellar.

## Spike status

### Noir/UltraHonk spike (archived, real, non-ZK)
- Circuit: `spikes/noir-ultrahonk/circuit/` (36-cell board, Poseidon2). Proof size 14,592 bytes; VK 1,760 bytes.
- Browser proving with `noir_js@1.0.0-beta.9` + `@aztec/bb.js@0.87.0` in a Web Worker: ~1.4–2.3 s on desktop-class headless Chromium (not a real phone). Full timing table is preserved in git history commit `0eed8a6`.
- Verifier contract `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B` works on testnet, non-ZK flavor, **not used for hidden data**.

### Passkey / session key spike (real; now wired into the app)
- Pinned `smart-account-kit@0.11.1`, `@stellar/stellar-sdk@17.4.0`, `@openzeppelin/relayer-plugin-channels@0.21.1`.
- Historical spike: browser passkey created a fee-sponsored smart account `CDJGPA4T…FQ65` (deploy tx `1882e27a…ac240c`); one passkey admin tx added an expiring `CallContract(XLM SAC)` rule (`3d97091b…abd086`, `valid_until = 6308291`); an ephemeral Ed25519 session key then sent 0.1 XLM with **zero WebAuthn prompts** (`650dfa7b…ca34c`). Negative checks: rejected outside scope and after expiry at re-simulation (`Error(Auth, InvalidAction)`).
- App integration (match #22): app-owned relayer proxy with origin allowlist at `/api/relayer` (`server/relayer.mjs`, Vercel entry `api/relayer.ts`); passkey create/sign-in/restore + `sessionStorage` ephemeral key; one expiring `Default` rule per session (scope caveat above); per-action signing with `kit.multiSigners.operation` and `resolveContextRuleIds`; checks `submitResult.success`; zero passkey prompts after setup. Browser keypair fallback remains clearly labelled. Still tested with CDP virtual authenticators, not physical hardware passkeys.

### x402 spike (real, standalone, not wired)
- Seller returned HTTP 402 with `PAYMENT-REQUIRED` (x402 v2, `stellar:testnet`, `exact`, `areFeesSponsored: true`); client signed via `@x402/stellar@2.34.0`; paid retry returned HTTP 200 with `PAYMENT-RESPONSE` `success: true`.
- Settlement tx `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386` moved 0.001 testnet USDC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) from payer `GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO` to payTo `GDR7O4CDNFDYMI4WXL4M5MIDIJKZ2TIFQITEFGFE54K4IHFI6YXVQV3T`; fees paid by the facilitator (payer XLM unchanged).
- Caveats: hosted facilitator requires a free API key (`OZ_API_KEY`, never committed); custom SAC `XSPIKE` was rejected as `unsupported_asset`, canonical testnet USDC worked; both accounts need USDC trustlines.
- Exact versions pinned in `spikes/x402/package.json` / `package-lock.json`; full log and caveats in `spikes/x402/REPORT.md`. Not integrated into the game contract, escrow, app, or agent entry.

### RISC Zero stretch spike (partial — mechanically real, not usable for ZK claim)
- Built `NethermindEth/stellar-risc0-verifier` at `e8ff6ea202db195352c0141ecc533ff649393fe4` (unaudited, no releases; needs `ethnum 1.5.3` to compile for `wasm32v1-none`). Optimized verifier wasm 16,090 bytes; 4 local tests passed.
- Deployed full stack to testnet (timelock `CCAHFGIM…`, router `CA6JXPAN…`, verifier `CDQRWCAY…`, emergency stop `CBKV34QR…`, direct verifier `CD3YFNRZ…`). Verified the upstream **real RISC Zero Groth16 fixture** directly (tx `e2cffba7…`, SUCCESS, ledger 6308253) and via the router (tx `f4850d44…`, SUCCESS, ledger 6308300); tampered seal and wrong journal rejected at simulation.
- **Blocked for any ZK claim:** repo embeds RISC Zero **3.0.0** parameters (`73c457ba`); RISC Zero 3.1.0 (Nov 10, 2026) and 3.2.0 (Dec 15, 2026) fixed soundness/ZK issues affecting Groth16 and on-chain verification, with new trusted setups/selectors (`0xe71e6620`, `0x2f34b762`). No fresh proof was generated and no Orbit Duel guest circuit exists. Not used for stakes; Tier 1 commitments wording stands.

## Contract IDs (testnet)

| Contract | ID |
|---|---|
| `game` | `CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2` |
| native XLM SAC (asset) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| canonical testnet USDC SAC (asset) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) |
| `proof_gate` (archived spike, non-ZK) | `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B` |

## Sample transactions (testnet)

All match #2 tx hashes are in `deployments/testnet-match-2.json`. Quick links: `https://stellar.expert/explorer/testnet/tx/<hash>`.

| Action | Tx hash |
|---|---|
| Deploy `game` wasm | `6e1dfb9c9300a74bc9f271264a3a45049ed38944a0cf623e275904c96fbca199` |
| Match #2 `create_match` | `78036b585198959a1626fbb858c1b035808e7b43ac6c04b2553cee0e733e6b22` |
| Match #2 `join_match` | `b20468a51da85d60795de667d01755236aa6bdec550a761fb72105da72f3a37c` |
| Match #2 `commit_board` A | `6add95fab41cb90d1d302a484372ef9b1e5c71e87d6fa58d447b62f1ae20fb7c` |
| Match #2 `commit_board` B | `0b8437780a7d7148227a9a534d89b1597c173b62d2f6dcfc6bfaa79dd9898b0c` |
| Match #2 `fire` A (5,0) | `8b967cebeeb309863ae459752881b8817a84b41aa96985d183d5f4e54aa188be` |
| Match #2 `respond` B | `9c47643d1f1956bd2dccdcd356c5931db08c83b176371d2bd01ae0e42ecdf1eb` |
| Match #2 `reveal` A | `64a217280b53786a85be0c3faa3259611fced44c87f7e35e370c1486819083d3` |
| Match #2 `reveal` B | `5ef9bfdd6943abe7b190ad405a14ca3437e4c65f8e38a27a75980eedebbd00fe` |
| Browser match #22 `create_match` (passkey) | `244aa05ab942bd03ca27a2ee615fa8c9c42386e056fc8b05aa73bc9ce7dd4087` |
| Match #22 `join_match` (passkey) | `afb131783a975a32341731f6b74531492cc611bece1213306cc934b53b125824` |
| Match #22 `commit_board` A | `a3bfdc2a0d94b802f930d40f701648867ccbbaf4e06771a2af3dadad6cc047b4` |
| Match #22 `commit_board` B | `683cf81735ba8d778c6d27bbd887b37954baced14df9cbf4efe34ac05da03184` |
| Match #22 `fire` / `respond` sample | `5b8187c0bc998160c53f4a6f0e35468249e158a4345fdd80cb26d61ff75774de` / `43b350403066f70f43c4680fe738c586078500cb4ec9ad99b08e75b548af5d51` |
| Match #22 `reveal` A / B | `41af9146c67fe320337e93a3b842fde32d5d23c35fc69e37e7cb0e4e7d738063` / `dd1a719273ccdfa3e9727639e345f4e41f0d79b4cfb53a65903df754f1886aad` |
| Browser match #27 `claim_timeout` | `60dda8a39f105dc26a80ed5e5d10a455e6db0f05008a1910b11be25034eb18db` |
| Browser match #26 `cancel_unjoined` | `9819a1092ffc5930640550b99b27fc0b2846209e0968256c9c9a4bc824ee2971` |
| USDC match #28 `create_match` / `join_match` | `38b9a3289bb7b87f48fa00d90ec3ea363ceee3335333ef50171e2b3288028b8c` / `ed1e258acd12ce5bfd7694852350bd80501758a625dfdf1649d5c6bfeac779d3` |
| USDC match #28 `commit_board` A / B | `92aeba77c27a16a91088b8ede8c3f90dccb07c1110e017bf9fbe0e947916a9ef` / `1805b1c1440f0a1170899b8f5bbb847a488beaca9326cc516d79c6c1d577cf04` |
| USDC match #28 payout/settlement (B reveal) | `755102fd3fcd52c9f3e179d9aede2925a46250945875e7d6edb7c3a0ae9b3601` |
| USDC match #28 faucet A / B | `684d2a8b1f7a7da3cf9deb84f1514fbeadf079fd6195fca0467d5182d3727f77` / `539645530d74ddef1c8cb64350833e879b247de0c13033698ec77a6dd092204e` |
| Archived spike: valid proof → `true` | `e1ae2b6bd23293341e29259bc8291ce55d0193d73b2efb141bbefd07f69f1a60` |
| Archived spike: tampered proof → `false` | `656a6b35d1ee7548b878ce0f5d53ada1f91516f10bd7a7191fb4263b2059ecbb` |
