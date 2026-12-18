// Vercel Node function entry point for the Orbit Duel relayer proxy.
// The implementation lives in server/relayer.mjs and is also mounted by the
// Vite dev/preview server so `pnpm demo` works with the same code path.
import { handleRelayer } from "../server/relayer.mjs";

export default handleRelayer;
