import { describe, expect, it } from "vitest"
import {
  computeCashOnHand,
  computeWalletBalances,
  totalWalletBalance,
} from "../wallets"

const walletA = { id: "wa", type: "BANK" as const, openingBalance: 1_000_000 }
const walletB = { id: "wb", type: "CASH" as const, openingBalance: 500_000 }

describe("computeWalletBalances", () => {
  it("starts each wallet at its opening balance", () => {
    const balances = computeWalletBalances({ wallets: [walletA, walletB] })
    expect(balances.get("wa")).toBe(1_000_000)
    expect(balances.get("wb")).toBe(500_000)
  })

  it("adds income and subtracts expenses from the transaction wallet", () => {
    const balances = computeWalletBalances({
      wallets: [walletA],
      transactions: [
        { type: "INCOME", amount: 300_000, walletId: "wa", date: new Date("2026-01-02") },
        { type: "EXPENSE", amount: 100_000, walletId: "wa", date: new Date("2026-01-03") },
      ],
    })
    expect(balances.get("wa")).toBe(1_200_000)
  })

  it("ignores gold records in wallet balances", () => {
    const balances = computeWalletBalances({
      wallets: [walletA],
      goldDeposits: [
        { type: "BUY", totalAmount: 2_000_000, walletId: "wa", date: new Date("2026-01-02") },
        { type: "SELL", totalAmount: 750_000, walletId: "wa", date: new Date("2026-01-03") },
        {
          type: "BUY",
          totalAmount: 5_000_000,
          walletId: "wa",
          alreadyOwned: true,
        },
      ],
    })
    expect(balances.get("wa")).toBe(1_000_000)
  })

  it("ignores stock buys and stock sales in wallet balances", () => {
    const balances = computeWalletBalances({
      wallets: [walletA],
      stocks: [
        { quantity: 2, buyPrice: 500_000, walletId: "wa", date: new Date("2026-01-02") },
        {
          quantity: 10,
          buyPrice: 100_000,
          walletId: "wa",
          alreadyOwned: true,
        },
      ],
      stockSales: [
        { lots: 1, pricePerLot: 800_000, walletId: "wa", date: new Date("2026-01-03") },
      ],
    })
    expect(balances.get("wa")).toBe(1_000_000)
  })

  it("moves transfer amounts between wallets", () => {
    const balances = computeWalletBalances({
      wallets: [walletA, walletB],
      transfers: [
        { fromWalletId: "wa", toWalletId: "wb", amount: 250_000, date: new Date("2026-01-02") },
      ],
    })
    expect(balances.get("wa")).toBe(750_000)
    expect(balances.get("wb")).toBe(750_000)
  })

  it("reflects linked transaction edits and deletes without reading asset records", () => {
    const buy = {
      type: "EXPENSE" as const,
      amount: 1_000_000,
      walletId: "wa",
      date: new Date("2026-01-02"),
    }
    const before = computeWalletBalances({ wallets: [walletA], transactions: [buy] })
    const edited = computeWalletBalances({
      wallets: [walletA],
      transactions: [{ ...buy, amount: 500_000 }],
    })
    const deleted = computeWalletBalances({ wallets: [walletA], transactions: [] })
    const afterSale = computeWalletBalances({
      wallets: [walletA],
      transactions: [
        buy,
        {
          type: "INCOME",
          amount: 600_000,
          walletId: "wa",
          date: new Date("2026-01-03"),
        },
      ],
    })

    expect(before.get("wa")).toBe(0)
    expect(edited.get("wa")).toBe(500_000)
    expect(afterSale.get("wa")).toBe(600_000)
    expect(deleted.get("wa")).toBe(1_000_000)
  })

  it("ignores records dated after the cutoff", () => {
    const balances = computeWalletBalances(
      {
        wallets: [walletA],
        goldDeposits: [
          { type: "BUY", totalAmount: 2_000_000, walletId: "wa", date: new Date("2026-02-10") },
        ],
        transactions: [
          { type: "INCOME", amount: 300_000, walletId: "wa", date: new Date("2026-02-15") },
        ],
      },
      new Date("2026-01-31"),
    )
    expect(balances.get("wa")).toBe(1_000_000)
  })
})

describe("wallet totals", () => {
  const input = {
    wallets: [walletA, walletB],
    goldDeposits: [{ type: "BUY" as const, totalAmount: 200_000, walletId: "wa" }],
  }

  it("totalWalletBalance sums all wallets and ignores gold records", () => {
    expect(totalWalletBalance(input)).toBe(1_500_000)
  })

  it("computeCashOnHand sums only CASH wallets", () => {
    expect(computeCashOnHand(input)).toBe(500_000)
  })
})
