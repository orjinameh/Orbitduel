# Orbit Duel

Mobile-first Battleship where every shot is proven fair with zero-knowledge proofs verified on Stellar. Play humans or AI agents for stablecoin stakes. Passkey login, no seed phrase, no trusted server.

**Status: STEP 0 + STEP 1 complete (setup, API verification, proving/verification spikes). The game itself is not built yet.** See [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md) for the honest real/partial/mocked matrix with testnet tx hashes.

## What is in this repo right now

- `circuits/shot_response/` — Noir circuit (Nargo 1.0.0-beta.9) proving a shot response for a committed 6×6 board using Poseidon2.
- `contracts/proof_gate/` — Soroban testnet contract wrapping the vendored Nethermind UltraHonk verifier (`contracts/ultrahonk-soroban-verifier`, v0.1.1, soroban-sdk 30.0.0).
- `app/spike.html` + `app/src/spike/` — Web Worker proving benchmark (`noir_js` + `bb.js`).
- `e2e/bench-spike.mjs` — Playwright benchmark script (mobile viewport, CPU throttling).
- `docs/` — specs and build tracks.
- `app/prototype/orbit-duel-ui.html` — the playable visual/interaction prototype (simulated proofs).

## How to run

One command (requires `pnpm` and Node >= 22.12; pinned here to Node 24.22.2 / pnpm 12.16.1):

```bash
pnpm install
pnpm demo
```

Open `http://127.0.0.1:5173/` for the placeholder home page and `http://127.0.0.1:5173/spike.html` to run the browser proving benchmark.

Production build check:

```bash
pnpm --filter @stellar-scaffold/ui-react build
```

## Reproduce the spikes

Toolchain versions pinned in this repo/environment:

- Rust 1.92.0 + `wasm32v1-none` (see `rust-toolchain.toml`)
- Stellar CLI 30.0.1, Stellar Scaffold 0.0.34
- Nargo 1.0.0-beta.9, Barretenberg (`bb`) 0.87.0
- Node 24.22.2, pnpm 12.16.1
- npm: `@noir-lang/noir_js@1.0.0-beta.9`, `@aztec/bb.js@0.87.0`

### Spike A — on-chain verification (testnet)

```bash
cd circuits/shot_response
nargo compile && nargo execute
bb prove --scheme ultra_honk --oracle_hash keccak --output_format bytes_and_fields \
  --bytecode_path target/shot_response.json --witness_path target/shot_response.gz --output_path target
bb write_vk --scheme ultra_honk --oracle_hash keccak --output_format bytes_and_fields \
  --bytecode_path target/shot_response.json --output_path target
```

Deploy and invoke `proof_gate` (VK is passed once in the constructor and stored):

```bash
stellar contract build --package proof_gate
stellar contract deploy --wasm target/wasm32v1-none/release/proof_gate.wasm \
  --source-account <identity> --network testnet -- \
  --vk_bytes-file-path circuits/shot_response/target/vk
stellar contract invoke --id <PROOF_GATE_ID> --source-account <identity> --network testnet --send=yes -- \
  is_valid --public_inputs-file-path circuits/shot_response/target/public_inputs \
  --proof-file-path circuits/shot_response/target/proof
```

Testnet deployment: `proof_gate` = `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B`.

### Spike B — browser proving

```bash
pnpm demo
# in another terminal (Playwright Chromium required):
cd e2e && node bench-spike.mjs 1 unthrottled
cd e2e && node bench-spike.mjs 4 throttle4x
```

## Contract IDs (testnet)

| Contract | ID |
|---|---|
| `proof_gate` (verifier wrapper) | `CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B` |

Sample tx hashes (deploy, valid proof, tampered proof, false claim, JS proof, browser proof) are in [`REAL_VS_MOCKED.md`](./REAL_VS_MOCKED.md).

## Important caveat

The available audited Noir verifier on Soroban supports only the **non-ZK** `UltraKeccakFlavor` (no witness hiding). It is real and works on testnet, but it cannot by itself protect a hidden Battleship board. This is documented in `REAL_VS_MOCKED.md` and must be resolved before building the game on it.

## Credits / built with

Scaffold Stellar, Soroban SDK 30.0.0, Noir + Barretenberg, Nethermind `rs-soroban-ultrahonk` (audited by OpenZeppelin, Sept 2026).
