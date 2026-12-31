import { describe, it, expect } from "vitest"
import { computeNetCashTransfers, computeCashBalance } from "../cash-transfers"

const day = (d: number) => new Date(2026, 0, d, 12, 0, 0)

describe("computeNetCashTransfers", () => {
  it("treats gold buys as cash out and sells as cash in", () => {
    expect(
      computeNetCashTransfers({
        goldDeposits: [
          { type: "BUY", totalAmount: 10_000_000, date: day(5) },
          { type: "SELL", totalAmount: 4_000_000, date: day(10) },
        ],
      }),
    ).toBe(6_000_000)
  })

  it("treats stock positions as cash purchases at cost, not market value", () => {
    expect(
      computeNetCashTransfers({
        stocks: [{ quantity: 2, buyPrice: 1_000_000, date: day(5) }],
      }),
    ).toBe(2_000_000)
  })

  it("ignores records marked already owned", () => {
    expect(
      computeNetCashTransfers({
        goldDeposits: [{ type: "BUY", totalAmount: 2_000_000, date: day(5), alreadyOwned: true }],
        stocks: [{ quantity: 3, buyPrice: 1_000_000, date: day(5), alreadyOwned: true }],
      }),
    ).toBe(0)
  })

  it("ignores transfers after the cutoff", () => {
    expect(
      computeNetCashTransfers(
        {
          goldDeposits: [
            { type: "BUY", totalAmount: 3_000_000, date: day(5) },
            { type: "SELL", totalAmount: 1_000_000, date: day(20) },
          ],
        },
        day(10),
      ),
    ).toBe(3_000_000)
  })

  it("returns 0 when no assets are tracked", () => {
    expect(computeNetCashTransfers({})).toBe(0)
  })
})

describe("computeCashBalance", () => {
  it("subtracts asset purchases from net cash flow", () => {
    expect(
      computeCashBalance(10_000_000, {
        goldDeposits: [
          { type: "BUY", totalAmount: 3_000_000, date: day(5) },
          { type: "BUY", totalAmount: 2_000_000, date: day(6) },
        ],
      }),
    ).toBe(5_000_000)
  })

  it("does not deduct already-owned assets from cash", () => {
    expect(
      computeCashBalance(10_000_000, {
        stocks: [{ quantity: 2, buyPrice: 1_000_000, date: day(6), alreadyOwned: true }],
      }),
    ).toBe(10_000_000)
  })

  it("restores cash when a gold sale comes back", () => {
    expect(
      computeCashBalance(10_000_000, {
        goldDeposits: [
          { type: "BUY", totalAmount: 3_000_000, date: day(5) },
          { type: "SELL", totalAmount: 3_000_000, date: day(10) },
        ],
      }),
    ).toBe(10_000_000)
  })
})
