import { describe, it, expect } from "vitest"
import { buyShortcutHref, parseAddShortcutSearch } from "../wallet-shortcuts"

describe("buyShortcutHref", () => {
  it("links to the gold buy form with a preselected wallet", () => {
    expect(buyShortcutHref("gold", "w1")).toBe("/gold?add=1&walletId=w1")
  })

  it("links to the stocks buy form with a preselected wallet", () => {
    expect(buyShortcutHref("stocks", "w2")).toBe("/stocks?add=1&walletId=w2")
  })

  it("omits walletId when none is selected", () => {
    expect(buyShortcutHref("gold", "")).toBe("/gold?add=1")
    expect(buyShortcutHref("stocks", null)).toBe("/stocks?add=1")
  })

  it("encodes wallet ids", () => {
    expect(buyShortcutHref("gold", "wallet id/1")).toBe("/gold?add=1&walletId=wallet+id%2F1")
  })
})

describe("parseAddShortcutSearch", () => {
  it("reads the open flag, wallet, and gold type", () => {
    expect(parseAddShortcutSearch("?add=1&walletId=w1&type=BUY")).toEqual({
      open: true,
      walletId: "w1",
      type: "BUY",
    })
  })

  it("returns closed when add=1 is absent", () => {
    expect(parseAddShortcutSearch("?walletId=w1")).toEqual({
      open: false,
      walletId: "w1",
      type: null,
    })
  })

  it("ignores invalid gold types and blank wallets", () => {
    expect(parseAddShortcutSearch("?add=1&walletId=%20&type=OTHER")).toEqual({
      open: true,
      walletId: null,
      type: null,
    })
  })
})
