# Passkey + ephemeral session key spike

See `REPORT.md` for findings and evidence. Testnet-only spike; no app code is imported.

## Run

Requires Node >= 22.12 and a Chromium binary for `playwright-core` (set `CHROME_PATH` if not at `~/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`).

```bash
cd spikes/passkey
npm install
npm run spike          # deploys wallet, adds session rule, sends 1 session-key transfer
npm run spike:expiry   # same + waits ~70s for valid_until to pass and asserts rejection
```

The driver starts a local relayer on `127.0.0.1:8787` (mints an OpenZeppelin Channels testnet API key via `/gen` at runtime) and serves the Vite production build on `http://localhost:5199`. Output is written to `result.json` (or `OUTPUT=...`).

No secrets are stored in this directory. The passkey lives in Chromium's virtual authenticator (CDP) for the run; the ephemeral session key lives only in browser `sessionStorage`.
