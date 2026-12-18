// Orbit Duel — Stellar testnet configuration (pinned, public values only).
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"
export const RPC_URL = "https://soroban-testnet.stellar.org"
export const GAME_CONTRACT_ID =
	"CDU3SFOPX32DSH67T5OHAG7BXPV4KOPTOMPKWKEB4INKY747ZU3SCWCS"
export const XLM_SAC =
	"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
export const USDC_ISSUER =
	"GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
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

export type AssetSymbol = "USDC" | "XLM"

export interface AssetConfig {
	symbol: AssetSymbol
	name: string
	sac: string
	issuer?: string
	decimals: number
}

export const ASSETS: Record<AssetSymbol, AssetConfig> = {
	USDC: {
		symbol: "USDC",
		name: "Testnet USDC",
		sac: USDC_SAC,
		issuer: USDC_ISSUER,
		decimals: 7,
	},
	XLM: {
		symbol: "XLM",
		name: "Native XLM",
		sac: XLM_SAC,
		decimals: 7,
	},
}

export const DEFAULT_ASSET: AssetSymbol = "USDC"
export const ASSET_OPTIONS: AssetConfig[] = [ASSETS.USDC, ASSETS.XLM]

export function assetBySac(sac: string): AssetConfig | null {
	const normalized = sac.trim()
	return (
		ASSET_OPTIONS.find((a) => a.sac === normalized) ?? null
	)
}

export const UNIT_DIVISOR = 10_000_000n
export const toBaseUnits = (amount: number, asset: AssetSymbol = "XLM") =>
	BigInt(Math.round(amount * 10 ** ASSETS[asset].decimals))
export const formatUnits = (units: bigint, asset: AssetSymbol = "XLM") => {
	const divisor = 10n ** BigInt(ASSETS[asset].decimals)
	const whole = units / divisor
	const frac = (units % divisor)
		.toString()
		.padStart(ASSETS[asset].decimals, "0")
		.replace(/0+$/, "")
	return frac ? `${whole}.${frac}` : whole.toString()
}
// Backwards-compatible helpers for native XLM.
export const STROOPS_PER_XLM = UNIT_DIVISOR
export const xlmToStroops = (xlm: number) => toBaseUnits(xlm, "XLM")
export const formatXlm = (stroops: bigint) => formatUnits(stroops, "XLM")
