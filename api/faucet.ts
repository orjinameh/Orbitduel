// Vercel Node function entry point for the Orbit Duel testnet USDC faucet.
// The implementation lives in server/faucet.mjs and is also mounted by the
// Vite dev/preview server so `pnpm demo` works with the same code path.
import { handleFaucet } from "../server/faucet.mjs";

export default handleFaucet;
