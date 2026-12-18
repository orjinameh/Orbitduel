import type { IncomingMessage, ServerResponse } from "node:http";

export declare function handleAgentStatus(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
export declare function handleAgentStart(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
export declare function handleAgentAct(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
