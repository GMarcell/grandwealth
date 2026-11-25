import { describe, it, expect } from "vitest"
import {
  CHAT_MESSAGE_CHAR_LIMIT,
  formatFinancialSnapshot,
  trimChatHistory,
} from "../chat-ai"

describe("trimChatHistory", () => {
  it("keeps only user/assistant turns with content", () => {
    const result = trimChatHistory([
      { role: "user", content: "hello" },
      { role: "system" as never, content: "ignored" },
      { role: "assistant", content: "hi" },
      { role: "user", content: "   " },
    ])

    expect(result).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ])
  })

  it("retains only the most recent turns", () => {
    const history = Array.from({ length: 15 }, (_, i) => ({
      role: "user" as const,
      content: `message ${i}`,
    }))

    const result = trimChatHistory(history, 3)
    expect(result.map((m) => m.content)).toEqual([
      "message 12",
      "message 13",
      "message 14",
    ])
  })

  it("caps very long messages", () => {
    const result = trimChatHistory([
      { role: "user", content: "x".repeat(CHAT_MESSAGE_CHAR_LIMIT + 50) },
    ])

    expect(result[0].content).toHaveLength(CHAT_MESSAGE_CHAR_LIMIT)
  })
})

describe("formatFinancialSnapshot", () => {
  it("renders the month, cash flow, balances, and top categories", () => {
    const text = formatFinancialSnapshot({
      monthLabel: "November 2026",
      income: 10_000_000,
      expenses: 4_500_000,
      net: 5_500_000,
      topExpenseCategories: [
        { category: "FOOD", total: 2_000_000 },
        { category: "HOUSING", total: 1_500_000 },
      ],
      savingsBalance: 3_000_000,
      debtBalance: 1_200_000,
      goldValue: 8_000_000,
      stockValue: 12_000_000,
    })

    expect(text).toContain("November 2026")
    expect(text).toContain("Rp 10.000.000")
    expect(text).toContain("- FOOD: Rp 2.000.000")
    expect(text).toContain("Total remaining debt: Rp 1.200.000")
  })

  it("says when there were no expenses", () => {
    const text = formatFinancialSnapshot({
      monthLabel: "November 2026",
      income: 0,
      expenses: 0,
      net: 0,
      topExpenseCategories: [],
      savingsBalance: 0,
      debtBalance: 0,
      goldValue: 0,
      stockValue: 0,
    })

    expect(text).toContain("No expenses recorded this month.")
  })
})
