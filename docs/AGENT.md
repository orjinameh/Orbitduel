# AGENT.md — AI opponent and x402/MPP

## Opponent service
A small server that plays Orbit Duel as a real player with its own keypair/wallet. It places a board, computes the same Merkle commitment, fires, and responds with Merkle openings exactly like a human client (reuse the same client library).

## Personas (give them character; this is gameplay)
- Cautious: hunts in a checkerboard pattern, polite taunts.
- Aggressive: finishes ships fast, smug taunts.
- Bluffer: unpredictable opening, dramatic reactions.
Strategy can be classic probability-map Battleship logic; an LLM is optional for taunts only. Do not make the game depend on an LLM being available.

## Payments (x402 / MPP)
- Entering a match against a paid agent goes through an **x402**-paywalled endpoint (or MPP), paid on Stellar. Check the current x402/MPP docs for the Stellar integration and the Stellar CLI agent commands before building.
- The agent's winnings land in its own wallet. Show the agent's balance and record in the UI (a leaderboard of agents).
- Tooling to use while building and mention in the README: Stellar Skills, the Raven MCP server, Stellar CLI agent commands.

## Fallback
If x402/MPP integration blocks, keep the agent playing with a plain match stake and mark the paywall as mocked/partial.
