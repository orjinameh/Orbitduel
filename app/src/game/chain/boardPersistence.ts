// Local persistence for a player's hidden fleet (board cells + salts + root)
// and the last active match id. Everything is stored in this browser's
// localStorage so a page refresh or browser restart can resume the match.
// No network or chain calls are needed to save/load these records.

export interface BoardLike {
	cells: number[]
	salts: Uint8Array[]
	root: Uint8Array
}

export interface ParsedBoardRecord {
	cells: number[]
	salts: Uint8Array[]
	root: Uint8Array
}

export interface StorageLike {
	getItem(key: string): string | null
	setItem(key: string, value: string): void
	removeItem(key: string): void
}

export function toHexBytes(bytes: Uint8Array): string {
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
}

export function fromHex(hex: string): Uint8Array | null {
	if (typeof hex !== "string" || hex.length % 2 !== 0) return null
	if (!/^[0-9a-f]*$/i.test(hex)) return null
	const out = new Uint8Array(hex.length / 2)
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	}
	return out
}

export function boardStorageKey(
	contractId: string,
	matchId: string,
	address: string,
): string {
	return `orbit_duel_board_${contractId}_${matchId}_${address}`
}

export function shipsStorageKey(
	contractId: string,
	matchId: string,
	address: string,
): string {
	return `orbit_duel_ships_${contractId}_${matchId}_${address}`
}

export function activeMatchKey(contractId: string, address: string): string {
	return `orbit_duel_active_match_${contractId}_${address}`
}

export function serializeBoard(board: BoardLike): string {
	return JSON.stringify({
		cells: board.cells,
		salts: board.salts.map(toHexBytes),
		root: toHexBytes(board.root),
	})
}

export function parseBoardRecord(raw: string): ParsedBoardRecord | null {
	try {
		const parsed = JSON.parse(raw) as {
			cells?: unknown
			salts?: unknown
			root?: unknown
		}
		if (!Array.isArray(parsed.cells) || parsed.cells.length !== 36) return null
		if (
			!parsed.cells.every(
				(c) => typeof c === "number" && (c === 0 || c === 1),
			)
		) {
			return null
		}
		if (!Array.isArray(parsed.salts) || parsed.salts.length !== 64) return null
		const salts: Uint8Array[] = []
		for (const s of parsed.salts) {
			if (typeof s !== "string") return null
			const bytes = fromHex(s)
			if (!bytes || bytes.length !== 32) return null
			salts.push(bytes)
		}
		if (typeof parsed.root !== "string") return null
		const root = fromHex(parsed.root)
		if (!root || root.length !== 32) return null
		return { cells: parsed.cells as number[], salts, root }
	} catch {
		return null
	}
}

export function saveBoardRecord(
	storage: StorageLike,
	contractId: string,
	matchId: string,
	address: string,
	board: BoardLike,
): boolean {
	try {
		storage.setItem(
			boardStorageKey(contractId, matchId, address),
			serializeBoard(board),
		)
		return true
	} catch {
		return false
	}
}

export function loadBoardRecord(
	storage: StorageLike,
	contractId: string,
	matchId: string,
	address: string,
): ParsedBoardRecord | null {
	try {
		const raw = storage.getItem(boardStorageKey(contractId, matchId, address))
		if (!raw) return null
		return parseBoardRecord(raw)
	} catch {
		return null
	}
}

export function clearBoardRecord(
	storage: StorageLike,
	contractId: string,
	matchId: string,
	address: string,
) {
	try {
		storage.removeItem(boardStorageKey(contractId, matchId, address))
		storage.removeItem(shipsStorageKey(contractId, matchId, address))
	} catch {
		// ignore
	}
}

export function saveActiveMatchId(
	storage: StorageLike,
	contractId: string,
	address: string,
	matchId: string,
): boolean {
	if (!/^\d+$/.test(matchId)) return false
	try {
		storage.setItem(activeMatchKey(contractId, address), matchId)
		return true
	} catch {
		return false
	}
}

export function loadActiveMatchId(
	storage: StorageLike,
	contractId: string,
	address: string,
): string | null {
	try {
		const raw = storage.getItem(activeMatchKey(contractId, address))
		if (!raw || !/^\d+$/.test(raw)) return null
		return raw
	} catch {
		return null
	}
}

export function clearActiveMatchId(
	storage: StorageLike,
	contractId: string,
	address: string,
) {
	try {
		storage.removeItem(activeMatchKey(contractId, address))
	} catch {
		// ignore
	}
}
