import { test, expect } from "@playwright/test"

test("home page mounts", async ({ page }) => {
	const response = await page.goto("/")
	expect(response?.ok()).toBeTruthy()
	await expect(page.locator("body")).toBeVisible()
})

test("playable game mounts", async ({ page }) => {
	await page.goto("/")
	await expect(
		page.getByRole("button", { name: /practice · free/i }),
	).toBeVisible()
	await expect(
		page.getByRole("button", { name: /judge mode/i }),
	).toBeVisible()
})

test("local judge mode starts a local match with no wallet", async ({ page }) => {
	await page.goto("/")
	await page.getByRole("button", { name: /local judge/i }).click()
	await expect(
		page.getByText(/Your move\. Tap enemy waters to fire\./),
	).toBeVisible({ timeout: 15_000 })
	await expect(page.getByText(/vs Commander Nova/i)).toBeVisible()
})

test("testnet judge mode screen opens without wallet or passkey", async ({
	page,
}) => {
	await page.goto("/")
	await page.getByRole("button", { name: /judge mode · one tap/i }).click()
	await expect(page.getByText(/Judge Mode · Stellar testnet/i)).toBeVisible()
	await expect(page.getByText(/MANAGED DEMO ACCOUNT/i).first()).toBeVisible()
})
