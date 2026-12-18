// Orbit Duel board commitments — browser implementation.
// MUST match contracts/game/src/lib.rs and scripts/lib/board.mjs:
//   leaf_i = sha256(byte(cell_bit) || salt_i[32])
//   node   = sha256(left[32] || right[32])
// 36 board cells + 28 zero-padding leaves = 64 leaves, depth 6.

export const N = 6
export const CELLS = 36
export const LEAVES = 64
export const DEPTH = 6
export const SHIP_CELLS = 7
export const FLEET = [3, 2, 2] as const
export const SHIP_NAMES = ["Cruiser", "Destroyer", "Submarine"] as const

export interface Ship {
	t: 0 | 1 | 2
	len: number
	x: number
	y: number
	v: number // 0 horizontal, 1 vertical
}

export interface CommittedBoard {
	cells: number[]
	salts: Uint8Array[]
	levels: Uint8Array[][]
	root: Uint8Array
}

export interface Opening {
	index: number
	result: 0 | 1
	salt: Uint8Array
	path: Uint8Array
}

export const blankShips = (): Ship[] =>
	FLEET.map((len, t) => ({ t: t as 0 | 1 | 2, len, x: -1, y: -1, v: 0 }))

export function cellsOf(s: Ship): number[] {
	const out: number[] = []
	for (let k = 0; k < s.len; k++) {
		out.push(s.v ? (s.y + k) * N + s.x : s.y * N + s.x + k)
	}
	return out
}

export function gridOf(ships: Ship[]): number[] {
	const g = Array<number>(CELLS).fill(-1)
	ships.forEach((s, i) => {
		if (s.x >= 0) cellsOf(s).forEach((c) => (g[c] = i))
	})
	return g
}

export function isDead(s: Ship, shots: number[]): boolean {
	return cellsOf(s).every((c) => shots[c] === 2)
}

export function hitCount(shots: number[]): number {
	return shots.filter((v) => v === 2).length
}

export function autoShips(): Ship[] {
	for (;;) {
		const ships = blankShips()
		const occupied = new Set<number>()
		let ok = true
		ships.forEach((s) => {
			if (!ok) return
			for (let k = 0; k < 80; k++) {
				s.v = Math.floor(Math.random() * 2)
				s.x = Math.floor(Math.random() * (s.v ? N : N - s.len + 1))
				s.y = Math.floor(Math.random() * (s.v ? N - s.len + 1 : N))
				const cs = cellsOf(s)
				if (!cs.some((c) => occupied.has(c))) {
					cs.forEach((c) => occupied.add(c))
					return
				}
			}
			ok = false
		})
		if (ok) return ships
	}
}

export function shipsToCells(ships: Ship[]): number[] {
	const cells = Array<number>(CELLS).fill(0)
	ships.forEach((s) => {
		if (s.x >= 0) cellsOf(s).forEach((c) => (cells[c] = 1))
	})
	return cells
}

// ---------- SHA-256 / Merkle ----------

export async function sha256(...parts: Uint8Array[]): Promise<Uint8Array> {
	let total = 0
	for (const p of parts) total += p.length
	const data = new Uint8Array(total)
	let off = 0
	for (const p of parts) {
		data.set(p, off)
		off += p.length
	}
	const digest = await crypto.subtle.digest("SHA-256", data)
	return new Uint8Array(digest)
}

export function randomSalt(): Uint8Array {
	const salt = new Uint8Array(32)
	crypto.getRandomValues(salt)
	return salt
}

export function toHex(bytes: Uint8Array): string {
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
}

export function shortHex(bytes: Uint8Array, n = 8): string {
	return `0x${toHex(bytes).slice(0, n)}`
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false
	let diff = 0
	for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
	return diff === 0
}

async function leafHash(bit: number, salt: Uint8Array): Promise<Uint8Array> {
	const data = new Uint8Array(33)
	data[0] = bit & 1
	data.set(salt, 1)
	return sha256(data)
}

export async function buildBoard(
	cells: number[],
	salts?: Uint8Array[],
): Promise<CommittedBoard> {
	if (cells.length !== CELLS) throw new Error("board must have 36 cells")
	const useSalts = salts ?? Array.from({ length: LEAVES }, () => randomSalt())
	if (useSalts.length !== LEAVES) throw new Error("expected 64 salts")
	const level0: Uint8Array[] = []
	for (let i = 0; i < LEAVES; i++) {
		const bit = i < CELLS ? (cells[i] ?? 0) : 0
		level0.push(await leafHash(bit, useSalts[i] as Uint8Array))
	}
	const levels: Uint8Array[][] = [level0]
	let level = level0
	while (level.length > 1) {
		const next: Uint8Array[] = []
		for (let i = 0; i < level.length; i += 2) {
			next.push(await sha256(level[i] as Uint8Array, level[i + 1] as Uint8Array))
		}
		levels.push(next)
		level = next
	}
	return {
		cells: [...cells],
		salts: useSalts,
		levels,
		root: levels[DEPTH]?.[0] as Uint8Array,
	}
}

export function merklePath(board: CommittedBoard, index: number): Uint8Array {
	const out = new Uint8Array(DEPTH * 32)
	let idx = index
	for (let level = 0; level < DEPTH; level++) {
		out.set(board.levels[level]?.[idx ^ 1] as Uint8Array, level * 32)
		idx >>= 1
	}
	return out
}

export function openingFor(board: CommittedBoard, index: number): Opening {
	return {
		index,
		result: board.cells[index] as 0 | 1,
		salt: board.salts[index] as Uint8Array,
		path: merklePath(board, index),
	}
}

/** Recompute the root from one opened leaf. Returns false on any mismatch. */
export async function verifyOpening(
	root: Uint8Array,
	opening: Opening,
): Promise<boolean> {
	if (opening.salt.length !== 32 || opening.path.length !== DEPTH * 32) {
		return false
	}
	if (opening.result !== 0 && opening.result !== 1) return false
	if (opening.index < 0 || opening.index >= CELLS) return false
	let node = await leafHash(opening.result, opening.salt)
	let idx = opening.index
	for (let level = 0; level < DEPTH; level++) {
		const sib = opening.path.slice(level * 32, (level + 1) * 32)
		node =
			(idx & 1) === 0
				? await sha256(node, sib)
				: await sha256(sib, node)
		idx >>= 1
	}
	return bytesEqual(node, root)
}

/** Verify a full reveal: commitment root, fleet legality, and all moves. */
export async function verifyReveal(
	root: Uint8Array,
	board: CommittedBoard,
	moves: { index: number; result: number }[],
): Promise<{ ok: boolean; reason?: string }> {
	if (board.cells.length !== CELLS || board.salts.length !== LEAVES) {
		return { ok: false, reason: "bad reveal length" }
	}
	const rebuilt = await buildBoard(board.cells, board.salts)
	if (!bytesEqual(rebuilt.root, root)) {
		return { ok: false, reason: "commitment mismatch" }
	}
	if (!isLegalFleet(board.cells)) {
		return { ok: false, reason: "illegal fleet" }
	}
	for (const mv of moves) {
		if (board.cells[mv.index] !== mv.result) {
			return { ok: false, reason: "response inconsistent with reveal" }
		}
	}
	return { ok: true }
}

export function isLegalFleet(cells: number[]): boolean {
	if (cells.length !== CELLS) return false
	if (cells.some((b) => b !== 0 && b !== 1)) return false
	if (cells.reduce((a, b) => a + b, 0) !== SHIP_CELLS) return false

	const clear = (
		rem: number[],
		x: number,
		y: number,
		len: number,
		horizontal: boolean,
	): boolean => {
		for (let k = 0; k < len; k++) {
			const cx = horizontal ? x + k : x
			const cy = horizontal ? y : y + k
			if (cx < 0 || cx >= N || cy < 0 || cy >= N) return false
			if (rem[cy * N + cx] !== 1) return false
		}
		for (let k = 0; k < len; k++) {
			const cx = horizontal ? x + k : x
			const cy = horizontal ? y : y + k
			rem[cy * N + cx] = 0
		}
		return true
	}

	const singleLen2 = (rem: number[]): boolean => {
		const ones: number[] = []
		for (let i = 0; i < CELLS; i++) if (rem[i] === 1) ones.push(i)
		if (ones.length !== 2) return false
		const a = ones[0] as number
		const b = ones[1] as number
		const ax = a % N
		const ay = Math.floor(a / N)
		const bx = b % N
		const by = Math.floor(b / N)
		return (ay === by && bx === ax + 1) || (ax === bx && by === ay + 1)
	}

	const coverTwo = (rem: number[]): boolean => {
		if (rem.reduce((a, b) => a + b, 0) !== 4) return false
		for (let y = 0; y < N; y++) {
			for (let x = 0; x < N - 1; x++) {
				const tmp = [...rem]
				if (clear(tmp, x, y, 2, true) && singleLen2(tmp)) return true
			}
		}
		for (let x = 0; x < N; x++) {
			for (let y = 0; y < N - 1; y++) {
				const tmp = [...rem]
				if (clear(tmp, x, y, 2, false) && singleLen2(tmp)) return true
			}
		}
		return false
	}

	for (let y = 0; y < N; y++)
		for (let x = 0; x < N - 2; x++) {
			const rem = [...cells]
			if (clear(rem, x, y, 3, true) && coverTwo(rem)) return true
		}
	for (let x = 0; x < N; x++)
		for (let y = 0; y < N - 2; y++) {
			const rem = [...cells]
			if (clear(rem, x, y, 3, false) && coverTwo(rem)) return true
		}
	return false
}
