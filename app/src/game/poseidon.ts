// Poseidon(2) on BN254 matching circomlib's Poseidon(2) circuit and the
// Soroban host Poseidon permutation used by the game contract.
// Parameters: t=3, d=5, rounds_f=8, rounds_p=57; state = [0, a, b].
import {
	POSEIDON_C,
	POSEIDON_FIELD,
	POSEIDON_M,
} from "./poseidonConstants"

const FIELD = POSEIDON_FIELD
const C: readonly bigint[] = POSEIDON_C.map((x) => BigInt(x))
const M: readonly (readonly bigint[])[] = POSEIDON_M.map((row) =>
	row.map((x) => BigInt(x)),
)
const ROUNDS = 65
const ROUNDS_F_HALF = 4
const ROUNDS_P = 57

function pow5(a: bigint): bigint {
	const a2 = (a * a) % FIELD
	return (((a2 * a2) % FIELD) * a) % FIELD
}

export function poseidon2(a: bigint, b: bigint): bigint {
	let s0 = 0n
	let s1 = ((a % FIELD) + FIELD) % FIELD
	let s2 = ((b % FIELD) + FIELD) % FIELD
	for (let r = 0; r < ROUNDS; r++) {
		s0 = (s0 + (C[r * 3] as bigint)) % FIELD
		s1 = (s1 + (C[r * 3 + 1] as bigint)) % FIELD
		s2 = (s2 + (C[r * 3 + 2] as bigint)) % FIELD
		if (r < ROUNDS_F_HALF || r >= ROUNDS_F_HALF + ROUNDS_P) {
			s0 = pow5(s0)
			s1 = pow5(s1)
			s2 = pow5(s2)
		} else {
			s0 = pow5(s0)
		}
		const m0 = M[0] as readonly bigint[]
		const m1 = M[1] as readonly bigint[]
		const m2 = M[2] as readonly bigint[]
		const t0 =
			((m0[0] as bigint) * s0 +
				(m0[1] as bigint) * s1 +
				(m0[2] as bigint) * s2) %
			FIELD
		const t1 =
			((m1[0] as bigint) * s0 +
				(m1[1] as bigint) * s1 +
				(m1[2] as bigint) * s2) %
			FIELD
		const t2 =
			((m2[0] as bigint) * s0 +
				(m2[1] as bigint) * s1 +
				(m2[2] as bigint) * s2) %
			FIELD
		s0 = t0
		s1 = t1
		s2 = t2
	}
	return s0
}

export function bytesToBigInt(bytes: Uint8Array): bigint {
	let n = 0n
	for (const b of bytes) n = (n << 8n) | BigInt(b)
	return n
}

export function bigIntToBytes32(n: bigint): Uint8Array {
	if (n < 0n || n >= 1n << 256n) throw new Error("value out of 32-byte range")
	const out = new Uint8Array(32)
	let x = n
	for (let i = 31; i >= 0; i--) {
		out[i] = Number(x & 0xffn)
		x >>= 8n
	}
	return out
}

export function bytesToHex(bytes: Uint8Array): string {
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
}

export function hexToBytes(hex: string): Uint8Array {
	if (hex.length % 2 !== 0) throw new Error("bad hex length")
	const out = new Uint8Array(hex.length / 2)
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	}
	return out
}

/** 32-byte field element helpers (big-endian) for salts/paths/roots. */
export function fieldBytesToDecimal(bytes: Uint8Array): string {
	return bytesToBigInt(bytes).toString()
}

export function canonicalFieldBytes(bytes: Uint8Array): Uint8Array {
	if (bytes.length !== 32) throw new Error("field element must be 32 bytes")
	const n = bytesToBigInt(bytes)
	return n < FIELD ? bytes : bigIntToBytes32(n % FIELD)
}

/** Address hash: sha256(address_string) first 31 bytes + zero byte. */
export function addressHashFromDigest(digest: Uint8Array): bigint {
	if (digest.length !== 32) throw new Error("sha256 digest must be 32 bytes")
	const h = new Uint8Array(32)
	h[0] = 0
	h.set(digest.subarray(0, 31), 1)
	return bytesToBigInt(h)
}
