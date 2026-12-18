import type React from "react"
import { explosionImage, ShipArt, splashImage, waterImage } from "./art"
import { gridOf, isDead, type Ship } from "./board"

function ShipView({ s, sunk }: { s: Ship; sunk: boolean }) {
	const v = s.v
	const L = s.len
	const box = {
		left: `calc(var(--cs)*${s.x})`,
		top: `calc(var(--cs)*${s.y})`,
		width: `calc(var(--cs)*${v ? 1 : L})`,
		height: `calc(var(--cs)*${v ? L : 1})`,
		"--dx": v ? 0 : -3,
		"--dy": v ? -3 : 0,
	} as React.CSSProperties
	const lyr = (z: number) =>
		({
			width: `calc(var(--cs)*${L})`,
			height: "var(--cs)",
			transform:
				`translateZ(${z}px)` +
				(v ? " translateX(var(--cs)) rotate(90deg)" : ""),
		}) as React.CSSProperties
	return (
		<div className={`ship${sunk ? " sunk" : ""}`} style={box}>
			<div className="lyr" style={lyr(3)}>
				<ShipArt t={s.t} len={L} />
			</div>
			<div className="lyr" style={lyr(11)}>
				<ShipArt t={s.t} len={L} top />
			</div>
		</div>
	)
}

export interface IsoBoardProps {
	id: string
	ships: Ship[]
	shots?: number[]
	reveal?: boolean
	hot?: boolean
	small?: boolean
	onCell?: (i: number) => void
	onCellPointerDown?: (
		e: React.PointerEvent,
		i: number,
		occupying: number,
	) => void
	preview?: { cs: number[]; ok: boolean } | null
	lift?: number
	last?: { i: number; n: number } | null
}

export function IsoBoard({
	id,
	ships,
	shots,
	reveal,
	hot,
	small,
	onCell,
	onCellPointerDown,
	preview,
	lift = -1,
	last,
}: IsoBoardProps) {
	const g = gridOf(ships)
	const water = waterImage()
	return (
		<div className={`iso${small ? " sm" : ""}`}>
			<div
				className={`plane${hot ? " hot" : ""}`}
				data-p={id}
				style={
					{
						...(water ? { backgroundImage: `url(${water})`, backgroundSize: "cover" } : {}),
						...(onCellPointerDown ? { touchAction: "none" } : {}),
					} as React.CSSProperties
				}
			>
				{Array.from({ length: 36 }, (_, i) => {
					const st = shots ? shots[i] : 0
					const nw = Boolean(last && last.i === i)
					const pv = preview?.cs.includes(i)
						? preview.ok
							? " pg"
							: " pb"
						: ""
					return (
						<div
							key={i}
							className={`cell${pv}`}
							data-b={id}
							data-i={i}
							onPointerDown={(e) =>
								onCellPointerDown && onCellPointerDown(e, i, g[i] ?? -1)
							}
							onClick={() => onCell && onCell(i)}
						>
							{st === 1 ? <i className="dot" /> : null}
							{st === 1 && nw ? (
								splashImage() ? (
									<img
										className="fx-img"
										src={splashImage() as string}
										alt=""
									/>
								) : (
									<>
										<i key={last?.n} className="ring" />
										<i className="col" />
									</>
								)
							) : null}
							{st === 2 ? (
								<b className="bb">
									{explosionImage() ? (
										<img
											className="fx-img fire-img"
											src={explosionImage() as string}
											alt=""
										/>
									) : (
										<>
											<i className="fire" />
											<i className="smoke" />
											{nw ? (
												<i key={last?.n} className="boom" />
											) : null}
										</>
									)}
								</b>
							) : null}
						</div>
					)
				})}
				<div className="lay">
					{ships.map((s, i) => {
						const sk = shots ? isDead(s, shots) : false
						return (
							s.x >= 0 &&
							i !== lift &&
							(!reveal || sk) && (
								<ShipView
									key={`${i}.${s.x}.${s.y}.${s.v}`}
									s={s}
									sunk={sk}
								/>
							)
						)
					})}
				</div>
			</div>
		</div>
	)
}

export function Fleet({
	ships,
	shots,
	color,
	name,
}: {
	ships: Ship[]
	shots?: number[]
	color: string
	name: string
}) {
	return (
		<div className="flt" style={{ "--c": color } as React.CSSProperties}>
			<span className="t">{name}</span>
			{ships.map((s, i) => (
				<div
					key={i}
					className={`fi${shots && isDead(s, shots) ? " x" : ""}`}
					style={{ width: s.len * 22 }}
				>
					<ShipArt t={s.t} len={s.len} />
				</div>
			))}
		</div>
	)
}


