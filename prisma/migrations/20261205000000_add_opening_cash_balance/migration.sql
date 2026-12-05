-- Cash on hand that existed before tracking began, so the derived cash figure
-- does not start at zero. Cash-only: net wealth still excludes cash.

ALTER TABLE "User" ADD COLUMN "openingCashBalance" INTEGER NOT NULL DEFAULT 0;
