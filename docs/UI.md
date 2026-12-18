# UI.md — Orbit Duel visual and interaction direction

## Identity
Green phosphor sonar terminal layered on an isometric ocean battlefield. Think retro-futuristic naval command console: deep ocean blues, phosphor green (`#5cffb1`) HUD lines, amber accents for the agent, red-orange for hits. Mobile-first, thumb-friendly, one screen per phase, no scrolling on a phone.

## Reference
`app/prototype/orbit-duel-ui.html` is the playable visual/interaction reference. Port its design language into the React app (`app/src/game/`), do not replace it with a generic component-library look.

## Signature elements
1. **Isometric ocean board** — tilted 3D water grids (rotateX/rotateZ), drawn ship art with a raised superstructure layer, ships that sail onto the board when placed, drag-and-drop fleet deployment (tap to rotate, Auto-deploy as a secondary button), shells that arc across the screen, upright fire/explosion sprites with smoke on hits, splash rings and water columns on misses, sunk ships revealed and charred, and a fleet status panel for both sides.
2. **Haptics and sound** — short vibrations on hits/sinks, synthesized sonar blips, booms and splashes, mute toggle.
3. **Make the verification a moment.**
   - On-chain commit: show **"proving fleet…"** while the browser generates the Groth16 proof (the 25.3 MB wasm+zkey load can take ~20 s cold on the measured mobile-viewport headless browser, so keep progress visible and never freeze), then **"verifying on-chain"** while the commit transaction is submitted, then **"✓ VERIFIED ON-CHAIN"** with the real tx hash/link.
   - On-chain shots: show the radar sweep while the real Stellar transaction verifies the Poseidon opening, then **"verified on-chain"** with the tx hash.
   - Local practice: show **"verifying commitment…"** then **"✓ VERIFIED LOCALLY"** with the commitment root. Local practice does **not** use Groth16 and must never say "on-chain".
   - Never freeze the UI. Be explicit about where verification happens.
4. **Agent character** — Commander Nova with avatar, live trash-talk feed, and a wallet pill. Do not show fake balances or fake win rates; show real state or label practice/demo state clearly.
5. **Honest labels** — practice mode is free, no wallet, no stake. Do not show fake tx hashes. Chain modes show real testnet tx hashes/contract IDs only when they actually exist. Zero-knowledge wording must match `docs/CRYPTO.md` exactly: fleet legality at commit and board never revealed on-chain; shot openings reveal the fired cell's hit/miss answer; verifier based on an unaudited Stellar example; development ceremony, not production.

## Asset config
Ship, explosion, splash and water art are loaded through `assets/manifest.json` (optional image URLs). Default to built-in SVG/CSS vector art so the game works with zero external assets. Swap images by editing the manifest only.

## Flow
Home (hero, demo board, agent card, Play free / Judge mode one tap, live testnet evidence card) → Setup (deploy fleet) → Battle (commitment verified shot by shot) → Result (local practice: both boards checked locally; on-chain: match settles at 7 hits and boards are never revealed on-chain, rematch).
