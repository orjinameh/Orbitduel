import { useCallback, useEffect, useRef, useState } from "react"
import { explorerContract, explorerTx, GAME_CONTRACT_ID } from "./chain/config"

interface JudgeStatus {
	configured: boolean
	network?: string
	service?: string
	label?: string
	managed?: boolean
	address?: string
	balances?: { USDC: string; XLM: string }
	defaultStake?: string
	defaultPersona?: string
	timeout?: number
	agent?: {
		configured: boolean
		name?: string | null
		address?: string | null
		balances?: { USDC: string; XLM: string } | null
	}
	note?: string
	error?: string
	envNeeded?: string[]
}

interface JudgeState {
	matchId: string
	phase: string
	winner: string | null
	judgeWon: boolean | null
	turn: string
	hasPending: boolean
	pendingAttacker: string | null
	opponent: string | null
	playerA: string
	playerB: string | null
	revealedA: boolean
	revealedB: boolean
	judgeRevealed: boolean
	opponentRevealed: boolean
	judgeHits: number
	opponentHits: number
	moveCount: number
	stake: string
	stakeDisplay: string
	asset: string
}

interface JudgeAction {
	type: string
	actor: "judge" | "agent"
	hash?: string
	cell?: number
	label: string
	taunt?: string | null
}

interface JudgeAgent {
	name?: string
	address?: string
	balances?: { USDC: string; XLM: string }
}

interface JudgeResponse {
	success?: boolean
	matchId?: string
	actions?: JudgeAction[]
	state?: JudgeState
	done?: boolean
	judgeActed?: boolean
	warning?: string
	retryable?: boolean
	taunt?: string | null
	judge?: JudgeStatus
	agent?: JudgeAgent
	error?: string
	errorCode?: string
	hash?: string
}

interface LogEntry extends JudgeAction {
	id: number
	at: number
}

const PERSONA = "aggressive"
const MAX_STEPS = 240

function shortAddr(a?: string | null): string {
	if (!a) return "—"
	return a.length > 12 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a
}

function phaseLabel(state: JudgeState | null): string {
	if (!state) return "starting"
	switch (state.phase) {
		case "Open":
			return "open"
		case "Committing":
			return "committing"
		case "Playing":
			return "playing"
		case "Reveal":
			return "reveal"
		case "Finished":
			return "finished"
		case "Cancelled":
			return "cancelled"
		default:
			return state.phase
	}
}

export function JudgeTestnet({
	onExit,
	onLocalJudge,
}: {
	onExit: () => void
	onLocalJudge: () => void
}) {
	const [status, setStatus] = useState<JudgeStatus | null>(null)
	const [statusLoading, setStatusLoading] = useState(true)
	const [state, setState] = useState<JudgeState | null>(null)
	const [agent, setAgent] = useState<JudgeAgent | null>(null)
	const [log, setLog] = useState<LogEntry[]>([])
	const [feed, setFeed] = useState<string[]>([])
	const [running, setRunning] = useState(false)
	const [starting, setStarting] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [warning, setWarning] = useState<string | null>(null)
	const [matchId, setMatchId] = useState<string | null>(null)
	const [done, setDone] = useState(false)
	const logIdRef = useRef(0)
	const cancelledRef = useRef(false)
	const autoStartedRef = useRef(false)

	const addActions = useCallback((actions: JudgeAction[]) => {
		if (!actions.length) return
		const entries = actions.map((a) => ({
			...a,
			id: ++logIdRef.current,
			at: Date.now(),
		}))
		setLog((prev) => [...entries.reverse(), ...prev])
		const lines = actions
			.filter((a) => a.taunt)
			.map((a) => `${a.actor === "agent" ? "Nova" : "Judge"}: ${a.taunt}`)
		if (lines.length) {
			setFeed((prev) => [...lines.reverse(), ...prev].slice(0, 12))
		}
	}, [])

	const runSteps = useCallback(
		async (id: string) => {
			setRunning(true)
			setError(null)
			try {
				for (let step = 0; step < MAX_STEPS; step++) {
					if (cancelledRef.current) return
					const res = await fetch("/api/judge/step", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ matchId: id, persona: PERSONA }),
					})
					const data = (await res.json().catch(() => ({}))) as JudgeResponse
					if (!res.ok || !data.success) {
						throw new Error(
							data.error || `Judge step failed (${res.status})`,
						)
					}
					if (data.actions?.length) addActions(data.actions)
					if (data.state) setState(data.state)
					if (data.agent) setAgent(data.agent)
					if (data.warning) setWarning(data.warning)
					else setWarning(null)
					if (data.done) {
						setDone(true)
						void fetch("/api/judge/status")
							.then((r) => (r.ok ? (r.json() as Promise<JudgeStatus>) : null))
							.then((st) => {
								if (st?.configured) setStatus(st)
							})
							.catch(() => {})
						return
					}
					// Give the chain a brief beat between steps.
					await new Promise((r) => setTimeout(r, 250))
				}
				throw new Error(
					"Judge Mode exceeded the step limit before the match settled.",
				)
			} catch (e) {
				if (!cancelledRef.current) {
					setError(e instanceof Error ? e.message : String(e))
				}
			} finally {
				if (!cancelledRef.current) setRunning(false)
			}
		},
		[addActions],
	)

	const startMatch = useCallback(async () => {
		if (starting || running) return
		setStarting(true)
		setError(null)
		setWarning(null)
		setDone(false)
		setState(null)
		setLog([])
		setFeed([])
		setMatchId(null)
		logIdRef.current = 0
		try {
			const res = await fetch("/api/judge/start", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ persona: PERSONA }),
			})
			const data = (await res.json().catch(() => ({}))) as JudgeResponse & {
				createTx?: string
				joinTx?: string
			}
			if (!res.ok || !data.success || !data.matchId) {
				throw new Error(data.error || `Judge start failed (${res.status})`)
			}
			setMatchId(data.matchId)
			if (data.actions?.length) addActions(data.actions)
			if (data.state) setState(data.state)
			if (data.agent) setAgent(data.agent)
			setStarting(false)
			void runSteps(data.matchId)
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e))
			setStarting(false)
		}
	}, [addActions, runSteps, running, starting])

	// Fetch Judge Mode config on mount.
	useEffect(() => {
		cancelledRef.current = false
		let active = true
		void fetch("/api/judge/status")
			.then((r) => (r.ok ? (r.json() as Promise<JudgeStatus>) : null))
			.then((st) => {
				if (!active) return
				setStatus(st)
				setStatusLoading(false)
			})
			.catch((e) => {
				if (!active) return
				setStatusLoading(false)
				setError(e instanceof Error ? e.message : String(e))
			})
		return () => {
			active = false
			cancelledRef.current = true
		}
	}, [])

	// Auto-start once when configured (one tap from home).
	useEffect(() => {
		if (status?.configured && !autoStartedRef.current) {
			autoStartedRef.current = true
			void startMatch()
		}
	}, [status, startMatch])

	const busy = starting || running
	const winnerIsJudge = state?.judgeWon === true
	const winnerIsAgent = state?.judgeWon === false
	const agentName = agent?.name || status?.agent?.name || "Commander Nova"
	const agentAddress = agent?.address || status?.agent?.address || null

	return (
		<div style={{ display: "grid", gap: 10 }}>
			<div className="lbl">
				<span>Judge Mode · Stellar testnet</span>
				<button
					className="pill od-mute"
					onClick={onExit}
					style={{ cursor: "pointer" }}
				>
					← home
				</button>
			</div>

			<div className="card" style={{ display: "grid", gap: 8 }}>
				<div className="nova">
					<div className="av">J</div>
					<div>
						<div>
							<b>{status?.label ?? "Judge Demo Account"}</b>{" "}
							<span className="pill">MANAGED DEMO ACCOUNT · TESTNET ONLY</span>
						</div>
						<div className="on">
							● SERVER-SIGNED (JUDGE_SECRET env) · no wallet or passkey needed in
							this browser
						</div>
					</div>
				</div>
				{status?.configured ? (
					<>
						<div className="stats">
							<span className="pill">
								ACCOUNT <b>{shortAddr(status.address)}</b>
							</span>
							<span className="pill">
								BALANCE <b>{status.balances?.USDC ?? "…"} USDC</b>
							</span>
							<span className="pill">
								XLM <b>{status.balances?.XLM ?? "…"}</b>
							</span>
						</div>
						<p className="on" style={{ margin: 0 }}>
							{status.note}
						</p>
					</>
				) : null}
				{statusLoading ? (
					<div className="proof">
						<div className="radar" />
						<span>checking Judge Mode server account…</span>
					</div>
				) : null}
				{!statusLoading && status && !status.configured ? (
					<>
						<p style={{ margin: 0, color: "var(--od-hit)", fontSize: 13 }}>
							{status.error ??
								"Judge Mode is not configured on this server yet."}
						</p>
						{status.envNeeded?.length ? (
							<p className="on" style={{ margin: 0 }}>
								Server env needed:{" "}
								{status.envNeeded.map((v, i) => (
									<span key={v}>
										{i > 0 ? ", " : ""}
										<code>{v}</code>
									</span>
								))}
								. Set testnet-only secret keys in the server environment, never
								in the browser.
							</p>
						) : null}
						<button className="btn ghost" onClick={onLocalJudge}>
							Run local judge match instead (free, no chain)
						</button>
					</>
				) : null}
			</div>

			{status?.configured ? (
				<>
					<div className="card" style={{ display: "grid", gap: 8 }}>
						<div className="lbl">
							<span>
								{matchId ? `Match #${matchId}` : "Managed testnet match"} ·{" "}
								{phaseLabel(state)}
							</span>
							<span>{done ? "SETTLED" : busy ? "LIVE ON TESTNET" : ""}</span>
						</div>
						<div className="stats">
							<span className="pill">
								STAKE <b>{state?.stakeDisplay ?? status.defaultStake ?? "1"} USDC</b>
							</span>
							<span className="pill">
								POT{" "}
								<b>
									{state
										? `${(Number(state.stakeDisplay) * 2).toFixed(2).replace(/\.00$/, "")} USDC`
										: "2 USDC"}
								</b>
							</span>
							<span className="pill">
								TXS <b>{log.length}</b>
							</span>
						</div>
						<div className="rootline" style={{ textAlign: "left" }}>
							managed {shortAddr(status.address)} · opponent{" "}
							{shortAddr(agentAddress)} ({agentName}) · game contract{" "}
							<a
								href={explorerContract(GAME_CONTRACT_ID)}
								target="_blank"
								rel="noreferrer"
							>
								{shortAddr(GAME_CONTRACT_ID)}
							</a>
						</div>
						<div className="proof" aria-live="polite">
							{busy ? (
								<>
									<div className="radar" />
									<span>
										{running
											? "submitting real testnet transactions…"
											: "starting managed demo match…"}
									</span>
								</>
							) : done ? (
								<span
									className={winnerIsJudge ? "ok" : ""}
									style={
										winnerIsJudge ? undefined : { color: "var(--od-hit)" }
									}
								>
									{winnerIsJudge
										? "✓ MANAGED DEMO ACCOUNT WON ON STELLAR"
										: winnerIsAgent
											? "✕ NOVA WON ON STELLAR"
											: "✓ MATCH SETTLED ON STELLAR"}
								</span>
							) : (
								<span style={{ color: "#8fb8a8" }}>
									one tap runs a full real testnet match vs {agentName}
								</span>
							)}
						</div>
						{state ? (
							<div className="on" style={{ margin: 0 }}>
								Managed hits {state.judgeHits}/7 · {agentName} hits{" "}
								{state.opponentHits}/7 · moves {state.moveCount} · reveals{" "}
								{state.revealedA ? "A✓" : "A—"}{" "}
								{state.revealedB ? "B✓" : "B—"}
								{state.phase === "Finished" && state.winner
									? ` · winner ${shortAddr(state.winner)}`
									: ""}
							</div>
						) : null}
						{warning ? (
							<p
								style={{
									margin: 0,
									fontSize: 12,
									color: "var(--od-amber)",
								}}
							>
								{warning}
							</p>
						) : null}
						{error ? (
							<div
								className="card"
								style={{
									display: "grid",
									gap: 8,
									borderColor: "var(--od-hit)",
								}}
							>
								<b style={{ color: "var(--od-hit)" }}>
									Judge Mode error
								</b>
								<p
									style={{
										margin: 0,
										fontSize: 12,
										wordBreak: "break-word",
									}}
								>
									{error}
								</p>
								{matchId ? (
									<button
										className="btn ghost"
										disabled={busy}
										onClick={() => void runSteps(matchId)}
									>
										Retry next step
									</button>
								) : null}
							</div>
						) : null}
						<div className="stats">
							<button
								className="btn"
								disabled={busy || !status.configured}
								onClick={() => void startMatch()}
							>
								{running
									? "Judge Mode match running…"
									: starting
										? "Starting managed match…"
										: done
											? "Run another Judge Mode match"
											: "Start Judge Mode match"}
							</button>
							<button
								className="btn ghost"
								disabled={busy}
								onClick={onLocalJudge}
							>
								Local free match
							</button>
						</div>
					</div>

					{agent ? (
						<div className="card" style={{ display: "grid", gap: 8 }}>
							<div className="nova">
								<div className="av">N</div>
								<div>
									<div>
										<b>{agentName}</b>{" "}
										<span className="pill">REAL TESTNET AGENT</span>
									</div>
									<div className="on">
										● WALLET {shortAddr(agentAddress)} ·{" "}
										{agent.balances?.USDC ?? "…"} USDC ·{" "}
										{agent.balances?.XLM ?? "…"} XLM
									</div>
								</div>
							</div>
							<div className="feed" aria-live="polite">
								{feed.length ? (
									feed.map((line, i) => (
										<p key={`${i}-${line}`}>{line}</p>
									))
								) : (
									<p>
										<em>NOVA</em> Watching the board. Every move is a real
										testnet tx.
									</p>
								)}
							</div>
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
											color: "var(--od-phos)",
										}}
									>
										✓
									</span>{" "}
									<span
										className="pill"
										style={{ fontSize: 10, padding: "1px 6px" }}
									>
										{e.actor === "agent" ? "NOVA" : "JUDGE"}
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
								</p>
							))}
						</div>
					) : null}

					<p className="on" style={{ margin: 0, fontSize: 11 }}>
						Judge Mode uses a managed demo account held in server env
						(<code>JUDGE_SECRET</code>); the browser never receives a key. Every
						action is a real Stellar testnet transaction linked to stellar.expert.
						The x402 entry fee is waived for Judge Mode; normal player agent entry
						is x402-paywalled.
					</p>
				</>
			) : null}
		</div>
	)
}
