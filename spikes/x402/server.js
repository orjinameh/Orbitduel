import "dotenv/config";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";

const PORT = Number(process.env.PORT || 4021);
const NETWORK = "stellar:testnet";
const FACILITATOR_URL =
  process.env.FACILITATOR_URL || "https://channels.openzeppelin.com/x402/testnet";
const PAY_TO = process.env.PAY_TO;
const ASSET =
  process.env.ASSET ||
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"; // testnet USDC SAC
const AMOUNT = process.env.AMOUNT || "10000"; // base units (7 decimals)
const OZ_API_KEY = process.env.OZ_API_KEY;

if (!PAY_TO || !ASSET) throw new Error("PAY_TO and ASSET are required");

const facilitatorClient = new HTTPFacilitatorClient({
  url: FACILITATOR_URL,
  createAuthHeaders: async () => {
    const headers = { Authorization: `Bearer ${OZ_API_KEY}` };
    return { verify: headers, settle: headers, supported: headers };
  },
});

const resourceServer = new x402ResourceServer(facilitatorClient).register(
  NETWORK,
  new ExactStellarScheme(),
);

const app = express();

app.get("/", (_req, res) =>
  res.json({
    service: "orbit-duel-x402-spike",
    protectedRoute: "/secret",
    network: NETWORK,
    asset: ASSET,
    amount: AMOUNT,
    payTo: PAY_TO,
    facilitator: FACILITATOR_URL,
  }),
);

app.use(
  paymentMiddleware(
    {
      "GET /secret": {
        accepts: [
          {
            scheme: "exact",
            price: { asset: ASSET, amount: AMOUNT },
            network: NETWORK,
            payTo: PAY_TO,
          },
        ],
        description: "Orbit Duel x402 spike protected content",
        mimeType: "application/json",
      },
    },
    resourceServer,
  ),
);

app.get("/secret", (_req, res) =>
  res.json({ secret: "orbit-duel-x402-spike", paid: true, ts: new Date().toISOString() }),
);

app.listen(PORT, "127.0.0.1", () => {
  console.log(`x402 seller listening on http://127.0.0.1:${PORT}/secret`);
});
