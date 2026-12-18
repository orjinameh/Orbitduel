// Browser fleet-legality prover.
// Downloads the circuit wasm + Groth16 zkey once, proves a legal 3/2/2 fleet
// with private board/salts/placement hints, and returns the 256-byte packed
// proof plus the 32-byte Poseidon Merkle root. Public signals are bound to
// matchId and the player's address hash (0x00 || sha256(address)[0..31]).
import {
	bigIntToBytes32,
	bytesToBigInt,
	bytesToHex,
	hexToBytes,
} from "../poseidon"
import { findPlacementHints, type CommittedBoard } from "../board"

export interface FleetProof {
	root: Uint8Array
	proof: Uint8Array
	publicSignals: string[]
}

const WASM_URL = "/zk/fleet.wasm"
const ZKEY_URL = "/zk/fleet.zkey"

let wasmPromise: Promise<Uint8Array> | null = null
let zkeyPromise: Promise<Uint8Array> | null = null

async function fetchArtifact(url: string): Promise<Uint8Array> {
	const res = await fetch(url)
	if (!res.ok) {
		throw new Error(`Failed to download ${url}: HTTP ${res.status}`)
	}
	return new Uint8Array(await res.arrayBuffer())
}

function loadWasm(): Promise<Uint8Array> {
	if (!wasmPromise) {
		wasmPromise = fetchArtifact(WASM_URL).catch((e) => {
			wasmPromise = null
			throw e
		})
	}
	return wasmPromise
}

function loadZkey(): Promise<Uint8Array> {
	if (!zkeyPromise) {
		zkeyPromise = fetchArtifact(ZKEY_URL).catch((e) => {
			zkeyPromise = null
			throw e
		})
	}
	return zkeyPromise
}

/** Leading zero byte + sha256(address_string)[0..31] -> canonical 248-bit field element. */
export async function addressHashDecimal(address: string): Promise<string> {
	const data = new TextEncoder().encode(address)
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data))
	const out = new Uint8Array(32)
	out[0] = 0
	out.set(digest.slice(0, 31), 1)
	return bytesToBigInt(out).toString()
}

function g1Hex(point: string[]): string {
	return (
		hex32(BigInt(point[0] as string)) + hex32(BigInt(point[1] as string))
	)
}

function hex32(value: bigint): string {
	return bytesToHex(bigIntToBytes32(value))
}

/** snarkjs G2 [x0, x1] -> Soroban x1||x0||y1||y0. */
function g2Hex(point: string[][]): string {
	return (
		hex32(BigInt(point[0]?.[1] as string)) +
		hex32(BigInt(point[0]?.[0] as string)) +
		hex32(BigInt(point[1]?.[1] as string)) +
		hex32(BigInt(point[1]?.[0] as string))
	)
}

function packProof(proof: {
	pi_a: string[]
	pi_b: string[][]
	pi_c: string[]
}): Uint8Array {
	const hex =
		g1Hex(proof.pi_a) + g2Hex(proof.pi_b) + g1Hex(proof.pi_c)
	if (hex.length !== 512) throw new Error("unexpected proof length")
	return hexToBytes(hex)
}

export async function proveFleet(
	board: CommittedBoard,
	matchId: bigint,
	address: string,
): Promise<FleetProof> {
	const hints = findPlacementHints(board.cells)
	if (!hints) throw new Error("Board is not a legal 3/2/2 fleet")
	const input = {
		board: board.cells.slice(0, 36).map((b) => Number(b) & 1),
		salts: board.salts
			.slice(0, 36)
			.map((s) => bytesToBigInt(s).toString()),
		shipX: hints.shipX,
		shipY: hints.shipY,
		shipDir: hints.shipDir,
		matchId: matchId.toString(),
		addressHash: await addressHashDecimal(address),
	}
	const [wasm, zkey, { groth16 }] = await Promise.all([
		loadWasm(),
		loadZkey(),
		import("snarkjs"),
	])
	const { proof, publicSignals } = (await groth16.fullProve(
		input,
		wasm,
		zkey,
	)) as {
		proof: { pi_a: string[]; pi_b: string[][]; pi_c: string[] }
		publicSignals: string[]
	}
	if (publicSignals.length !== 3) {
		throw new Error(`unexpected public signal count: ${publicSignals.length}`)
	}
	if (BigInt(publicSignals[1] as string) !== matchId) {
		throw new Error("Proof public signal mismatch: matchId")
	}
	if (BigInt(publicSignals[2] as string) !== BigInt(input.addressHash)) {
		throw new Error("Proof public signal mismatch: addressHash")
	}
	const root = bigIntToBytes32(BigInt(publicSignals[0] as string))
	if (bytesToHex(root) !== bytesToHex(board.root)) {
		throw new Error("Proof public signal mismatch: root")
	}
	return { root, proof: packProof(proof), publicSignals }
}
