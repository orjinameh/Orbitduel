import type { IncomingMessage, ServerResponse } from "node:http";

export declare function handleRelayer(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;

export default handleRelayer;
