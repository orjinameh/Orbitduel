// Orbit Duel testnet-only USDC faucet.
//
// Sends a small amount of canonical testnet USDC (SAC) from a funded testnet
// account to a player address (classic G... or smart-account contract C...).
// The faucet secret is server-only: set TESTNET_FAUCET_SECRET in the local
// environment or Vercel project env; it is never sent to the browser or repo.
//
// Env:
//   TESTNET_FAUCET_SECRET        testnet secret key (S...) of a USDC-funded account
//   TESTNET_FAUCET_USDC_AMOUNT   optional decimal amount per request, default "5"
//   TESTNET_FAUCET_MAX_USDC      optional cap per request, default "10"
//   ALLOWED_ORIGINS              optional comma-separated extra origins
import {
	Account,
	Address,
	BASE_FEE,
	Contract,
	Keypair,
	StrKey,
	TransactionBuilder,
	nativeToScVal,
	scValToNative,
	rpc,
} from "@stellar/stellar-sdk";
import { corsHeaders, json, originAllowed, readBody } from "./relayer.mjs";

const RPC_URL = "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const DECIMALS = 7;
const DEFAULT_AMOUNT = "5";
const DEFAULT_MAX = "10";
// Absolute per-request ceiling regardless of env configuration.
const HARD_MAX_UNITS = 10n * 10n ** BigInt(DECIMALS);
const COOLDOWN_MS = 30_000;
// Per-IP and per-session limits: max 3 requests per 10 minutes per IP and
// max 2 per 10 minutes per client-supplied session id.
const RATE_WINDOW_MS = 10 * 60_000;
const IP_MAX_REQUESTS = 3;
const SESSION_MAX_REQUESTS = 2;

const server = new rpc.Server(RPC_URL);
const lastRequest = new Map();
const ipRequests = new Map();
const sessionRequests = new Map();

function clientIp(req) {
	const forwarded = req.headers?.["x-forwarded-for"];
	if (typeof forwarded === "string" && forwarded.trim()) {
		return forwarded.split(",")[0].trim();
	}
	const realIp = req.headers?.["x-real-ip"];
	if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
	return req.socket?.remoteAddress || "unknown";
}

function pruneRateMap(map, now) {
	for (const [key, times] of map) {
		const fresh = times.filter((t) => now - t < RATE_WINDOW_MS);
		if (fresh.length) map.set(key, fresh);
		else map.delete(key);
	}
}

function checkRateLimit(map, key, max, now) {
	const times = (map.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
	if (times.length >= max) return false;
	times.push(now);
	map.set(key, times);
	return true;
}

function parseAmount(value) {
	if (!/^\d+(\.\d+)?$/.test(value)) return null;
	const [whole, frac = ""] = value.split(".");
	if (frac.length > DECIMALS) return null;
	const units = BigInt(whole) * 10n ** BigInt(DECIMALS) +
		BigInt((frac + "0".repeat(DECIMALS)).slice(0, DECIMALS));
	return units > 0n ? units : null;
}

function formatUnits(units) {
	const divisor = 10n ** BigInt(DECIMALS);
	const whole = units / divisor;
	const frac = (units % divisor).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
	return frac ? `${whole}.${frac}` : whole.toString();
}

function isValidAddress(address) {
	return (
		typeof address === "string" &&
		(StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address))
	);
}

async function tokenBalance(asset, address) {
	const contract = new Contract(asset);
	const op = contract.call("balance", new Address(address).toScVal());
	const tx = new TransactionBuilder(
		new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0"),
		{ fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE },
	)
		.addOperation(op)
		.setTimeout(30)
		.build();
	const sim = await server.simulateTransaction(tx);
	if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
	const retval = sim.result?.retval;
	if (!retval) throw new Error("balance simulation returned no result");
	const value = scValToNative(retval);
	if (typeof value === "bigint") return value;
	if (typeof value === "number") return BigInt(value);
	if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
	return 0n;
}

async function sendUsdc(to, units) {
	const secret = process.env.TESTNET_FAUCET_SECRET?.trim();
	if (!secret) {
		throw Object.assign(
			new Error(
				"Testnet USDC faucet is not configured. Set TESTNET_FAUCET_SECRET on the server (testnet only), or fund this address with testnet USDC from a faucet/DEX.",
			),
			{ status: 503, code: "FAUCET_NOT_CONFIGURED" },
		);
	}
	let faucet;
	try {
		faucet = Keypair.fromSecret(secret);
	} catch {
		throw Object.assign(new Error("TESTNET_FAUCET_SECRET is not a valid Stellar secret key"), {
			status: 500,
			code: "FAUCET_BAD_SECRET",
		});
	}
	const faucetAddress = faucet.publicKey();
	const balance = await tokenBalance(USDC_SAC, faucetAddress);
	if (balance < units) {
		throw Object.assign(
			new Error(
				`Testnet USDC faucet account ${faucetAddress.slice(0, 6)}…${faucetAddress.slice(-4)} has ${formatUnits(balance)} USDC, needs ${formatUnits(units)} USDC. Fund it from the Circle testnet faucet or DEX.`,
			),
			{ status: 503, code: "FAUCET_EMPTY" },
		);
	}

	const contract = new Contract(USDC_SAC);
	const op = contract.call(
		"transfer",
		new Address(faucetAddress).toScVal(),
		new Address(to).toScVal(),
		nativeToScVal(units, { type: "i128" }),
	);
	const account = await server.getAccount(faucetAddress);
	const tx = new TransactionBuilder(account, {
		fee: BASE_FEE,
		networkPassphrase: NETWORK_PASSPHRASE,
	})
		.addOperation(op)
		.setTimeout(60)
		.build();
	const sim = await server.simulateTransaction(tx);
	if (rpc.Api.isSimulationError(sim)) {
		throw Object.assign(new Error(`USDC transfer simulation failed: ${sim.error}`), {
			status: 502,
			code: "FAUCET_SIMULATION_FAILED",
		});
	}
	const assembled = rpc.assembleTransaction(tx, sim).build();
	assembled.sign(faucet);
	const sent = await server.sendTransaction(assembled);
	if (sent.status === "ERROR") {
		throw Object.assign(new Error("USDC transfer submission failed"), {
			status: 502,
			code: "FAUCET_SUBMIT_FAILED",
		});
	}
	const hash = sent.hash;
	let result = await server.getTransaction(hash);
	const deadline = Date.now() + 45_000;
	while (result.status === "NOT_FOUND" && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 1000));
		result = await server.getTransaction(hash);
	}
	if (result.status !== "SUCCESS") {
		throw Object.assign(
			new Error(`USDC transfer did not succeed (status ${result.status})`),
			{ status: 502, code: "FAUCET_TX_FAILED", hash },
		);
	}
	return {
		success: true,
		hash,
		to,
		asset: USDC_SAC,
		amount: units.toString(),
		amountDisplay: formatUnits(units),
	};
}

export async function handleFaucet(req, res) {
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
			{
				status: "ok",
				network: "testnet",
				service: "orbit-duel-usdc-faucet",
				asset: USDC_SAC,
				configured: Boolean(process.env.TESTNET_FAUCET_SECRET?.trim()),
				defaultAmount: process.env.TESTNET_FAUCET_USDC_AMOUNT || DEFAULT_AMOUNT,
				maxAmount: formatUnits(HARD_MAX_UNITS),
				rateLimit: {
					perIp: `${IP_MAX_REQUESTS} requests / ${RATE_WINDOW_MS / 60000} min`,
					perSession: `${SESSION_MAX_REQUESTS} requests / ${RATE_WINDOW_MS / 60000} min`,
					perAddressCooldownSeconds: COOLDOWN_MS / 1000,
				},
			},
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
		body = JSON.parse(await readBody(req));
	} catch (err) {
		json(res, 400, { success: false, error: err instanceof Error ? err.message : "Invalid JSON" }, cors);
		return;
	}
	const to = body?.address;
	if (!isValidAddress(to)) {
		json(res, 400, { success: false, error: "address must be a Stellar G... or C... testnet address" }, cors);
		return;
	}
	const amountText = process.env.TESTNET_FAUCET_USDC_AMOUNT || DEFAULT_AMOUNT;
	const maxText = process.env.TESTNET_FAUCET_MAX_USDC || DEFAULT_MAX;
	const units = parseAmount(amountText);
	const configuredMax = parseAmount(maxText);
	if (
		!units ||
		!configuredMax ||
		units > configuredMax ||
		configuredMax > HARD_MAX_UNITS ||
		units > HARD_MAX_UNITS
	) {
		json(
			res,
			500,
			{
				success: false,
				error: `Faucet amount env is invalid or exceeds the ${formatUnits(HARD_MAX_UNITS)} USDC per-request cap`,
			},
			cors,
		);
		return;
	}
	const now = Date.now();
	const ip = clientIp(req);
	const sessionRaw =
		(typeof req.headers?.["x-orbit-session"] === "string"
			? req.headers["x-orbit-session"]
			: body?.sessionId) || "";
	const session =
		typeof sessionRaw === "string" && sessionRaw.trim()
			? sessionRaw.trim().slice(0, 128)
			: null;
	pruneRateMap(ipRequests, now);
	pruneRateMap(sessionRequests, now);
	if (!checkRateLimit(ipRequests, ip, IP_MAX_REQUESTS, now)) {
		json(
			res,
			429,
			{
				success: false,
				error: "Faucet rate limit reached for this IP. Try again later.",
			},
			cors,
		);
		return;
	}
	if (session && !checkRateLimit(sessionRequests, session, SESSION_MAX_REQUESTS, now)) {
		json(
			res,
			429,
			{
				success: false,
				error: "Faucet rate limit reached for this session. Try again later.",
			},
			cors,
		);
		return;
	}
	const previous = lastRequest.get(to) ?? 0;
	if (now - previous < COOLDOWN_MS) {
		json(res, 429, { success: false, error: "Faucet cooldown: try again in a few seconds" }, cors);
		return;
	}
	lastRequest.set(to, now);
	try {
		const out = await sendUsdc(to, units);
		json(res, 200, out, cors);
	} catch (err) {
		const status = err?.status || 502;
		json(
			res,
			status,
			{
				success: false,
				error: err instanceof Error ? err.message : "Faucet error",
				errorCode: err?.code || "FAUCET_ERROR",
				...(err?.hash ? { hash: err.hash } : {}),
			},
			cors,
		);
	}
}

export default handleFaucet;
