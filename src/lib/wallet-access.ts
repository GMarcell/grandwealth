import { prisma } from "@/lib/prisma"

export interface UsableWallet {
  id: string
  name: string
  type: "CASH" | "BANK" | "EWALLET"
  archived: boolean
  openingBalance: number
  userId: string
}

export type WalletCheckResult =
  { ok: true; wallet: UsableWallet } | { ok: false; status: number; error: string }

/**
 * Verify that a wallet belongs to the user and can receive new records.
 * For edits, pass the record's old wallet id as `allowArchivedId` so an old
 * record on an archived wallet can still be saved without changing wallet.
 */
export async function checkWalletForWrite(
  userId: string,
  walletId: string,
  options?: { allowArchivedId?: string | null },
): Promise<WalletCheckResult> {
  const wallet = await prisma.wallet.findUnique({ where: { id: walletId } })
  if (!wallet || wallet.userId !== userId) {
    return { ok: false, status: 404, error: "Wallet not found" }
  }
  if (wallet.archived && wallet.id !== options?.allowArchivedId) {
    return { ok: false, status: 400, error: "Wallet is archived" }
  }
  return { ok: true, wallet }
}

/**
 * Return an active wallet id for the user, creating a default Bank wallet
 * when the account has none (for example, a user created before wallets).
 */
export async function ensureDefaultWallet(userId: string): Promise<string> {
  const existing = await prisma.wallet.findFirst({
    where: { userId, archived: false },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  })
  if (existing) return existing.id

  try {
    const created = await prisma.wallet.create({
      data: { userId, name: "Bank", type: "BANK", openingBalance: 0 },
    })
    return created.id
  } catch {
    // Unique name collision (for example an archived "Bank" wallet).
    const fallback = await prisma.wallet.findFirst({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    })
    if (fallback) return fallback.id
    throw new Error("Could not find or create a wallet")
  }
}

/** Require a wallet id. */
export function isWalletId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}
