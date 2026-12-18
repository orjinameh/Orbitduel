import manifest from "../../../assets/manifest.json"

// Art config: edit assets/manifest.json to swap images without touching game code.
// null image = built-in vector/CSS art.
interface ArtManifest {
	water?: { image?: string | null }
	ships?: Record<string, { image?: string | null } | undefined>
	effects?: {
		explosion?: { image?: string | null }
		splash?: { image?: string | null }
	}
}

export const artConfig = manifest as ArtManifest

export function shipImage(len: number): string | null {
	return artConfig.ships?.[String(len)]?.image ?? null
}

export function explosionImage(): string | null {
	return artConfig.effects?.explosion?.image ?? null
}

export function splashImage(): string | null {
	return artConfig.effects?.splash?.image ?? null
}

export function waterImage(): string | null {
	return artConfig.water?.image ?? null
}

/** Built-in vector ship art, ported from app/prototype/orbit-duel-ui.html. */
export function ShipArt({
	t,
	len,
	top,
}: {
	t: number
	len: number
	top?: boolean
}) {
	const img = shipImage(len)
	if (img) {
		return (
			<img
				src={img}
				alt=""
				style={{
					width: "100%",
					height: "100%",
					objectFit: "contain",
					display: "block",
				}}
			/>
		)
	}
	const W = len * 100
	const B = W - 8
	const hull =
		t === 2
			? `M12 50Q12 27 50 27H${W - 50}Q${B} 27 ${B} 50Q${B} 73 ${W - 50} 73H50Q12 73 12 50Z`
			: `M10 50Q10 20 40 16H${W - 80}Q${B} 28 ${B + 2} 50Q${B} 72 ${W - 80} 84H40Q10 80 10 50Z`
	return (
		<svg
			viewBox={`0 0 ${W} 100`}
			width="100%"
			height="100%"
			preserveAspectRatio="none"
		>
			{top ? (
				t === 2 ? (
					<g>
						<rect
							x={W * 0.42}
							y="37"
							width={W * 0.2}
							height="26"
							rx="9"
							fill="#38566a"
							stroke="#0b1a24"
							strokeWidth="3"
						/>
						<rect
							x={W * 0.5}
							y="22"
							width="7"
							height="18"
							fill="#0b1a24"
						/>
					</g>
				) : (
					<g>
						<rect
							x={W * 0.52}
							y="30"
							width={W * 0.2}
							height="40"
							rx="6"
							fill="#dde3e7"
							stroke="#394249"
							strokeWidth="3"
						/>
						<rect
							x={W * 0.58}
							y="40"
							width={W * 0.08}
							height="20"
							fill="#6f7c85"
						/>
						<circle
							cx={W * 0.26}
							cy="50"
							r="15"
							fill="#707a82"
							stroke="#2f363c"
							strokeWidth="3"
						/>
						<rect
							x={W * 0.26}
							y="46"
							width="42"
							height="8"
							fill="#2f363c"
						/>
						{len > 2 ? (
							<circle
								cx={W * 0.82}
								cy="50"
								r="12"
								fill="#707a82"
								stroke="#2f363c"
								strokeWidth="3"
							/>
						) : null}
					</g>
				)
			) : (
				<g>
					<path
						d={hull}
						fill={t === 2 ? "#2e4656" : "#8d979f"}
						stroke={t === 2 ? "#0b1a24" : "#363e44"}
						strokeWidth="4"
					/>
					{t === 2 ? null : (
						<rect
							x="40"
							y="33"
							width={W - 120}
							height="34"
							rx="10"
							fill="#aab3ba"
						/>
					)}
				</g>
			)}
		</svg>
	)
}
