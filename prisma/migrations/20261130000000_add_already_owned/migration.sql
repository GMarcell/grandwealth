-- Records that existed before the user started tracking: keep them as assets,
-- but do not treat them as cash leaving the tracked cash balance.

ALTER TABLE "BankSaving" ADD COLUMN "alreadyOwned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "GoldDeposit" ADD COLUMN "alreadyOwned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Stock" ADD COLUMN "alreadyOwned" BOOLEAN NOT NULL DEFAULT false;
