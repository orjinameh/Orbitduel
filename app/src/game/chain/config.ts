// Orbit Duel — Stellar testnet configuration (pinned, public values only).
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"
export const RPC_URL = "https://soroban-testnet.stellar.org"
export const GAME_CONTRACT_ID =
	"CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2"
export const XLM_SAC =
	"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
export const USDC_SAC =
	"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
export const ACCOUNT_WASM_HASH =
	"c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1"
export const WEBAUTHN_VERIFIER =
	"CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F"
export const ED25519_VERIFIER =
	"CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4"
export const RELAYER_URL = "/api/relayer"
export const FRIENDBOT_URL = "https://friendbot.stellar.org"

export const explorerTx = (hash: string) =>
	`https://stellar.expert/explorer/testnet/tx/${hash}`
export const explorerContract = (id: string) =>
	`https://stellar.expert/explorer/testnet/contract/${id}`

export const STROOPS_PER_XLM = 10_000_000n
export const xlmToStroops = (xlm: number) =>
	BigInt(Math.round(xlm * Number(STROOPS_PER_XLM)))
export const formatXlm = (stroops: bigint) => {
	const whole = stroops / STROOPS_PER_XLM
	const frac = (stroops % STROOPS_PER_XLM)
		.toString()
		.padStart(7, "0")
		.replace(/0+$/, "")
	return frac ? `${whole}.${frac}` : whole.toString()
}
