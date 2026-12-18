import "dotenv/config";
import { Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { x402Client, x402HTTPClient } from "@x402/fetch";
import { createEd25519Signer, getNetworkPassphrase } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const NETWORK = "stellar:testnet";
const SERVER_URL = process.env.SERVER_URL || "http://127.0.0.1:4021";
const ENDPOINT_PATH = "/secret";
const STELLAR_RPC_URL = "https://soroban-testnet.stellar.org";

async function main() {
  const privateKey = process.env.STELLAR_PRIVATE_KEY;
  if (!privateKey) throw new Error("STELLAR_PRIVATE_KEY is required");

  const url = new URL(ENDPOINT_PATH, SERVER_URL).toString();
  const signer = createEd25519Signer(privateKey, NETWORK);
  const client = new x402Client()
    .register(
      "stellar:*",
      new ExactStellarScheme(signer, { url: STELLAR_RPC_URL }),
    )
    .setSpendControls({
      allowedAssets: [
        {
          network: "stellar:*",
          asset:
            process.env.ALLOWED_ASSET ||
            "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
          maxAmountPerPayment: process.env.MAX_AMOUNT_ATOMIC || "10000",
        },
      ],
    });
  const httpClient = new x402HTTPClient(client);

  console.log(`Target: ${url}`);
  console.log(`Client address: ${signer.address}`);

  // 1. Unpaid request -> expect 402 with payment requirements
  const firstTry = await fetch(url);
  console.log(`STEP1 unpaid status=${firstTry.status}`);
  const requiredHeader = firstTry.headers.get("payment-required");
  console.log(`STEP1 payment-required header present=${Boolean(requiredHeader)}`);
  if (requiredHeader) {
    const decoded = JSON.parse(Buffer.from(requiredHeader, "base64").toString("utf8"));
    console.log(`STEP1 requirements=${JSON.stringify(decoded.accepts)}`);
  } else {
    console.log(`STEP1 body=${await firstTry.text()}`);
    throw new Error("Expected 402 with PAYMENT-REQUIRED header");
  }

  const paymentRequired = httpClient.getPaymentRequiredResponse((name) =>
    firstTry.headers.get(name),
  );

  // 2. Build signed payment payload (auth entry signed locally; facilitator submits)
  let paymentPayload = await client.createPaymentPayload(paymentRequired);

  // Fee workaround from Stellar quickstart docs for testnet facilitator limits
  if (process.env.APPLY_FEE_WORKAROUND === "1") {
    const networkPassphrase = getNetworkPassphrase(NETWORK);
    const tx = new Transaction(paymentPayload.payload.transaction, networkPassphrase);
    const envelope = tx.toEnvelope();
    if (envelope.type !== "envelopeTypeTx") throw new Error("Expected v1 tx envelope");
    const txExt = envelope.value.tx.ext;
    const sorobanData = txExt.type === "sorobanData" ? txExt.value : undefined;
    if (sorobanData) {
      paymentPayload = {
        ...paymentPayload,
        payload: {
          ...paymentPayload.payload,
          transaction: TransactionBuilder.cloneFrom(tx, {
            fee: "1",
            sorobanData,
            networkPassphrase,
          })
            .build()
            .toXDR(),
        },
      };
    }
  }

  const paymentHeaders = httpClient.encodePaymentSignatureHeader(paymentPayload);
  console.log(`STEP2 signed payment headers=${Object.keys(paymentHeaders).join(",")}`);

  // 3. Retry with payment -> expect 200 + settlement response
  const paidResponse = await fetch(url, { method: "GET", headers: paymentHeaders });
  console.log(`STEP3 paid status=${paidResponse.status}`);
  const text = await paidResponse.text();
  console.log(`STEP3 body=${text}`);
  const settleHeader = paidResponse.headers.get("payment-response");
  if (settleHeader) {
    const settle = JSON.parse(Buffer.from(settleHeader, "base64").toString("utf8"));
    console.log(`STEP3 payment-response=${JSON.stringify(settle)}`);
  } else {
    console.log(`STEP3 payment-response header absent`);
  }
  if (paidResponse.status !== 200) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Client failed:", error);
  process.exit(1);
});
