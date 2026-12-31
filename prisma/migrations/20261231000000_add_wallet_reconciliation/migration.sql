-- Dated wallet balance corrections. Existing entries stay migrated-savings
-- entries and keep all their original values.
CREATE TYPE "WalletEntryKind" AS ENUM ('MIGRATED_SAVINGS', 'RECONCILIATION');

ALTER TABLE "WalletEntry"
ADD COLUMN "kind" "WalletEntryKind" NOT NULL DEFAULT 'MIGRATED_SAVINGS',
ADD COLUMN "recordedBalance" DOUBLE PRECISION,
ADD COLUMN "realBalance" DOUBLE PRECISION,
ADD COLUMN "note" TEXT;
