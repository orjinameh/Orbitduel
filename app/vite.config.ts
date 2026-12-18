import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { nodePolyfills } from "vite-plugin-node-polyfills"
import wasm from "vite-plugin-wasm"
import { handleRelayer } from "../server/relayer.mjs"
import { handleFaucet } from "../server/faucet.mjs"
import {
	handleAgentAct,
	handleAgentStart,
	handleAgentStatus,
} from "../server/agent.mjs"
import {
	handleJudgeStart,
	handleJudgeStatus,
	handleJudgeStep,
} from "../server/judge.mjs"

const relayerMiddleware = (req: any, res: any) => {
	void handleRelayer(req, res)
}

const faucetMiddleware = (req: any, res: any) => {
	void handleFaucet(req, res)
}

const agentStatusMiddleware = (req: any, res: any) => {
	void handleAgentStatus(req, res)
}
const agentStartMiddleware = (req: any, res: any) => {
	void handleAgentStart(req, res)
}
const agentActMiddleware = (req: any, res: any) => {
	void handleAgentAct(req, res)
}
const judgeStatusMiddleware = (req: any, res: any) => {
	void handleJudgeStatus(req, res)
}
const judgeStartMiddleware = (req: any, res: any) => {
	void handleJudgeStart(req, res)
}
const judgeStepMiddleware = (req: any, res: any) => {
	void handleJudgeStep(req, res)
}

const relayerPlugin = {
	name: "orbit-duel-relayer",
	configureServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
		server.middlewares.use("/api/faucet", faucetMiddleware)
		server.middlewares.use("/api/agent/status", agentStatusMiddleware)
		server.middlewares.use("/api/agent/start", agentStartMiddleware)
		server.middlewares.use("/api/agent/act", agentActMiddleware)
		server.middlewares.use("/api/judge/status", judgeStatusMiddleware)
		server.middlewares.use("/api/judge/start", judgeStartMiddleware)
		server.middlewares.use("/api/judge/step", judgeStepMiddleware)
	},
	configurePreviewServer(server: any) {
		server.middlewares.use("/api/relayer", relayerMiddleware)
		server.middlewares.use("/api/faucet", faucetMiddleware)
		server.middlewares.use("/api/agent/status", agentStatusMiddleware)
		server.middlewares.use("/api/agent/start", agentStartMiddleware)
		server.middlewares.use("/api/agent/act", agentActMiddleware)
		server.middlewares.use("/api/judge/status", judgeStatusMiddleware)
		server.middlewares.use("/api/judge/start", judgeStartMiddleware)
		server.middlewares.use("/api/judge/step", judgeStepMiddleware)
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
