import { useEffect, useRef, useState } from "react"
import type React from "react"
import { ShipArt } from "./art"
import { autoShips, cellsOf, N, SHIP_NAMES, type Ship } from "./board"
import { IsoBoard } from "./IsoBoard"
import { beep } from "./sound"

interface Spot {
	x: number
	y: number
	v: number
	cs: number[]
	ok: boolean
}

function findCellAt(x: number, y: number): number {
	const els = document.elementsFromPoint(x, y)
	for (const el of els) {
		const d = (el as HTMLElement).dataset
		if (d && d.b === "p" && d.i !== undefined) return Number(d.i)
	}
	return -1
}

export function Setup({
	ships,
	setShips,
	onGo,
	goLabel = "Commit & fight",
}: {
	ships: Ship[]
	setShips: React.Dispatch<React.SetStateAction<Ship[]>>
	onGo: () => void
	goLabel?: string
}) {
	const [drag, setDrag] = useState<number | null>(null)
	const [ptr, setPtr] = useState({ x: 0, y: 0 })
	const [pv, setPv] = useState<{ cs: number[]; ok: boolean } | null>(null)
	const [lift, setLift] = useState(-1)
	const [moved, setMoved] = useState(false)
	const D = useRef<{
		id: number
		sx: number
		sy: number
		moved: boolean
		orig: Ship
	} | null>(null)

	const occ = (a: Ship[], k: number) => {
		const o = new Set<number>()
		a.forEach((s, i) => {
			if (i !== k && s.x >= 0) cellsOf(s).forEach((c) => o.add(c))
		})
		return o
	}

	const spot = (id: number, c: number, v: number, a: Ship[]): Spot => {
		const s = a[id] as Ship
		const x = Math.min(c % N, v ? N - 1 : N - s.len)
		const y = Math.min(Math.floor(c / N), v ? N - s.len : N - 1)
		const cs = cellsOf({ ...s, x, y, v })
		const o = occ(a, id)
		return { x, y, v, cs, ok: !cs.some((k) => o.has(k)) }
	}

	const put = (id: number, p: Spot) => {
		setShips((a) =>
			a.map((s, i) => (i === id ? { ...s, x: p.x, y: p.y, v: p.v } : s)),
		)
		beep(300, 0.1, "triangle", 0.08)
	}

	const rot = (id: number) => {
		const s = ships[id] as Ship
		const v = s.v ? 0 : 1
		if (s.x < 0) {
			setShips((a) => a.map((q, i) => (i === id ? { ...q, v } : q)))
			return
		}
		const p = spot(id, s.y * N + s.x, v, ships)
		if (p.ok) put(id, p)
		else beep(150, 0.15)
	}

	const start = (e: React.PointerEvent, id: number) => {
		D.current = {
			id,
			sx: e.clientX,
			sy: e.clientY,
			moved: false,
			orig: { ...(ships[id] as Ship) },
		}
		setDrag(id)
		setPtr({ x: e.clientX, y: e.clientY })
	}

	useEffect(() => {
		if (drag == null) return
		const mv = (e: PointerEvent) => {
			const d = D.current
			if (!d) return
			if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 8) {
				d.moved = true
				setLift(d.id)
				setMoved(true)
			}
			setPtr({ x: e.clientX, y: e.clientY })
			if (d.moved) {
				const c = findCellAt(e.clientX, e.clientY)
				setPv(c < 0 ? null : spot(d.id, c, d.orig.v, ships))
			}
		}
		const up = (e: PointerEvent) => {
			const d = D.current
			D.current = null
			setDrag(null)
			setPv(null)
			setLift(-1)
			setMoved(false)
			if (!d) return
			if (!d.moved) {
				rot(d.id)
				return
			}
			const c = findCellAt(e.clientX, e.clientY)
			if (c < 0) return
			const p = spot(d.id, c, d.orig.v, ships)
			if (p.ok) put(d.id, p)
		}
		addEventListener("pointermove", mv)
		addEventListener("pointerup", up)
		addEventListener("pointercancel", up)
		return () => {
			removeEventListener("pointermove", mv)
			removeEventListener("pointerup", up)
			removeEventListener("pointercancel", up)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [drag, ships])

	const ready = ships.every((s) => s.x >= 0)
	const draggingShip = drag != null ? (ships[drag] ?? null) : null

	return (
		<>
			<h2 style={{ fontSize: 26, textShadow: "0 2px 8px #000" }}>
				Deploy your fleet
			</h2>
			<p style={{ margin: 0, color: "#e2f6ee", textShadow: "0 1px 4px #000" }}>
				Drag each ship onto the water. Tap a ship to rotate it. Your layout
				stays on your device; only a Poseidon Merkle commitment root is shared.
			</p>
			<IsoBoard
				id="p"
				ships={ships}
				preview={pv}
				lift={lift}
				onCellPointerDown={(e, _i, o) => o >= 0 && start(e, o)}
			/>
			<div className="dock">
				{ships.map((s, i) => (
					<div
						key={i}
						className={`tile${s.x >= 0 ? " done" : ""}`}
						onPointerDown={(e) => s.x < 0 && start(e, i)}
					>
						<div className="pv" style={{ width: s.len * 26 }}>
							<div className="gl">
								<ShipArt t={s.t} len={s.len} />
							</div>
							<div className="gl">
								<ShipArt t={s.t} len={s.len} top />
							</div>
						</div>
						<span>
							{SHIP_NAMES[i]} · {s.len}{" "}
							{s.x >= 0 ? "✓" : s.v ? "↕" : "↔"}
						</span>
					</div>
				))}
			</div>
			<div className="row">
				<button className="btn ghost" onClick={() => setShips(autoShips())}>
					Auto-deploy
				</button>
				<button className="btn" disabled={!ready} onClick={onGo}>
					{goLabel}
				</button>
			</div>
			{moved && drag != null && draggingShip && (
				<div
					className="dragghost"
					style={{
						left: ptr.x,
						top: ptr.y - 34,
						width: draggingShip.len * 50,
						height: 50,
						transform:
							"translate(-50%,-50%)" +
							(draggingShip.v ? " rotate(90deg)" : ""),
					}}
				>
					<div className="gl">
						<ShipArt t={draggingShip.t} len={draggingShip.len} />
					</div>
					<div className="gl">
						<ShipArt t={draggingShip.t} len={draggingShip.len} top />
					</div>
				</div>
			)}
		</>
	)
}

