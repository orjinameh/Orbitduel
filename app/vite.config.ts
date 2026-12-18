import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { nodePolyfills } from "vite-plugin-node-polyfills"
import wasm from "vite-plugin-wasm"
import { handleRelayer } from "../server/relayer.mjs"
import { handleFaucet } from "../server/faucet.mjs"

const relayerMiddleware = (req: any, res: any) => {
	void handleRelayer(req, res)
}

const faucetMiddleware = (req: any, res: any) => {
	void handleFaucet(req, res)
}

const relayerPlugin = {
	name: "orbit-duel-relayer",
	configureServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
		server.middlewares.use("/api/faucet", faucetMiddleware)
	},
	configurePreviewServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
		server.middlewares.use("/api/faucet", faucetMiddleware)
	},
}

const faucetPlugin = {
	name: "orbit-duel-usdc-faucet",
	configureServer(server: any) {
		server.middlewares.use("/api/faucet", faucetMiddleware)
	},
	configurePreviewServer(server: any) {
		server.middlewares.use("/api/faucet", faucetMiddleware)
	},
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
	// Load root-level .env for the local dev server (server-side values only;
	// Vite only exposes PUBLIC_* to client code via envPrefix).
	const rootEnv = loadEnv(mode, "..", "")
	for (const [key, value] of Object.entries(rootEnv)) {
		if (process.env[key] === undefined) process.env[key] = value
	}
	return {
	plugins: [
		react(),
		nodePolyfills({
			include: ["buffer"],
			globals: {
				Buffer: true,
				global: true,
			},
		}),
		wasm(),
		relayerPlugin,
		faucetPlugin,
	],
	resolve: {
		// app-lib depends on @stellar/stellar-sdk 16.4.1 while app pins 17.4.0.
		// Dedupe so XDR classes are a single copy (signing otherwise fails with
		// "toXdrObject is not a function").
		dedupe: ["@stellar/stellar-sdk"],
	},
	build: {
		target: "esnext",
	},
	optimizeDeps: {
		exclude: ["@stellar/stellar-xdr-json"],
	},
	envPrefix: "PUBLIC_",
	server: {
		proxy: {
			"/friendbot": {
				target: "http://localhost:8000/friendbot",
				changeOrigin: true,
			},
		},
	},
	}
})
