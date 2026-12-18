// Minimal checked-in fallback for `app-lib/clients/index.ts`.
// `stellar scaffold build` regenerates this file with the deployed contract
// clients and network options. STEP 0/1 does not consume any contract client in
// the React app yet, so this stub keeps `pnpm build` working from a fresh clone.
export const options = {
	networkPassphrase: "Test SDF Network ; September 2015",
	rpcUrl: "https://soroban-testnet.stellar.org",
	allowHttp: false,
}
