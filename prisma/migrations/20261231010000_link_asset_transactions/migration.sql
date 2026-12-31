-- Link asset records to their money transaction. Existing records stay
-- unlinked (syncTransaction = false) so no transaction is created for them.
ALTER TABLE "GoldDeposit" ADD COLUMN "syncTransaction" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Stock" ADD COLUMN "syncTransaction" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StockSale" ADD COLUMN "syncTransaction" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Transaction"
ADD COLUMN "goldDepositId" TEXT,
ADD COLUMN "stockId" TEXT,
ADD COLUMN "stockSaleId" TEXT;

CREATE UNIQUE INDEX "Transaction_goldDepositId_key" ON "Transaction"("goldDepositId");
CREATE UNIQUE INDEX "Transaction_stockId_key" ON "Transaction"("stockId");
CREATE UNIQUE INDEX "Transaction_stockSaleId_key" ON "Transaction"("stockSaleId");

ALTER TABLE "Transaction"
ADD CONSTRAINT "Transaction_goldDepositId_fkey"
FOREIGN KEY ("goldDepositId") REFERENCES "GoldDeposit"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Transaction"
ADD CONSTRAINT "Transaction_stockId_fkey"
FOREIGN KEY ("stockId") REFERENCES "Stock"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Transaction"
ADD CONSTRAINT "Transaction_stockSaleId_fkey"
FOREIGN KEY ("stockSaleId") REFERENCES "StockSale"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
