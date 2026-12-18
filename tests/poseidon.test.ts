import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import {
	bigIntToBytes32,
	bytesToBigInt,
	poseidon2,
} from "../scripts/lib/poseidon.mjs"
import {
	buildBoard,
	legalBoardA,
	merklePath,
} from "../scripts/lib/board.mjs"

const vectors = JSON.parse(
	readFileSync(new URL("../shared/poseidon_vectors.json", import.meta.url), "utf8"),
) as { vectors: { inputs: string[]; output: string }[] }

test("Node Poseidon(2) matches every shared circomlib vector", () => {
	assert.ok(vectors.vectors.length >= 6)
	for (const v of vectors.vectors) {
		const a = BigInt(v.inputs[0] as string)
		const b = BigInt(v.inputs[1] as string)
		assert.equal(poseidon2(a, b), BigInt(v.output))
	}
})

test("Poseidon Merkle roots and openings are deterministic and valid", () => {
	const cells = legalBoardA()
	const salts = Array.from({ length: 64 }, (_, i) => {
		const s = Buffer.alloc(32)
		for (let j = 0; j < 31; j++) s[j] = (1 + i * 7 + j) & 0xff
		return s
	})
	const a = buildBoard(cells, { salts })
	const b = buildBoard(cells, { salts })
	assert.equal(a.root.toString("hex"), b.root.toString("hex"))
	assert.equal(a.root.length, 32)
	assert.equal(merklePath(a, 0).length, 192)
	for (const idx of [0, 13, 35]) {
		let node = bytesToBigInt(a.levels[0][idx])
		let pos = idx
		const path = merklePath(a, idx)
		for (let level = 0; level < 6; level++) {
			const sib = bytesToBigInt(path.subarray(level * 32, (level + 1) * 32))
			node = pos & 1 ? poseidon2(sib, node) : poseidon2(node, sib)
			pos >>= 1
		}
		assert.equal(Buffer.from(bigIntToBytes32(node)).toString("hex"), a.root.toString("hex"))
	}
})
