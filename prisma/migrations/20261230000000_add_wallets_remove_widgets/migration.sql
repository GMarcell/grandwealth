-- Remove phone widgets
DROP TABLE "WidgetToken";

-- Wallet types
CREATE TYPE "WalletType" AS ENUM ('CASH', 'BANK', 'EWALLET');

-- Wallets
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "WalletType" NOT NULL,
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Wallet_userId_name_key" ON "Wallet"("userId", "name");
CREATE INDEX "Wallet_userId_idx" ON "Wallet"("userId");
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Transfers
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "fromWalletId" TEXT NOT NULL,
    "toWalletId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Transfer_userId_date_idx" ON "Transfer"("userId", "date");
CREATE INDEX "Transfer_fromWalletId_idx" ON "Transfer"("fromWalletId");
CREATE INDEX "Transfer_toWalletId_idx" ON "Transfer"("toWalletId");
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_fromWalletId_fkey" FOREIGN KEY ("fromWalletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_toWalletId_fkey" FOREIGN KEY ("toWalletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stock sells
CREATE TABLE "StockSale" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lots" INTEGER NOT NULL,
    "pricePerLot" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "userId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StockSale_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StockSale_userId_symbol_idx" ON "StockSale"("userId", "symbol");
CREATE INDEX "StockSale_userId_date_idx" ON "StockSale"("userId", "date");
ALTER TABLE "StockSale" ADD CONSTRAINT "StockSale_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockSale" ADD CONSTRAINT "StockSale_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Wallet links on existing records
ALTER TABLE "Transaction" ADD COLUMN "walletId" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "transferId" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "dividendId" TEXT;
ALTER TABLE "GoldDeposit" ADD COLUMN "walletId" TEXT;
ALTER TABLE "Stock" ADD COLUMN "walletId" TEXT;
ALTER TABLE "Dividend" ADD COLUMN "walletId" TEXT;
ALTER TABLE "RecurringTransaction" ADD COLUMN "walletId" TEXT;

-- One default Bank wallet per user.
-- Opening balance = old opening cash balance - past net savings (alreadyOwned excluded).
-- Gold and stocks are linked below, so their past movements are deducted once through records.
WITH savings AS (
    SELECT "userId",
           SUM(CASE WHEN "type" = 'DEPOSIT' THEN "amount" ELSE -"amount" END) AS net
    FROM "BankSaving"
    WHERE "alreadyOwned" = false
    GROUP BY "userId"
)
INSERT INTO "Wallet" ("id", "name", "type", "openingBalance", "archived", "userId", "createdAt", "updatedAt")
SELECT 'wal_' || replace(gen_random_uuid()::text, '-', ''),
       'Bank',
       'BANK'::"WalletType",
       u."openingCashBalance" - COALESCE(s.net, 0),
       false,
       u."id",
       now(),
       now()
FROM "User" u
LEFT JOIN savings s ON s."userId" = u."id";

-- Link all transactions and recurring schedules to the default Bank wallet.
UPDATE "Transaction" t
SET "walletId" = w."id"
FROM "Wallet" w
WHERE w."userId" = t."userId";

UPDATE "RecurringTransaction" r
SET "walletId" = w."id"
FROM "Wallet" w
WHERE w."userId" = r."userId";

-- Link non-alreadyOwned gold and stock buys to the default Bank wallet.
-- alreadyOwned records keep walletId NULL and affect no wallet.
UPDATE "GoldDeposit" g
SET "walletId" = w."id"
FROM "Wallet" w
WHERE w."userId" = g."userId" AND g."alreadyOwned" = false;

UPDATE "Stock" s
SET "walletId" = w."id"
FROM "Wallet" w
WHERE w."userId" = s."userId" AND s."alreadyOwned" = false;

-- Required wallet links
ALTER TABLE "Transaction" ALTER COLUMN "walletId" SET NOT NULL;
ALTER TABLE "RecurringTransaction" ALTER COLUMN "walletId" SET NOT NULL;

-- Indexes and keys for wallet links
CREATE INDEX "Transaction_userId_walletId_idx" ON "Transaction"("userId", "walletId");
CREATE UNIQUE INDEX "Transaction_transferId_key" ON "Transaction"("transferId");
CREATE UNIQUE INDEX "Transaction_dividendId_key" ON "Transaction"("dividendId");
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_dividendId_fkey" FOREIGN KEY ("dividendId") REFERENCES "Dividend"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "GoldDeposit_userId_walletId_idx" ON "GoldDeposit"("userId", "walletId");
ALTER TABLE "GoldDeposit" ADD CONSTRAINT "GoldDeposit_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Stock_userId_walletId_idx" ON "Stock"("userId", "walletId");
ALTER TABLE "Stock" ADD CONSTRAINT "Stock_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Dividend_userId_walletId_idx" ON "Dividend"("userId", "walletId");
ALTER TABLE "Dividend" ADD CONSTRAINT "Dividend_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "RecurringTransaction_userId_walletId_idx" ON "RecurringTransaction"("userId", "walletId");
ALTER TABLE "RecurringTransaction" ADD CONSTRAINT "RecurringTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Old global opening cash setting moved into the default Bank wallet.
ALTER TABLE "User" DROP COLUMN "openingCashBalance";
