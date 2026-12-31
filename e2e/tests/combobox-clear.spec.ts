import { test, expect } from "@playwright/test"

/**
 * The stocks dialog contains one combobox trigger (a styled Button with
 * role="combobox"). Its accessible name comes from the form <Label htmlFor>
 * association ("Symbol") — NOT from the placeholder text shown inside it — so
 * locators scope to the dialog's combobox role and assert on visible text.
 *
 * Options are selected with the keyboard (Enter on the highlighted item):
 * clicking an option in the instant after the popover opens races its open
 * animation and the selection is silently lost, so these tests use the keyboard.
 */
function comboboxTrigger(page: import("@playwright/test").Page) {
  return page.getByRole("dialog").getByRole("combobox").first()
}

test.describe("Stocks Page — Combobox Clear Button", () => {
  test("shows X clear button when a stock is selected", async ({ page }) => {
    await page.goto("/stocks")

    // Open the add dialog
    await page.getByRole("button", { name: "Add Stock" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("heading", { name: "Add Stock" })).toBeVisible()

    // Open the symbol combobox and search for a stock
    const triggerButton = comboboxTrigger(page)
    await triggerButton.click()
    const searchInput = page.getByPlaceholder("Type company name or symbol...")
    await searchInput.fill("BBCA")

    // Wait for results, then confirm the highlighted one with Enter.
    const option = page.getByRole("option").first()
    await expect(option).toBeVisible({ timeout: 10000 })
    await page.keyboard.press("Enter")

    // The trigger should no longer show the placeholder
    await expect(triggerButton).not.toContainText("Search stock symbol...")

    // The X clear button should be visible
    const xButton = triggerButton.locator("[role=button]")
    await expect(xButton).toBeVisible()

    // Click the X to clear
    await xButton.click()

    // The trigger should now show the placeholder again
    await expect(triggerButton).toContainText("Search stock symbol...")
  })

  test("clear button does not open the popover on stocks page", async ({ page }) => {
    await page.goto("/stocks")

    // Open the add dialog
    await page.getByRole("button", { name: "Add Stock" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("heading", { name: "Add Stock" })).toBeVisible()
    const triggerButton = comboboxTrigger(page)
    await triggerButton.click()

    // Search and select a stock
    const searchInput = page.getByPlaceholder("Type company name or symbol...")
    await searchInput.fill("BBCA")
    const option = page.getByRole("option").first()
    await expect(option).toBeVisible({ timeout: 10000 })
    await page.keyboard.press("Enter")

    // Click the X to clear — the popover should NOT open
    await expect(triggerButton).not.toContainText("Search stock symbol...")
    const xButton = triggerButton.locator("[role=button]")
    await xButton.click()

    // The popover content should not be visible
    await expect(page.getByPlaceholder("Type company name or symbol...")).not.toBeVisible()
  })
})
