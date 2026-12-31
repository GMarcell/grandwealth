import { test, expect } from "@playwright/test"

test.describe("Removed savings and goals, kept net worth", () => {
  test("dashboard has no savings or goals links and shows net worth", async ({ page }) => {
    await page.goto("/dashboard")

    await expect(page.locator('a[href="/savings"], a[href^="/savings?"]')).toHaveCount(0)
    await expect(page.locator('a[href="/goals"], a[href^="/goals?"]')).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Record Savings" })).toHaveCount(0)
    await expect(page.getByText("Total Net Wealth")).toBeVisible()
    await expect(page.getByText("Net Wealth Trend")).toBeVisible()
  })

  test("removed pages return 404", async ({ page }) => {
    for (const path of ["/savings", "/goals"]) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(404)
    }
  })

  test("removed APIs return 404 and net worth API stays available", async ({ request }) => {
    for (const [method, path] of [
      ["GET", "/api/savings"],
      ["POST", "/api/savings"],
      ["GET", "/api/goals"],
      ["POST", "/api/goals"],
      ["POST", "/api/goals/ai-plan"],
    ] as const) {
      const response = await request.fetch(path, { method })
      expect(response.status(), `${method} ${path}`).toBe(404)
    }

    const netWorth = await request.fetch("/api/net-worth")
    expect(netWorth.status()).toBe(200)
    const body = await netWorth.json()
    expect(Array.isArray(body.history)).toBe(true)
  })
})
