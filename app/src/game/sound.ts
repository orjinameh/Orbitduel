// Tiny synthesized sonar-terminal audio + haptics. No audio assets needed.

let muted = false
let ac: AudioContext | null = null

export function setMuted(m: boolean) {
	muted = m
	if (typeof window !== "undefined") {
		;(window as unknown as { __mute?: boolean }).__mute = m
	}
}

function ctx(): AudioContext {
	if (!ac) {
		const Ctor =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext
		ac = new Ctor()
	}
	return ac
}

export function beep(
	freq: number,
	dur: number,
	type: OscillatorType = "square",
	vol = 0.05,
) {
	if (muted) return
	try {
		const c = ctx()
		const o = c.createOscillator()
		const g = c.createGain()
		o.type = type
		o.frequency.value = freq
		g.gain.value = vol
		g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur)
		o.connect(g)
		g.connect(c.destination)
		o.start()
		o.stop(c.currentTime + dur)
	} catch {
		/* audio is best-effort */
	}
}

export function boom() {
	if (muted) return
	try {
		const c = ctx()
		const n = Math.floor(c.sampleRate * 0.45)
		const b = c.createBuffer(1, n, c.sampleRate)
		const d = b.getChannelData(0)
		for (let i = 0; i < n; i++) {
			d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2
		}
		const s = c.createBufferSource()
		const g = c.createGain()
		s.buffer = b
		g.gain.value = 0.3
		s.connect(g)
		g.connect(c.destination)
		s.start()
	} catch {
		/* audio is best-effort */
	}
}

export function buzz(pattern: number | number[]) {
	try {
		if (typeof navigator !== "undefined" && navigator.vibrate) {
			navigator.vibrate(pattern)
		}
	} catch {
		/* haptics are best-effort */
	}
}
