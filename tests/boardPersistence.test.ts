import assert from "node:assert/strict"
import test from "node:test"
import {
	activeMatchKey,
	boardStorageKey,
	clearActiveMatchId,
	clearBoardRecord,
	loadActiveMatchId,
	loadBoardRecord,
	parseBoardRecord,
	saveActiveMatchId,
	saveBoardRecord,
	type StorageLike,
} from "../app/src/game/chain/boardPersistence.ts"

class MemoryStorage implements StorageLike {
	private data = new Map<string, string>()
	getItem(key: string) {
		return this.data.get(key) ?? null
	}
	setItem(key: string, value: string) {
		this.data.set(key, value)
	}
	removeItem(key: string) {
		this.data.delete(key)
	}
}

const contract = "CCONTRACT"
const address = "GPLAYER"
const matchId = "42"
const board = {
	cells: Array.from({ length: 36 }, (_, i) => (i < 7 ? 1 : 0)),
	salts: Array.from({ length: 64 }, (_, i) => {
		const b = new Uint8Array(32)
		b[0] = i
		b[31] = 255 - i
		return b
	}),
	root: new Uint8Array(32).fill(7),
}

test("board record round-trips cells, all 64 salts and root", () => {
	const storage = new MemoryStorage()
	assert.equal(saveBoardRecord(storage, contract, matchId, address, board), true)
	const loaded = loadBoardRecord(storage, contract, matchId, address)
	assert.ok(loaded)
	assert.deepEqual(loaded.cells, board.cells)
	assert.equal(loaded.salts.length, 64)
	for (let i = 0; i < 64; i++) {
		assert.deepEqual(loaded.salts[i], board.salts[i])
	}
	assert.deepEqual(loaded.root, board.root)
})

test("board persistence survives a simulated reload with same localStorage", () => {
	const storage = new MemoryStorage()
	saveBoardRecord(storage, contract, matchId, address, board)
	saveActiveMatchId(storage, contract, address, matchId)
	// Simulate reload: new helper instance reads the same backing storage.
	const reloaded = loadBoardRecord(storage, contract, matchId, address)
	assert.ok(reloaded)
	assert.equal(loadActiveMatchId(storage, contract, address), matchId)
	assert.equal(
		boardStorageKey(contract, matchId, address),
		`orbit_duel_board_${contract}_${matchId}_${address}`,
	)
	assert.equal(
		activeMatchKey(contract, address),
		`orbit_duel_active_match_${contract}_${address}`,
	)
})

test("corrupt or incomplete records are rejected instead of trusted", () => {
	assert.equal(parseBoardRecord("not json"), null)
	assert.equal(parseBoardRecord(JSON.stringify({ cells: [1, 0] })), null)
	assert.equal(
		parseBoardRecord(
			JSON.stringify({
				cells: board.cells,
				salts: board.salts.slice(0, 63),
				root: "00",
			}),
		),
		null,
	)
	assert.equal(
		parseBoardRecord(
			JSON.stringify({
				cells: board.cells,
				salts: board.salts.map(() => "zz"),
				root: "00",
			}),
		),
		null,
	)
})

test("active match id validation and clearing", () => {
	const storage = new MemoryStorage()
	assert.equal(saveActiveMatchId(storage, contract, address, "not-a-number"), false)
	assert.equal(loadActiveMatchId(storage, contract, address), null)
	assert.equal(saveActiveMatchId(storage, contract, address, "42"), true)
	assert.equal(loadActiveMatchId(storage, contract, address), "42")
	clearActiveMatchId(storage, contract, address)
	assert.equal(loadActiveMatchId(storage, contract, address), null)

	saveBoardRecord(storage, contract, matchId, address, board)
	clearBoardRecord(storage, contract, matchId, address)
	assert.equal(loadBoardRecord(storage, contract, matchId, address), null)
})
