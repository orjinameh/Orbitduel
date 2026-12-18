// Minimal local relayer proxy for the spike.
// Mints an OpenZeppelin Channels testnet API key (GET /gen) and forwards
// { func, auth } / { xdr } submissions to ChannelsClient. Testnet only.
import http from "node:http";
import { ChannelsClient } from "@openzeppelin/relayer-plugin-channels";

const BASE = "https://channels.openzeppelin.com/testnet";
const PORT = Number(process.env.PORT || 8787);
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || "http://localhost:5199";

let apiKeyPromise = null;
async function getApiKey() {
  if (!apiKeyPromise) {
    apiKeyPromise = (async () => {
      const res = await fetch(`${BASE}/gen`);
      const text = await res.text();
      if (!res.ok) throw new Error(`/gen failed ${res.status}: ${text}`);
      try {
        const data = JSON.parse(text);
        const key = data.apiKey || data.api_key || data.key;
        if (typeof key === "string" && key.length > 0) return key.trim();
      } catch {}
      if (text.trim().length > 0) return text.trim();
      throw new Error("/gen returned no key");
    })();
  }
  return apiKeyPromise;
}

async function friendbot(address) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`);
  return res.ok;
}

async function submit(body) {
  const apiKey = await getApiKey();
  const client = new ChannelsClient({ baseUrl: BASE, apiKey });
  const deadline = Date.now() + 5 * 60 * 1000;
  const funded = new Set();
  while (true) {
    try {
      const result = body.xdr
        ? await client.submitTransaction({ xdr: body.xdr })
        : await client.submitSorobanTransaction({ func: body.func, auth: body.auth });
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
        const candidate = message.slice(idx + marker.length).trimStart().slice(0, 56);
        if (/^G[A-Z2-7]{55}$/.test(candidate) && !funded.has(candidate)) {
          funded.add(candidate);
          const ok = await friendbot(candidate);
          console.log(`[relayer] friendbot ${candidate}: ${ok}`);
          continue;
        }
      }
      return { success: false, error: message, errorCode: err?.code || "RELAYER_ERROR" };
    }
  }
}

const server = http.createServer(async (req, res) => {
  const cors = {
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Client-Name, X-Client-Version",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", network: "testnet", service: "spike-local-relayer" }));
    return;
  }
  if (req.method === "POST" && req.url === "/") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400, { ...cors, "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: "Invalid JSON" }));
      return;
    }
    console.log(`[relayer] POST keys=${Object.keys(body).join(",")} bytes=${raw.length}`);
    const out = await submit(body);
    console.log(`[relayer] result success=${out.success} hash=${out.data?.hash || ""} error=${out.error || ""}`);
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify(out));
    return;
  }
  res.writeHead(404, cors);
  res.end("not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[relayer] listening on http://127.0.0.1:${PORT} allow-origin=${ALLOW_ORIGIN}`);
});
