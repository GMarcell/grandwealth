import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Wallets",
  description: "Track balances per wallet and move money between them.",
}

export default function WalletsLayout({ children }: { children: React.ReactNode }) {
  return children
}
