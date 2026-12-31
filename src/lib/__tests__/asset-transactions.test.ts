import { describe, expect, it } from "vitest"
import {
  applyGoldAmountChange,
  goldTransactionCategory,
  goldTransactionType,
  pricePerLotForAmount,
} from "../asset-transactions"

describe("asset transactions", () => {
  it("uses EXPENSE/GOLD for gold buys and INCOME/INVESTMENT for sells", () => {
    expect(goldTransactionType("BUY")).toBe("EXPENSE")
    expect(goldTransactionCategory("BUY")).toBe("GOLD")
    expect(goldTransactionType("SELL")).toBe("INCOME")
    expect(goldTransactionCategory("SELL")).toBe("INVESTMENT")
  })

  it("accepts a stock amount that gives an exact price per lot", () => {
    expect(pricePerLotForAmount(4_400_000, 4)).toBe(1_100_000)
    expect(pricePerLotForAmount(3_000_000, 2)).toBe(1_500_000)
  })

  it("rejects a stock amount that cannot be divided into exact cents", () => {
    expect(pricePerLotForAmount(4_400_000, 3)).toBeNull()
    expect(pricePerLotForAmount(100, 3)).toBeNull()
  })

  it("moves gold weight or price per gram when the amount changes", () => {
    expect(
      applyGoldAmountChange({ weightGram: 5, pricePerGram: 1_000_000 }, 6_000_000, "WEIGHT"),
    ).toEqual({ weightGram: 6, pricePerGram: 1_000_000, totalAmount: 6_000_000 })
    expect(
      applyGoldAmountChange(
        { weightGram: 5, pricePerGram: 1_000_000 },
        6_000_000,
        "PRICE_PER_GRAM",
      ),
    ).toEqual({ weightGram: 5, pricePerGram: 1_200_000, totalAmount: 6_000_000 })
  })
})
