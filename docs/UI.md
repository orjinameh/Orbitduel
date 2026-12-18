# UI.md — game experience

Target: **mobile-first, portrait, one-thumb PWA** that also works well on desktop. If it is not fun, nobody plays.

## Principles
1. One strong visual identity. Pick a theme (retro sonar/radar terminal, neon arcade, or space/"Full Orbit") and commit. Coherence beats polish.
2. Juice on every action: animation, sound (mutable), haptics on hit/miss/sink/win. Screen shake on a hit, ripple on a miss.
3. **Make the proof a moment.** While a proof is generating, show a radar sweep or "verifying shot…" animation, then a "proven fair" badge. This is the signature feature; show it off. Never freeze the UI (use a Web Worker).
4. Under 30 seconds from open to first shot. Practice mode first, no wallet needed.
5. Short matches, instant rematch button.
6. Opponents with personality: names, avatars, taunts, reactions.
7. Clear stakes display: amount, asset, optional local-currency equivalent via an oracle.
8. Spectator view and shareable invite link; replay page that shows each move with its verified proof/tx link.

## Screens
- Home: Play Practice / Play Agent / Invite a Friend / Judge Mode, plus small leaderboard.
- Setup: place ships (drag or tap), randomize button, lock in.
- Battle: two boards (yours and enemy), turn indicator, shot feedback, proof animation, stake pot, forfeit timer.
- Result: win/lose, payout tx link, rematch, share.
- Replay/Verify: move timeline with tx hashes and "verified on Stellar" badges.
- Wallet/Settings: passkey account, session status, asset choice, sound/haptics.

## Judge Mode
One tap. Pre-funded persona account, no passkey device, auto-matched against a preset agent, ends with a visible set of real testnet tx hashes. Must clearly label that Judge Mode uses a managed demo account, while normal mode uses real passkeys.

## Dev rule
Build and playtest a local bot version of the whole game loop first. Add chain features behind the same interface after the game feels good.

## Visual direction (updated after review)
The look is an **isometric ocean battlefield** (see `app/prototype/orbit-duel-ui.html`, modelled on classic Battleship War style games): tilted 3D water grids, drawn ship art with a raised superstructure layer, ships that sail onto the board when placed, **drag-and-drop fleet deployment** (tap to rotate, Auto-deploy as a secondary button), shells that arc across the screen, upright fire/explosion sprites with smoke on hits, splash rings and water columns on misses, sunk ships revealed and charred, and a fleet status panel for both sides. Replace the prototype's SVG ships with real illustrated or 3D-rendered assets in the production build, and keep the proof moment (radar sweep, PROVEN FAIR badge) as the signature layer on top. Do not fall back to a flat generic grid.
