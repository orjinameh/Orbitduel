import { test, expect } from "@playwright/test"

// Visual guard. First run generates the baseline png; later runs compare.
test("home page visual", async ({ page }) => {
	await page.goto("/")
	await expect(page.getByRole("heading", { name: /Orbit Duel/i })).toBeVisible()
	await expect(page).toHaveScreenshot("home.png", {
		fullPage: true,
		animations: "disabled",
	})
})
