import type { IncomingMessage, ServerResponse } from "node:http";

export declare function handleJudgeStatus(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
export declare function handleJudgeStart(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
export declare function handleJudgeStep(
	req: IncomingMessage,
	res: ServerResponse,
): Promise<void>;
