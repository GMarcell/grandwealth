export type BuyShortcutAsset = "gold" | "stocks"

/** Link to open the Buy form on the gold or stocks page. */
export function buyShortcutHref(asset: BuyShortcutAsset, walletId?: string | null): string {
  const params = new URLSearchParams({ add: "1" })
  if (walletId) params.set("walletId", walletId)
  return `/${asset}?${params.toString()}`
}

export type AddShortcutParams = {
  open: boolean
  walletId: string | null
  type: "BUY" | "SELL" | null
}

/** Read the deep-link params that open the Add dialog on asset pages. */
export function parseAddShortcutSearch(search: string): AddShortcutParams {
  const params = new URLSearchParams(search)
  const type = params.get("type")
  return {
    open: params.get("add") === "1",
    walletId: params.get("walletId")?.trim() || null,
    type: type === "BUY" || type === "SELL" ? type : null,
  }
}
