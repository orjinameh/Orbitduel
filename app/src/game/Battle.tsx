import type React from "react"
import { useEffect, useRef, useState } from "react"
import {
	autoShips,
	buildBoard,
	type CommittedBoard,
	gridOf,
	hitCount,
	isDead,
	N,
	openingFor,
	shortHex,
	shipsToCells,
	toHex,
	verifyOpening,
	verifyReveal,
	type Ship,
} from "./board"
import { Fleet, IsoBoard } from "./IsoBoard"
import { beep, boom, buzz } from "./sound"

export interface EndResult {
	won: boolean
	verified: boolean
	roots: { mine: string; bot: string }
}

type ProofState =
	| { kind: "verifying"; text: string }
	| { kind: "verified"; text: string; hash?: string }
	| null

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const rnd = (n: number) => Math.floor(Math.random() * n)

const LINES = {
	hit: [
		"Direct hit. You’re predictable.",
		"That one hurt. Noted.",
		"Lucky. Do it again.",
	],
	miss: [
		"Empty ocean. Beautiful.",
		"Water. Just water.",
		"You’re guessing, aren’t you?",
	],
	sunk: [
		"You sank my ship. I’ll remember that.",
		"One down. Don’t celebrate.",
	],
	nhit: ["Contact. Your hull is burning.", "Found you.", "Computing the rest of your fleet."],
	nmiss: ["Missed. Recalibrating.", "Close. Very close."],
	nsunk: ["Sunk. Gravity wins."],
	playerWins: ["You sank my fleet. Fair fight.", "Commitments don’t lie. Rematch?"],
	novaWins: ["The commitments check out. I win.", "Both commitments verified. That’s the game."],
}
const say = (k: keyof typeof LINES): string =>
	LINES[k][rnd(LINES[k].length)] ?? "Fair fight."

function mark(arr: number[], i: number, v: number): number[] {
	const b = [...arr]
	b[i] = v
	return b
}

function center(sel: string): { x: number; y: number } {
	const el = document.querySelector(sel)
	if (!el) return { x: 200, y: 300 }
	const b = el.getBoundingClientRect()
	return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
}

export function Battle({
	mine,
	mode,
	onEnd,
}: {
	mine: Ship[]
	mode: "nova" | "practice" | "judge"
	onEnd: (r: EndResult) => void
}) {
	const [bot] = useState<Ship[]>(() => autoShips())
	const [ready, setReady] = useState(false)
	const [roots, setRoots] = useState<{ mine: string; bot: string } | null>(null)
	const [myShots, setMyShots] = useState<number[]>(() => Array(36).fill(0))
	const [enemyShots, setEnemyShots] = useState<number[]>(() =>
		Array(36).fill(0),
	)
	const [turn, setTurn] = useState<"me" | "bot" | "commit">("commit")
	const [proof, setProof] = useState<ProofState>(null)
	const [feed, setFeed] = useState<{ w: string; t: string }[]>([])
	const [last, setLast] = useState<{
		e?: { i: number; n: number }
		m?: { i: number; n: number }
	}>({})
	const [shake, setShake] = useState(0)
	const [shot, setShot] = useState<{
		k: number
		x0: number
		y0: number
		x1: number
		y1: number
	} | null>(null)
	const [error, setError] = useState<string | null>(null)

	const mineBoardRef = useRef<CommittedBoard | null>(null)
	const botBoardRef = useRef<CommittedBoard | null>(null)
	const myShotsRef = useRef<number[]>(Array(36).fill(0))
	const enemyShotsRef = useRef<number[]>(Array(36).fill(0))
	const movesRef = useRef<
		{ defender: "me" | "bot"; index: number; result: number }[]
	>([])
	const queueRef = useRef<number[]>([])
	const busyRef = useRef(false)
	const doneRef = useRef(false)
	const nRef = useRef(0)
	const mountedRef = useRef(true)
	const initRef = useRef(false)
	const mineGridRef = useRef<number[]>([])
	const botGridRef = useRef<number[]>([])

	const talk = (w: string, t: string) =>
		setFeed((f) => [...f.slice(-2), { w, t }])

	useEffect(() => {
		mountedRef.current = true
		if (initRef.current) {
			return () => {
				mountedRef.current = false
			}
		}
		initRef.current = true
		mineGridRef.current = gridOf(mine)
		botGridRef.current = gridOf(bot)
		;(async () => {
			try {
				const mb = await buildBoard(shipsToCells(mine))
				const bb = await buildBoard(shipsToCells(bot))
				if (!mountedRef.current) return
				mineBoardRef.current = mb
				botBoardRef.current = bb
				const r = {
					mine: toHex(mb.root),
					bot: toHex(bb.root),
				}
				setRoots(r)
				setReady(true)
				setTurn("me")
				talk(
					"NOVA",
					`Boards committed. Root ${shortHex(mb.root)} vs ${shortHex(bb.root)}. Your move.`,
				)
			} catch (e) {
				if (mountedRef.current) {
					setError(e instanceof Error ? e.message : String(e))
				}
			}
		})()
		return () => {
			mountedRef.current = false
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	async function fly(fb: "m" | "e", tb: "m" | "e", i: number) {
		const a = center(`.plane[data-p="${fb}"]`)
		const b = center(`[data-b="${tb}"][data-i="${i}"]`)
		nRef.current++
		setShot({
			k: nRef.current,
			x0: a.x,
			y0: a.y,
			x1: b.x,
			y1: b.y,
		})
		beep(95, 0.35, "sawtooth", 0.05)
		await sleep(620)
		if (mountedRef.current) setShot(null)
	}

	async function finish(won: boolean) {
		if (!mountedRef.current) return
		setProof({ kind: "verifying", text: "verifying commitments & every response" })
		await sleep(500)
		const mb = mineBoardRef.current
		const bb = botBoardRef.current
		if (!mb || !bb) return
		const botMoves = movesRef.current
			.filter((m) => m.defender === "bot")
			.map((m) => ({ index: m.index, result: m.result }))
		const myMoves = movesRef.current
			.filter((m) => m.defender === "me")
			.map((m) => ({ index: m.index, result: m.result }))
		const [checkBot, checkMine] = await Promise.all([
			verifyReveal(bb.root, bb, botMoves),
			verifyReveal(mb.root, mb, myMoves),
		])
		const verified = checkBot.ok && checkMine.ok
		if (!verified) {
			setError(
				`Commitment check failed: ${checkBot.reason ?? checkMine.reason ?? "unknown"}`,
			)
		}
		if (!mountedRef.current) return
		setProof({
			kind: "verified",
			text: verified ? "both commitments verified" : "commitment check failed",
			hash: shortHex(mb.root),
		})
		await sleep(800)
		if (!mountedRef.current) return
		onEnd({
			won,
			verified,
			roots: { mine: toHex(mb.root), bot: toHex(bb.root) },
		})
	}

	async function fire(i: number) {
		const r = {
			busy: busyRef.current,
			done: doneRef.current,
			shots: enemyShotsRef.current,
		}
		if (r.busy || r.done || r.shots[i] || turn !== "me") return
		const bb = botBoardRef.current
		if (!bb) return
		busyRef.current = true
		setProof({ kind: "verifying", text: "verifying commitment" })
		await fly("m", "e", i)

		// Defender (Nova) opens the committed leaf; the browser verifies it.
		const opening = openingFor(bb, i)
		const ok = await verifyOpening(bb.root, opening)
		if (!ok) {
			setError("Nova’s opening did not match her commitment")
			busyRef.current = false
			return
		}
		const hit = opening.result === 1
		enemyShotsRef.current = mark(enemyShotsRef.current, i, hit ? 2 : 1)
		if (!mountedRef.current) return
		setEnemyShots(enemyShotsRef.current)
		nRef.current++
		setLast((l) => ({ ...l, e: { i, n: nRef.current } }))
		movesRef.current.push({ defender: "bot", index: i, result: opening.result })

		if (hit) {
			boom()
			buzz(40)
		} else {
			beep(540, 0.14, "sine", 0.06)
		}
		await sleep(180)
		if (!mountedRef.current) return
		setProof({
			kind: "verified",
			text: "verified locally",
			hash: shortHex(bb.root),
		})
		const si = botGridRef.current[i]
		const sunk =
			hit && si !== undefined && si >= 0 && isDead(bot[si] as Ship, enemyShotsRef.current)
		const lineKey: keyof typeof LINES = sunk ? "sunk" : hit ? "hit" : "miss"
		talk("NOVA", say(lineKey))
		await sleep(320)
		if (!mountedRef.current) return

		if (hitCount(enemyShotsRef.current) === 7) {
			doneRef.current = true
			talk("NOVA", say("playerWins"))
			await sleep(700)
			await finish(true)
			return
		}
		setTurn("bot")
		await sleep(420)
		await botMove()
	}

	async function botMove() {
		if (doneRef.current) return
		const mb = mineBoardRef.current
		if (!mb) return
		let i = -1
		while (queueRef.current.length) {
			const c = queueRef.current.pop() as number
			if (!myShotsRef.current[c]) {
				i = c
				break
			}
		}
		if (i < 0) {
			const free = Array.from({ length: 36 }, (_, c) => c).filter(
				(c) => !myShotsRef.current[c],
			)
			const par = free.filter((c) => (c % N + Math.floor(c / N)) % 2 === 0)
			const pool = par.length ? par : free
			const pick = pool[rnd(pool.length)]
			if (pick === undefined) return
			i = pick
		}

		setProof({ kind: "verifying", text: "verifying commitment" })
		await fly("e", "m", i)

		// The player’s own committed board opens for Nova’s shot; the browser verifies it.
		const opening = openingFor(mb, i)
		const ok = await verifyOpening(mb.root, opening)
		if (!ok) {
			setError("Your opening did not match your commitment")
			return
		}
		const hit = opening.result === 1
		myShotsRef.current = mark(myShotsRef.current, i, hit ? 2 : 1)
		if (!mountedRef.current) return
		setMyShots(myShotsRef.current)
		nRef.current++
		setLast((l) => ({ ...l, m: { i, n: nRef.current } }))
		movesRef.current.push({ defender: "me", index: i, result: opening.result })

		if (hit) {
			const x = i % N
			const y = Math.floor(i / N)
			;[
				[x + 1, y],
				[x - 1, y],
				[x, y + 1],
				[x, y - 1],
			].forEach(([a, b]) => {
				if (
					a !== undefined &&
					b !== undefined &&
					a >= 0 &&
					a < N &&
					b >= 0 &&
					b < N
				)
					queueRef.current.push(b * N + a)
			})
		}
		const si = mineGridRef.current[i]
		const sunk =
			hit && si !== undefined && si >= 0 && isDead(mine[si] as Ship, myShotsRef.current)
		if (sunk) queueRef.current = []
		if (hit) {
			setShake((s) => s + 1)
			boom()
			buzz([60, 40, 60])
		} else {
			beep(420, 0.1, "sine", 0.05)
		}
		await sleep(180)
		if (!mountedRef.current) return
		setProof({
			kind: "verified",
			text: "verified locally",
			hash: shortHex(mb.root),
		})
		const lineKey: keyof typeof LINES = sunk ? "nsunk" : hit ? "nhit" : "nmiss"
		talk("NOVA", say(lineKey))
		await sleep(320)
		if (!mountedRef.current) return

		if (hitCount(myShotsRef.current) === 7) {
			doneRef.current = true
			talk("NOVA", say("novaWins"))
			await sleep(700)
			await finish(false)
			return
		}
		setProof(null)
		setTurn("me")
		busyRef.current = false
	}

	const modeLabel =
		mode === "judge"
			? "judge mode · free local"
			: "practice · free · local verification"

	if (error) {
		return (
			<div className="card" style={{ display: "grid", gap: 10 }}>
				<h2 style={{ color: "var(--od-hit)" }}>Verification error</h2>
				<p>{error}</p>
				<p className="on">The game stopped rather than accept an unverified move.</p>
			</div>
		)
	}

	return (
		<div style={{ display: "grid", gap: 10 }}>
			<div className="fleets">
				<Fleet
					ships={mine}
					shots={myShots}
					color="#5cffb1"
					name="Your fleet"
				/>
				<Fleet
					ships={bot}
					shots={enemyShots}
					color="#ff6a55"
					name="Nova’s fleet"
				/>
			</div>
			<div className="lbl">
				<span>vs Commander Nova</span>
				<span>{modeLabel}</span>
			</div>
			<div className="proof" aria-live="polite">
				{!ready ? (
					<>
						<div className="radar" />
						<span>committing boards…</span>
					</>
				) : proof ? (
					proof.kind === "verifying" ? (
						<>
							<div className="radar" />
							<span>{proof.text}…</span>
						</>
					) : (
						<span className="ok">
							✓ {proof.text.toUpperCase()}
							{proof.hash ? ` · ${proof.hash}` : ""}
						</span>
					)
				) : (
					<span style={{ color: "#8fb8a8" }}>
						{turn === "me"
							? "Your move. Tap enemy waters to fire."
							: "Nova is lining up a shot."}
					</span>
				)}
			</div>
			{roots ? (
				<div className="rootline">
					committed · you <b>0x{roots.mine.slice(0, 8)}</b> · Nova{" "}
					<b>0x{roots.bot.slice(0, 8)}</b>
				</div>
			) : null}
			<IsoBoard
				id="e"
				ships={bot}
				shots={enemyShots}
				reveal
				hot={ready && turn === "me" && !proof}
				onCell={(i) => {
					void fire(i)
				}}
				last={last.e}
			/>
			<div className="feed">
				{feed.map((f, i) => (
					<p key={i}>
						<em>{f.w}</em>
						{f.t}
					</p>
				))}
			</div>
			<div className="lbl">
				<span>Your waters</span>
				<span>{hitCount(myShots)}/7 taken</span>
			</div>
			<div key={shake} style={{ animation: shake ? "od-shake .4s" : "none" }}>
				<IsoBoard id="m" ships={mine} shots={myShots} small last={last.m} />
			</div>
			{shot ? (
				<div
					key={shot.k}
					className="shot"
					style={
						{
							"--x0": `${shot.x0}px`,
							"--y0": `${shot.y0}px`,
							"--x1": `${shot.x1}px`,
							"--y1": `${shot.y1}px`,
						} as React.CSSProperties
					}
				>
					<i />
				</div>
			) : null}
		</div>
	)
}
