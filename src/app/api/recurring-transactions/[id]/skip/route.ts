import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { skipNextOccurrence } from "@/lib/recurring"

/**
 * POST /api/recurring-transactions/[id]/skip
 *
 * Advances a schedule past its pending occurrence without materializing a
 * transaction (used for "no payment this month"-style one-offs). The schedule
 * stays active unless the new occurrence falls past its end date.
 */
export const POST = withProUser(POST_handler)

async function POST_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const limiter = await rateLimit(`recurring-skip:${userId}`, {
    limit: 30,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 }
    )
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const { id } = await params
    const existing = await prisma.recurringTransaction.findUnique({
      where: { id },
    })

    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    if (!existing.active) {
      return NextResponse.json(
        { error: "Only active recurring transactions can be skipped" },
        { status: 400 }
      )
    }

    const skip = skipNextOccurrence(existing)

    const updated = await prisma.recurringTransaction.update({
      where: { id },
      data: {
        nextDate: skip.nextDate,
        active: skip.finished ? false : existing.active,
      },
      include: { savingsGoal: { select: { name: true } } },
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      type: updated.type,
      category: updated.category,
      amount: updated.amount,
      description: updated.description,
      frequency: updated.frequency,
      startDate: updated.startDate.toISOString(),
      endDate: updated.endDate?.toISOString() ?? null,
      nextDate: updated.nextDate.toISOString(),
      active: updated.active,
      savingsGoalId: updated.savingsGoalId,
      savingsGoalName: updated.savingsGoal?.name ?? null,
      skippedDate: skip.skippedDate.toISOString(),
      finished: skip.finished,
    })
  } catch (error) {
    console.error("Skip recurring error:", error)
    return NextResponse.json(
      { error: "Failed to skip recurring transaction" },
      { status: 500 }
    )
  }
}
