import { useEffect, useMemo, useState } from "react"
import {
	autoShips,
	blankShips,
	cellsOf,
	gridOf,
	type Ship,
} from "./board"
import { Battle, type EndResult } from "./Battle"
import { ChainPlay } from "./ChainPlay"
import { JudgeTestnet } from "./JudgeTestnet"
import { IsoBoard } from "./IsoBoard"
import { Setup } from "./Setup"
import { setMuted } from "./sound"
import "./orbit-duel.css"

type Screen = "home" | "setup" | "battle" | "result" | "chain" | "judgeTestnet"
type Mode = "nova" | "practice" | "judge"

const GAME_CONTRACT =
	"CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS"
const MATCH0_COMMIT_TX =
	"13e88660d4853f74855b5c3c4d569015db018c524b79feb3a690b2255222fb5b"
const MATCH0_FINAL_TX =
	"f262a1890bca2a44dbf2424865f6a6275a1b988fd156e90977adc01aedbf0866"

export default function OrbitDuel() {
	const [screen, setScreen] = useState<Screen>("home")
	const [mode, setMode] = useState<Mode>("practice")
	const [ships, setShips] = useState<Ship[]>(blankShips)
	const [muted, setMutedState] = useState(false)
	const [game, setGame] = useState(0)
	const [result, setResult] = useState<EndResult | null>(null)

	const demo = useMemo(() => {
		const a = autoShips()
		const g = gridOf(a)
		const sh = Array<number>(36).fill(0)
		sh[cellsOf(a[0] as Ship)[0] as number] = 2
		sh[cellsOf(a[1] as Ship)[1] as number] = 2
		let k = 0
		g.forEach((v, i) => {
			if (v < 0 && k < 5 && (i * 7) % 5 === 1) {
				sh[i] = 1
				k++
			}
		})
		return { ships: a, shots: sh }
	}, [])

	useEffect(() => {
		const prevBody = document.body.style.background
		const prevHtml = document.documentElement.style.background
		document.body.style.background = "#083c66"
		document.documentElement.style.background = "#083c66"
		return () => {
			document.body.style.background = prevBody
			document.documentElement.style.background = prevHtml
		}
	}, [])

	const toggleMute = () => {
		const next = !muted
		setMutedState(next)
		setMuted(next)
	}

	const go = (m: Mode, quick: boolean) => {
		setMode(m)
		setShips(quick ? autoShips() : blankShips())
		setGame((x) => x + 1)
		setScreen(quick ? "battle" : "setup")
	}

	const onEnd = (r: EndResult) => {
		setResult(r)
		setScreen("result")
	}

	return (
		<div className="od-root">
			<div className="od-app">
				<div className="top">
					<b
						className="disp od-logo"
						onClick={() => setScreen("home")}
					>
						ORBIT<span style={{ color: "var(--od-phos)" }}>DUEL</span>
					</b>
					<span className="od-top-right">
						<span className="pill">
							{screen === "chain" || screen === "judgeTestnet" ? (
								<>
									STELLAR TESTNET · <b>REAL TX</b>
								</>
							) : (
								<>
									LOCAL BOT · <b>NO WALLET</b>
								</>
							)}
						</span>{" "}
						<button
							className="pill od-mute"
							onClick={toggleMute}
							aria-label="toggle sound"
						>
							{muted ? "🔇" : "🔊"}
						</button>
					</span>
				</div>

				{screen === "home" && (
					<>
						<div className="hero">
							<h1>
								ORBIT
								<br />
								<span>DUEL</span>
							</h1>
							<p>
								Naval battle where every shot is provably fair. Boards are
								committed with a Poseidon Merkle root and each shot opens one
								committed leaf. On Stellar testnet a Groth16 proof enforces
								that every hidden fleet is legal, and boards are never
								revealed.
							</p>
						</div>
						<IsoBoard id="h" ships={demo.ships} shots={demo.shots} />
						<div className="card nova">
							<div className="av">N</div>
							<div>
								<h2 style={{ fontSize: 20 }}>Commander Nova</h2>
								<div className="on">
									● LOCAL BOT · NO WALLET · PLAYS FAIR VIA COMMITMENTS
								</div>
								<div className="stats">
									<span className="pill">
										PRACTICE <b>FREE</b>
									</span>
									<span className="pill">POSEIDON COMMIT</span>
									<span className="pill">MERKLE OPENINGS</span>
								</div>
							</div>
						</div>
						<div className="row">
							<button className="btn" onClick={() => setScreen("chain")}>
								Play on Stellar testnet · real stake
							</button>
							<button className="btn ghost" onClick={() => go("nova", false)}>
								Play Nova · free
							</button>
							<button
								className="btn ghost"
								onClick={() => go("practice", false)}
							>
								Practice · free
							</button>
							<button
								className="btn ghost"
								onClick={() => setScreen("judgeTestnet")}
							>
								Judge mode · one tap (testnet vs Nova)
							</button>
							<button
								className="btn ghost"
								onClick={() => go("judge", true)}
							>
								Local judge · free
							</button>
						</div>
						<div className="card od-evidence">
							<h2 style={{ fontSize: 16 }}>Live on Stellar testnet</h2>
							<p>
								Game contract{" "}
								<a
									href={`https://stellar.expert/explorer/testnet/contract/${GAME_CONTRACT}`}
									target="_blank"
									rel="noreferrer"
								>
									{GAME_CONTRACT.slice(0, 6)}…{GAME_CONTRACT.slice(-4)}
								</a>
								. Match #0 settled on testnet: 1 XLM each, both Groth16
								fleet-legality proofs accepted at commit, 13 moves, boards
								never revealed.{" "}
								<a
									href={`https://stellar.expert/explorer/testnet/tx/${MATCH0_COMMIT_TX}`}
									target="_blank"
									rel="noreferrer"
								>
									view commit proof tx
								</a>{" "}
								·{" "}
								<a
									href={`https://stellar.expert/explorer/testnet/tx/${MATCH0_FINAL_TX}`}
									target="_blank"
									rel="noreferrer"
								>
									view final shot
								</a>
								.
							</p>
							<p className="on">
								Play a full staked match on testnet above: passkey smart
								account with an expiring session key (zero prompts per shot) or
								a clearly-labelled browser keypair fallback. Local Nova matches
								run Poseidon commitments and local openings in your browser.
							</p>
						</div>
					</>
				)}

				{screen === "setup" && (
					<Setup
						ships={ships}
						setShips={setShips}
						onGo={() => {
							setGame((x) => x + 1)
							setScreen("battle")
						}}
					/>
				)}

				{screen === "battle" && (
					<Battle key={game} mine={ships} mode={mode} onEnd={onEnd} />
				)}

				{screen === "chain" && (
					<ChainPlay onExit={() => setScreen("home")} />
				)}

				{screen === "judgeTestnet" && (
					<JudgeTestnet
						onExit={() => setScreen("home")}
						onLocalJudge={() => go("judge", true)}
					/>
				)}

				{screen === "result" && result && (
					<div
						className="card od-result"
						style={{
							textAlign: "center",
							display: "grid",
							gap: 10,
							padding: 26,
						}}
					>
						<div
							className="big disp"
							style={{
								color: result.won ? "var(--od-phos)" : "var(--od-hit)",
							}}
						>
							{result.won ? "VICTORY" : "SUNK"}
						</div>
						<div>
							{result.won
								? "Enemy fleet on the seabed. Both boards verified against their Poseidon commitments and every shot response matched."
								: "Nova’s fleet won. Both boards verified against their Poseidon commitments and every shot response matched."}
						</div>
						<div className="pill" style={{ justifySelf: "center" }}>
							LOCAL PRACTICE · NO STAKE · NO WALLET
						</div>
						<div className="pill" style={{ justifySelf: "center" }}>
							{result.verified ? "✓ COMMITMENTS VERIFIED" : "COMMITMENT CHECK FAILED"}{" "}
							· you <b>0x{result.roots.mine.slice(0, 8)}</b> · Nova{" "}
							<b>0x{result.roots.bot.slice(0, 8)}</b>
						</div>
						<button
							className="btn"
							onClick={() => {
								setGame((x) => x + 1)
								setScreen("battle")
							}}
						>
							Rematch · same fleet
						</button>
						<button className="btn ghost" onClick={() => go(mode, false)}>
							New fleet
						</button>
						<button className="btn ghost" onClick={() => setScreen("home")}>
							Home
						</button>
					</div>
				)}

				<div className="foot">
					Local practice · real Poseidon Merkle commitments verified in your
					browser · on-chain game contract live on Stellar testnet
				</div>
			</div>
		</div>
	)
}
