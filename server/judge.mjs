// Orbit Duel — on-chain Judge Mode (Stellar testnet, managed demo account).
//
// One tap in the browser calls /api/judge/start, then the client drives
// /api/judge/step until the match is Finished. The managed demo account's
// secret key lives only in the server env (JUDGE_SECRET, testnet-only) and
// never reaches the browser. It joins Commander Nova's match, escrows the same
// USDC stake, commits its board, fires with a probability-map strategy,
// responds with real Merkle openings, reveals at game end and receives the pot
// if it wins. Every action is a real Stellar testnet transaction.
//
// The match is polling-driven (one small step per HTTP request) so it works
// on serverless hosts as well as the Vite dev server. Boards/salts are derived
// deterministically from JUDGE_BOARD_SECRET (or JUDGE_SECRET) + match id.
//
// Env:
//   JUDGE_SECRET         testnet-only secret key (S...) for the managed demo account
//   JUDGE_NAME           optional display label (default "Judge Demo Account")
//   JUDGE_BOARD_SECRET   optional extra server secret mixed into board derivation
//   AGENT_SECRET         testnet-only secret key for Commander Nova (required too)
import { Keypair } from "@stellar/stellar-sdk";
import { KeypairSigner } from "@stellar/stellar-sdk/contract";
import {
	boardBytes,
	GRID,
	merklePath,
	saltsBytes,
} from "../scripts/lib/board.mjs";
import { Client as GameClient } from "./gameClient.mjs";
import {
	actOnMatch,
	chooseShot,
	coordLabel,
	deriveBoardFromSecret,
	formatUnits,
	getAgentStatus,
	getTokenBalance,
	mustActPlayer,
	parseAmount,
	startAgentMatch,
	submitTx,
} from "./agent.mjs";
import { corsHeaders, json, originAllowed, readBody } from "./relayer.mjs";

const RPC_URL = "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const GAME_CONTRACT_ID =
	"CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2";
const USDC_SAC =
	"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_SAC =
	"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const PERSONA_IDS = new Set(["cautious", "aggressive", "bluffer"]);

function getJudgeConfig() {
	const secret = process.env.JUDGE_SECRET?.trim();
	if (!secret) return null;
	let keypair;
	try {
		keypair = Keypair.fromSecret(secret);
	} catch {
		return null;
	}
	return {
		keypair,
		address: keypair.publicKey(),
		name: process.env.JUDGE_NAME?.trim() || "Judge Demo Account",
		secret,
	};
}

function requireJudge() {
	const config = getJudgeConfig();
	if (!config) {
		const err = new Error(
			"Judge Mode is not configured. Set JUDGE_SECRET and AGENT_SECRET (testnet-only secret keys) on the server; keys never reach the browser.",
		);
		err.status = 503;
		err.code = "JUDGE_NOT_CONFIGURED";
		throw err;
	}
	return config;
}

const clientCache = new Map();
function judgeClient(config) {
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

function deriveJudgeBoard(config, matchId) {
	const secret =
		process.env.JUDGE_BOARD_SECRET?.trim() || config.secret;
	return deriveBoardFromSecret(secret, matchId, "orbit-judge-board");
}

function summarizeJudgeState(state, judgeAddress) {
	const isA = state.player_a === judgeAddress;
	const opponent = isA ? state.player_b : state.player_a;
	return {
		matchId: state.id.toString(),
		phase: state.phase.tag,
		winner: state.winner ?? null,
		judgeWon:
			state.phase.tag === "Finished" ? state.winner === judgeAddress : null,
		turn: state.turn,
		hasPending: state.has_pending,
		pendingAttacker: state.has_pending ? state.pending_attacker : null,
		opponent: opponent ?? null,
		playerA: state.player_a,
		playerB: state.player_b ?? null,
		revealedA: state.revealed_a,
		revealedB: state.revealed_b,
		judgeRevealed: isA ? state.revealed_a : state.revealed_b,
		opponentRevealed: isA ? state.revealed_b : state.revealed_a,
		judgeHits: isA
			? Number(state.hits_on_b ?? 0)
			: Number(state.hits_on_a ?? 0),
		opponentHits: isA
			? Number(state.hits_on_a ?? 0)
			: Number(state.hits_on_b ?? 0),
		moveCount: state.moves?.length ?? 0,
		stake: state.stake.toString(),
		stakeDisplay: formatUnits(state.stake),
		asset: state.asset,
	};
}

function rootMatches(commitment, root) {
	if (!commitment) return false;
	const bytes = Buffer.from(
		commitment instanceof Uint8Array
			? commitment
			: commitment.toArray?.() ?? commitment,
	);
	return bytes.equals(Buffer.from(root));
}

// Judge transactions share one managed account. Serialize all judge work
// through a single promise queue AND allow only one unfinished Judge Mode match
// at a time, so two simultaneous judges cannot build transactions against the
// same Stellar account sequence number. The second /api/judge/start gets 409
// JUDGE_BUSY with the active match id instead of colliding on the account.
let judgeQueue = Promise.resolve();
let activeJudgeMatch = null; // { matchId: bigint, startedAt: number }

function withJudgeLock(fn) {
	const run = judgeQueue.then(fn, fn);
	judgeQueue = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

function judgeBusyError(activeMatchId) {
	const err = new Error(
		`Another Judge Mode match #${activeMatchId.toString()} is still in progress on the managed demo account. Finish that match before starting a new one.`,
	);
	err.status = 409;
	err.code = "JUDGE_BUSY";
	err.activeMatchId = activeMatchId.toString();
	return err;
}

export async function getJudgeStatus() {
	const config = getJudgeConfig();
	const agent = await getAgentStatus();
	const agentConfigured = Boolean(agent.configured);
	if (!config) {
		return {
			configured: false,
			network: "testnet",
			service: "orbit-duel-judge",
			label: process.env.JUDGE_NAME?.trim() || "Judge Demo Account",
			managed: true,
			envNeeded: [
				...(agentConfigured ? [] : ["AGENT_SECRET"]),
				"JUDGE_SECRET",
			],
			error:
				"Judge Mode needs JUDGE_SECRET (managed testnet account) and AGENT_SECRET (Commander Nova) on the server. Keys never reach the browser.",
			agent: {
				configured: agentConfigured,
				name: agent.name ?? null,
				address: agent.address ?? null,
			},
		};
	}
	const [usdc, xlm] = await Promise.all([
		getTokenBalance(USDC_SAC, config.address),
		getTokenBalance(XLM_SAC, config.address),
	]);
	return {
		configured: agentConfigured,
		network: "testnet",
		service: "orbit-duel-judge",
		label: config.name,
		managed: true,
		address: config.address,
		envNeeded: agentConfigured ? [] : ["AGENT_SECRET"],
		error: agentConfigured
			? undefined
			: "Judge Mode also needs AGENT_SECRET (Commander Nova) on the server.",
		balances: {
			USDC: formatUnits(usdc),
			XLM: formatUnits(xlm),
			USDC_raw: usdc.toString(),
			XLM_raw: xlm.toString(),
		},
		activeMatchId: activeJudgeMatch?.matchId?.toString() ?? null,
		defaultStake: "1",
		defaultPersona: "aggressive",
		timeout: 3600,
		gameContract: GAME_CONTRACT_ID,
		asset: USDC_SAC,
		agent: {
			configured: agentConfigured,
			name: agent.name ?? null,
			address: agent.address ?? null,
			balances: agent.balances ?? null,
		},
		note: "Managed demo account: testnet-only key in server env (JUDGE_SECRET), never sent to the browser. Every Judge Mode action is a real testnet tx. Judge Mode waives the x402 entry fee; normal player agent entry is x402-paywalled.",
	};
}

export async function startJudgeMatch(body = {}) {
	return withJudgeLock(() => startJudgeMatchInner(body));
}

async function startJudgeMatchInner(body) {
	const config = requireJudge();
	// Reject a second concurrent judge if the previous match is still live.
	if (activeJudgeMatch) {
		let stillLive = true;
		try {
			const activeClient = judgeClient(config);
			const activeState = (
				await activeClient.get_match({ match_id: activeJudgeMatch.matchId })
			).result;
			stillLive =
				activeState.phase.tag !== "Finished" &&
				activeState.phase.tag !== "Cancelled";
		} catch {
			// If the state cannot be read, keep the lock until it is cleared.
		}
		if (stillLive) throw judgeBusyError(activeJudgeMatch.matchId);
		activeJudgeMatch = null;
	}
	const agent = await getAgentStatus();
	if (!agent.configured) {
		const err = new Error(
			"Agent wallet is not configured. Set AGENT_SECRET (testnet-only secret key) on the server.",
		);
		err.status = 503;
		err.code = "JUDGE_AGENT_NOT_CONFIGURED";
		throw err;
	}
	const stakeUnits = parseAmount(body?.stakeAmount ?? "1");
	if (!stakeUnits) {
		const err = new Error("stakeAmount must be a positive decimal amount");
		err.status = 400;
		err.code = "JUDGE_BAD_STAKE";
		throw err;
	}
	const timeout = Number(body?.timeout ?? 3600);
	if (!Number.isFinite(timeout) || timeout < 1) {
		const err = new Error("timeout must be a positive number of seconds");
		err.status = 400;
		err.code = "JUDGE_BAD_TIMEOUT";
		throw err;
	}
	const persona = PERSONA_IDS.has(body?.persona)
		? body.persona
		: "aggressive";
	const balance = await getTokenBalance(USDC_SAC, config.address);
	if (balance < stakeUnits) {
		const err = new Error(
			`Managed demo account ${config.address} has ${formatUnits(balance)} USDC, needs ${formatUnits(stakeUnits)} USDC to join the match. Fund it with testnet USDC (for example via /api/faucet or a testnet faucet/DEX).`,
		);
		err.status = 503;
		err.code = "JUDGE_INSUFFICIENT_BALANCE";
		throw err;
	}

	const started = await startAgentMatch({
		player: config.address,
		stakeAmount: formatUnits(stakeUnits),
		asset: "USDC",
		timeout,
		persona,
	});
	const matchId = BigInt(started.matchId);
	const client = judgeClient(config);
	const joinTx = await client.join_match({
		player: config.address,
		match_id: matchId,
	});
	const joined = await submitTx(joinTx);
	if (!joined.success) {
		const err = new Error(
			`Managed demo account join_match failed: ${joined.error ?? "unknown error"}`,
		);
		err.status = 502;
		err.code = "JUDGE_JOIN_FAILED";
		err.hash = joined.hash;
		throw err;
	}
	activeJudgeMatch = { matchId, startedAt: Date.now() };
	const state = (await client.get_match({ match_id: matchId })).result;
	const actions = [
		{
			type: "create",
			actor: "agent",
			hash: started.createTx,
			label: `${agent.name ?? "Commander Nova"} created match #${matchId} & escrowed ${started.stakeDisplay} USDC`,
			taunt: started.taunt,
		},
		{
			type: "join",
			actor: "judge",
			hash: joined.hash,
			label: `${config.name} joined match #${matchId} & escrowed ${started.stakeDisplay} USDC`,
		},
	];
	return {
		success: true,
		matchId: matchId.toString(),
		createTx: started.createTx,
		joinTx: joined.hash,
		persona,
		x402Waived: true,
		actions,
		state: summarizeJudgeState(state, config.address),
		judge: await getJudgeStatus(),
		agent: await getAgentStatus(),
	};
}

export async function stepJudgeMatch(body = {}) {
	return withJudgeLock(() => stepJudgeMatchInner(body));
}

async function stepJudgeMatchInner(body) {
	const config = requireJudge();
	const rawId = body?.matchId;
	if (!/^\d+$/.test(String(rawId ?? ""))) {
		const err = new Error("matchId must be a numeric match id");
		err.status = 400;
		err.code = "JUDGE_BAD_MATCH_ID";
		throw err;
	}
	const matchId = BigInt(String(rawId));
	const matchKey = matchId.toString();
	const persona = PERSONA_IDS.has(body?.persona)
		? body.persona
		: "aggressive";
	const client = judgeClient(config);
	const actor = config.address;
	const actions = [];

	let state = (await client.get_match({ match_id: matchId })).result;
	const isA = state.player_a === actor;
	const isB = state.player_b === actor;
	if (!isA && !isB) {
		const err = new Error("Managed demo account is not a participant in this match");
		err.status = 403;
		err.code = "JUDGE_NOT_PLAYER";
		throw err;
	}

	const pushAction = (type, hash, label) => {
		actions.push({ type, actor: "judge", hash, label });
	};

	const tag0 = state.phase.tag;
	if (tag0 === "Finished" || tag0 === "Cancelled") {
		if (activeJudgeMatch?.matchId === matchId) activeJudgeMatch = null;
		return {
			success: true,
			matchId: matchKey,
			actions,
			state: summarizeJudgeState(state, actor),
			done: true,
			agent: await getAgentStatus(),
		};
	}

	// Deadline safety: if the agent is the inactive player, the managed
	// account can claim the timeout; if the judge is inactive, the agent's
	// actOnMatch handles it below.
	const mustAct = mustActPlayer(state);
	const now = Math.floor(Date.now() / 1000);
	if (
		mustAct &&
		mustAct !== actor &&
		now >= Number(state.deadline) &&
		state.phase.tag !== "Open"
	) {
		const tx = await client.claim_timeout({
			caller: actor,
			match_id: matchId,
			inactive: mustAct,
		});
		const res = await submitTx(tx);
		if (!res.success) {
			const err = new Error(
				`Managed demo account claim_timeout failed: ${res.error ?? "unknown error"}`,
			);
			err.status = 502;
			err.code = "JUDGE_TIMEOUT_CLAIM_FAILED";
			throw err;
		}
		pushAction(
			"claim_timeout",
			res.hash,
			`${config.name} claimed timeout win vs ${mustAct.slice(0, 6)}…${mustAct.slice(-4)}`,
		);
		state = (await client.get_match({ match_id: matchId })).result;
	}

	let judgeActed = false;

	if (state.phase.tag === "Open") {
		if (!state.player_b) {
			const tx = await client.join_match({
				player: actor,
				match_id: matchId,
			});
			const res = await submitTx(tx);
			if (!res.success) {
				const err = new Error(
					`Managed demo account join_match failed: ${res.error ?? "unknown error"}`,
				);
				err.status = 502;
				err.code = "JUDGE_JOIN_FAILED";
				throw err;
			}
			pushAction(
				"join",
				res.hash,
				`${config.name} joined match #${matchId} & escrowed ${formatUnits(state.stake)} USDC`,
			);
			judgeActed = true;
		}
	} else if (state.phase.tag === "Committing") {
		const judgeIsA = state.player_a === actor;
		const judgeCommitted = judgeIsA
			? state.commitment_a
			: state.commitment_b;
		if (!judgeCommitted) {
			const board = deriveJudgeBoard(config, matchId);
			const tx = await client.commit_board({
				player: actor,
				match_id: matchId,
				commitment: Buffer.from(board.root),
			});
			const res = await submitTx(tx);
			if (!res.success) {
				const err = new Error(
					`Managed demo account commit_board failed: ${res.error ?? "unknown error"}`,
				);
				err.status = 502;
				err.code = "JUDGE_COMMIT_FAILED";
				throw err;
			}
			pushAction(
				"commit",
				res.hash,
				`${config.name} committed board root (match #${matchId})`,
			);
			judgeActed = true;
		}
	} else if (state.phase.tag === "Playing") {
		if (state.has_pending) {
			const defender =
				state.pending_attacker === state.player_a
					? state.player_b
					: state.player_a;
			if (defender === actor) {
				const idx =
					Number(state.pending_y) * GRID + Number(state.pending_x);
				const board = deriveJudgeBoard(config, matchId);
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
					const err = new Error(
						`Managed demo account respond failed: ${res.error ?? "unknown error"}`,
					);
					err.status = 502;
					err.code = "JUDGE_RESPOND_FAILED";
					throw err;
				}
				pushAction(
					"respond",
					res.hash,
					`${config.name} opened ${coordLabel(idx)} (${result === 1 ? "hit" : "miss"})`,
				);
				judgeActed = true;
			}
		} else if (state.turn === actor) {
			const idx = chooseShot(state, actor, persona);
			const tx = await client.fire({
				attacker: actor,
				match_id: matchId,
				x: idx % GRID,
				y: Math.floor(idx / GRID),
			});
			const res = await submitTx(tx);
			if (!res.success) {
				const err = new Error(
					`Managed demo account fire failed: ${res.error ?? "unknown error"}`,
				);
				err.status = 502;
				err.code = "JUDGE_FIRE_FAILED";
				throw err;
			}
			pushAction(
				"fire",
				res.hash,
				`${config.name} fired at ${coordLabel(idx)}`,
			);
			judgeActed = true;
		}
	} else if (state.phase.tag === "Reveal") {
		const judgeIsA = state.player_a === actor;
		const judgeRevealed = judgeIsA
			? state.revealed_a
			: state.revealed_b;
		if (!judgeRevealed) {
			const board = deriveJudgeBoard(config, matchId);
			const commitment = judgeIsA
				? state.commitment_a
				: state.commitment_b;
			if (!rootMatches(commitment, board.root)) {
				const err = new Error(
					"Derived judge board does not match the on-chain commitment; refusing to submit a forfeiting reveal.",
				);
				err.status = 500;
				err.code = "JUDGE_BOARD_MISMATCH";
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
					"Contract simulation rejected the judge reveal; refusing to submit a forfeiting reveal.",
				);
				err.status = 500;
				err.code = "JUDGE_REVEAL_INVALID";
				throw err;
			}
			const res = await submitTx(tx);
			if (!res.success) {
				const err = new Error(
					`Managed demo account reveal failed: ${res.error ?? "unknown error"}`,
				);
				err.status = 502;
				err.code = "JUDGE_REVEAL_FAILED";
				throw err;
			}
			pushAction(
				"reveal",
				res.hash,
				`${config.name} revealed fleet & salts`,
			);
			judgeActed = true;
		}
	}

	// Let Commander Nova take its pending actions (commit / respond / fire /
	// reveal / timeout claim). The agent serializes its own account sequence.
	let agentOut = null;
	let agentError = null;
	if (state.phase.tag !== "Finished" && state.phase.tag !== "Cancelled") {
		try {
			agentOut = await actOnMatch({ matchId: matchKey, persona });
			for (const a of agentOut.actions ?? []) {
				actions.push({
					type: a.type,
					actor: "agent",
					hash: a.hash,
					cell: a.cell,
					label: a.label,
					taunt: a.taunt,
				});
			}
		} catch (err) {
			agentError = err;
		}
	}

	state = (await client.get_match({ match_id: matchId })).result;
	const done =
		state.phase.tag === "Finished" || state.phase.tag === "Cancelled";
	if (done && activeJudgeMatch?.matchId === matchId) activeJudgeMatch = null;
	const response = {
		success: true,
		matchId: matchKey,
		actions,
		state: summarizeJudgeState(state, actor),
		done,
		judgeActed,
		taunt: agentOut?.taunt ?? null,
		agent: agentOut?.agent ?? (await getAgentStatus()),
	};
	if (agentError) {
		// Judge actions (if any) already landed on-chain. Surface the agent
		// error so the client can retry this step safely.
		response.warning = `Agent action failed: ${agentError instanceof Error ? agentError.message : String(agentError)}`;
		response.retryable = true;
	}
	return response;
}

// ---------- HTTP handlers (Vite middleware + Vercel functions) ----------

async function readJson(req, res, cors) {
	try {
		const raw = await readBody(req);
		if (!raw || raw.trim().length === 0) return {};
		return JSON.parse(raw);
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
		return null;
	}
}

function sendError(req, res, err) {
	const cors = corsHeaders(req);
	json(
		res,
		err?.status || 502,
		{
			success: false,
			error: err instanceof Error ? err.message : String(err),
			errorCode: err?.code || "JUDGE_ERROR",
			...(err?.hash ? { hash: err.hash } : {}),
			...(err?.activeMatchId ? { activeMatchId: err.activeMatchId } : {}),
		},
		cors,
	);
}

function preflight(req, res, method) {
	const cors = corsHeaders(req);
	if (req.method === "OPTIONS") {
		res.writeHead(204, cors);
		res.end();
		return { cors, done: true };
	}
	if (!originAllowed(req)) {
		json(res, 403, { success: false, error: "Origin is not allowed" }, cors);
		return { cors, done: true };
	}
	if (req.method !== method) {
		json(res, 405, { success: false, error: "Method not allowed" }, cors);
		return { cors, done: true };
	}
	return { cors, done: false };
}

export async function handleJudgeStatus(req, res) {
	const { cors, done } = preflight(req, res, "GET");
	if (done) return;
	try {
		json(res, 200, await getJudgeStatus(), cors);
	} catch (err) {
		sendError(req, res, err);
	}
}

export async function handleJudgeStart(req, res) {
	const { cors, done } = preflight(req, res, "POST");
	if (done) return;
	const body = await readJson(req, res, cors);
	if (!body) return;
	try {
		json(res, 200, await startJudgeMatch(body), cors);
	} catch (err) {
		sendError(req, res, err);
	}
}

export async function handleJudgeStep(req, res) {
	const { cors, done } = preflight(req, res, "POST");
	if (done) return;
	const body = await readJson(req, res, cors);
	if (!body) return;
	try {
		json(res, 200, await stepJudgeMatch(body), cors);
	} catch (err) {
		sendError(req, res, err);
	}
}

export default handleJudgeStatus;
