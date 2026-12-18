import { useCallback, useEffect, useRef, useState } from "react"
import {
	blankShips,
	buildBoard,
	type CommittedBoard,
	hitCount,
	N,
	type Ship,
	shipsToCells,
	verifyReveal,
} from "./board"
import { Fleet, IsoBoard } from "./IsoBoard"
import { Setup } from "./Setup"
import { beep, boom, buzz } from "./sound"
import {
	cancelUnjoined,
	claimTimeout,
	commitBoard,
	createMatch,
	deadlineReached,
	fireAt,
	getMatch,
	isParticipant,
	joinMatch,
	loadActiveMatchId,
	loadBoard,
	loadShips,
	saveActiveMatchId,
	clearActiveMatchId,
	mustActPlayer,
	opponentOf,
	pendingIndex,
	respondOpening,
	revealBoard,
	saveBoard,
	saveShips,
	shotsByAttacker,
} from "./chain/chainApi"
import {
	createBrowserWallet,
	createPasskeyWallet,
	restoreBrowserWallet,
	restorePasskeyWallet,
	signInPasskeyWallet,
	type ChainWallet,
	type SubmitResult,
} from "./chain/chainWallet"
import {
	ASSETS,
	ASSET_OPTIONS,
	assetBySac,
	DEFAULT_ASSET,
	explorerContract,
	explorerTx,
	formatUnits,
	GAME_CONTRACT_ID,
	type AssetSymbol,
} from "./chain/config"
import { postWithX402 } from "./chain/x402"
import type { MatchState, Move } from "./chain/gameClient"

function errorText(e: unknown): string {
	if (e instanceof Error) return e.message
	if (typeof e === "string") return e
	if (e && typeof e === "object") {
		const o = e as {
			message?: unknown
			error?: unknown
			toString?: () => string
		}
		if (typeof o.message === "string") return o.message
		if (
			o.error &&
			typeof o.error === "object" &&
			typeof (o.error as { message?: unknown }).message === "string"
		) {
			return (o.error as { message: string }).message
		}
		if (typeof o.error === "string") return o.error
		try {
			return JSON.stringify(e)
		} catch {
			return o.toString?.() ?? "Unknown error"
		}
	}
	return String(e)
}

type Stage = "lobby" | "setup" | "match"

type ProofState =
	| { kind: "verifying"; text: string }
	| { kind: "verified"; text: string; hash: string }
	| { kind: "error"; text: string }
	| null

interface TxEntry {
	id: number
	label: string
	hash?: string
	status: "success" | "failed"
	error?: string
	at: number
}

interface AgentPersonaInfo {
	id: string
	label: string
	blurb: string
}

interface AgentStatus {
	configured: boolean
	network?: string
	service?: string
	name?: string
	address?: string
	persona?: string
	personas?: AgentPersonaInfo[]
	balances?: {
		USDC: string
		XLM: string
	}
	record?: {
		wins: number
		losses: number
		played: number
		unfinished?: number
		cancelled?: number
	}
	recordScope?: string
	recentMatches?: Array<{
		id: number
		phase: string
		winner: string | null
		agentWon: boolean | null
		opponent: string | null
	}>
	entry?: {
		x402: boolean
		network: string
		asset: string
		amount: string
		amountDisplay: string
		payTo: string
	}
	matchesScanned?: number
	trashTalkSample?: string
	error?: string
	envNeeded?: string[]
}

interface AgentAction {
	type: string
	hash?: string
	label?: string
	taunt?: string
	cell?: number
	result?: number
}

interface AgentFeedEntry {
	id: number
	text: string
}

const SAVED_MATCHES_KEY = "orbit_duel_matches_v1"

const shortAddr = (a: string) =>
	a.length > 13 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a

const parseMatchId = (raw: string): bigint | null => {
	const trimmed = raw.trim()
	if (!/^\d+$/.test(trimmed)) return null
	try {
		return BigInt(trimmed)
	} catch {
		return null
	}
}

function loadSavedMatches(): bigint[] {
	try {
		const raw = localStorage.getItem(SAVED_MATCHES_KEY)
		if (!raw) return []
		const arr = JSON.parse(raw) as string[]
		return arr
			.map((s) => parseMatchId(String(s)))
			.filter((v): v is bigint => v !== null)
	} catch {
		return []
	}
}

function saveMatches(ids: bigint[]) {
	try {
		localStorage.setItem(
			SAVED_MATCHES_KEY,
			JSON.stringify(ids.map((id) => id.toString())),
		)
	} catch {
		// ignore
	}
}

const coordLabel = (idx: number) =>
	`${String.fromCharCode(65 + (idx % N))}${Math.floor(idx / N) + 1}`

const phaseLabel = (state: MatchState) => {
	switch (state.phase.tag) {
		case "Open":
			return "open · waiting for opponent"
		case "Committing":
			return "committing boards"
		case "Playing":
			return "battle"
		case "Reveal":
			return "reveal fleets"
		case "Finished":
			return "finished · settled"
		case "Cancelled":
			return "cancelled · refunded"
	}
	return "unknown"
}

export function ChainPlay({ onExit }: { onExit: () => void }) {
	const passkeyHostOk =
		typeof window === "undefined" ||
		!/^\d{1,3}(\.\d{1,3}){3}$/.test(window.location.hostname) &&
			window.location.hostname !== "[::1]"
	const [restoring, setRestoring] = useState(true)
	const [wallet, setWallet] = useState<ChainWallet | null>(null)
	const [walletBusy, setWalletBusy] = useState(false)
	const [walletError, setWalletError] = useState<string | null>(null)
	const [username, setUsername] = useState("")
	const [asset, setAsset] = useState<AssetSymbol>(DEFAULT_ASSET)
	const [stakeAmount, setStakeAmount] = useState("1")
	const [timeoutSec, setTimeoutSec] = useState("3600")
	const [joinId, setJoinId] = useState("")
	const [balances, setBalances] = useState<
		Record<AssetSymbol, bigint | null>
	>({ USDC: null, XLM: null })
	const [faucetBusy, setFaucetBusy] = useState(false)
	const [savedMatches, setSavedMatches] = useState<bigint[]>([])
	const [resumeId, setResumeId] = useState<bigint | null>(null)
	const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null)
	const [agentStatusBusy, setAgentStatusBusy] = useState(false)
	const [agentPersona, setAgentPersona] = useState("cautious")
	const [agentBusy, setAgentBusy] = useState(false)
	const [agentFeed, setAgentFeed] = useState<AgentFeedEntry[]>([])

	const [stage, setStage] = useState<Stage>("lobby")
	const [matchId, setMatchId] = useState<bigint | null>(null)
	const [state, setState] = useState<MatchState | null>(null)
	const [ships, setShips] = useState<Ship[]>(blankShips)
	const [board, setBoard] = useState<CommittedBoard | null>(null)
	const [myShips, setMyShips] = useState<Ship[] | null>(null)
	const [busy, setBusy] = useState(false)
	const [proof, setProof] = useState<ProofState>(null)
	const [error, setError] = useState<string | null>(null)
	const [log, setLog] = useState<TxEntry[]>([])
	const [retryTick, setRetryTick] = useState(0)
	const [, setClockTick] = useState(0)

	const busyRef = useRef(false)
	const boardRef = useRef<CommittedBoard | null>(null)
	const matchIdRef = useRef<bigint | null>(null)
	const walletRef = useRef<ChainWallet | null>(null)
	const createdIdRef = useRef<bigint | null>(null)
	const respondedKeyRef = useRef<string | null>(null)
	const logSeqRef = useRef(0)
	const agentAddressRef = useRef<string | null>(null)
	const agentPersonaRef = useRef("cautious")
	const agentInMatchRef = useRef(false)
	const agentTickBusyRef = useRef(false)
	const agentFeedSeqRef = useRef(0)
	const agentEndTauntKeyRef = useRef<string | null>(null)

	matchIdRef.current = matchId
	walletRef.current = wallet
	agentAddressRef.current = agentStatus?.address ?? null
	agentPersonaRef.current = agentPersona

	useEffect(() => {
		setSavedMatches(loadSavedMatches())
		const t = setInterval(() => setClockTick((x) => x + 1), 1000)
		return () => clearInterval(t)
	}, [])

	useEffect(() => {
		let cancelled = false
		;(async () => {
			const restored =
				(await restorePasskeyWallet()) ?? (await restoreBrowserWallet())
			if (!cancelled && restored) {
				setWallet(restored)
				walletRef.current = restored
			}
			if (!cancelled) setRestoring(false)
		})()
		return () => {
			cancelled = true
		}
	}, [])

	const refreshBalances = useCallback(async () => {
		const w = walletRef.current
		if (!w) return
		const results = await Promise.allSettled([
			w.getBalance("USDC"),
			w.getBalance("XLM"),
		])
		setBalances((prev) => ({
			USDC:
				results[0].status === "fulfilled" ? results[0].value : prev.USDC,
			XLM: results[1].status === "fulfilled" ? results[1].value : prev.XLM,
		}))
	}, [])

	useEffect(() => {
		if (!wallet) {
			setBalances({ USDC: null, XLM: null })
			return
		}
		void refreshBalances()
	}, [wallet, refreshBalances])

	const refreshAgentStatus = useCallback(async () => {
		setAgentStatusBusy(true)
		try {
			const res = await fetch("/api/agent/status")
			const data = (await res.json().catch(() => ({}))) as AgentStatus
			if (!res.ok) {
				setAgentStatus({
					configured: false,
					error: data.error || `Agent status failed (${res.status})`,
				})
				return
			}
			setAgentStatus(data)
			if (data.address) agentAddressRef.current = data.address
			if (data.persona) {
				setAgentPersona((prev) => prev || data.persona || "cautious")
			}
		} catch (e) {
			setAgentStatus({
				configured: false,
				error: errorText(e),
			})
		} finally {
			setAgentStatusBusy(false)
		}
	}, [])

	useEffect(() => {
		void refreshAgentStatus()
	}, [refreshAgentStatus])

	const addFeed = useCallback((text: string) => {
		agentFeedSeqRef.current += 1
		const id = agentFeedSeqRef.current
		setAgentFeed((prev) => [...prev, { id, text }].slice(-10))
	}, [])

	const rememberMatch = useCallback((id: bigint) => {
		setSavedMatches((prev) => {
			if (prev.some((p) => p === id)) return prev
			const next = [id, ...prev].slice(0, 12)
			saveMatches(next)
			return next
		})
	}, [])

	const rememberActiveMatch = useCallback((id: bigint, address: string) => {
		saveActiveMatchId(localStorage, GAME_CONTRACT_ID, address, id.toString())
		setResumeId(id)
	}, [])

	useEffect(() => {
		if (!wallet) {
			setResumeId(null)
			return
		}
		const raw = loadActiveMatchId(localStorage, GAME_CONTRACT_ID, wallet.address)
		setResumeId(raw ? BigInt(raw) : null)
	}, [wallet])

	const refreshMatch = useCallback(async (id?: bigint) => {
		const target = id ?? matchIdRef.current
		if (target === null) return null
		try {
			const s = await getMatch(target)
			setState(s)
			if (s.phase.tag === "Finished" || s.phase.tag === "Cancelled") {
				const w = walletRef.current
				if (w) {
					clearActiveMatchId(localStorage, GAME_CONTRACT_ID, w.address)
					setResumeId((cur) => (cur === target ? null : cur))
				}
			}
			const agentAddr = agentAddressRef.current
			agentInMatchRef.current = Boolean(
				agentAddr && (s.player_a === agentAddr || s.player_b === agentAddr),
			)
			return s
		} catch (e) {
			setError(errorText(e))
			return null
		}
	}, [])

	const addLog = useCallback((entry: Omit<TxEntry, "id" | "at">) => {
		logSeqRef.current += 1
		const id = logSeqRef.current
		setLog((prev) => [{ ...entry, id, at: Date.now() }, ...prev].slice(0, 120))
	}, [])

	const withTx = useCallback(
		async (label: string, fn: () => Promise<SubmitResult>): Promise<SubmitResult> => {
			if (busyRef.current) {
				return { success: false, error: "Another transaction is still submitting" }
			}
			busyRef.current = true
			setBusy(true)
			setError(null)
			setProof({ kind: "verifying", text: `verifying on-chain · ${label}` })
			try {
				const res = await fn()
				if (res.success && res.hash) {
					addLog({ label, hash: res.hash, status: "success" })
					setProof({
						kind: "verified",
						text: "verified on Stellar",
						hash: res.hash,
					})
					void refreshBalances()
					return res
				}
				const msg = res.error ?? "Transaction failed"
				addLog({ label, hash: res.hash, status: "failed", error: msg })
				setProof({ kind: "error", text: msg })
				setError(msg)
				return res
			} catch (e) {
				const msg = errorText(e)
				addLog({ label, status: "failed", error: msg })
				setProof({ kind: "error", text: msg })
				setError(msg)
				return { success: false, error: msg }
			} finally {
				busyRef.current = false
				setBusy(false)
			}
		},
		[addLog, refreshBalances],
	)

	const triggerAgent = useCallback(
		async (id: bigint, opts?: { silent?: boolean }) => {
			if (!agentAddressRef.current || !agentInMatchRef.current) return
			if (busyRef.current) return
			if (agentTickBusyRef.current) return
			agentTickBusyRef.current = true
			try {
				const res = await fetch("/api/agent/act", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						matchId: id.toString(),
						persona: agentPersonaRef.current,
					}),
				})
				const data = (await res.json().catch(() => ({}))) as {
					success?: boolean
					actions?: AgentAction[]
					taunt?: string | null
					state?: { phase?: string; matchId?: string }
					agent?: AgentStatus
					error?: string
				}
				if (!res.ok || !data.success) {
					if (!opts?.silent && data.error) {
						addFeed(`Nova: ${data.error}`)
					}
					return
				}
				const actions = data.actions ?? []
				if (actions.length) {
					for (const a of actions) {
						addLog({
							label: a.label || `Nova ${a.type}`,
							hash: a.hash,
							status: "success",
						})
						if (a.taunt) addFeed(`Nova: ${a.taunt}`)
					}
					if (data.agent) setAgentStatus(data.agent)
					await refreshMatch(id)
				} else if (data.taunt && data.state?.phase === "Finished") {
					const key = `${id.toString()}:finished`
					if (agentEndTauntKeyRef.current !== key) {
						agentEndTauntKeyRef.current = key
						addFeed(`Nova: ${data.taunt}`)
					}
					if (data.agent) setAgentStatus(data.agent)
				}
			} catch {
				// transient network/RPC error: polling will retry
			} finally {
				agentTickBusyRef.current = false
			}
		},
		[addFeed, addLog, refreshMatch],
	)

	// ---------- wallet actions ----------

	async function handleCreatePasskey() {
		setWalletError(null)
		setWalletBusy(true)
		try {
			const w = await createPasskeyWallet(
				username.trim() || "commander@orbit-duel",
			)
			setWallet(w)
			walletRef.current = w
			setStage("lobby")
		} catch (e) {
			setWalletError(errorText(e))
		} finally {
			setWalletBusy(false)
		}
	}

	async function handleSignInPasskey() {
		setWalletError(null)
		setWalletBusy(true)
		try {
			const w = await restorePasskeyWallet()
			if (!w) {
				// restorePasskeyWallet is silent; force a WebAuthn prompt instead.
				const prompted = await signInPasskeyWallet()
				setWallet(prompted)
				walletRef.current = prompted
			} else {
				setWallet(w)
				walletRef.current = w
			}
			setStage("lobby")
		} catch (e) {
			setWalletError(errorText(e))
		} finally {
			setWalletBusy(false)
		}
	}

	async function handleBrowserWallet() {
		setWalletError(null)
		setWalletBusy(true)
		try {
			const w = await createBrowserWallet()
			setWallet(w)
			walletRef.current = w
			setStage("lobby")
		} catch (e) {
			setWalletError(errorText(e))
		} finally {
			setWalletBusy(false)
		}
	}

	async function handleDisconnect() {
		if (!wallet) return
		try {
			await wallet.disconnect?.()
		} catch {
			// ignore
		}
		setWallet(null)
		walletRef.current = null
		setBalances({ USDC: null, XLM: null })
		setStage("lobby")
		setMatchId(null)
		matchIdRef.current = null
		setState(null)
		setBoard(null)
		boardRef.current = null
		setMyShips(null)
		setProof(null)
		setError(null)
		respondedKeyRef.current = null
		setAgentFeed([])
		agentInMatchRef.current = false
		agentEndTauntKeyRef.current = null
	}

	async function handleFaucet() {
		if (!wallet || faucetBusy) return
		setFaucetBusy(true)
		setError(null)
		try {
			if (wallet.kind === "browser" && wallet.ensureUsdcTrustline) {
				const trust = await wallet.ensureUsdcTrustline()
				if (!trust.success) {
					throw new Error(
						`Could not add testnet USDC trustline: ${trust.error ?? "unknown error"}`,
					)
				}
				if (trust.hash) {
					addLog({
						label: "Add testnet USDC trustline",
						hash: trust.hash,
						status: "success",
					})
				}
			}
			const res = await fetch("/api/faucet", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ address: wallet.address }),
			})
			const data = (await res.json().catch(() => ({}))) as {
				success?: boolean
				hash?: string
				amountDisplay?: string
				error?: string
			}
			if (!res.ok || !data.success) {
				throw new Error(data.error || `Faucet failed (${res.status})`)
			}
			addLog({
				label: `Testnet USDC faucet · ${data.amountDisplay ?? "5"} USDC`,
				hash: data.hash,
				status: "success",
			})
			if (data.hash) {
				setProof({
					kind: "verified",
					text: "testnet USDC faucet verified on Stellar",
					hash: data.hash,
				})
			}
			await refreshBalances()
		} catch (e) {
			const msg = errorText(e)
			setError(msg)
			setProof({ kind: "error", text: msg })
		} finally {
			setFaucetBusy(false)
		}
	}

	async function handleChallengeAgent() {
		if (!wallet || busy || agentBusy) return
		if (!agentStatus?.configured) {
			setError(
				agentStatus?.error ||
					"Commander Nova's server wallet is not configured. Set AGENT_SECRET on the server.",
			)
			return
		}
		const stake = Number(stakeAmount)
		const timeout = Number(timeoutSec)
		if (!Number.isFinite(stake) || stake <= 0) {
			setError(`Stake must be a positive ${asset} amount`)
			return
		}
		if (!Number.isFinite(timeout) || timeout <= 0) {
			setError("Timeout must be a positive number of seconds")
			return
		}
		const x402Secret = wallet.getX402Secret?.()
		if (!x402Secret) {
			setError(
				"x402 agent entry requires an Ed25519 wallet key (browser keypair fallback). Passkey smart-account wallets cannot sign the x402 exact payment yet — switch to the browser keypair wallet, or use Judge Mode.",
			)
			return
		}
		setAgentBusy(true)
		setError(null)
		setAgentFeed([])
		agentEndTauntKeyRef.current = null
		try {
			const x402Res = await postWithX402<{
				success?: boolean
				matchId?: string
				createTx?: string
				stakeDisplay?: string
				asset?: string
				taunt?: string
				agent?: AgentStatus
				error?: string
			}>(
				"/api/agent/start",
				{
					player: wallet.address,
					stakeAmount: stake,
					asset,
					timeout,
					persona: agentPersona,
				},
				x402Secret,
			)
			const data = x402Res.data
			if (x402Res.status !== 200 || !data.success || !data.matchId) {
				throw new Error(
					data.error ||
						`x402 entry failed (${x402Res.status}${x402Res.settlement?.errorReason ? `: ${x402Res.settlement.errorReason}` : ""})`,
				)
			}
			if (x402Res.settlement?.transaction) {
				addLog({
					label: `x402 entry fee · ${agentStatus?.entry?.amountDisplay ?? "0.001"} USDC paid to ${data.agent?.name ?? "Nova"}`,
					hash: x402Res.settlement.transaction,
					status: "success",
				})
				setProof({
					kind: "verified",
					text: "x402 entry fee settled on Stellar",
					hash: x402Res.settlement.transaction,
				})
			}
			const id = BigInt(data.matchId)
			addLog({
				label: `${data.agent?.name ?? "Nova"} created match #${id.toString()} & escrowed ${data.stakeDisplay ?? stakeAmount} ${data.asset ?? asset}`,
				hash: data.createTx,
				status: "success",
			})
			if (data.taunt) addFeed(`Nova: ${data.taunt}`)
			if (data.agent) setAgentStatus(data.agent)
			// The x402 fee settles just before the HTTP response is sent, so
			// re-read the agent status to show her updated wallet balance.
			void fetch("/api/agent/status")
				.then((r) => (r.ok ? (r.json() as Promise<AgentStatus>) : null))
				.then((st: AgentStatus | null) => {
					if (st?.configured) setAgentStatus(st)
				})
				.catch(() => {})
			rememberMatch(id)
			rememberActiveMatch(id, wallet.address)
			setMatchId(id)
			matchIdRef.current = id
			setState(null)
			setBoard(null)
			boardRef.current = null
			setMyShips(null)
			setShips(blankShips())
			respondedKeyRef.current = null
			agentInMatchRef.current = true

			const joinRes = await withTx(
				`Join Nova's match #${id.toString()} & escrow ${stakeAmount} ${asset}`,
				() => joinMatch(wallet, id),
			)
			if (!joinRes.success) {
				setJoinId(id.toString())
				setStage("lobby")
				throw new Error(
					`Nova created match #${id.toString()}, but joining failed: ${joinRes.error ?? "unknown"}. Open match #${id.toString()} from the lobby to retry joining.`,
				)
			}
			const s = await refreshMatch(id)
			setShips(blankShips())
			setStage(s?.phase.tag === "Open" ? "match" : "setup")
		} catch (e) {
			const msg = errorText(e)
			setError(msg)
			setProof({ kind: "error", text: msg })
		} finally {
			setAgentBusy(false)
		}
	}

	// ---------- match entry ----------

	async function handleCreateMatch() {
		if (!wallet) return
		const stake = Number(stakeAmount)
		const timeout = Number(timeoutSec)
		if (!Number.isFinite(stake) || stake <= 0) {
			setError(`Stake must be a positive ${asset} amount`)
			return
		}
		if (!Number.isFinite(timeout) || timeout <= 0) {
			setError("Timeout must be a positive number of seconds")
			return
		}
		createdIdRef.current = null
		const res = await withTx(
			`Create match & escrow ${stakeAmount} ${asset}`,
			async () => {
				const created = await createMatch(wallet, stake, timeout, asset)
				createdIdRef.current = created.matchId
				return created.result
			},
		)
		if (!res.success || createdIdRef.current === null) return
		const id = createdIdRef.current
		rememberMatch(id)
		rememberActiveMatch(id, wallet.address)
		setMatchId(id)
		matchIdRef.current = id
		setState(null)
		setBoard(null)
		boardRef.current = null
		setMyShips(null)
		setShips(blankShips())
		respondedKeyRef.current = null
		setStage("setup")
		await refreshMatch(id)
	}

	async function openMatch(id: bigint) {
		if (!wallet) return
		setError(null)
		setProof(null)
		try {
			const s = await getMatch(id)
			setMatchId(id)
			matchIdRef.current = id
			setState(s)
			const agentAddr = agentAddressRef.current
			agentInMatchRef.current = Boolean(
				agentAddr && (s.player_a === agentAddr || s.player_b === agentAddr),
			)
			rememberMatch(id)
			if (isParticipant(s, wallet.address)) rememberActiveMatch(id, wallet.address)
			respondedKeyRef.current = null
			const b = await loadBoard(id, wallet.address)
			const sh = loadShips(id, wallet.address)
			boardRef.current = b
			setBoard(b)
			setMyShips(sh)
			if (b) {
				setStage("match")
			} else if (
				isParticipant(s, wallet.address) &&
				s.phase.tag === "Committing"
			) {
				setShips(sh ?? blankShips())
				setStage("setup")
			} else if (s.phase.tag === "Open" && s.player_a === wallet.address) {
				setShips(sh ?? blankShips())
				setStage("setup")
			} else {
				setStage("match")
			}
		} catch (e) {
			setError(errorText(e))
		}
	}

	async function handleOpenById() {
		const id = parseMatchId(joinId)
		if (id === null) {
			setError("Enter a numeric match id")
			return
		}
		await openMatch(id)
	}

	// ---------- polling ----------

	useEffect(() => {
		if (!wallet || matchId === null || stage !== "match") return
		let cancelled = false
		let timer: number | undefined
		const tick = async () => {
			try {
				const s = await getMatch(matchId)
				if (!cancelled) {
					setState(s)
					if (s.phase.tag === "Finished" || s.phase.tag === "Cancelled") {
						clearActiveMatchId(localStorage, GAME_CONTRACT_ID, wallet.address)
						setResumeId((cur) => (cur === matchId ? null : cur))
					}
					const agentAddr = agentAddressRef.current
					agentInMatchRef.current = Boolean(
						agentAddr && (s.player_a === agentAddr || s.player_b === agentAddr),
					)
					if (
						agentInMatchRef.current &&
						!busyRef.current &&
						s.phase.tag !== "Finished" &&
						s.phase.tag !== "Cancelled"
					) {
						void triggerAgent(matchId, { silent: true })
					}
				}
			} catch {
				// transient RPC errors: keep polling
			}
			if (!cancelled) timer = window.setTimeout(tick, 3000)
		}
		void tick()
		return () => {
			cancelled = true
			if (timer) clearTimeout(timer)
		}
	}, [wallet, matchId, stage, triggerAgent])

	// ---------- setup ----------

	async function handleSetupDone() {
		if (!wallet || matchId === null) return
		try {
			const b = await buildBoard(shipsToCells(ships))
			saveBoard(matchId, wallet.address, b)
			saveShips(matchId, wallet.address, ships)
			boardRef.current = b
			setBoard(b)
			setMyShips(ships)
			const s = state ?? (await refreshMatch(matchId))
			if (
				s &&
				s.phase.tag === "Committing" &&
				isParticipant(s, wallet.address)
			) {
				const res = await withTx("Commit board root", () =>
					commitBoard(wallet, matchId, b),
				)
				if (!res.success) return
				await refreshMatch(matchId)
				setStage("match")
				void triggerAgent(matchId)
				return
			}
			setStage("match")
		} catch (e) {
			setError(errorText(e))
		}
	}

	// ---------- match actions ----------

	async function handleJoin() {
		if (!wallet || matchId === null) return
		const res = await withTx("Join match & escrow stake", () =>
			joinMatch(wallet, matchId),
		)
		if (!res.success) return
		const s = await refreshMatch(matchId)
		if (s && !boardRef.current) {
			setShips(blankShips())
			setStage("setup")
		}
		void triggerAgent(matchId)
	}

	async function handleCommit() {
		if (!wallet || matchId === null) return
		let b = boardRef.current
		if (!b) {
			b = await loadBoard(matchId, wallet.address)
			if (b) {
				boardRef.current = b
				setBoard(b)
				setMyShips(loadShips(matchId, wallet.address))
			}
		}
		if (!b) {
			setError("No saved fleet on this device. Deploy a fleet first.")
			return
		}
		const res = await withTx("Commit board root", () =>
			commitBoard(wallet, matchId!, b!),
		)
		if (res.success) {
			await refreshMatch(matchId)
			void triggerAgent(matchId)
		}
	}

	async function handleFire(index: number) {
		if (!wallet || !state || matchId === null || busyRef.current) return
		if (state.phase.tag !== "Playing" || state.has_pending) return
		if (state.turn !== wallet.address) return
		const fired = shotsByAttacker(state, wallet.address)
		if (fired[index]) return
		const res = await withTx(`Fire at ${coordLabel(index)}`, async () => {
			const r = await fireAt(wallet, matchId, index)
			if (r.success) await refreshMatch(matchId)
			return r
		})
		if (res.success) {
			beep(95, 0.2, "sawtooth", 0.04)
			void triggerAgent(matchId)
		}
	}

	const autoRespond = useCallback(
		async (s: MatchState, idx: number, w: ChainWallet, id: bigint) => {
			let b = boardRef.current
			if (!b) {
				b = await loadBoard(id, w.address)
				if (b) {
					boardRef.current = b
					setBoard(b)
					setMyShips(loadShips(id, w.address))
				}
			}
			if (!b) {
				setError(
					"Defender board is not saved on this device, so the Merkle opening cannot be submitted here.",
				)
				return
			}
			const res = await withTx(
				`Respond with Merkle opening (${coordLabel(idx)})`,
				async () => {
					const r = await respondOpening(w, id, b as CommittedBoard, idx)
					if (r.success) await refreshMatch(id)
					return r
				},
			)
			if (res.success) {
				if (s.moves.length > 0) beep(520, 0.1, "sine", 0.05)
				void triggerAgent(id)
			} else {
				// Allow the polling refresh to retry a transient submit failure.
				respondedKeyRef.current = null
			}
		},
		[refreshMatch, triggerAgent, withTx],
	)

	useEffect(() => {
		if (!wallet || !state || stage !== "match" || matchId === null) return
		if (busyRef.current) return
		if (state.phase.tag !== "Playing" || !state.has_pending) return
		const defender =
			state.pending_attacker === state.player_a
				? state.player_b
				: state.player_a
		if (defender !== wallet.address) return
		const idx = pendingIndex(state)
		if (idx === null) return
		const key = `${state.id.toString()}:${state.moves.length}:${state.pending_x}:${state.pending_y}`
		if (respondedKeyRef.current === key) return
		respondedKeyRef.current = key
		void autoRespond(state, idx, wallet, matchId)
	}, [state, wallet, stage, matchId, busy, retryTick, autoRespond])

	function retryRespond() {
		respondedKeyRef.current = null
		setError(null)
		setProof(null)
		setRetryTick((x) => x + 1)
	}

	async function handleReveal() {
		if (!wallet || !state || matchId === null) return
		let b = boardRef.current
		if (!b) {
			b = await loadBoard(matchId, wallet.address)
			if (b) {
				boardRef.current = b
				setBoard(b)
				setMyShips(loadShips(matchId, wallet.address))
			}
		}
		if (!b) {
			setError("No saved fleet on this device to reveal.")
			return
		}
		const moves = (state.moves as Move[])
			.filter((m) => m.defender === wallet.address)
			.map((m) => ({
				index: Number(m.y) * N + Number(m.x),
				result: Number(m.result),
			}))
		const check = await verifyReveal(b.root, b, moves)
		if (!check.ok) {
			setError(
				`Local reveal check failed: ${check.reason ?? "unknown"}. Not submitting an invalid reveal.`,
			)
			return
		}
		const res = await withTx("Reveal fleet & settle", () =>
			revealBoard(wallet, matchId!, b!),
		)
		if (res.success) {
			await refreshMatch(matchId)
			void triggerAgent(matchId)
		}
	}

	async function handleClaimTimeout() {
		if (!wallet || !state || matchId === null) return
		const inactive = mustActPlayer(state)
		if (!inactive || inactive === wallet.address) return
		const res = await withTx("Claim timeout win", () =>
			claimTimeout(wallet, matchId, inactive),
		)
		if (res.success) await refreshMatch(matchId)
	}

	async function handleCancel() {
		if (!wallet || matchId === null) return
		const res = await withTx("Cancel unjoined match & refund", () =>
			cancelUnjoined(wallet, matchId),
		)
		if (res.success) await refreshMatch(matchId)
	}

	function resetToLobby() {
		setStage("lobby")
		setMatchId(null)
		matchIdRef.current = null
		setState(null)
		setBoard(null)
		boardRef.current = null
		setMyShips(null)
		setProof(null)
		setError(null)
		respondedKeyRef.current = null
		setAgentFeed([])
		agentInMatchRef.current = false
		agentEndTauntKeyRef.current = null
	}

	// ---------- render ----------

	const agentPersonas: AgentPersonaInfo[] =
		agentStatus?.personas && agentStatus.personas.length
			? agentStatus.personas
			: [
					{ id: "cautious", label: "Cautious", blurb: "Checkerboard hunt, polite taunts." },
					{ id: "aggressive", label: "Aggressive", blurb: "Finishes ships fast, smug taunts." },
					{ id: "bluffer", label: "Bluffer", blurb: "Unpredictable opening, dramatic reactions." },
				]
	const selectedAgentPersona =
		agentPersonas.find((p) => p.id === agentPersona) ?? agentPersonas[0]
	const agentRecordText = agentStatus?.record
		? `${agentStatus.record.wins}W-${agentStatus.record.losses}L`
		: agentStatus?.configured
			? "loading…"
			: "—"

	if (restoring) {
		return (
			<div className="card">
				<div className="proof">
					<div className="radar" />
					<span>restoring session…</span>
				</div>
			</div>
		)
	}

	return (
		<div style={{ display: "grid", gap: 10 }}>
			<div className="lbl">
				<span>Stellar testnet duel</span>
				<button
					className="pill od-mute"
					onClick={onExit}
					style={{ cursor: "pointer" }}
				>
					← home
				</button>
			</div>

			{!wallet ? (
				<div className="card" style={{ display: "grid", gap: 10 }}>
					<h2 style={{ fontSize: 20 }}>Connect for testnet play</h2>
					<p style={{ margin: 0, color: "#cfeee2" }}>
						Every action is a real Stellar testnet transaction against the game
						contract{" "}
						<a
							href={explorerContract(GAME_CONTRACT_ID)}
							target="_blank"
							rel="noreferrer"
						>
							{shortAddr(GAME_CONTRACT_ID)}
						</a>
						.
					</p>
					{!passkeyHostOk ? (
						<p style={{ margin: 0, color: "var(--od-amber)" }}>
							Passkeys need a domain (WebAuthn rejects the IP{" "}
							{window.location.hostname}). Open this app at{" "}
							<code>http://localhost:{window.location.port || "5173"}</code>{" "}
							to use passkeys, or continue with the browser keypair fallback.
						</p>
					) : null}
					<label className="on" htmlFor="od-passkey-name">
						Passkey username
					</label>
					<input
						id="od-passkey-name"
						className="od-input"
						value={username}
						onChange={(e) => setUsername(e.target.value)}
						placeholder="commander@orbit-duel"
					/>
					<button
						className="btn"
						disabled={walletBusy || !passkeyHostOk}
						onClick={() => void handleCreatePasskey()}
					>
						{walletBusy ? "Working…" : "Create passkey wallet"}
					</button>
					<button
						className="btn ghost"
						disabled={walletBusy || !passkeyHostOk}
						onClick={() => void handleSignInPasskey()}
					>
						Sign in with passkey
					</button>
					<button
						className="btn ghost"
						disabled={walletBusy}
						onClick={() => void handleBrowserWallet()}
					>
						Continue with browser keypair (fallback)
					</button>
					<p className="on" style={{ margin: 0 }}>
						Passkey = OpenZeppelin smart account on testnet. Creating a wallet
						uses one WebAuthn passkey ceremony; approving the expiring session
						key uses one passkey prompt; after that every shot is signed by the
						session key in sessionStorage with zero prompts. The browser
						keypair fallback is NOT a passkey and is labelled as such.
					</p>
					{walletError ? (
						<p style={{ margin: 0, color: "var(--od-hit)" }}>{walletError}</p>
					) : null}
				</div>
			) : (
				<>
					<div className="card" style={{ display: "grid", gap: 8 }}>
						<div className="lbl">
							<span>
								{wallet.kind === "passkey"
									? "Passkey smart account"
									: "Browser keypair · fallback"}
							</span>
							<span>
								{balances.USDC !== null
									? `${formatUnits(balances.USDC, "USDC")} USDC`
									: "… USDC"}{" "}
								·{" "}
								{balances.XLM !== null
									? `${formatUnits(balances.XLM, "XLM")} XLM`
									: "… XLM"}
							</span>
						</div>
						<div className="od-addr">{wallet.address}</div>
						<div className="stats">
							<span className="pill">
								{wallet.kind === "passkey"
									? "SESSION KEY · ZERO SHOT PROMPTS"
									: "NOT A PASSKEY"}
							</span>
							{wallet.session ? (
								<span className="pill">
									RULE {wallet.session.ruleId} · EXPIRES LEDGER{" "}
									{wallet.session.validUntil}
								</span>
							) : null}
							<span className="pill">TESTNET ONLY</span>
						</div>
						<button
							className="btn ghost"
							disabled={walletBusy || busy || faucetBusy}
							onClick={() => void handleFaucet()}
						>
							{faucetBusy
								? "Requesting testnet USDC…"
								: "Fund testnet USDC (faucet)"}
						</button>
						<p className="on" style={{ margin: 0 }}>
							The faucet sends canonical testnet USDC (SAC{" "}
							{ASSETS.USDC.sac.slice(0, 6)}…{ASSETS.USDC.sac.slice(-4)}) from
							the server-side testnet faucet account. Demo funds only; no
							real money.
						</p>
						<button
							className="btn ghost"
							disabled={walletBusy || busy}
							onClick={() => void handleDisconnect()}
						>
							Disconnect
						</button>
					</div>

					{stage === "setup" && matchId !== null ? (
						<>
							<div className="card" style={{ fontSize: 12 }}>
								Match #{matchId.toString()} ·{" "}
								{state ? phaseLabel(state) : "loading…"} · choose your fleet.
								Only the SHA-256 Merkle root goes on-chain; cells and salts stay
								on this device until reveal.
							</div>
							<Setup
								ships={ships}
								setShips={setShips}
								onGo={() => void handleSetupDone()}
								goLabel={
									state?.phase.tag === "Committing"
										? "Commit board & fight"
										: "Save fleet & continue"
								}
							/>
						</>
					) : null}

					{stage === "lobby" ? (
						<>
							<div className="card" style={{ display: "grid", gap: 8 }}>
								<h2 style={{ fontSize: 18 }}>Create a staked match</h2>
								<label className="on">Stake asset</label>
								<div className="stats">
									{ASSET_OPTIONS.map((a) => (
										<button
											key={a.symbol}
											className="pill od-mute"
											style={{
												cursor: "pointer",
												borderColor:
													asset === a.symbol
														? "var(--od-phos)"
														: undefined,
												color:
													asset === a.symbol
														? "var(--od-phos)"
														: undefined,
											}}
											aria-pressed={asset === a.symbol}
											onClick={() => setAsset(a.symbol)}
										>
											{a.symbol}
										</button>
									))}
								</div>
								<label className="on" htmlFor="od-stake">
									Stake ({asset})
								</label>
								<input
									id="od-stake"
									className="od-input"
									type="number"
									min="0.1"
									step="0.1"
									value={stakeAmount}
									onChange={(e) => setStakeAmount(e.target.value)}
								/>
								<label className="on" htmlFor="od-timeout">
									Turn timeout (seconds)
								</label>
								<input
									id="od-timeout"
									className="od-input"
									type="number"
									min="10"
									step="10"
									value={timeoutSec}
									onChange={(e) => setTimeoutSec(e.target.value)}
								/>
								<button
									className="btn"
									disabled={busy}
									onClick={() => void handleCreateMatch()}
								>
									Create match · escrow {stakeAmount} {asset}
								</button>
								<p className="on" style={{ margin: 0 }}>
									Escrow and payout use the canonical testnet{" "}
									{ASSETS[asset].name} Stellar Asset Contract{" "}
									{ASSETS[asset].sac.slice(0, 6)}…{ASSETS[asset].sac.slice(-4)}
									. USDC is the default; use the faucet above if your wallet
									has no testnet USDC.
								</p>
							</div>
							<div className="card" style={{ display: "grid", gap: 8 }}>
								<div className="nova">
									<div className="av">N</div>
									<div>
										<h2 style={{ fontSize: 18, margin: 0 }}>
											{agentStatus?.name ?? "Commander Nova"}{" "}
											<span className="pill">TESTNET AGENT</span>
										</h2>
										{agentStatus?.configured ? (
											<div className="on">
												● REAL WALLET {shortAddr(agentStatus.address ?? "")} ·{" "}
												{agentStatus.balances?.USDC ?? "…"} USDC ·{" "}
												{agentStatus.balances?.XLM ?? "…"} XLM · record{" "}
												{agentRecordText} ({agentStatus.recordScope ?? "unknown"})
											</div>
										) : (
											<div className="on" style={{ color: "var(--od-hit)" }}>
												● AGENT NOT CONFIGURED ON SERVER
											</div>
										)}
									</div>
								</div>
								<label className="on">Nova persona</label>
								<div className="stats">
									{agentPersonas.map((p) => (
										<button
											key={p.id}
											className="pill od-mute"
											style={{
												cursor: "pointer",
												borderColor:
													agentPersona === p.id
														? "var(--od-amber)"
														: undefined,
												color:
													agentPersona === p.id
														? "var(--od-amber)"
														: undefined,
											}}
											aria-pressed={agentPersona === p.id}
											onClick={() => setAgentPersona(p.id)}
										>
											{p.label.toUpperCase()}
										</button>
									))}
								</div>
								<p className="on" style={{ margin: 0 }}>
									{selectedAgentPersona?.blurb}{" "}
									{agentStatus?.trashTalkSample
										? `“${agentStatus.trashTalkSample}”`
										: ""}
								</p>
								{agentStatus?.recentMatches?.length ? (
									<p className="on" style={{ margin: 0 }}>
										On-chain record scan ({agentStatus.matchesScanned ?? 0} matches):
										{agentStatus.recentMatches
											.slice(0, 3)
											.map(
												(m) =>
													` #${m.id} ${m.phase}${
														m.agentWon === true
															? " (win)"
															: m.agentWon === false
																? " (loss)"
																: ""
														} vs ${m.opponent ?? "—"}`,
													)
											.join(" ·")}
									</p>
								) : null}
								{!agentStatus?.configured ? (
									<p style={{ margin: 0, fontSize: 12, color: "var(--od-hit)" }}>
										{agentStatus?.error ??
											"Commander Nova's server wallet is not configured."}{" "}
										Set <code>AGENT_SECRET</code> (testnet-only) in server env.
									</p>
								) : null}
								<button
									className="btn"
									disabled={
										busy ||
										agentBusy ||
										agentStatusBusy ||
										!agentStatus?.configured ||
										wallet?.kind !== "browser"
									}
									onClick={() => void handleChallengeAgent()}
								>
									{agentBusy
										? "Nova is setting up the match…"
										: `Challenge ${agentStatus?.name ?? "Nova"} · x402 ${agentStatus?.entry?.amountDisplay ?? "0.001"} USDC + stake ${stakeAmount} ${asset}`}
								</button>
								<p className="on" style={{ margin: 0 }}>
									<b>x402 paid entry:</b>{" "}
									{agentStatus?.entry?.amountDisplay ?? "0.001"} testnet USDC
									settled on Stellar to {shortAddr(agentStatus?.entry?.payTo ?? agentStatus?.address ?? "")}{" "}
									through the OpenZeppelin testnet facilitator. Your browser
									keypair signs the USDC payment locally; the settlement tx hash
									appears in the tx log.
								</p>
								{wallet?.kind !== "browser" ? (
									<p style={{ margin: 0, fontSize: 12, color: "var(--od-hit)" }}>
										x402 entry needs an Ed25519 wallet key to sign the payment.
										Passkey smart-account wallets cannot sign x402 exact
										payments yet — switch to the browser keypair fallback (or
										use Judge Mode).
									</p>
								) : null}
								<p className="on" style={{ margin: 0 }}>
									Nova is a real Stellar testnet player with her own keypair: she
									creates the match, escrows the same {asset} stake, commits a
									SHA-256 Merkle root, answers every shot with an on-chain
									opening, fires with a probability-map strategy, reveals, and
									collects the pot in her own wallet. Uses the stake asset,
									amount and timeout above.
								</p>
							</div>
							{resumeId !== null ? (
								<div className="card" style={{ display: "grid", gap: 8 }}>
									<h2 style={{ fontSize: 18 }}>Resume match</h2>
									<p className="on" style={{ margin: 0 }}>
										Your fleet, salts and match id are saved on this device.
										Continue match #{resumeId.toString()} where you left off.
									</p>
									<button
										className="btn"
										disabled={busy}
										onClick={() => void openMatch(resumeId)}
									>
										Resume match #{resumeId.toString()}
									</button>
								</div>
							) : null}
							<div className="card" style={{ display: "grid", gap: 8 }}>
								<h2 style={{ fontSize: 18 }}>Join a match</h2>
								<input
									className="od-input"
									inputMode="numeric"
									placeholder="Match id"
									value={joinId}
									onChange={(e) => setJoinId(e.target.value)}
								/>
								<button
									className="btn ghost"
									disabled={busy}
									onClick={() => void handleOpenById()}
								>
									Open match
								</button>
								{savedMatches.length ? (
									<div className="stats">
										{savedMatches.map((id) => (
											<button
												key={id.toString()}
												className="pill od-mute"
												style={{ cursor: "pointer" }}
												onClick={() => void openMatch(id)}
											>
												#{id.toString()}
											</button>
										))}
									</div>
								) : null}
							</div>
						</>
					) : null}

					{stage === "match" && matchId !== null ? (
						<ChainMatchView
							wallet={wallet}
							matchId={matchId}
							state={state}
							myShips={myShips}
							board={board}
							busy={busy}
							proof={proof}
							onRefresh={() => void refreshMatch(matchId)}
							onJoin={() => void handleJoin()}
							onCommit={() => void handleCommit()}
							onDeployFleet={() => {
								setShips(blankShips())
								setStage("setup")
							}}
							onFire={(i) => void handleFire(i)}
							onReveal={() => void handleReveal()}
							onClaimTimeout={() => void handleClaimTimeout()}
							onCancel={() => void handleCancel()}
							onRetryRespond={retryRespond}
							onNewMatch={resetToLobby}
							agentStatus={agentStatus}
							agentFeed={agentFeed}
							agentRecordText={agentRecordText}
							onRefreshAgent={() => void refreshAgentStatus()}
							onPlaySound={(kind) => {
								if (kind === "hit") {
									boom()
									buzz(40)
								} else if (kind === "miss") {
									beep(540, 0.14, "sine", 0.06)
								}
							}}
						/>
					) : null}

					{error ? (
						<div
							className="card"
							style={{ display: "grid", gap: 8, borderColor: "var(--od-hit)" }}
						>
							<b style={{ color: "var(--od-hit)" }}>Transaction / game error</b>
							<p style={{ margin: 0, fontSize: 12, wordBreak: "break-word" }}>
								{error}
							</p>
							<button className="btn ghost" onClick={() => setError(null)}>
								Dismiss
							</button>
						</div>
					) : null}

					{log.length ? (
						<div className="card od-log">
							<div className="lbl">
								<span>On-chain transactions</span>
								<span>{log.length} shown</span>
							</div>
							{log.map((e) => (
								<p key={e.id}>
									<span
										style={{
											color:
												e.status === "success"
													? "var(--od-phos)"
													: "var(--od-hit)",
										}}
									>
										{e.status === "success" ? "✓" : "✕"}
									</span>{" "}
									{e.label}
									{e.hash ? (
										<>
											{" · "}
											<a
												href={explorerTx(e.hash)}
												target="_blank"
												rel="noreferrer"
											>
												{e.hash.slice(0, 10)}… ↗
											</a>
										</>
									) : null}
									{e.error ? (
										<span style={{ color: "var(--od-hit)" }}> · {e.error}</span>
									) : null}
								</p>
							))}
						</div>
					) : null}

					<div className="foot">
						Real testnet play · every move is a Soroban transaction ·{" "}
						<a
							href={explorerContract(GAME_CONTRACT_ID)}
							target="_blank"
							rel="noreferrer"
						>
							game contract
						</a>{" "}
						· stake assets{" "}
						<a
							href={explorerContract(ASSETS.USDC.sac)}
							target="_blank"
							rel="noreferrer"
						>
							USDC SAC
						</a>{" "}
						/{" "}
						<a
							href={explorerContract(ASSETS.XLM.sac)}
							target="_blank"
							rel="noreferrer"
						>
							XLM SAC
						</a>
					</div>
				</>
			)}
		</div>
	)
}

function ChainMatchView({
	wallet,
	matchId,
	state,
	myShips,
	board,
	busy,
	proof,
	onRefresh,
	onJoin,
	onCommit,
	onDeployFleet,
	onFire,
	onReveal,
	onClaimTimeout,
	onCancel,
	onRetryRespond,
	onNewMatch,
	agentStatus,
	agentFeed,
	agentRecordText,
	onRefreshAgent,
	onPlaySound,
}: {
	wallet: ChainWallet
	matchId: bigint
	state: MatchState | null
	myShips: Ship[] | null
	board: CommittedBoard | null
	busy: boolean
	proof: ProofState
	onRefresh: () => void
	onJoin: () => void
	onCommit: () => void
	onDeployFleet: () => void
	onFire: (index: number) => void
	onReveal: () => void
	onClaimTimeout: () => void
	onCancel: () => void
	onRetryRespond: () => void
	onNewMatch: () => void
	agentStatus: AgentStatus | null
	agentFeed: AgentFeedEntry[]
	agentRecordText: string
	onRefreshAgent: () => void
	onPlaySound: (kind: "hit" | "miss") => void
}) {
	const me = wallet.address
	const lastPlayedRef = useRef<string>("")
	const moves = state ? (state.moves as Move[]) : []
	const lastOnMeForSound = [...moves].reverse().find((m) => m.defender === me)

	useEffect(() => {
		if (!lastOnMeForSound) return
		const key = `${moves.length}:${lastOnMeForSound.x}:${lastOnMeForSound.y}:${lastOnMeForSound.result}`
		if (lastPlayedRef.current === key) return
		lastPlayedRef.current = key
		onPlaySound(Number(lastOnMeForSound.result) === 1 ? "hit" : "miss")
	}, [moves.length, lastOnMeForSound, onPlaySound])

	if (!state) {
		return (
			<div className="card" style={{ display: "grid", gap: 8 }}>
				<div className="lbl">
					<span>Match #{matchId.toString()}</span>
					<button className="pill od-mute" onClick={onRefresh}>
						refresh
					</button>
				</div>
				<div className="proof">
					<div className="radar" />
					<span>loading match state from Stellar…</span>
				</div>
			</div>
		)
	}

	const participant = isParticipant(state, me)
	const myCommit = state.player_a === me ? state.commitment_a : state.commitment_b
	const myRevealed = state.player_a === me ? state.revealed_a : state.revealed_b
	const opponent = opponentOf(state, me)
	const mustAct = mustActPlayer(state)
	const canClaim =
		participant &&
		deadlineReached(state) &&
		mustAct !== null &&
		mustAct !== me
	const secondsLeft = Math.max(
		0,
		Number(state.deadline) - Math.floor(Date.now() / 1000),
	)

	const myShotsOnEnemy =
		state.phase.tag === "Playing" || state.phase.tag === "Reveal" || state.phase.tag === "Finished"
			? shotsByAttacker(state, me)
			: Array<number>(36).fill(0)
	const enemyShotsOnMe = opponent
		? shotsByAttacker(state, opponent)
		: Array<number>(36).fill(0)
	const hitsOnEnemy = hitCount(myShotsOnEnemy)
	const hitsOnMe = hitCount(enemyShotsOnMe)

	const lastMineOnEnemy = [...moves]
		.reverse()
		.find((m) => m.attacker === me)
	const lastOnMe = [...moves].reverse().find((m) => m.defender === me)
	const lastEnemy = lastMineOnEnemy
		? {
				i: Number(lastMineOnEnemy.y) * N + Number(lastMineOnEnemy.x),
				n: moves.length,
			}
		: null
	const lastMe = lastOnMe
		? { i: Number(lastOnMe.y) * N + Number(lastOnMe.x), n: moves.length }
		: null

	const pendingIdx = pendingIndex(state)
	const defenderIsMe =
		state.has_pending && state.pending_attacker !== me && participant

	let statusLine = "Waiting for opponent."
	if (state.phase.tag === "Open") {
		statusLine =
			state.player_a === me
				? "Waiting for an opponent to join this match."
				: "Match is open. Join to escrow your stake and deploy."
	} else if (state.phase.tag === "Committing") {
		statusLine = myCommit
			? "Your commitment is on Stellar. Waiting for opponent's commitment."
			: board
				? "Commit your board root on Stellar."
				: "Deploy your fleet to build the commitment root."
	} else if (state.phase.tag === "Playing") {
		if (state.has_pending) {
			statusLine =
				state.pending_attacker === me
					? `Shot fired at ${pendingIdx !== null ? coordLabel(pendingIdx) : "?"}. Waiting for opponent to open the committed leaf.`
					: `Opening opponent's shot at ${pendingIdx !== null ? coordLabel(pendingIdx) : "?"} with salt + Merkle path…`
		} else if (state.turn === me) {
			statusLine = "Your turn. Tap enemy waters to fire."
		} else {
			statusLine = "Waiting for opponent to fire."
		}
	} else if (state.phase.tag === "Reveal") {
		statusLine = myRevealed
			? "Your reveal is accepted on Stellar. Waiting for opponent's reveal."
			: "Reveal your fleet and salts to settle the pot."
	} else if (state.phase.tag === "Finished") {
		statusLine = "Match settled on Stellar."
	} else if (state.phase.tag === "Cancelled") {
		statusLine = "Match cancelled; stake refunded to creator."
	}

	const winner = state.winner
	const won = state.phase.tag === "Finished" && winner === me
	const pot = state.stake * 2n
	const assetSymbol: AssetSymbol = assetBySac(state.asset)?.symbol ?? "USDC"
	const assetLabel = assetBySac(state.asset)?.name ?? "Stake asset"

	return (
		<div style={{ display: "grid", gap: 10 }}>
			<div className="card" style={{ display: "grid", gap: 8 }}>
				<div className="lbl">
					<span>
						Match #{state.id.toString()} · {phaseLabel(state)}
					</span>
					<button className="pill od-mute" onClick={onRefresh}>
						refresh
					</button>
				</div>
				<div className="stats">
					<span className="pill">
						STAKE <b>{formatUnits(state.stake, assetSymbol)} {assetSymbol}</b>
					</span>
					<span className="pill">
						POT <b>{formatUnits(pot, assetSymbol)} {assetSymbol}</b>
					</span>
					<span className="pill">
						{state.phase.tag === "Finished" || state.phase.tag === "Cancelled"
							? "SETTLED"
							: `DEADLINE ${secondsLeft}s`}
					</span>
				</div>
				<div className="rootline" style={{ textAlign: "left" }}>
					you {shortAddr(me)} · opponent{" "}
					{opponent ? shortAddr(opponent) : "—"} · stake asset {assetLabel} (
					{assetSymbol})
				</div>
				<div className="on" data-testid="chain-status" style={{ margin: 0 }}>
					{statusLine}
				</div>
				<div className="proof" aria-live="polite">
					{proof ? (
						proof.kind === "verifying" ? (
							<>
								<div className="radar" />
								<span>{proof.text}…</span>
							</>
						) : proof.kind === "verified" ? (
							<span className="ok">
								✓ {proof.text.toUpperCase()} ·{" "}
								<a
									href={explorerTx(proof.hash)}
									target="_blank"
									rel="noreferrer"
								>
									{proof.hash.slice(0, 12)}… ↗
								</a>
							</span>
						) : (
							<span style={{ color: "var(--od-hit)" }}>✕ {proof.text}</span>
						)
					) : (
						<span style={{ color: "#8fb8a8" }}>last action status</span>
					)}
				</div>
			</div>

			{agentStatus?.configured &&
			agentStatus.address &&
			(state.player_a === agentStatus.address ||
				state.player_b === agentStatus.address) ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<div className="nova">
						<div className="av">N</div>
						<div>
							<div>
								<b>{agentStatus.name ?? "Commander Nova"}</b>{" "}
								<span className="pill">REAL TESTNET AGENT</span>
							</div>
							<div className="on">
								● WALLET {shortAddr(agentStatus.address)} ·{" "}
								{agentStatus.balances?.USDC ?? "…"} USDC ·{" "}
								{agentStatus.balances?.XLM ?? "…"} XLM · record{" "}
								{agentRecordText} ({agentStatus.recordScope ?? "unknown"})
							</div>
						</div>
					</div>
					<div className="feed" aria-live="polite">
						{agentFeed.length ? (
							agentFeed.map((f) => <p key={f.id}>{f.text}</p>)
						) : (
							<p>
								<em>NOVA</em> Watching the board. Every move is a real testnet tx.
							</p>
						)}
					</div>
					<button
						className="btn ghost"
						disabled={busy}
						onClick={onRefreshAgent}
					>
						Refresh Nova wallet balance
					</button>
				</div>
			) : null}

			{state.phase.tag === "Open" && !participant ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<b>
						Open match · stake {formatUnits(state.stake, assetSymbol)}{" "}
						{assetSymbol}
					</b>
					<p style={{ margin: 0, fontSize: 12 }}>
						Join escrows the same stake from your wallet. The creator is{" "}
						{shortAddr(state.player_a)}.
					</p>
					<button className="btn" disabled={busy} onClick={onJoin}>
						Join match &amp; escrow {formatUnits(state.stake, assetSymbol)}{" "}
						{assetSymbol}
					</button>
				</div>
			) : null}

			{state.phase.tag === "Open" && state.player_a === me ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<p style={{ margin: 0, fontSize: 12 }}>
						Waiting for an opponent to join match #{state.id.toString()}. Share
						the match id; they can open it from the lobby.
					</p>
					{board ? (
						<p className="on" style={{ margin: 0 }}>
							Fleet ready on this device · root 0x
							{Array.from(board.root)
								.slice(0, 4)
								.map((b) => b.toString(16).padStart(2, "0"))
								.join("")}
							… will be committed once joined.
						</p>
					) : null}
					<button className="btn ghost" disabled={busy} onClick={onCancel}>
						Cancel match &amp; refund stake
					</button>
				</div>
			) : null}

			{state.phase.tag === "Committing" && participant && !myCommit ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<p style={{ margin: 0, fontSize: 12 }}>
						Commit the SHA-256 Merkle root of your fleet. Cells and salts stay
						off-chain on this device until the reveal phase.
					</p>
					{board ? (
						<button className="btn" disabled={busy} onClick={onCommit}>
							Commit board root on Stellar
						</button>
					) : (
						<button className="btn" disabled={busy} onClick={onDeployFleet}>
							Deploy fleet
						</button>
					)}
				</div>
			) : null}

			{state.phase.tag === "Playing" || state.phase.tag === "Reveal" || state.phase.tag === "Finished" ? (
				<>
					<div className="fleets">
						<Fleet
							ships={myShips ?? []}
							shots={enemyShotsOnMe}
							color="#5cffb1"
							name={`Your fleet · ${hitsOnMe}/7 hit`}
						/>
						<Fleet
							ships={[]}
							shots={myShotsOnEnemy}
							color="#ff6a55"
							name={`Enemy · ${hitsOnEnemy}/7 hit`}
						/>
					</div>
					<div className="lbl">
						<span>Enemy waters · hidden fleet</span>
						<span>
							{state.phase.tag === "Playing"
								? state.turn === me
									? "your turn"
									: "opponent turn"
								: phaseLabel(state)}
						</span>
					</div>
					<IsoBoard
						id="e"
						ships={[]}
						shots={myShotsOnEnemy}
						hot={
							state.phase.tag === "Playing" &&
							state.turn === me &&
							!state.has_pending &&
							!busy
						}
						onCell={(i) => {
							if (
								!busy &&
								state.phase.tag === "Playing" &&
								state.turn === me &&
								!state.has_pending
							) {
								onFire(i)
							}
						}}
						last={lastEnemy}
					/>
					<div className="lbl">
						<span>Your waters</span>
						<span>{hitsOnMe}/7 taken</span>
					</div>
					<IsoBoard
						id="m"
						ships={myShips ?? []}
						shots={enemyShotsOnMe}
						small
						last={lastMe}
					/>
				</>
			) : null}

			{defenderIsMe ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<p style={{ margin: 0, fontSize: 12 }}>
						Submitting the opened leaf (result bit, 32-byte salt, 6-level Merkle
						path) for {pendingIdx !== null ? coordLabel(pendingIdx) : "?"} as a
						testnet transaction. No passkey prompt: the session key signs it.
					</p>
					<button className="btn ghost" disabled={busy} onClick={onRetryRespond}>
						Retry opening
					</button>
				</div>
			) : null}

			{state.phase.tag === "Reveal" && participant && !myRevealed ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<p style={{ margin: 0, fontSize: 12 }}>
						Reveal all 36 cells and 64 salts. The contract verifies the root and
						every shot response; an invalid reveal forfeits the pot.
					</p>
					<button className="btn" disabled={busy} onClick={onReveal}>
						Reveal fleet &amp; settle
					</button>
				</div>
			) : null}

			{canClaim ? (
				<div className="card" style={{ display: "grid", gap: 8 }}>
					<p style={{ margin: 0, fontSize: 12 }}>
						Deadline reached. {mustAct ? shortAddr(mustAct) : "Opponent"} failed
						to act; claim the timeout win on-chain.
					</p>
					<button className="btn" disabled={busy} onClick={onClaimTimeout}>
						Claim timeout win
					</button>
				</div>
			) : null}

			{state.phase.tag === "Finished" ? (
				<div
					className="card"
					style={{ display: "grid", gap: 10, textAlign: "center" }}
				>
					<div
						className="big disp"
						style={{
							fontSize: 34,
							color: won ? "var(--od-phos)" : "var(--od-hit)",
						}}
					>
						{won ? "VICTORY" : "DEFEATED"}
					</div>
					<div style={{ fontSize: 12 }}>
						Winner: {winner ? shortAddr(winner) : "—"} · pot{" "}
						{formatUnits(pot, assetSymbol)} {assetSymbol} paid on Stellar.
					</div>
					<div className="pill" style={{ justifySelf: "center" }}>
						{state.revealed_a && state.revealed_b
							? "✓ BOTH REVEALS VERIFIED ON STELLAR"
							: "SETTLED ON STELLAR · TIMEOUT/FORFEIT"}
					</div>
					<button className="btn" onClick={onNewMatch}>
						New match
					</button>
				</div>
			) : null}

			{state.phase.tag === "Cancelled" ? (
				<div className="card" style={{ display: "grid", gap: 10 }}>
					<b>Match cancelled</b>
					<p style={{ margin: 0, fontSize: 12 }}>
						The creator's stake was refunded by the contract.
					</p>
					<button className="btn" onClick={onNewMatch}>
						New match
					</button>
				</div>
			) : null}
		</div>
	)
}
