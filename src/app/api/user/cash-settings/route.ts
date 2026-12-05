import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"

/** Largest opening balance we accept (Rp1 trillion) — rejects typos. */
const MAX_OPENING_CASH_BALANCE = 1_000_000_000_000

const DEFAULTS = {
  openingCashBalance: 0,
}

export const GET = withUser(GET_handler)

async function GET_handler(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { openingCashBalance: true },
  })

  return NextResponse.json({
    openingCashBalance: user?.openingCashBalance ?? DEFAULTS.openingCashBalance,
  })
}

export const PATCH = withUser(PATCH_handler)

async function PATCH_handler(userId: string, req: Request) {
  try {
    const body = await req.json()
    const { openingCashBalance } = body ?? {}

    if (openingCashBalance === undefined) {
      return NextResponse.json({ error: "openingCashBalance is required" }, { status: 400 })
    }
    if (
      typeof openingCashBalance !== "number" ||
      !Number.isInteger(openingCashBalance) ||
      openingCashBalance < 0 ||
      openingCashBalance > MAX_OPENING_CASH_BALANCE
    ) {
      return NextResponse.json(
        {
          error: `openingCashBalance must be a whole number between 0 and ${MAX_OPENING_CASH_BALANCE}`,
        },
        { status: 400 },
      )
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { openingCashBalance },
      select: { openingCashBalance: true },
    })

    return NextResponse.json({ openingCashBalance: updated.openingCashBalance })
  } catch (error) {
    console.error("Update cash settings error:", error)
    return NextResponse.json({ error: "Failed to update cash settings" }, { status: 500 })
  }
}
