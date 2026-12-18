// Orbit Duel — real testnet AI agent service (Commander Nova).
//
// The agent is a real Stellar testnet player with its own keypair (AGENT_SECRET,
// server-only env). It creates or joins a game-contract match, escrows the same
// stake, commits a SHA-256 Merkle board root, answers shots with real Merkle
// openings, fires using a probability-map strategy, reveals at game end, and
// receives winnings in its own wallet. Boards/salts are derived deterministically
// from a server secret + match id, so the agent is stateless across Vercel
// serverless invocations (no board secret ever reaches the browser).
//
// Env:
//   AGENT_SECRET         testnet secret key (S...) for Commander Nova (required)
//   AGENT_PERSONA        optional default persona: cautious|aggressive|bluffer
//   AGENT_NAME           optional display name (default "Commander Nova")
//   AGENT_BOARD_SECRET   optional extra server secret mixed into board/salt derivation
//   ALLOWED_ORIGINS      optional comma-separated extra origins (shared with relayer)
import { createHmac, randomInt } from "node:crypto";
import {
	Account,
	Address,
	BASE_FEE,
	Contract,
	Keypair,
	StrKey,
	TransactionBuilder,
	scValToNative,
	xdr,
	rpc,
} from "@stellar/stellar-sdk";
import { KeypairSigner } from "@stellar/stellar-sdk/contract";
import {
	boardBytes,
	buildBoard,
	GRID,
	merklePath,
	saltsBytes,
} from "../scripts/lib/board.mjs";
import { Client as GameClient } from "./gameClient.mjs";
import { corsHeaders, json, originAllowed, readBody } from "./relayer.mjs";
import {
	runX402Post,
	x402Amount,
	x402CorsHeaders,
	X402_NETWORK,
	X402_USDC_SAC,
} from "./x402.mjs";

const RPC_URL = "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const GAME_CONTRACT_ID =
	"CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2";
const USDC_SAC =
	"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_SAC =
	"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const DECIMALS = 7;
const CELLS = 36;
const ASSET_SACS = { USDC: USDC_SAC, XLM: XLM_SAC };

const rpcServer = new rpc.Server(RPC_URL);

export const PERSONAS = {
	cautious: {
		id: "cautious",
		label: "Cautious",
		blurb: "Checkerboard hunt, probability map after first hit, polite taunts.",
		lines: {
			challenge: [
				"Good luck, commander. I'll keep my shots methodical.",
				"May the fairest commitment win. I'm ready when you are.",
				"I've checked my fleet twice. Shall we begin?",
			],
			hit: [
				"A clean hit. My apologies in advance.",
				"The probability map was right. Again.",
				"Hit confirmed. I do hope that wasn't your favorite ship.",
			],
			miss: [
				"A miss — the sea keeps its secrets.",
				"No contact. I'll adjust the search grid.",
				"Just water. The next one will be better.",
			],
			hit_taken: [
				"You found one of my ships. Well aimed.",
				"Direct hit on my fleet. Fair play.",
				"Ouch. That one hurt, I admit.",
			],
			miss_taken: [
				"Only water on my side. I'll take the luck.",
				"Your shot splashed. My fleet is intact.",
				"Close, but the sea swallowed that one.",
			],
			reveal: [
				"Revealing my fleet and salts now. Everything should verify.",
				"My board is committed and honest — let's settle up.",
			],
			win: [
				"Good game. Your fleet was committed fairly.",
				"A well-fought match. The pot is appreciated.",
			],
			loss: [
				"Well played, commander. You earned that pot.",
				"Congratulations. Your shooting was sharper today.",
			],
		},
	},
	aggressive: {
		id: "aggressive",
		label: "Aggressive",
		blurb: "Finishes ships fast, probability-map focus fire, smug taunts.",
		lines: {
			challenge: [
				"Hope your fleet is insured, commander.",
				"Let's see how fast I can sink you.",
				"I don't miss twice. Usually.",
			],
			hit: [
				"Boom. Another one down.",
				"That's a hit — keep up, commander.",
				"Direct hit. You're running out of ocean.",
			],
			miss: [
				"Just warming up.",
				"A splash. I'm lulling you into false confidence.",
				"Water. Next shot is personal.",
			],
			hit_taken: [
				"Lucky shot. Won't happen twice.",
				"You got one. I'm still going to win.",
				"Hit on me? Rude. Now I'm motivated.",
			],
			miss_taken: [
				"Missed me. Try aiming at the ships.",
				"Splash on my waters. The sea thanks you.",
				"Is that your best shot?",
			],
			reveal: [
				"Reveal time. Let's see who actually played better.",
				"Here's my board. No tricks, just a better aim.",
			],
			win: [
				"Easy pot. Thanks for the USDC.",
				"Good game — I'd say rematch, but I like winning.",
			],
			loss: [
				"Enjoy it while it lasts.",
				"You got me this time. Rematch?",
			],
		},
	},
	bluffer: {
		id: "bluffer",
		label: "Bluffer",
		blurb: "Unpredictable openings, dramatic reactions, chaotic energy.",
		lines: {
			challenge: [
				"The ocean is mine, commander — or is it?",
				"Everything you're about to see is a bluff. Probably.",
				"I have a plan. It may or may not involve random guessing.",
			],
			hit: [
				"Ha! The sea betrays you!",
				"Exactly as I planned... probably.",
				"Boom! Even I'm surprised that worked.",
			],
			miss: [
				"Exactly as I planned... probably.",
				"A strategic splash. Very strategic.",
				"I was just testing the water temperature.",
			],
			hit_taken: [
				"Impossible! That cell was a decoy!",
				"You hit me? This was not in the script!",
				"A dramatic turn of events. The plot thickens.",
			],
			miss_taken: [
				"Ha! You fell for the oldest trick in the ocean.",
				"Splash! The suspense is unbearable.",
				"Missed me — the bluff is working.",
			],
			reveal: [
				"Behold my fleet! The reveal is the real bluff... or not.",
				"Time for the grand finale. Let's settle this.",
			],
			win: [
				"The pot is mine! All according to the script!",
				"Victory! Was it skill or chaos? You'll never know.",
			],
			loss: [
				"A masterful bluff... by you.",
				"Defeated! I blame the ocean. And my random shots.",
			],
		},
	},
};

function personaOf(id) {
	const key = String(id || process.env.AGENT_PERSONA || "cautious").trim().toLowerCase();
	return PERSONAS[key] ?? PERSONAS.cautious;
}

function pickLine(persona, event, seed = 0) {
	const lines = persona.lines[event] ?? persona.lines.challenge;
	return lines[Math.abs(Math.floor(seed)) % lines.length];
}

const lastTauntByMatch = new Map();

function taunt(persona, event, seed = 0, matchKey = null) {
	const lines = persona.lines[event] ?? persona.lines.challenge;
	let line = pickLine(persona, event, seed);
	if (matchKey && lines.length > 1 && lastTauntByMatch.get(matchKey) === line) {
		line = pickLine(persona, event, seed + 1);
	}
	if (matchKey) lastTauntByMatch.set(matchKey, line);
	return line;
}

function isValidAddress(address) {
	return (
		typeof address === "string" &&
		(StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address))
	);
}

export function parseAmount(value) {
	const text = String(value ?? "").trim();
	if (!/^\d+(\.\d+)?$/.test(text)) return null;
	const [whole, frac = ""] = text.split(".");
	if (frac.length > DECIMALS) return null;
	const units =
		BigInt(whole) * 10n ** BigInt(DECIMALS) +
		BigInt((frac + "0".repeat(DECIMALS)).slice(0, DECIMALS));
	return units > 0n ? units : null;
}

export function formatUnits(units) {
	const divisor = 10n ** BigInt(DECIMALS);
	const whole = units / divisor;
	const frac = (units % divisor)
		.toString()
		.padStart(DECIMALS, "0")
		.replace(/0+$/, "");
	return frac ? `${whole}.${frac}` : whole.toString();
}

export function coordLabel(idx) {
	return `${String.fromCharCode(65 + (idx % GRID))}${Math.floor(idx / GRID) + 1}`;
}

// ---------- agent identity / client ----------

function getAgentConfig() {
	const secret = process.env.AGENT_SECRET?.trim();
	if (!secret) return null;
	let keypair;
	try {
		keypair = Keypair.fromSecret(secret);
	} catch {
		return null;
	}
	const address = keypair.publicKey();
	const name = process.env.AGENT_NAME?.trim() || "Commander Nova";
	return { keypair, address, name, secret };
}

function requireAgent() {
	const config = getAgentConfig();
	if (!config) {
		const err = new Error(
			"Agent wallet is not configured. Set AGENT_SECRET (testnet-only secret key) on the server; never expose it to the browser.",
		);
		err.status = 503;
		err.code = "AGENT_NOT_CONFIGURED";
		throw err;
	}
	return config;
}

const clientCache = new Map();
function agentClient(config) {
	let cached = clientCache.get(config.address);
	if (!cached) {
		const signer = new KeypairSigner(config.keypair, NETWORK_PASSPHRASE);
		cached = new GameClient({
			contractId: GAME_CONTRACT_ID,
			networkPassphrase: NETWORK_PASSPHRASE,
			rpcUrl: RPC_URL,
			publicKey: config.address,
			signTransaction: signer,
			signAuthEntry: signer,
		});
		clientCache.set(config.address, cached);
	}
	return cached;
}

export async function submitTx(tx) {
	try {
		const sent = await tx.signAndSend();
		const hash =
			sent.sendTransactionResponse?.hash ??
			sent.getTransactionResponse?.txHash;
		const status = sent.getTransactionResponse?.status;
		if (status !== "SUCCESS") {
			return {
				success: false,
				hash,
				error: `Transaction ${status ?? "failed"}`,
			};
		}
		return { success: true, hash };
	} catch (err) {
		return {
			success: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

export async function getTokenBalance(assetContract, address) {
	try {
		const contract = new Contract(assetContract);
		const op = contract.call("balance", new Address(address).toScVal());
		const tx = new TransactionBuilder(
			new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0"),
			{ fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE },
		)
			.addOperation(op)
			.setTimeout(30)
			.build();
		const sim = await rpcServer.simulateTransaction(tx);
		if (rpc.Api.isSimulationError(sim)) return 0n;
		const retval = sim.result?.retval;
		if (!retval) return 0n;
		const value = scValToNative(retval);
		if (typeof value === "bigint") return value;
		if (typeof value === "number") return BigInt(value);
		if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
		return 0n;
	} catch {
		return 0n;
	}
}

// ---------- deterministic hidden board (server secret + match id) ----------

function boardSecret(config) {
	return (
		process.env.AGENT_BOARD_SECRET?.trim() ||
		process.env.AGENT_SECRET?.trim() ||
		config.secret
	);
}

function hmac(key, message) {
	return createHmac("sha256", key).update(message).digest();
}

function placements(len) {
	const out = [];
	for (let y = 0; y < GRID; y++) {
		for (let x = 0; x < GRID; x++) {
			if (x + len <= GRID) {
				const cells = [];
				for (let k = 0; k < len; k++) cells.push(y * GRID + x + k);
				out.push(cells);
			}
			if (y + len <= GRID) {
				const cells = [];
				for (let k = 0; k < len; k++) cells.push((y + k) * GRID + x);
				out.push(cells);
			}
		}
	}
	return out;
}

export function deriveBoardFromSecret(secret, matchId, prefix = "orbit-agent-board") {
	const key = secret;
	const id = matchId.toString();
	const salts = [];
	for (let i = 0; i < 64; i++) {
		salts.push(hmac(key, `${prefix}:${id}:salt:${i}`));
	}
	// Deterministic PRNG bytes from HMAC counter stream.
	let counter = 0;
	let block = hmac(key, `${prefix}:${id}:fleet:${counter}`);
	let pos = 0;
	const nextByte = () => {
		if (pos >= block.length) {
			counter += 1;
			block = hmac(key, `${prefix}:${id}:fleet:${counter}`);
			pos = 0;
		}
		return block[pos++];
	};
	const lengths = [3, 2, 2];
	let cells = null;
	for (let attempt = 0; attempt < 200 && !cells; attempt++) {
		const occupied = new Set();
		const candidate = Array(CELLS).fill(0);
		let ok = true;
		for (const len of lengths) {
			let placed = false;
			for (let tries = 0; tries < 200; tries++) {
				const vertical = nextByte() % 2 === 1;
				const x =
					vertical
						? nextByte() % GRID
						: nextByte() % (GRID - len + 1);
				const y =
					vertical
						? nextByte() % (GRID - len + 1)
						: nextByte() % GRID;
				const shipCells = [];
				for (let k = 0; k < len; k++) {
					shipCells.push(vertical ? (y + k) * GRID + x : y * GRID + x + k);
				}
				if (shipCells.some((c) => occupied.has(c))) continue;
				shipCells.forEach((c) => {
					occupied.add(c);
					candidate[c] = 1;
				});
				placed = true;
				break;
			}
			if (!placed) {
				ok = false;
				break;
			}
		}
		if (ok) cells = candidate;
	}
	if (!cells) {
		// Extremely unlikely fallback; still a legal fleet.
		cells = Array(CELLS).fill(0);
		[0, 1, 2, 14, 15, 28, 34].forEach((c) => (cells[c] = 1));
	}
	return buildBoard(cells, { salts });
}

function deriveBoard(matchId) {
	const config = requireAgent();
	return deriveBoardFromSecret(boardSecret(config), matchId);
}

// ---------- probability-map Battleship strategy ----------

let layoutCache = null;
function getLayouts() {
	if (layoutCache) return layoutCache;
	const p3 = placements(3);
	const p2 = placements(2);
	const layouts = [];
	for (const a of p3) {
		const usedA = new Set(a);
		for (let i = 0; i < p2.length; i++) {
			const b = p2[i];
			if (b.some((c) => usedA.has(c))) continue;
			const usedAB = new Set([...a, ...b]);
			for (let j = i + 1; j < p2.length; j++) {
				const c = p2[j];
				if (c.some((x) => usedAB.has(x))) continue;
				const cells = [...a, ...b, ...c];
				let mask = 0;
				for (const idx of cells) mask |= 2 ** idx;
				layouts.push({ cells, mask });
			}
		}
	}
	layoutCache = layouts;
	return layouts;
}

function knownFromMoves(state, attackerAddress) {
	const known = new Int8Array(CELLS).fill(-1);
	let hitMask = 0;
	let missMask = 0;
	for (const mv of state.moves ?? []) {
		if (mv.attacker !== attackerAddress) continue;
		const idx = Number(mv.y) * GRID + Number(mv.x);
		if (idx < 0 || idx >= CELLS) continue;
		const hit = Number(mv.result) === 1;
		known[idx] = hit ? 1 : 0;
		if (hit) hitMask |= 2 ** idx;
		else missMask |= 2 ** idx;
	}
	return { known, hitMask, missMask };
}

export function chooseShot(state, attackerAddress, personaId) {
	const persona = personaOf(personaId);
	const { known, hitMask, missMask } = knownFromMoves(state, attackerAddress);
	const counts = new Float64Array(CELLS);
	const layouts = getLayouts();
	for (const layout of layouts) {
		if ((layout.mask & missMask) !== 0) continue;
		if ((layout.mask & hitMask) !== hitMask) continue;
		for (const idx of layout.cells) {
			if (known[idx] === -1) counts[idx] += 1;
		}
	}
	const unfired = [];
	for (let i = 0; i < CELLS; i++) if (known[i] === -1) unfired.push(i);
	if (unfired.length === 0) throw new Error("No unfired cells remain");
	const candidates = unfired.filter((i) => counts[i] > 0);
	const pool = candidates.length ? candidates : unfired;

	const hasHit = hitMask !== 0;
	// Cautious hunts a checkerboard pattern until the first hit.
	if (persona.id === "cautious" && !hasHit) {
		const parity = pool.filter(
			(i) => ((i % GRID) + Math.floor(i / GRID)) % 2 === 0,
		);
		if (parity.length) pool.splice(0, pool.length, ...parity);
	}

	const max = Math.max(...pool.map((i) => counts[i]));
	if (persona.id === "bluffer") {
		const top = pool
			.filter((i) => counts[i] >= max * 0.75 || counts[i] === max)
			.sort((a, b) => counts[b] - counts[a]);
		const pickFrom = top.slice(0, Math.min(8, top.length));
		return pickFrom[randomInt(pickFrom.length)];
	}

	// Aggressive focuses next to known hits when probabilities tie.
	const hitNeighbors = (idx) => {
		const x = idx % GRID;
		const y = Math.floor(idx / GRID);
		let n = 0;
		for (const [dx, dy] of [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1],
		]) {
			const nx = x + dx;
			const ny = y + dy;
			if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) continue;
			const ni = ny * GRID + nx;
			if (known[ni] === 1) n += 1;
		}
		return n;
	};
	const seed = (state.moves?.length ?? 0) + Number(state.id ?? 0);
	const sorted = [...pool].sort((a, b) => {
		if (counts[b] !== counts[a]) return counts[b] - counts[a];
		if (persona.id === "aggressive" && hasHit) {
			const na = hitNeighbors(a);
			const nb = hitNeighbors(b);
			if (nb !== na) return nb - na;
		}
		// stable-ish deterministic tie break
		return ((a + seed) % 37) - ((b + seed) % 37) || a - b;
	});
	return sorted[0];
}

// ---------- agent match record (server process memory) ----------

const record = { wins: 0, losses: 0, played: 0 };
const countedMatches = new Set();
const matchPersona = new Map();

let onChainRecordCache = { at: 0, address: null, data: null };

// Reads the agent's real match record from contract storage (all Match(id)
// entries) so the UI can show an on-chain record/leaderboard without a
// database. Cached briefly to avoid hammering RPC on every poll.
async function getOnChainRecord(address) {
	const now = Date.now();
	if (
		onChainRecordCache.address === address &&
		onChainRecordCache.data &&
		now - onChainRecordCache.at < 15000
	) {
		return onChainRecordCache.data;
	}
	try {
		const inst = await rpcServer.getContractInstance(GAME_CONTRACT_ID);
		let next = 0;
		for (const entry of inst.storage ?? []) {
			try {
				const k = scValToNative(entry.key);
				if (Array.isArray(k) && k[0] === "NextMatch") {
					next = Number(scValToNative(entry.val));
				}
			} catch {
				// ignore unrelated instance storage
			}
		}
		const contractAddr = new Contract(GAME_CONTRACT_ID).address().toScAddress();
		const keys = [];
		for (let i = 1; i < next; i++) {
			const key = xdr.ScVal.scvVec([
				xdr.ScVal.scvSymbol("Match"),
				xdr.ScVal.scvU64(BigInt(i)),
			]);
			keys.push(
				xdr.LedgerKey.contractData(
					new xdr.LedgerKeyContractData({
						contract: contractAddr,
						key,
						durability: xdr.ContractDataDurability.persistent,
					}),
				),
			);
		}
		const matches = [];
		for (let start = 0; start < keys.length; start += 80) {
			const res = await rpcServer.getLedgerEntries(...keys.slice(start, start + 80));
			for (const entry of res.entries ?? []) {
				const m = scValToNative(entry.val.contractData.val);
				const phase = Array.isArray(m.phase)
					? m.phase[0]
					: (m.phase?.tag ?? String(m.phase));
				const isAgent =
					m.player_a === address || m.player_b === address;
				if (!isAgent) continue;
				const opponent = m.player_a === address ? m.player_b : m.player_a;
				matches.push({
					id: Number(m.id),
					phase,
					winner: m.winner ?? null,
					agentWon: phase === "Finished" ? m.winner === address : null,
					opponent: opponent ?? null,
				});
			}
		}
		const finished = matches.filter((m) => m.phase === "Finished");
		const record = {
			wins: finished.filter((m) => m.winner === address).length,
			losses: finished.filter((m) => m.winner !== address).length,
			played: finished.length,
			unfinished: matches.filter(
				(m) => m.phase !== "Finished" && m.phase !== "Cancelled",
			).length,
			cancelled: matches.filter((m) => m.phase === "Cancelled").length,
		};
		const recentMatches = matches
			.sort((a, b) => b.id - a.id)
			.slice(0, 5)
			.map((m) => ({
				...m,
				opponent: m.opponent
					? `${m.opponent.slice(0, 4)}…${m.opponent.slice(-4)}`
					: null,
			}));
		const data = {
			record,
			recordScope: "on-chain",
			recentMatches,
			matchesScanned: next - 1,
		};
		onChainRecordCache = { at: now, address, data };
		return data;
	} catch (err) {
		return {
			record: { ...record },
			recordScope: "server-session (on-chain scan failed)",
			recentMatches: [],
			recordError: err instanceof Error ? err.message : String(err),
		};
	}
}

function noteResult(state, agentAddress) {
	if (state.phase.tag !== "Finished") return;
	const key = state.id.toString();
	if (countedMatches.has(key)) return;
	countedMatches.add(key);
	record.played += 1;
	if (state.winner === agentAddress) record.wins += 1;
	else record.losses += 1;
}

export function mustActPlayer(state) {
	const tag = state.phase?.tag;
	if (tag === "Committing") {
		if (!state.commitment_a) return state.player_a;
		if (!state.commitment_b && state.player_b) return state.player_b;
		return null;
	}
	if (tag === "Playing") {
		if (state.has_pending) {
			return state.pending_attacker === state.player_a
				? (state.player_b ?? null)
				: state.player_a;
		}
		return state.turn;
	}
	if (tag === "Reveal") {
		if (!state.revealed_a) return state.player_a;
		if (state.player_b && !state.revealed_b) return state.player_b;
		return null;
	}
	return null;
}

function summarizeState(state, agentAddress) {
	const opponent =
		state.player_a === agentAddress ? state.player_b : state.player_a;
	return {
		matchId: state.id.toString(),
		phase: state.phase.tag,
		winner: state.winner ?? null,
		turn: state.turn,
		hasPending: state.has_pending,
		pendingAttacker: state.has_pending ? state.pending_attacker : null,
		opponent: opponent ?? null,
		agentWon: state.phase.tag === "Finished" ? state.winner === agentAddress : null,
		agentHitCount:
			state.player_a === agentAddress
				? Number(state.hits_on_b ?? 0)
				: Number(state.hits_on_a ?? 0),
		opponentHitCount:
			state.player_a === agentAddress
				? Number(state.hits_on_a ?? 0)
				: Number(state.hits_on_b ?? 0),
	};
}

// ---------- public operations ----------

export async function getAgentStatus() {
	const config = getAgentConfig();
	if (!config) {
		return {
			configured: false,
			network: "testnet",
			service: "orbit-duel-agent",
			error:
				"Agent wallet is not configured. Set AGENT_SECRET (testnet-only secret key) on the server; never expose it to the browser.",
			envNeeded: ["AGENT_SECRET"],
			personas: Object.values(PERSONAS).map((p) => ({
				id: p.id,
				label: p.label,
				blurb: p.blurb,
			})),
		};
	}
	const [usdc, xlm, chainRecord] = await Promise.all([
		getTokenBalance(USDC_SAC, config.address),
		getTokenBalance(XLM_SAC, config.address),
		getOnChainRecord(config.address),
	]);
	const persona = personaOf(process.env.AGENT_PERSONA);
	return {
		configured: true,
		network: "testnet",
		service: "orbit-duel-agent",
		name: config.name,
		address: config.address,
		persona: persona.id,
		personas: Object.values(PERSONAS).map((p) => ({
			id: p.id,
			label: p.label,
			blurb: p.blurb,
		})),
		gameContract: GAME_CONTRACT_ID,
		asset: USDC_SAC,
		balances: {
			USDC: formatUnits(usdc),
			XLM: formatUnits(xlm),
			USDC_raw: usdc.toString(),
			XLM_raw: xlm.toString(),
		},
		entry: {
			x402: true,
			network: X402_NETWORK,
			asset: X402_USDC_SAC,
			amount: x402Amount(),
			amountDisplay: formatUnits(BigInt(x402Amount())),
			payTo: process.env.X402_AGENT_PAY_TO || config.address,
		},
		record: chainRecord.record,
		recordScope: chainRecord.recordScope,
		recentMatches: chainRecord.recentMatches,
		matchesScanned: chainRecord.matchesScanned,
		trashTalkSample: pickLine(persona, "challenge", 0),
	};
}

export async function actOnMatch(body) {
	return withAgentLock(() => actOnMatchInner(body));
}

async function startAgentMatchInner(body) {
	const config = requireAgent();
	const player = body?.player;
	if (!isValidAddress(player)) {
		const err = new Error("player must be a valid Stellar G... or C... testnet address");
		err.status = 400;
		err.code = "AGENT_BAD_PLAYER";
		throw err;
	}
	if (player === config.address) {
		const err = new Error("Agent cannot play against itself");
		err.status = 400;
		err.code = "AGENT_SELF_PLAY";
		throw err;
	}
	const assetSymbol = String(body?.asset || "USDC").toUpperCase();
	const assetSac = ASSET_SACS[assetSymbol];
	if (!assetSac) {
		const err = new Error("asset must be USDC or XLM");
		err.status = 400;
		err.code = "AGENT_BAD_ASSET";
		throw err;
	}
	const stakeUnits = parseAmount(body?.stakeAmount ?? "1");
	if (!stakeUnits) {
		const err = new Error("stakeAmount must be a positive decimal amount");
		err.status = 400;
		err.code = "AGENT_BAD_STAKE";
		throw err;
	}
	const timeout = Number(body?.timeout ?? 3600);
	if (!Number.isFinite(timeout) || timeout < 1) {
		const err = new Error("timeout must be a positive number of seconds");
		err.status = 400;
		err.code = "AGENT_BAD_TIMEOUT";
		throw err;
	}
	const persona = personaOf(body?.persona);
	const balance = await getTokenBalance(assetSac, config.address);
	if (balance < stakeUnits) {
		const err = new Error(
			`${config.name} wallet ${config.address} has ${formatUnits(balance)} ${assetSymbol}, needs ${formatUnits(stakeUnits)} ${assetSymbol} to escrow the stake. Fund the agent wallet with testnet ${assetSymbol} (for USDC: POST /api/faucet with {"address":"${config.address}"}, or a testnet faucet/DEX).`,
		);
		err.status = 503;
		err.code = "AGENT_INSUFFICIENT_BALANCE";
		throw err;
	}
	const client = agentClient(config);
	const tx = await client.create_match({
		creator: config.address,
		asset: assetSac,
		stake: stakeUnits,
		timeout: BigInt(Math.floor(timeout)),
	});
	const matchId = BigInt(tx.result);
	const res = await submitTx(tx);
	if (!res.success) {
		const err = new Error(`Agent create_match failed: ${res.error ?? "unknown error"}`);
		err.status = 502;
		err.code = "AGENT_CREATE_FAILED";
		err.hash = res.hash;
		throw err;
	}
	matchPersona.set(matchId.toString(), persona.id);
	const status = await getAgentStatus();
	return {
		success: true,
		matchId: matchId.toString(),
		createTx: res.hash,
		asset: assetSymbol,
		assetSac,
		stake: stakeUnits.toString(),
		stakeDisplay: formatUnits(stakeUnits),
		timeout: Math.floor(timeout),
		persona: persona.id,
		taunt: taunt(persona, "challenge", 0, matchId.toString()),
		agent: status,
	};
}

// All agent transactions use the same Stellar account, so concurrent requests
// (e.g. two browser tabs polling, or two matches at once) would race on the
// account sequence number and fail. Serialize agent actions per server process.
let agentQueue = Promise.resolve();
function withAgentLock(fn) {
	const run = agentQueue.then(fn, fn);
	agentQueue = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

export async function startAgentMatch(body) {
	return withAgentLock(() => startAgentMatchInner(body));
}

async function actOnMatchInner(body) {
	const config = requireAgent();
	const rawId = body?.matchId;
	if (!/^\d+$/.test(String(rawId ?? ""))) {
		const err = new Error("matchId must be a numeric match id");
		err.status = 400;
		err.code = "AGENT_BAD_MATCH_ID";
		throw err;
	}
	const matchId = BigInt(String(rawId));
	const matchKey = matchId.toString();
	const persona = personaOf(
		body?.persona || matchPersona.get(matchKey) || undefined,
	);
	const client = agentClient(config);
	const actions = [];
	const actor = config.address;

	for (let step = 0; step < 8; step++) {
		const stateTx = await client.get_match({ match_id: matchId });
		const state = stateTx.result;
		const isA = state.player_a === actor;
		const isB = state.player_b === actor;
		if (!isA && !isB) {
			const err = new Error("Agent is not a participant in this match");
			err.status = 403;
			err.code = "AGENT_NOT_PLAYER";
			throw err;
		}
		const tag = state.phase.tag;
		const seed = (state.moves?.length ?? 0) + Number(state.id ?? 0);

		if (tag === "Finished" || tag === "Cancelled") {
			noteResult(state, actor);
			const event =
				state.winner === actor ? "win" : state.winner ? "loss" : "reveal";
			const line = taunt(persona, event, seed, matchKey);
			return {
				success: true,
				actions,
				state: summarizeState(state, actor),
				persona: persona.id,
				taunt: line,
				agent: await getAgentStatus(),
			};
		}

		if (tag !== "Open") {
			const mustAct = mustActPlayer(state);
			const now = Math.floor(Date.now() / 1000);
			if (
				mustAct &&
				mustAct !== actor &&
				now >= Number(state.deadline)
			) {
				const tx = await client.claim_timeout({
					caller: actor,
					match_id: matchId,
					inactive: mustAct,
				});
				const res = await submitTx(tx);
				if (!res.success) {
					const err = new Error(`Agent claim_timeout failed: ${res.error}`);
					err.status = 502;
					err.code = "AGENT_TIMEOUT_CLAIM_FAILED";
					throw err;
				}
				actions.push({
					type: "claim_timeout",
					hash: res.hash,
					label: `Nova claimed timeout win vs ${mustAct.slice(0, 6)}…${mustAct.slice(-4)} (match #${matchId})`,
					taunt: taunt(persona, "win", seed, matchKey),
				});
				continue;
			}
		}

		if (tag === "Open") {
			if (isA) {
				// Clean up an agent-created open match only after its deadline.
				const now = Math.floor(Date.now() / 1000);
				if (now >= Number(state.deadline)) {
					const tx = await client.cancel_unjoined({
						creator: actor,
						match_id: matchId,
					});
					const res = await submitTx(tx);
					if (!res.success) {
						const err = new Error(`Agent cancel_unjoined failed: ${res.error}`);
						err.status = 502;
						err.code = "AGENT_CANCEL_FAILED";
						throw err;
					}
					actions.push({
						type: "cancel",
						hash: res.hash,
						label: `Nova cancelled unjoined match #${matchId} & refunded stake`,
						taunt: "No challenger showed up. Refund claimed, no hard feelings.",
					});
					continue;
				}
			}
			break;
		}

		if (tag === "Committing") {
			const committed = isA ? state.commitment_a : state.commitment_b;
			if (!committed) {
				const board = deriveBoard(matchId);
				const tx = await client.commit_board({
					player: actor,
					match_id: matchId,
					commitment: Buffer.from(board.root),
				});
				const res = await submitTx(tx);
				if (!res.success) {
					const err = new Error(`Agent commit_board failed: ${res.error}`);
					err.status = 502;
					err.code = "AGENT_COMMIT_FAILED";
					throw err;
				}
				actions.push({
					type: "commit",
					hash: res.hash,
					label: `Nova committed board root (match #${matchId})`,
					taunt: taunt(persona, "challenge", seed, matchKey),
				});
				continue;
			}
			break;
		}

		if (tag === "Playing") {
			if (state.has_pending) {
				const defender =
					state.pending_attacker === state.player_a
						? state.player_b
						: state.player_a;
				if (defender !== actor) break; // player must respond
				const idx = Number(state.pending_y) * GRID + Number(state.pending_x);
				const board = deriveBoard(matchId);
				const result = board.cells[idx];
				const tx = await client.respond({
					defender: actor,
					match_id: matchId,
					result,
					salt: Buffer.from(board.salts[idx]),
					merkle_path: merklePath(board, idx),
				});
				const res = await submitTx(tx);
				if (!res.success) {
					const err = new Error(`Agent respond failed: ${res.error}`);
					err.status = 502;
					err.code = "AGENT_RESPOND_FAILED";
					throw err;
				}
				actions.push({
					type: "respond",
					hash: res.hash,
					cell: idx,
					result,
					label: `Nova opened ${coordLabel(idx)} (${result === 1 ? "hit" : "miss"})`,
					taunt: taunt(
						persona,
						result === 1 ? "hit_taken" : "miss_taken",
						seed,
						matchKey,
					),
				});
				continue;
			}
			if (state.turn === actor) {
				const idx = chooseShot(state, actor, persona.id);
				const tx = await client.fire({
					attacker: actor,
					match_id: matchId,
					x: idx % GRID,
					y: Math.floor(idx / GRID),
				});
				const res = await submitTx(tx);
				if (!res.success) {
					const err = new Error(`Agent fire failed: ${res.error}`);
					err.status = 502;
					err.code = "AGENT_FIRE_FAILED";
					throw err;
				}
				// Taunt about the previous shot if the player just opened it.
				const prev = [...(state.moves ?? [])]
					.reverse()
					.find((m) => m.attacker === actor);
				const event = prev
					? Number(prev.result) === 1
						? "hit"
						: "miss"
					: "challenge";
				actions.push({
					type: "fire",
					hash: res.hash,
					cell: idx,
					label: `Nova fired at ${coordLabel(idx)}`,
					taunt: taunt(persona, event, seed, matchKey),
				});
				continue;
			}
			break;
		}

		if (tag === "Reveal") {
			const revealed = isA ? state.revealed_a : state.revealed_b;
			const opponentRevealed = isA ? state.revealed_b : state.revealed_a;
			if (!revealed) {
				// Let the human reveal first when both reveals are still pending,
				// otherwise both txs simulate against the same state and one fails
				// with a footprint conflict. Fall back to revealing after 15s.
				const phaseStart =
					Number(state.deadline ?? 0) - Number(state.timeout ?? 0);
				const now = Math.floor(Date.now() / 1000);
				if (!opponentRevealed && now < phaseStart + 15) {
					break;
				}
				const board = deriveBoard(matchId);
				const commitment = isA ? state.commitment_a : state.commitment_b;
				const onChainRoot = commitment
					? Buffer.from(
							commitment instanceof Uint8Array
								? commitment
								: commitment.toArray?.() ?? commitment,
						)
					: null;
				if (onChainRoot && !onChainRoot.equals(Buffer.from(board.root))) {
					const err = new Error(
						"Derived agent board does not match the on-chain commitment; refusing to submit a forfeiting reveal.",
					);
					err.status = 500;
					err.code = "AGENT_BOARD_MISMATCH";
					throw err;
				}
				const tx = await client.reveal({
					player: actor,
					match_id: matchId,
					board: boardBytes(board),
					salts: saltsBytes(board),
				});
				if (tx.result === false) {
					const err = new Error(
						"Contract simulation rejected the agent reveal; refusing to submit a forfeiting reveal.",
					);
					err.status = 500;
					err.code = "AGENT_REVEAL_INVALID";
					throw err;
				}
				const res = await submitTx(tx);
				if (!res.success) {
					const err = new Error(`Agent reveal failed: ${res.error}`);
					err.status = 502;
					err.code = "AGENT_REVEAL_FAILED";
					throw err;
				}
				actions.push({
					type: "reveal",
					hash: res.hash,
					label: "Nova revealed fleet & salts",
					taunt: taunt(persona, "reveal", seed, matchKey),
				});
				continue;
			}
			break;
		}
	}

	const finalTx = await client.get_match({ match_id: matchId });
	const finalState = finalTx.result;
	noteResult(finalState, actor);
	return {
		success: true,
		actions,
		state: summarizeState(finalState, actor),
		persona: persona.id,
		taunt: actions.length ? actions[actions.length - 1].taunt : null,
		agent: await getAgentStatus(),
	};
}

// ---------- HTTP handlers (Vite middleware + Vercel functions) ----------

async function readJson(req, res) {
	try {
		return JSON.parse(await readBody(req));
	} catch (err) {
		json(
			res,
			400,
			{ success: false, error: err instanceof Error ? err.message : "Invalid JSON" },
			corsHeaders(req),
		);
		return null;
	}
}

function sendError(req, res, err) {
	const status = err?.status || 502;
	json(
		res,
		status,
		{
			success: false,
			error: err instanceof Error ? err.message : String(err),
			errorCode: err?.code || "AGENT_ERROR",
			...(err?.hash ? { hash: err.hash } : {}),
		},
		corsHeaders(req),
	);
}

export async function handleAgentStatus(req, res) {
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
	if (req.method !== "GET") {
		json(res, 405, { success: false, error: "Method not allowed" }, cors);
		return;
	}
	try {
		const status = await getAgentStatus();
		json(res, 200, status, cors);
	} catch (err) {
		sendError(req, res, err);
	}
}

export async function handleAgentStart(req, res) {
	const cors = x402CorsHeaders(corsHeaders(req));
	if (req.method === "OPTIONS") {
		res.writeHead(204, cors);
		res.end();
		return;
	}
	if (!originAllowed(req)) {
		json(res, 403, { success: false, error: "Origin is not allowed" }, cors);
		return;
	}
	if (req.method !== "POST") {
		json(res, 405, { success: false, error: "Method not allowed" }, cors);
		return;
	}
	let config;
	try {
		config = requireAgent();
	} catch (err) {
		sendError(req, res, err);
		return;
	}
	const payTo = process.env.X402_AGENT_PAY_TO || config.address;
	await runX402Post({
		req,
		res,
		path: "/api/agent/start",
		cors,
		payTo,
		amount: x402Amount(),
		handler: async (body) => {
			try {
				const out = await startAgentMatch(body);
				return { status: 200, body: out };
			} catch (err) {
				return {
					status: err?.status || 502,
					body: {
						success: false,
						error: err instanceof Error ? err.message : String(err),
						errorCode: err?.code || "AGENT_ERROR",
						...(err?.hash ? { hash: err.hash } : {}),
					},
				};
			}
		},
	});
}

export async function handleAgentAct(req, res) {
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
	if (req.method !== "POST") {
		json(res, 405, { success: false, error: "Method not allowed" }, cors);
		return;
	}
	const body = await readJson(req, res);
	if (!body) return;
	try {
		const out = await actOnMatch(body);
		json(res, 200, out, cors);
	} catch (err) {
		sendError(req, res, err);
	}
}

export default handleAgentStatus;
