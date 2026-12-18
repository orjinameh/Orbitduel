// Orbit Duel server-side x402 paywall (Stellar testnet, canonical USDC).
//
// Wraps a POST route with x402 v2 "exact" payment verification/settlement via
// the OpenZeppelin hosted testnet facilitator. This is the same facilitator
// setup verified in spikes/x402/REPORT.md (HTTP 402 -> signed payment ->
// PAYMENT-RESPONSE with a real Stellar testnet settlement tx).
//
// Env:
//   OZ_API_KEY              facilitator/Channels key; if absent the server
//                           mints a temporary testnet key via /testnet/gen
//   CHANNELS_BASE_URL       defaults to https://channels.openzeppelin.com/testnet
//   X402_FACILITATOR_URL    defaults to ${CHANNELS_BASE_URL}/x402/testnet
//   X402_AGENT_ENTRY_AMOUNT atomic USDC amount for agent match entry
//                           (7 decimals; default 10000 = 0.001 USDC)
//   X402_AGENT_PAY_TO       payee address (default: the agent wallet)
//
// The hosted facilitator requires canonical testnet USDC
// (CBIELTK6...DAMA); a custom SAC was rejected as unsupported_asset in the
// spike, so the asset is intentionally fixed here.
import { HTTPFacilitatorClient, x402HTTPResourceServer, x402ResourceServer } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { json, readBody } from "./relayer.mjs";

export const X402_NETWORK = "stellar:testnet";
export const X402_USDC_SAC =
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const DEFAULT_X402_AMOUNT = "10000"; // 0.001 USDC

function channelsBase() {
  return (
    process.env.CHANNELS_BASE_URL || "https://channels.openzeppelin.com/testnet"
  ).replace(/\/+$/, "");
}

function facilitatorUrl() {
  const fromEnv = process.env.X402_FACILITATOR_URL?.trim();
  if (fromEnv) return fromEnv;
  // CHANNELS_BASE_URL defaults to https://channels.openzeppelin.com/testnet,
  // while the x402 facilitator lives at /x402/testnet on the same host.
  const root = channelsBase().replace(/\/testnet$/, "");
  return `${root}/x402/testnet`;
}

export function x402Amount() {
  const raw = process.env.X402_AGENT_ENTRY_AMOUNT?.trim();
  return raw && /^\d+$/.test(raw) && raw !== "0" ? raw : DEFAULT_X402_AMOUNT;
}

let apiKeyPromise = null;
async function getOZApiKey() {
  const fromEnv = process.env.OZ_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  if (!apiKeyPromise) {
    apiKeyPromise = (async () => {
      const res = await fetch(`${channelsBase()}/gen`);
      const text = await res.text();
      if (!res.ok) {
        throw new Error(
          `Facilitator key /gen failed ${res.status}: ${text.slice(0, 200)}`,
        );
      }
      try {
        const data = JSON.parse(text);
        const key = data.apiKey || data.api_key || data.key;
        if (typeof key === "string" && key.length > 0) return key.trim();
      } catch {
        // plain-text key response
      }
      if (text.trim().length > 0) return text.trim();
      throw new Error("Facilitator key /gen returned no key");
    })().catch((err) => {
      apiKeyPromise = null;
      throw err;
    });
  }
  return apiKeyPromise;
}

let serverCache = null;

function buildHttpServer(payTo, amount) {
  const key = `${facilitatorUrl()}|${payTo}|${amount}`;
  if (serverCache && serverCache.key === key) return serverCache.promise;

  const promise = (async () => {
    const facilitator = new HTTPFacilitatorClient({
      url: facilitatorUrl(),
      createAuthHeaders: async () => {
        const apiKey = await getOZApiKey();
        const headers = { Authorization: `Bearer ${apiKey}` };
        return { verify: headers, settle: headers, supported: headers };
      },
    });
    const resourceServer = new x402ResourceServer(facilitator).register(
      X402_NETWORK,
      new ExactStellarScheme(),
    );
    const httpServer = new x402HTTPResourceServer(resourceServer, {
      [`POST /api/agent/start`]: {
        accepts: [
          {
            scheme: "exact",
            price: { asset: X402_USDC_SAC, amount },
            network: X402_NETWORK,
            payTo,
          },
        ],
        description:
          "Orbit Duel agent match entry (Commander Nova) — x402 paid entry",
        mimeType: "application/json",
        serviceName: "orbit-duel-agent",
        unpaidResponseBody: async () => ({
          contentType: "application/json",
          body: {
            success: false,
            error: "Payment required: x402 entry fee for Commander Nova match",
            errorCode: "X402_PAYMENT_REQUIRED",
            network: X402_NETWORK,
            asset: X402_USDC_SAC,
            amount,
            payTo,
          },
        }),
      },
    });
    await httpServer.initialize();
    return httpServer;
  })().catch((err) => {
    if (serverCache && serverCache.promise === promise) serverCache = null;
    throw err;
  });

  serverCache = { key, promise };
  return promise;
}

function headerValue(req, name) {
  const v = req.headers?.[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

function requestUrl(req, path) {
  const proto =
    headerValue(req, "x-forwarded-proto") ||
    (req.socket?.encrypted ? "https" : "http");
  const host = headerValue(req, "host") || "localhost";
  const original = req.originalUrl || req.url || path;
  const urlPath = original.split("?")[0] || path;
  return {
    url: `${proto}://${host}${original.startsWith("/") ? original : `/${original}`}`,
    path: urlPath === "/" ? path : urlPath,
  };
}

function writeInstructions(res, instructions, cors) {
  const headers = {
    ...cors,
    ...(instructions.headers || {}),
  };
  const body = instructions.body;
  if (instructions.isHtml || typeof body === "string") {
    res.writeHead(instructions.status, headers);
    res.end(typeof body === "string" ? body : "");
    return;
  }
  json(res, instructions.status, body ?? {}, headers);
}

// Adds CORS headers needed for the browser x402 client to read the 402
// challenge and the PAYMENT-RESPONSE settlement receipt.
export function x402CorsHeaders(baseCors) {
  return {
    ...baseCors,
    "Access-Control-Allow-Headers":
      "Content-Type, Payment-Signature, X-Payment, X-Client-Name, X-Client-Version",
    "Access-Control-Expose-Headers":
      "PAYMENT-REQUIRED, PAYMENT-RESPONSE, PAYMENT-SIGNATURE, X-PAYMENT-RESPONSE",
  };
}

/**
 * Runs an x402-paid POST route.
 *
 * `handler(body)` returns `{ status, body }`; settlement happens only when the
 * handler succeeds (authorization flow). The settlement tx hash is returned to
 * the client in the PAYMENT-RESPONSE header.
 */
export async function runX402Post({
  req,
  res,
  path,
  cors,
  payTo,
  amount,
  handler,
}) {
  const paidCors = x402CorsHeaders(cors);
  let raw = "";
  try {
    raw = await readBody(req);
  } catch (err) {
    json(
      res,
      413,
      {
        success: false,
        error: err instanceof Error ? err.message : "Invalid request body",
      },
      paidCors,
    );
    return;
  }
  let parsedBody = {};
  if (raw.trim().length > 0) {
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      json(
        res,
        400,
        { success: false, error: "Invalid JSON body" },
        paidCors,
      );
      return;
    }
  }

  let httpServer;
  try {
    httpServer = await buildHttpServer(payTo, amount);
  } catch (err) {
    json(
      res,
      502,
      {
        success: false,
        error: `x402 facilitator unavailable: ${err instanceof Error ? err.message : String(err)}`,
        errorCode: "X402_FACILITATOR_UNAVAILABLE",
      },
      paidCors,
    );
    return;
  }

  const { url, path: urlPath } = requestUrl(req, path);
  const adapter = {
    getHeader: (name) => headerValue(req, name),
    getMethod: () => req.method || "POST",
    getPath: () => urlPath,
    getUrl: () => url,
    getAcceptHeader: () => headerValue(req, "accept") || "",
    getUserAgent: () => headerValue(req, "user-agent") || "",
    getQueryParams: () => {
      const u = new URL(url);
      return Object.fromEntries(u.searchParams.entries());
    },
    getQueryParam: (name) => new URL(url).searchParams.get(name) ?? undefined,
    getBody: () => parsedBody,
  };
  const context = {
    adapter,
    path: urlPath,
    decodedPath: (() => {
      try {
        return decodeURIComponent(urlPath);
      } catch {
        return urlPath;
      }
    })(),
    method: req.method || "POST",
    paymentHeader:
      adapter.getHeader("payment-signature") ||
      adapter.getHeader("x-payment") ||
      undefined,
  };

  let result;
  try {
    result = await httpServer.processHTTPRequest(context);
  } catch (err) {
    json(
      res,
      502,
      {
        success: false,
        error: `x402 verify error: ${err instanceof Error ? err.message : String(err)}`,
        errorCode: "X402_VERIFY_FAILED",
      },
      paidCors,
    );
    return;
  }

  if (result.type === "payment-error") {
    writeInstructions(res, result.response, paidCors);
    return;
  }
  if (result.type === "no-payment-required") {
    json(
      res,
      404,
      { success: false, error: "Route is not x402-protected" },
      paidCors,
    );
    return;
  }

  const {
    cancellationDispatcher,
    paymentPayload,
    paymentRequirements,
    declaredExtensions,
  } = result;

  let handlerResult;
  try {
    handlerResult = await handler(parsedBody);
  } catch (err) {
    try {
      await cancellationDispatcher?.cancel?.({
        reason: "handler_threw",
        error: err instanceof Error ? err : new Error(String(err)),
      });
    } catch {
      // best-effort cancellation
    }
    json(
      res,
      500,
      {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
      paidCors,
    );
    return;
  }

  if (handlerResult.status >= 400) {
    try {
      await cancellationDispatcher?.cancel?.({
        reason: "handler_failed",
        responseStatus: handlerResult.status,
      });
    } catch {
      // best-effort cancellation
    }
    json(res, handlerResult.status, handlerResult.body, paidCors);
    return;
  }

  const responseBody = JSON.stringify(handlerResult.body ?? {});
  const responseHeaders = { "Content-Type": "application/json" };
  let settle;
  try {
    settle = await httpServer.processSettlement(
      paymentPayload,
      paymentRequirements,
      declaredExtensions,
      {
        request: context,
        responseBody: Buffer.from(responseBody),
        responseHeaders,
      },
    );
  } catch (err) {
    json(
      res,
      402,
      {
        success: false,
        error: `x402 settlement error: ${err instanceof Error ? err.message : String(err)}`,
        errorCode: "X402_SETTLEMENT_FAILED",
      },
      paidCors,
    );
    return;
  }

  if (!settle.success) {
    writeInstructions(res, settle.response, paidCors);
    return;
  }

  res.writeHead(handlerResult.status, {
    ...paidCors,
    "Content-Type": "application/json",
    ...settle.headers,
  });
  res.end(responseBody);
}
