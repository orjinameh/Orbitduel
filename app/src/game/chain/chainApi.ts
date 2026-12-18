// Orbit Duel chain API: builds and submits game contract calls through a
// ChainWallet (passkey smart account session key or browser keypair fallback).
import { Buffer } from "buffer"
import {
	buildBoard,
	type CommittedBoard,
	N,
	openingFor,
	shipsToCells,
	type Ship,
} from "../board"
import {
	ASSETS,
	DEFAULT_ASSET,
	GAME_CONTRACT_ID,
	type AssetSymbol,
	toBaseUnits,
} from "./config"
import { readClient, type ChainWallet, type SubmitResult } from "./chainWallet"
import type { MatchState, Move } from "./gameClient"

export async function getMatch(matchId: bigint): Promise<MatchState> {
	const tx = await readClient.get_match({ match_id: matchId })
	return tx.result
}

export function isPlayerA(state: MatchState, address: string): boolean {
	return state.player_a === address
}

export function opponentOf(state: MatchState, address: string): string {
	return state.player_a === address ? (state.player_b ?? "") : state.player_a
}

export function isParticipant(state: MatchState, address: string): boolean {
	return state.player_a === address || state.player_b === address
}

export async function createMatch(
	wallet: ChainWallet,
	stakeAmount: number,
	timeoutSeconds: number,
	asset: AssetSymbol = DEFAULT_ASSET,
): Promise<{ matchId: bigint; result: SubmitResult }> {
	const tx = await wallet.client.create_match({
		creator: wallet.address,
		asset: ASSETS[asset].sac,
		stake: toBaseUnits(stakeAmount, asset),
		timeout: BigInt(Math.max(1, Math.floor(timeoutSeconds))),
	})
	const matchId = tx.result
	const result = await wallet.submit(tx)
	return { matchId, result }
}

export async function joinMatch(
	wallet: ChainWallet,
	matchId: bigint,
): Promise<SubmitResult> {
	const tx = await wallet.client.join_match({
		player: wallet.address,
		match_id: matchId,
	})
	return wallet.submit(tx)
}

export async function commitBoard(
	wallet: ChainWallet,
	matchId: bigint,
	board: CommittedBoard,
): Promise<SubmitResult> {
	const tx = await wallet.client.commit_board({
		player: wallet.address,
		match_id: matchId,
		commitment: Buffer.from(board.root),
	})
	return wallet.submit(tx)
}

export async function fireAt(
	wallet: ChainWallet,
	matchId: bigint,
	index: number,
): Promise<SubmitResult> {
	const tx = await wallet.client.fire({
		attacker: wallet.address,
		match_id: matchId,
		x: index % N,
		y: Math.floor(index / N),
	})
	return wallet.submit(tx)
}

export async function respondOpening(
	wallet: ChainWallet,
	matchId: bigint,
	board: CommittedBoard,
	index: number,
): Promise<SubmitResult> {
	const opening = openingFor(board, index)
	const tx = await wallet.client.respond({
		defender: wallet.address,
		match_id: matchId,
		result: opening.result,
		salt: Buffer.from(opening.salt),
		merkle_path: Buffer.from(opening.path),
	})
	return wallet.submit(tx)
}

export async function revealBoard(
	wallet: ChainWallet,
	matchId: bigint,
	board: CommittedBoard,
): Promise<SubmitResult> {
	const boardBytes = Buffer.from(board.cells)
	const saltsBytes = Buffer.concat(
		board.salts.map((s) => Buffer.from(s)),
	)
	const tx = await wallet.client.reveal({
		player: wallet.address,
		match_id: matchId,
		board: boardBytes,
		salts: saltsBytes,
	})
	if (tx.result === false) {
		return {
			success: false,
			error:
				"Contract simulation rejected this reveal (commitment/move mismatch). Refusing to submit a forfeiting reveal.",
		}
	}
	return wallet.submit(tx)
}

export async function claimTimeout(
	wallet: ChainWallet,
	matchId: bigint,
	inactive: string,
): Promise<SubmitResult> {
	const tx = await wallet.client.claim_timeout({
		caller: wallet.address,
		match_id: matchId,
		inactive,
	})
	return wallet.submit(tx)
}

export async function cancelUnjoined(
	wallet: ChainWallet,
	matchId: bigint,
): Promise<SubmitResult> {
	const tx = await wallet.client.cancel_unjoined({
		creator: wallet.address,
		match_id: matchId,
	})
	return wallet.submit(tx)
}

// ---------- local board persistence (hidden fleet stays on this device) ----------

const boardKey = (matchId: bigint, address: string) =>
	`orbit_duel_board_${GAME_CONTRACT_ID}_${matchId.toString()}_${address}`

function toHexBytes(bytes: Uint8Array): string {
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
}

function fromHex(hex: string): Uint8Array {
	const out = new Uint8Array(hex.length / 2)
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	}
	return out
}

export async function createAndCommitBoard(
	ships: Ship[],
): Promise<CommittedBoard> {
	return buildBoard(shipsToCells(ships))
}

export function saveBoard(
	matchId: bigint,
	address: string,
	board: CommittedBoard,
) {
	try {
		localStorage.setItem(
			boardKey(matchId, address),
			JSON.stringify({
				cells: board.cells,
				salts: board.salts.map(toHexBytes),
				root: toHexBytes(board.root),
			}),
		)
	} catch {
		// storage full / private mode: board stays in React state for this tab
	}
}

export async function loadBoard(
	matchId: bigint,
	address: string,
): Promise<CommittedBoard | null> {
	try {
		const raw = localStorage.getItem(boardKey(matchId, address))
		if (!raw) return null
		const parsed = JSON.parse(raw) as {
			cells: number[]
			salts: string[]
			root: string
		}
		const salts = parsed.salts.map(fromHex)
		const board = await buildBoard(parsed.cells, salts)
		if (toHexBytes(board.root) !== parsed.root) return null
		return board
	} catch {
		return null
	}
}

export function clearBoard(matchId: bigint, address: string) {
	try {
		localStorage.removeItem(boardKey(matchId, address))
		localStorage.removeItem(shipsKey(matchId, address))
	} catch {
		// ignore
	}
}

const shipsKey = (matchId: bigint, address: string) =>
	`orbit_duel_ships_${GAME_CONTRACT_ID}_${matchId.toString()}_${address}`

export function saveShips(matchId: bigint, address: string, ships: Ship[]) {
	try {
		localStorage.setItem(shipsKey(matchId, address), JSON.stringify(ships))
	} catch {
		// ignore
	}
}

export function loadShips(matchId: bigint, address: string): Ship[] | null {
	try {
		const raw = localStorage.getItem(shipsKey(matchId, address))
		if (!raw) return null
		const parsed = JSON.parse(raw) as Ship[]
		if (!Array.isArray(parsed) || parsed.length !== 3) return null
		return parsed
	} catch {
		return null
	}
}

// ---------- match state helpers ----------

export interface ShotView {
	index: number
	result: number
}

/** Shots fired by `attacker` from the on-chain move list, keyed by cell. */
export function shotsByAttacker(
	state: MatchState,
	attacker: string,
): number[] {
	const shots = Array<number>(36).fill(0)
	for (const mv of state.moves as Move[]) {
		if (mv.attacker === attacker) {
			const idx = Number(mv.y) * N + Number(mv.x)
			shots[idx] = Number(mv.result) === 1 ? 2 : 1
		}
	}
	return shots
}

export function hitCountFor(state: MatchState, defender: string): number {
	const moves = state.moves as Move[]
	let hits = 0
	for (const mv of moves) {
		if (mv.defender === defender && Number(mv.result) === 1) hits++
	}
	return hits
}

export function pendingIndex(state: MatchState): number | null {
	if (!state.has_pending) return null
	return Number(state.pending_y) * N + Number(state.pending_x)
}

export function mustActPlayer(state: MatchState): string | null {
	const tag = state.phase.tag
	if (tag === "Committing") {
		if (!state.commitment_a) return state.player_a
		if (!state.commitment_b && state.player_b) return state.player_b
		return null
	}
	if (tag === "Playing") {
		if (state.has_pending) {
			return state.pending_attacker === state.player_a
				? (state.player_b ?? null)
				: state.player_a
		}
		return state.turn
	}
	if (tag === "Reveal") {
		if (!state.revealed_a) return state.player_a
		if (state.player_b && !state.revealed_b) return state.player_b
		return null
	}
	return null
}

export function deadlineReached(state: MatchState): boolean {
	return Date.now() / 1000 >= Number(state.deadline)
}
