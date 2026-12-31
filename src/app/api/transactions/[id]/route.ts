import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateTransactionSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"
import {
  SALE_CATEGORY,
  STOCK_CATEGORY,
  applyGoldAmountChange,
  linkedAssetKind,
  pricePerLotForAmount,
} from "@/lib/asset-transactions"
import { findOversoldSymbol } from "@/lib/stocks"

export const PATCH = withUser(PATCH_handler)

async function PATCH_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    // Replayed offline write: the original already applied, so skip the update.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.transaction.findUnique({
      where: { id },
      include: { goldDeposit: true, stock: true, stockSale: true },
    })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    if (existing.transferId || existing.dividendId) {
      return NextResponse.json(
        { error: "This transaction is linked to a transfer or dividend. Edit that record instead." },
        { status: 400 },
      )
    }

    const parsed = await safeParseBody(req, updateTransactionSchema)
    if ("error" in parsed) return parsed.error

    const { type, category, amount, description, date, walletId, goldAdjustment } = parsed.data
    const kind = linkedAssetKind(existing)

    if (kind) {
      if (type !== undefined && type !== existing.type) {
        return NextResponse.json(
          { error: "This transaction is linked to an asset record. Edit that record to change its type." },
          { status: 400 },
        )
      }
      if (category !== undefined && category !== existing.category) {
        return NextResponse.json(
          {
            error:
              "This transaction is linked to an asset record. Its category is controlled by that record.",
          },
          { status: 400 },
        )
      }
    }

    const data: Record<string, unknown> = {}
    if (type !== undefined) data.type = type
    if (category !== undefined) data.category = category
    if (amount !== undefined) data.amount = amount
    if (description !== undefined) data.description = description
    if (date !== undefined) data.date = new Date(date)
    if (walletId !== undefined) {
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      data.walletId = walletId
    }

    const nextDate = date !== undefined ? new Date(date) : existing.date
    const nextWalletId = walletId ?? existing.walletId
    const amountChanged = amount !== undefined && amount !== existing.amount

    const gold = (
      existing as typeof existing & {
        goldDeposit?: {
          id: string
          weightGram: number
          pricePerGram: number
        } | null
        stock?: { id: string; quantity: number; symbol: string } | null
        stockSale?: { id: string; lots: number; symbol: string } | null
      }
    ).goldDeposit
    const stock = (existing as typeof existing & {
      stock?: { id: string; quantity: number; symbol: string } | null
    }).stock
    const stockSale = (existing as typeof existing & {
      stockSale?: { id: string; lots: number; symbol: string } | null
    }).stockSale

    let recordUpdate: Record<string, unknown> | null = null
    let recordUpdateData: Record<string, unknown> | null = null

    if (kind === "GOLD" && gold) {
      const goldData: Record<string, unknown> = {}
      if (amountChanged) {
        if (!goldAdjustment) {
          return NextResponse.json(
            {
              error:
                "Choose whether the amount change updates the gold weight or the price per gram.",
            },
            { status: 400 },
          )
        }
        const changed = applyGoldAmountChange(gold, amount as number, goldAdjustment)
        if (!changed) {
          return NextResponse.json(
            { error: "Amount must keep the gold weight and price per gram positive." },
            { status: 400 },
          )
        }
        goldData.weightGram = changed.weightGram
        goldData.pricePerGram = changed.pricePerGram
        goldData.totalAmount = changed.totalAmount
      }
      if (date !== undefined) goldData.date = nextDate
      if (walletId !== undefined) goldData.walletId = nextWalletId
      if (Object.keys(goldData).length > 0) {
        recordUpdate = { model: "goldDeposit", id: gold.id }
        recordUpdateData = goldData
      }
    } else if (kind === "STOCK" && stock) {
      const stockData: Record<string, unknown> = {}
      if (amountChanged) {
        const nextBuyPrice = pricePerLotForAmount(amount as number, stock.quantity)
        if (nextBuyPrice === null) {
          return NextResponse.json(
            {
              error: `Amount cannot be divided exactly across ${stock.quantity} lots. Enter an amount that gives an exact price per lot.`,
            },
            { status: 400 },
          )
        }
        stockData.buyPrice = nextBuyPrice
      }
      if (date !== undefined) stockData.date = nextDate
      if (walletId !== undefined) stockData.walletId = nextWalletId
      if (Object.keys(stockData).length > 0) {
        if (amountChanged) {
          data.category = STOCK_CATEGORY
        }
        recordUpdate = { model: "stock", id: stock.id }
        recordUpdateData = stockData
      }
    } else if (kind === "STOCK_SALE" && stockSale) {
      const saleData: Record<string, unknown> = {}
      if (amountChanged) {
        const nextPricePerLot = pricePerLotForAmount(amount as number, stockSale.lots)
        if (nextPricePerLot === null) {
          return NextResponse.json(
            {
              error: `Amount cannot be divided exactly across ${stockSale.lots} lots. Enter an amount that gives an exact price per lot.`,
            },
            { status: 400 },
          )
        }
        saleData.pricePerLot = nextPricePerLot
      }
      if (date !== undefined) saleData.date = nextDate
      if (walletId !== undefined) saleData.walletId = nextWalletId
      if (Object.keys(saleData).length > 0) {
        if (amountChanged) {
          data.category = SALE_CATEGORY
        }
        recordUpdate = { model: "stockSale", id: stockSale.id }
        recordUpdateData = saleData
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (recordUpdate && recordUpdateData) {
        if (recordUpdate.model === "goldDeposit") {
          await tx.goldDeposit.update({
            where: { id: recordUpdate.id as string },
            data: recordUpdateData,
          })
        } else if (recordUpdate.model === "stock") {
          await tx.stock.update({
            where: { id: recordUpdate.id as string },
            data: recordUpdateData,
          })
        } else {
          await tx.stockSale.update({
            where: { id: recordUpdate.id as string },
            data: recordUpdateData,
          })
        }
      }

      return tx.transaction.update({ where: { id }, data })
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      type: updated.type,
      category: updated.category,
      amount: updated.amount,
      description: updated.description,
      notes: updated.notes,
      date: updated.date.toISOString(),
      walletId: updated.walletId,
      goldDepositId: updated.goldDepositId ?? null,
      stockId: updated.stockId ?? null,
      stockSaleId: updated.stockSaleId ?? null,
      linkedAsset: linkedAssetKind(updated),
    })
  } catch (error) {
    console.error("Update transaction error:", error)
    return NextResponse.json({ error: "Failed to update transaction" }, { status: 500 })
  }
}

export const DELETE = withUser(DELETE_handler)

async function DELETE_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    // Replayed offline delete: the original already applied.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.transaction.findUnique({ where: { id } })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    if (existing.transferId || existing.dividendId) {
      return NextResponse.json(
        {
          error: "This transaction is linked to a transfer or dividend. Delete that record instead.",
        },
        { status: 400 },
      )
    }

    // Deleting a linked stock buy must not leave its sold lots unbacked.
    if (existing.stockId) {
      const [allBuys, allSales] = await Promise.all([
        prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
        prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
      ])
      const remainingBuys = allBuys.filter((buy) => buy.id !== existing.stockId)
      const oversold = findOversoldSymbol(remainingBuys, allSales)
      if (oversold) {
        return NextResponse.json(
          {
            error: `Cannot delete: ${oversold.soldLots} lots of ${oversold.symbol} are sold but only ${oversold.boughtLots} would be bought`,
          },
          { status: 400 },
        )
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.transaction.delete({ where: { id } })
      if (existing.goldDepositId) {
        await tx.goldDeposit.delete({ where: { id: existing.goldDepositId } })
      } else if (existing.stockId) {
        await tx.stock.delete({ where: { id: existing.stockId } })
      } else if (existing.stockSaleId) {
        await tx.stockSale.delete({ where: { id: existing.stockSaleId } })
      }
    })

    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete transaction error:", error)
    return NextResponse.json({ error: "Failed to delete transaction" }, { status: 500 })
  }
}
