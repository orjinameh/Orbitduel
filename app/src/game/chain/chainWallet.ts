// Chain wallet adapters for Orbit Duel testnet play.
// Primary: OpenZeppelin Smart Account (passkey) + expiring Ed25519 session key.
// Fallback: browser-generated session keypair (clearly labelled, not a passkey).
import {
	Account,
	Address,
	Asset,
	BASE_FEE,
	Contract,
	Horizon,
	Keypair,
	Operation,
	TransactionBuilder,
	scValToNative,
	xdr,
} from "@stellar/stellar-sdk"
import { KeypairSigner, type AssembledTransaction } from "@stellar/stellar-sdk/contract"
import { rpc } from "@stellar/stellar-sdk"
import {
	SmartAccountKit,
	LocalStorageAdapter,
	createDefaultContext,
	createEd25519Signer,
} from "smart-account-kit"
import {
	ACCOUNT_WASM_HASH,
	ASSETS,
	ED25519_VERIFIER,
	FRIENDBOT_URL,
	GAME_CONTRACT_ID,
	NETWORK_PASSPHRASE,
	RELAYER_URL,
	RPC_URL,
	USDC_ISSUER,
	type AssetSymbol,
	WEBAUTHN_VERIFIER,
	XLM_SAC,
} from "./config"
import { Client as GameClient } from "./gameClient"

export interface SubmitResult {
	success: boolean
	hash?: string
	error?: string
}

export interface SessionInfo {
	ruleId: number
	validUntil: number
	sessionAddress: string
}

export interface ChainWallet {
	kind: "passkey" | "browser"
	address: string
	label: string
	client: GameClient
	submit<T>(tx: AssembledTransaction<T>): Promise<SubmitResult>
	getBalance(asset: AssetSymbol): Promise<bigint>
	// Browser-keypair wallets expose their testnet secret to sign x402 entry
	// payments locally; passkey smart-account wallets do not (not an Ed25519 G key).
	getX402Secret?: () => string
	ensureUsdcTrustline?: () => Promise<SubmitResult>
	disconnect?: () => Promise<void>
	session?: SessionInfo
	credentialId?: string
}

const SESSION_KEY = "orbit_duel_session_v1"
const BROWSER_KEY = "orbit_duel_browser_secret_v1"
const CREDENTIAL_KEY = "orbit_duel_credentials_v1"

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function hexToBytes(hex: string): Uint8Array {
	const out = new Uint8Array(hex.length / 2)
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	}
	return out
}

function countContexts(invocation: xdr.SorobanAuthorizedInvocation): number {
	const fn = invocation.function
	const t = fn.type
	let count =
		t === "sorobanAuthorizedFunctionTypeContractFn" ||
		t === "sorobanAuthorizedFunctionTypeCreateContractHostFn" ||
		t === "sorobanAuthorizedFunctionTypeCreateContractV2HostFn"
			? 1
			: 0
	for (const sub of invocation.subInvocations) {
		count += countContexts(sub)
	}
	return count
}

// ---------- read-only helpers ----------

const server = new rpc.Server(RPC_URL)

export const readClient = new GameClient({
	contractId: GAME_CONTRACT_ID,
	networkPassphrase: NETWORK_PASSPHRASE,
	rpcUrl: RPC_URL,
})

const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"

export async function getTokenBalance(
	assetContract: string,
	address: string,
): Promise<bigint> {
	const contract = new Contract(assetContract)
	const op = contract.call("balance", new Address(address).toScVal())
	const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), {
		fee: BASE_FEE,
		networkPassphrase: NETWORK_PASSPHRASE,
	})
		.addOperation(op)
		.setTimeout(30)
		.build()
	const sim = await server.simulateTransaction(tx)
	if (rpc.Api.isSimulationError(sim)) {
		throw new Error(sim.error)
	}
	const result = sim.result
	if (!result) throw new Error("balance simulation returned no result")
	const value = scValToNative(result.retval)
	return typeof value === "bigint" ? value : BigInt(value)
}

// ---------- passkey / Smart Account Kit ----------

let kitSingleton: SmartAccountKit | null = null

function getKit(): SmartAccountKit {
	if (!kitSingleton) {
		kitSingleton = new SmartAccountKit({
			rpcUrl: RPC_URL,
			networkPassphrase: NETWORK_PASSPHRASE,
			accountWasmHash: ACCOUNT_WASM_HASH,
			webauthnVerifierAddress: WEBAUTHN_VERIFIER,
			ed25519VerifierAddress: ED25519_VERIFIER,
			relayerUrl: RELAYER_URL,
			storage: new LocalStorageAdapter(CREDENTIAL_KEY),
			rpId: window.location.hostname,
			rpName: "Orbit Duel",
			allowedOrigins: [window.location.origin],
			indexerUrl: false,
			horizonUrl: false,
		})
	}
	return kitSingleton
}

interface StoredSession {
	contractId: string
	ruleId: number
	validUntil: number
	secret: string
	sessionAddress: string
}

function loadSession(contractId: string): StoredSession | null {
	try {
		const raw = sessionStorage.getItem(SESSION_KEY)
		if (!raw) return null
		const parsed = JSON.parse(raw) as StoredSession
		if (parsed.contractId !== contractId) return null
		return parsed
	} catch {
		return null
	}
}

function saveSession(session: StoredSession) {
	sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

async function ensureSession(kit: SmartAccountKit, contractId: string) {
	const latest = await kit.rpc.getLatestLedger()
	const stored = loadSession(contractId)
	if (stored && latest.sequence < stored.validUntil - 5) {
		kit.externalSigners.addEd25519FromSecret(stored.secret)
		const pub = Keypair.fromSecret(stored.secret).rawPublicKey()
		const pubHex = Array.from(pub)
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("")
		return {
			ruleId: stored.ruleId,
			validUntil: stored.validUntil,
			sessionAddress: stored.sessionAddress,
			pubHex,
			secret: stored.secret,
		}
	}

	// One ephemeral Ed25519 key per browser session, stored only in sessionStorage.
	const sessionKeypair = Keypair.random()
	const secret = sessionKeypair.secret()
	const { publicKey: pubHex } = kit.externalSigners.addEd25519FromSecret(secret)
	const sessionAddress = sessionKeypair.publicKey()
	const ed25519Signer = createEd25519Signer(
		ED25519_VERIFIER,
		hexToBytes(pubHex),
	)

	const ruleId = Number(await kit.rules.count())
	const validUntil = latest.sequence + 720
	// One expiring session rule authorizes the ephemeral key. Default context is
	// used because game calls include token sub-invocations (escrow transfer)
	// in the same auth entry; expiry + sessionStorage keep it short-lived.
	const addRuleTx = await kit.rules.add(
		createDefaultContext(),
		"orbit-session",
		[ed25519Signer],
		new Map(),
		validUntil,
	)
	const addRuleRes = await kit.signAndSubmitAdmin(addRuleTx)
	if (!addRuleRes.success) {
		throw new Error(
			`Could not add session key rule: ${addRuleRes.error?.message ?? "unknown error"}`,
		)
	}
	saveSession({
		contractId,
		ruleId,
		validUntil,
		secret,
		sessionAddress,
	})
	return {
		ruleId,
		validUntil,
		sessionAddress,
		pubHex,
		secret,
	}
}

async function makePasskeyWallet(
	kit: SmartAccountKit,
	contractId: string,
	credentialId?: string,
): Promise<ChainWallet> {
	const session = await ensureSession(kit, contractId)
	const ed25519Signer = createEd25519Signer(
		ED25519_VERIFIER,
		hexToBytes(session.pubHex),
	)
	const selected = [
		{
			type: "ed25519" as const,
			ed25519PublicKey: session.pubHex,
			signer: ed25519Signer,
			label: "orbit-session",
		},
	]
	const client = new GameClient({
		contractId: GAME_CONTRACT_ID,
		networkPassphrase: NETWORK_PASSPHRASE,
		rpcUrl: RPC_URL,
	})

	const wallet: ChainWallet = {
		kind: "passkey",
		address: contractId,
		label: "Passkey smart account · session key",
		credentialId,
		client,
		session: {
			ruleId: session.ruleId,
			validUntil: session.validUntil,
			sessionAddress: session.sessionAddress,
		},
		async submit(tx) {
			try {
				const latest = await kit.rpc.getLatestLedger()
				if (latest.sequence >= session.validUntil - 5) {
					return {
						success: false,
						error:
							"Session key expired. Sign in with your passkey again to add a fresh session rule.",
					}
				}
				const res = await kit.multiSigners.operation(tx, selected, {
					resolveContextRuleIds: (entry) => {
						const n = Math.max(1, countContexts(entry.rootInvocation))
						return Array.from({ length: n }, () => session.ruleId)
					},
				})
				if (!res.success) {
					return {
						success: false,
						hash: res.hash,
						error: `${res.error?.message ?? "Transaction failed"}${res.error?.code ? ` (${res.error.code})` : ""}`,
					}
				}
				return { success: true, hash: res.hash }
			} catch (err) {
				return {
					success: false,
					error: err instanceof Error ? err.message : String(err),
				}
			}
		},
		async getBalance(asset) {
			return getTokenBalance(ASSETS[asset].sac, contractId)
		},
		async disconnect() {
			await kit.disconnect()
		},
	}
	return wallet
}

export async function restorePasskeyWallet(): Promise<ChainWallet | null> {
	try {
		const kit = getKit()
		const res = await kit.connectWallet()
		if (!res) return null
		return makePasskeyWallet(kit, res.contractId, res.credentialId)
	} catch {
		return null
	}
}

export async function createPasskeyWallet(userName: string): Promise<ChainWallet> {
	const kit = getKit()
	const created = await kit.createWallet("Orbit Duel", userName, {
		autoSubmit: true,
		autoFund: true,
		nativeTokenContract: XLM_SAC,
	})
	if (!created.submitResult?.success) {
		throw new Error(
			`Passkey wallet deployment failed: ${created.submitResult?.error?.message ?? "unknown error"}`,
		)
	}
	if (created.fundResult && !created.fundResult.success) {
		throw new Error(
			`Passkey wallet deployed (${created.contractId}) but testnet funding failed: ${created.fundResult.error?.message ?? "unknown error"}`,
		)
	}
	return makePasskeyWallet(kit, created.contractId, created.credentialId)
}

export async function signInPasskeyWallet(): Promise<ChainWallet> {
	const kit = getKit()
	const res = await kit.connectWallet({ prompt: true })
	if (!res) throw new Error("No passkey selected")
	return makePasskeyWallet(kit, res.contractId, res.credentialId)
}

// ---------- browser session keypair fallback ----------

function loadBrowserSecret(): string | null {
	try {
		return (
			localStorage.getItem(BROWSER_KEY) ?? sessionStorage.getItem(BROWSER_KEY)
		)
	} catch {
		return null
	}
}

export function hasBrowserSession(): boolean {
	return Boolean(loadBrowserSecret())
}

export async function restoreBrowserWallet(): Promise<ChainWallet | null> {
	if (!hasBrowserSession()) return null
	try {
		return await createBrowserWallet()
	} catch {
		return null
	}
}

export async function createBrowserWallet(): Promise<ChainWallet> {
	let secret = loadBrowserSecret()
	let kp: Keypair
	if (secret) {
		kp = Keypair.fromSecret(secret)
		// Keep the testnet fallback key across refreshes and browser restarts.
		try {
			localStorage.setItem(BROWSER_KEY, secret)
		} catch {
			// ignore
		}
	} else {
		kp = Keypair.random()
		secret = kp.secret()
		localStorage.setItem(BROWSER_KEY, secret)
	}
	const address = kp.publicKey()
	// Ensure the classic testnet account exists and has XLM.
	try {
		await server.getAccount(address)
	} catch {
		const res = await fetch(`${FRIENDBOT_URL}?addr=${address}`)
		if (!res.ok) {
			const text = await res.text()
			throw new Error(`Friendbot failed for browser key: ${text.slice(0, 160)}`)
		}
		for (let i = 0; i < 12; i++) {
			try {
				await server.getAccount(address)
				break
			} catch {
				await sleep(1000)
			}
		}
	}
	const signer = new KeypairSigner(kp, NETWORK_PASSPHRASE)
	const client = new GameClient({
		contractId: GAME_CONTRACT_ID,
		networkPassphrase: NETWORK_PASSPHRASE,
		rpcUrl: RPC_URL,
		publicKey: address,
		signTransaction: signer,
		signAuthEntry: signer,
	})
	const wallet: ChainWallet = {
		kind: "browser",
		address,
		label: "Browser session keypair (NOT a passkey)",
		client,
		getX402Secret: () => secret,
		async submit(tx) {
			try {
				const sent = await tx.signAndSend()
				const hash =
					sent.sendTransactionResponse?.hash ??
					sent.getTransactionResponse?.txHash
				const status = sent.getTransactionResponse?.status
				if (status !== "SUCCESS") {
					return {
						success: false,
						hash,
						error: `Transaction ${status ?? "failed"}`,
					}
				}
				return { success: true, hash }
			} catch (err) {
				return {
					success: false,
					error: err instanceof Error ? err.message : String(err),
				}
			}
		},
		async getBalance(asset) {
			return getTokenBalance(ASSETS[asset].sac, address)
		},
		async ensureUsdcTrustline() {
			try {
				const horizon = new Horizon.Server("https://horizon-testnet.stellar.org")
				const account = await horizon.loadAccount(address)
				const hasTrustline = account.balances.some(
					(b) =>
						"asset_code" in b &&
						b.asset_code === "USDC" &&
						"asset_issuer" in b &&
						b.asset_issuer === USDC_ISSUER,
				)
				if (hasTrustline) return { success: true }
				const tx = new TransactionBuilder(account, {
					fee: BASE_FEE,
					networkPassphrase: NETWORK_PASSPHRASE,
				})
					.addOperation(
						Operation.changeTrust({
							asset: new Asset("USDC", USDC_ISSUER),
						}),
					)
					.setTimeout(60)
					.build()
				tx.sign(kp)
				const res = await horizon.submitTransaction(tx)
				return { success: true, hash: res.hash }
			} catch (err) {
				return {
					success: false,
					error: err instanceof Error ? err.message : String(err),
				}
			}
		},
		async disconnect() {
			localStorage.removeItem(BROWSER_KEY)
			sessionStorage.removeItem(BROWSER_KEY)
		},
	}
	return wallet
}
