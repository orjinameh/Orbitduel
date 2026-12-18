// Browser-side x402 client for paid agent match entry (Stellar testnet).
// Same packages and flow as spikes/x402/client.js: unpaid request -> 402 +
// PAYMENT-REQUIRED -> sign Soroban USDC auth entry -> retry with
// PAYMENT-SIGNATURE -> 200 + PAYMENT-RESPONSE (settlement tx hash).
import { x402Client, x402HTTPClient } from "@x402/fetch"
import { createEd25519Signer } from "@x402/stellar"
import { ExactStellarScheme } from "@x402/stellar/exact/client"
import { RPC_URL, USDC_SAC } from "./config"

export const X402_NETWORK = "stellar:testnet"
// Spend-control cap for one agent entry payment: 0.1 USDC (7 decimals).
// The server's actual price defaults to 0.001 USDC.
export const X402_MAX_ENTRY_ATOMIC = "1000000"

export interface X402Settlement {
	success?: boolean
	transaction?: string
	payer?: string
	network?: string
	errorReason?: string
	errorMessage?: string
}

export interface X402Response<T> {
	status: number
	data: T
	settlement?: X402Settlement
	paid: boolean
}

function decodeBase64Json(value: string): unknown {
	try {
		const binary = atob(value)
		const bytes = new Uint8Array(binary.length)
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i)
		}
		return JSON.parse(new TextDecoder().decode(bytes))
	} catch {
		return undefined
	}
}

/**
 * POSTs JSON to an x402-protected route, paying with the supplied Ed25519
 * secret key when the server responds 402. Returns the parsed JSON body and
 * the decoded PAYMENT-RESPONSE settlement receipt (with the Stellar tx hash).
 */
export async function postWithX402<T>(
	url: string,
	body: unknown,
	secret: string,
): Promise<X402Response<T>> {
	const signer = createEd25519Signer(secret, X402_NETWORK)
	const client = new x402Client()
		.register(
			"stellar:*",
			new ExactStellarScheme(signer, { url: RPC_URL }),
		)
		.setSpendControls({
			allowedAssets: [
				{
					network: "stellar:*",
					asset: USDC_SAC,
					maxAmountPerPayment: X402_MAX_ENTRY_ATOMIC,
				},
			],
		})
	const http = new x402HTTPClient(client)
	const payloadBody = JSON.stringify(body)

	const first = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: payloadBody,
	})
	if (first.status !== 402) {
		const data = (await first.json().catch(() => ({}))) as T
		return { status: first.status, data, paid: false }
	}

	const paymentRequired = http.getPaymentRequiredResponse((name) =>
		first.headers.get(name),
	)
	const paymentPayload = await client.createPaymentPayload(paymentRequired)
	const paymentHeaders = http.encodePaymentSignatureHeader(paymentPayload)

	const paidResponse = await fetch(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...paymentHeaders,
		},
		body: payloadBody,
	})
	const data = (await paidResponse.json().catch(() => ({}))) as T
	const settleHeader = paidResponse.headers.get("payment-response")
	const settlement =
		settleHeader !== null
			? (decodeBase64Json(settleHeader) as X402Settlement | undefined)
			: undefined
	return {
		status: paidResponse.status,
		data,
		settlement,
		paid: paidResponse.status === 200 && settlement?.success === true,
	}
}
