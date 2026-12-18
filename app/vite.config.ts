import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { nodePolyfills } from "vite-plugin-node-polyfills"
import wasm from "vite-plugin-wasm"
import { handleRelayer } from "../server/relayer.mjs"

const relayerMiddleware = (req: any, res: any) => {
	void handleRelayer(req, res)
}

const relayerPlugin = {
	name: "orbit-duel-relayer",
	configureServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
	},
	configurePreviewServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
	},
}

// https://vite.dev/config/
export default defineConfig({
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
})
