// Orbit Duel server-side relayer proxy (Stellar testnet only).
//
// The browser never sees the OpenZeppelin Channels API key. It posts
// `{ func, auth }` or `{ xdr }` here (same shape the Smart Account Kit
// RelayerClient uses), and this handler forwards the submission to Channels.
//
// Env:
//   OZ_API_KEY          optional Channels testnet API key. If absent, a
//                       testnet key is minted via GET /gen (like the spike).
//   CHANNELS_BASE_URL   optional, defaults to the testnet Channels endpoint.
//   ALLOWED_ORIGINS     optional comma-separated extra origins. Same-origin
//                       requests (Origin host === request Host) and local dev
//                       origins are always allowed.
import { ChannelsClient } from "@openzeppelin/relayer-plugin-channels";

const DEFAULT_BASE = "https://channels.openzeppelin.com/testnet";
const MAX_BODY_BYTES = 512 * 1024;
const LOCAL_ORIGINS = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:5180",
  "http://localhost:5180",
];

const extraOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function baseUrl() {
  return (process.env.CHANNELS_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
}

let apiKeyPromise = null;
async function getApiKey() {
  const fromEnv = process.env.OZ_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  if (!apiKeyPromise) {
    apiKeyPromise = (async () => {
      const res = await fetch(`${baseUrl()}/gen`);
      const text = await res.text();
      if (!res.ok) throw new Error(`Channels /gen failed ${res.status}: ${text}`);
      try {
        const data = JSON.parse(text);
        const key = data.apiKey || data.api_key || data.key;
        if (typeof key === "string" && key.length > 0) return key.trim();
      } catch {
        // plain-text key response
      }
      if (text.trim().length > 0) return text.trim();
      throw new Error("Channels /gen returned no key");
    })().catch((err) => {
      apiKeyPromise = null;
      throw err;
    });
  }
  return apiKeyPromise;
}

async function friendbot(address) {
  try {
    const res = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
    );
    return res.ok;
  } catch {
    return false;
  }
}

export function originAllowed(req) {
  const origin = req.headers.origin;
  // Non-browser callers (health checks, curl) do not send Origin.
  if (!origin) return true;
  const host = req.headers.host;
  if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
    return true;
  }
  if (LOCAL_ORIGINS.includes(origin)) return true;
  if (extraOrigins.includes(origin)) return true;
  // Vercel preview/prod deployments have dynamic hosts; allow same-site
  // Vercel preview origins only when explicitly configured.
  return false;
}

export function corsHeaders(req) {
  const origin = req.headers.origin;
  const allowed = origin && originAllowed(req) ? origin : null;
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": allowed } : {}),
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, X-Client-Name, X-Client-Version",
    Vary: "Origin",
  };
}

export function json(res, status, body, headers) {
  res.writeHead(status, { ...headers, "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function validateBody(body) {
  if (!body || typeof body !== "object") return "Invalid JSON body";
  if (typeof body.xdr === "string" && body.xdr.length > 0) return null;
  if (typeof body.func === "string" && body.func.length > 0) {
    if (!Array.isArray(body.auth)) return "auth must be an array";
    if (body.auth.length > 32) return "too many auth entries";
    if (!body.auth.every((a) => typeof a === "string")) {
      return "auth entries must be base64 strings";
    }
    return null;
  }
  return "body must contain { func, auth } or { xdr }";
}

async function submit(body) {
  const apiKey = await getApiKey();
  const client = new ChannelsClient({ baseUrl: baseUrl(), apiKey });
  const deadline = Date.now() + 5 * 60 * 1000;
  const funded = new Set();
  for (;;) {
    try {
      const result = body.xdr
        ? await client.submitTransaction({ xdr: body.xdr })
        : await client.submitSorobanTransaction({
            func: body.func,
            auth: body.auth,
          });
      return {
        success: true,
        data: {
          transactionId: result.transactionId,
          hash: result.hash,
          status: result.status,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const marker = "Account not found:";
      const idx = message.indexOf(marker);
      if (idx >= 0 && Date.now() < deadline) {
        const candidate = message
          .slice(idx + marker.length)
          .trimStart()
          .slice(0, 56);
        if (/^G[A-Z2-7]{55}$/.test(candidate) && !funded.has(candidate)) {
          funded.add(candidate);
          const ok = await friendbot(candidate);
          console.log(`[relayer] friendbot ${candidate}: ${ok}`);
          continue;
        }
      }
      return {
        success: false,
        error: message,
        errorCode: err?.code || "RELAYER_ERROR",
      };
    }
  }
}

export async function handleRelayer(req, res) {
  const cors = corsHeaders(req);
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  if (!originAllowed(req)) {
    json(res, 403, { success: false, error: "Origin is not allowed" }, cors);
    return;
  }
  if (req.method === "GET") {
    json(
      res,
      200,
      { status: "ok", network: "testnet", service: "orbit-duel-relayer" },
      cors,
    );
    return;
  }
  if (req.method !== "POST") {
    json(res, 405, { success: false, error: "Method not allowed" }, cors);
    return;
  }
  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw);
  } catch (err) {
    json(
      res,
      400,
      {
        success: false,
        error: err instanceof Error ? err.message : "Invalid JSON",
      },
      cors,
    );
    return;
  }
  const invalid = validateBody(body);
  if (invalid) {
    json(res, 400, { success: false, error: invalid }, cors);
    return;
  }
  try {
    const out = await submit(body);
    json(res, 200, out, cors);
  } catch (err) {
    json(
      res,
      502,
      {
        success: false,
        error: err instanceof Error ? err.message : "Relayer error",
        errorCode: "RELAYER_ERROR",
      },
      cors,
    );
  }
}

export default handleRelayer;
