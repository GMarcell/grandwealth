-- Dated wallet balance changes that are not income or expense.
CREATE TABLE "WalletEntry" (
    "id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "walletId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WalletEntry_walletId_date_idx" ON "WalletEntry"("walletId", "date");
ALTER TABLE "WalletEntry" ADD CONSTRAINT "WalletEntry_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Move each savings account balance into its own BANK wallet as dated entries.
-- Existing wallets and all income/expense records are untouched. Accounts with
-- a zero balance get an archived wallet. Name collisions get " (Savings) N".
DO $$
DECLARE
    r RECORD;
    v_wallet_id TEXT;
    v_name TEXT;
    v_suffix INTEGER;
BEGIN
    FOR r IN
        SELECT "userId",
               "accountName",
               SUM(CASE WHEN "type" = 'DEPOSIT' THEN "amount" ELSE -"amount" END) AS balance
        FROM "BankSaving"
        GROUP BY "userId", "accountName"
        ORDER BY "userId", "accountName"
    LOOP
        v_name := r."accountName";
        v_suffix := 1;
        WHILE EXISTS (
            SELECT 1 FROM "Wallet" w
            WHERE w."userId" = r."userId" AND lower(w."name") = lower(v_name)
        ) LOOP
            IF v_suffix = 1 THEN
                v_name := r."accountName" || ' (Savings)';
            ELSE
                v_name := r."accountName" || ' (Savings ' || v_suffix || ')';
            END IF;
            v_suffix := v_suffix + 1;
        END LOOP;

        v_wallet_id := 'wal_' || replace(gen_random_uuid()::text, '-', '');
        INSERT INTO "Wallet" (
            "id", "name", "type", "openingBalance", "archived", "userId", "createdAt", "updatedAt"
        ) VALUES (
            v_wallet_id,
            v_name,
            'BANK'::"WalletType",
            0,
            ABS(r.balance) < 0.000001,
            r."userId",
            now(),
            now()
        );

        INSERT INTO "WalletEntry" ("id", "amount", "date", "walletId", "createdAt")
        SELECT 'we_' || replace(gen_random_uuid()::text, '-', ''),
               CASE WHEN b."type" = 'DEPOSIT' THEN b."amount" ELSE -b."amount" END,
               b."date",
               v_wallet_id,
               now()
        FROM "BankSaving" b
        WHERE b."userId" = r."userId" AND b."accountName" = r."accountName";
    END LOOP;
END $$;

-- Remove savings goal links from recurring schedules.
ALTER TABLE "RecurringTransaction" DROP CONSTRAINT "RecurringTransaction_savingsGoalId_fkey";
DROP INDEX "RecurringTransaction_savingsGoalId_idx";
ALTER TABLE "RecurringTransaction" DROP COLUMN "savingsGoalId";

-- Remove savings goals and bank savings.
DROP TABLE "SavingsGoal";
DROP TABLE "BankSaving";
DROP TYPE "SavingType";
