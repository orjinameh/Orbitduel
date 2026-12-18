import type { IncomingMessage, ServerResponse } from "node:http";

export declare function handleFaucet(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;

export default handleFaucet;
