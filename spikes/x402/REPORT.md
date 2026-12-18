# x402 on Stellar — Spike Report

Date: 2026-12-18 (testnet only). Time-boxed spike in `spikes/x402/`.

## Verdict: **REAL (with two operational caveats)**

A real x402 v2 payment flow ran end-to-end on Stellar testnet against OpenZeppelin's hosted testnet facilitator:

- Seller returned **HTTP 402** with a `PAYMENT-REQUIRED` header.
- Client (`@x402/stellar` Ed25519 signer) signed a Soroban USDC `transfer` auth entry.
- Seller's `x402ResourceServer` verified/settled via `https://channels.openzeppelin.com/x402/testnet`.
- Retry returned **HTTP 200** with protected content and a `PAYMENT-RESPONSE` header.
- On-chain settlement tx (Horizon `successful: true`, ledger `6308189`):
  `e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386`
  https://stellar.expert/explorer/testnet/tx/e769c9d237411577d4e992e25d4a41cc9f312c572874d3eba311d7ff1696f386
- Amount: `10000` atomic units of testnet USDC (7 decimals) = **0.001 USDC**, moved from payer `GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO` to payTo `GDR7O4CDNFDYMI4WXL4M5MIDIJKZ2TIFQITEFGFE54K4IHFI6YXVQV3T`.
- Fees were sponsored by the facilitator: payer XLM balance was unchanged; Horizon shows `fee_charged: 11808` stroops paid by facilitator submitter `GABFSUCW3FRINCAOCEZHM3JHNMGMI3DFP6FFYBPGKLNNJSIXOIE4LJUM`.

Caveats (both observed, not assumed):

1. **The hosted facilitator requires an API key.** Unauthenticated `GET /x402/testnet/supported` returned **401 Unauthorized**. A free testnet key is issued without auth by `https://channels.openzeppelin.com/testnet/gen` (we fetched it, got JSON `{"apiKey":"<redacted>"}`). With `Authorization: Bearer <key>`, `/supported` returned **200** with `stellar:testnet` / `exact` / `x402Version: 2` / `extra.areFeesSponsored: true`. In practice this is a free signup, not an open no-key endpoint; the key must be supplied via `OZ_API_KEY` env var and never committed.
2. **Only canonical testnet USDC worked.** The docs say "Any SEP-41 token", but a custom Stellar Asset Contract (`XSPIKE`, SAC `CDBB5GYWPE6VW33BK4IQPRF25A7HCRWORCDAJ464BBA3G2T3SCQP4U7D`) with a deployed SAC and funded trustlines returned **402 `{"error":"unsupported_asset"}`** on the paid retry (no settlement). Switching to the canonical testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` succeeded.

Also note: the client's default spend controls reject non-default assets (`spendControls` error) unless `allowedAssets` is configured. For USDC this is the default asset, and our client explicitly sets `allowedAssets` to the USDC SAC with a per-payment cap.

## Versions tested (exact, pinned)

All top-level packages are pinned in `spikes/x402/package.json`; full transitive versions are locked in `spikes/x402/package-lock.json`.

| Package | Version |
| --- | --- |
| `@x402/stellar` | `2.34.0` (npm latest on 2026-12-18) |
| `@x402/core` | `2.34.0` |
| `@x402/express` | `2.34.0` |
| `@x402/fetch` | `2.34.0` |
| `@stellar/stellar-sdk` | `17.5.0` |
| `express` | `5.3.0` |
| `dotenv` | `18.0.10` |

Runtime: Node `v24.22.2`, npm `11.19.1`, `stellar` CLI `30.0.1`.

Identity aliases used (secrets read from `~/.config/stellar` at runtime, never copied into the repo): `orbit-spike` (payer) and `orbit-spike-2` (payTo / XSPIKE issuer).

## Docs / references consulted

- Built on Stellar x402 Facilitator (OpenZeppelin testnet): https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
- x402 Quickstart Guide (server + client code shape): https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide
- x402 on Stellar overview: https://developers.stellar.org/docs/build/agentic-payments/x402
- `@x402/stellar` npm README: https://www.npmjs.com/package/@x402/stellar
- x402 Stellar repo/examples: https://github.com/stellar/x402-stellar
- OpenZeppelin facilitator plugin: https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator
- OpenZeppelin facilitator docs: https://docs.openzeppelin.com/relayer/1.4.x/guides/stellar-x402-facilitator-guide
- Testnet API key generator: https://channels.openzeppelin.com/testnet/gen
- Facilitator endpoint: `https://channels.openzeppelin.com/x402/testnet`

## What was actually executed

Work was installed/run in `/tmp/opencode/x402` (to avoid touching the root workspace lockfile), then `server.js`, `client.js`, `package-lock.json` were copied to `spikes/x402/`. `spikes/x402/package.json` was given scripts/name after the run. The code is functionally identical except for making the allowed asset default to USDC.

### 1. Facilitator discovery

```bash
curl -i https://channels.openzeppelin.com/x402/testnet/supported
# -> HTTP/2 401 {"success":false,"code":401,"error":"Unauthorized","message":"Unauthorized"}

curl https://channels.openzeppelin.com/testnet/gen
# -> {"apiKey":"<redacted>"}

curl -i -H "Authorization: Bearer $OZ_API_KEY" \
  https://channels.openzeppelin.com/x402/testnet/supported
# -> HTTP/2 200
# {"kinds":[{"extra":{"areFeesSponsored":true},"network":"stellar:testnet","scheme":"exact","x402Version":2}],
#  "signers":{"stellar:testnet":["GCNJB6V5YIODDSSCWXZ2VOKMRPRVZ2V723RRQS6STXE6NWTGVOJY35CN"]}}
```

Also checked `https://www.x402.org/facilitator/supported` (Coinbase's public facilitator) returned **200** and advertised `stellar:testnet` / `exact`; we did **not** execute a payment through Coinbase.

### 2. Testnet accounts / asset setup

- Both `orbit-spike` and `orbit-spike-2` were already funded with ~10,000 testnet XLM (Horizon).
- Added testnet USDC trustlines (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) to both accounts via `stellar tx new change-trust --network testnet`:
  - `orbit-spike`: tx `8d781d535c966da53f8981d4d5eee04e18084bd08c7dd8903034801b9d832877`
  - `orbit-spike-2`: tx `596ca184f7eb38471b570db787554b0500e9f1aa87e048007925f915271be98e`
- The payer had no USDC and the Circle faucet has no simple keyless API, so we swapped testnet XLM→USDC on the Stellar DEX with `stellar tx new path-payment-strict-send` (10 XLM in, dest min 0.1 USDC): tx `80d85cf74edf34ac666b01c8a4298ce4a24156a6124fa937fcd9108e4273c8ec`. Result: payer held `22.3960255 USDC`.
- Custom-asset test: issued `XSPIKE` from `orbit-spike-2` to `orbit-spike`, deployed its SAC: tx `4a9112657b47deb76c65efc186924c3208b4182e14dd90299e2597351da8c0b2` → SAC `CDBB5GYWPE6VW33BK4IQPRF25A7HCRWORCDAJ464BBA3G2T3SCQP4U7D`. This asset was rejected by the facilitator as `unsupported_asset` (see caveat 2).

### 3. Seller + client run

Server config: `PAY_TO=GDR7O...VQV3T`, `ASSET=CBIELTK6...DAMA` (testnet USDC SAC), `AMOUNT=10000`, `FACILITATOR_URL=https://channels.openzeppelin.com/x402/testnet`.

Observed HTTP results:

| Request | Status | Evidence |
| --- | --- | --- |
| `GET http://127.0.0.1:4021/` | **200** | service metadata JSON |
| `GET http://127.0.0.1:4021/secret` (unpaid) | **402 Payment Required** | `PAYMENT-REQUIRED` header (base64 JSON v2): exact / `stellar:testnet` / amount `10000` / asset `CBIELTK6...DAMA` / payTo `GDR7O...VQV3T` / `areFeesSponsored:true`; body `{"error":"Payment required"}` |
| Client build signed payment (`PAYMENT-SIGNATURE` header present) | — | client logs `STEP2 signed payment headers=PAYMENT-SIGNATURE` |
| `GET /secret` with `PAYMENT-SIGNATURE` | **200** | body `{"secret":"orbit-duel-x402-spike","paid":true,"ts":"..."}`; `PAYMENT-RESPONSE` header decoded: `{"success":true,"payer":"GDOAYV...SXBO","transaction":"e769c9d2...f386","network":"stellar:testnet"}` |
| Custom XSPIKE paid retry (separate run) | **402** | body `{"error":"unsupported_asset"}`, no `PAYMENT-RESPONSE` |

Balances before/after the successful USDC run (Horizon):

- Payer: USDC `22.3960255` → `22.3950255` (−0.001), XLM unchanged `9970.7661402`.
- PayTo: USDC `0` → `0.0010000`, XLM `9996.8911272` → `9996.8622648` (the XLM move was the earlier change-trust fee, not this payment; the payment tx fee was charged to the facilitator account).
- Horizon tx `e769c9d...f386`: `successful: true`, `ledger: 6308189`, `created_at: 2026-12-18T03:30:00Z`, `fee_charged: 11808`, `max_fee: 16917`, operation type `invoke_host_function`.

The quickstart's 1-stroop fee workaround was **not** needed with the OpenZeppelin facilitator; `client.js` keeps it behind `APPLY_FEE_WORKAROUND=1` for reference only.

## What was NOT executed

- Mainnet (`stellar:pubnet`) payments.
- Coinbase `https://www.x402.org/facilitator` settlement (only `/supported` checked).
- Custom SEP-41 asset settlement (rejected by hosted OZ facilitator as observed above).
- Any integration into the Orbit Duel app, game contract, escrow, refunds, timeouts, or agent entry; this is a standalone spike.
- Production key management / deployed public seller endpoint. The API key and testnet secret key were kept in `/tmp/opencode/x402/.env` or shell env only, never copied to the repo.

## How to re-run the spike

```bash
cd spikes/x402
npm ci
cp .env.example .env   # fill OZ_API_KEY (from /testnet/gen), PAY_TO, and STELLAR_PRIVATE_KEY
npm run seller         # terminal 1 -> listens on 127.0.0.1:4021
npm run client         # terminal 2 -> 402, pay, 200
```

`PAY_TO` must be a testnet account with a USDC trustline; the client account must have a USDC trustline plus testnet USDC balance.

## Minimal working code

Seller (`server.js`, condensed):

```js
import "dotenv/config";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";

const NETWORK = "stellar:testnet";
const USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

const facilitator = new HTTPFacilitatorClient({
  url: "https://channels.openzeppelin.com/x402/testnet",
  createAuthHeaders: async () => {
    const headers = { Authorization: `Bearer ${process.env.OZ_API_KEY}` };
    return { verify: headers, settle: headers, supported: headers };
  },
});

const app = express();
app.use(
  paymentMiddleware(
    {
      "GET /secret": {
        accepts: [{
          scheme: "exact",
          price: { asset: USDC_TESTNET, amount: "10000" }, // 0.001 USDC (7 decimals)
          network: NETWORK,
          payTo: process.env.PAY_TO,
        }],
        description: "protected content",
        mimeType: "application/json",
      },
    },
    new x402ResourceServer(facilitator).register(NETWORK, new ExactStellarScheme()),
  ),
);
app.get("/secret", (_req, res) => res.json({ secret: "orbit-duel-x402-spike", paid: true }));
app.listen(4021, "127.0.0.1");
```

Client (`client.js`, core flow — see file for full logging/fee knob):

```js
import { x402Client, x402HTTPClient } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const NETWORK = "stellar:testnet";
const USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const url = "http://127.0.0.1:4021/secret";

const signer = createEd25519Signer(process.env.STELLAR_PRIVATE_KEY, NETWORK);
const client = new x402Client()
  .register("stellar:*", new ExactStellarScheme(signer, { url: "https://soroban-testnet.stellar.org" }))
  .setSpendControls({
    allowedAssets: [{ network: "stellar:*", asset: USDC_TESTNET, maxAmountPerPayment: "10000" }],
  });
const http = new x402HTTPClient(client);

const first = await fetch(url); // 402 + PAYMENT-REQUIRED
const required = http.getPaymentRequiredResponse((n) => first.headers.get(n));
const payload = await client.createPaymentPayload(required); // signs Soroban auth entry
const headers = http.encodePaymentSignatureHeader(payload);

const paid = await fetch(url, { headers }); // 200 + PAYMENT-RESPONSE
if (paid.status !== 200) throw new Error(`payment failed: ${paid.status} ${await paid.text()}`);
const settle = http.getPaymentSettleResponse((n) => paid.headers.get(n));
console.log(settle.success, settle.transaction, await paid.json());
```

## How the agent entry could use it

- **Agent paying for a service / move:** wrap agent HTTP calls with the `@x402/fetch` client as above, holding the agent's Stellar testnet key in the passkey/smart-account signer layer. On a `402`, decode `PAYMENT-REQUIRED`, check `asset`/`payTo`/`amount`/`network` against allowlists (spend controls), sign the auth entry, retry with `PAYMENT-SIGNATURE`, and only treat the response as paid when status is `200` and `PAYMENT-RESPONSE.success === true`. Record `settle.transaction` as the on-chain receipt.
- **Seller charging for an agent action or data:** mount `paymentMiddleware` on the agent HTTP endpoint with the same facilitator config, USDC testnet asset, and `payTo` set to the game/treasury address (needs USDC trustline). For Orbit Duel, this is a viable path for per-request paid agent tools (e.g., paid board-state query or paid match entry) without building custom payment channels; it does **not** replace the game contract's escrow logic and has not been wired into the app yet.
- **Operational requirement:** provision `OZ_API_KEY` for the seller/verifier server (free testnet key), use USDC testnet (custom SAC was rejected by the hosted facilitator), and ensure both payer and payTo have USDC trustlines.
