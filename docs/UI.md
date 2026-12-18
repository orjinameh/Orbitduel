# UI.md — Orbit Duel visual and interaction direction

## Identity
Green phosphor sonar terminal layered on an isometric ocean battlefield. Think retro-futuristic naval command console: deep ocean blues, phosphor green (`#5cffb1`) HUD lines, amber accents for the agent, red-orange for hits. Mobile-first, thumb-friendly, one screen per phase, no scrolling on a phone.

## Reference
`app/prototype/orbit-duel-ui.html` is the playable visual/interaction reference. Port its design language into the React app (`app/src/game/`), do not replace it with a generic component-library look.

## Signature elements
1. **Isometric ocean board** — tilted 3D water grids (rotateX/rotateZ), drawn ship art with a raised superstructure layer, ships that sail onto the board when placed, drag-and-drop fleet deployment (tap to rotate, Auto-deploy as a secondary button), shells that arc across the screen, upright fire/explosion sprites with smoke on hits, splash rings and water columns on misses, sunk ships revealed and charred, and a fleet status panel for both sides.
2. **Haptics and sound** — short vibrations on hits/sinks, synthesized sonar blips, booms and splashes, mute toggle.
3. **Make the verification a moment.** While a shot response is being checked, show a radar sweep with "verifying commitment…" (or "verifying on-chain…" when a real Stellar transaction is involved), then a "✓ VERIFIED" badge with the real commitment/root or tx hash. Never freeze the UI. Be explicit about where verification happens: local practice verifies the Merkle opening in the browser; a testnet match verifies it on Stellar.
4. **Agent character** — Commander Nova with avatar, live trash-talk feed, and a wallet pill. Do not show fake balances or fake win rates; show real state or label practice/demo state clearly.
5. **Honest labels** — practice mode is free, no wallet, no stake. Do not show fake tx hashes. Chain modes show real testnet tx hashes/contract IDs only when they actually exist.

## Asset config
Ship, explosion, splash and water art are loaded through `assets/manifest.json` (optional image URLs). Default to built-in SVG/CSS vector art so the game works with zero external assets. Swap images by editing the manifest only.

## Flow
Home (hero, demo board, agent card, Play free / Judge mode one tap) → Setup (deploy fleet) → Battle (commitment verified shot by shot) → Result (both boards revealed and verified, rematch).
