import { describe, expect, it } from "vitest"
import { balancesMatch, buildReconciliationPreview } from "../wallet-reconciliation"

describe("wallet reconciliation preview", () => {
  it("shows a positive difference when the real balance is higher", () => {
    const preview = buildReconciliationPreview({ recordedBalance: 1_000_000, realBalance: 1_250_000 })
    expect(preview.difference).toBe(250_000)
    expect(preview.hasDifference).toBe(true)
    expect(preview.canConfirm).toBe(true)
  })

  it("shows a negative difference when the real balance is lower", () => {
    const preview = buildReconciliationPreview({ recordedBalance: 1_000_000, realBalance: -50_000 })
    expect(preview.difference).toBe(-1_050_000)
    expect(preview.hasDifference).toBe(true)
    expect(preview.canConfirm).toBe(true)
  })

  it("blocks confirmation when there is no difference", () => {
    const preview = buildReconciliationPreview({ recordedBalance: 1_000_000, realBalance: 1_000_000 })
    expect(preview.difference).toBe(0)
    expect(preview.hasDifference).toBe(false)
    expect(preview.canConfirm).toBe(false)
  })

  it("blocks confirmation for an archived wallet", () => {
    const preview = buildReconciliationPreview({
      recordedBalance: 0,
      realBalance: 100_000,
      archived: true,
    })
    expect(preview.hasDifference).toBe(true)
    expect(preview.canConfirm).toBe(false)
  })

  it("treats tiny floating-point noise as equal", () => {
    expect(balancesMatch(1_000_000, 1_000_000.0000001)).toBe(true)
    expect(balancesMatch(1_000_000, 1_000_001)).toBe(false)
  })
})
