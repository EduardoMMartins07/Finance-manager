-- Preserve the existing account and expense rows while adopting the ledger model.
CREATE TYPE "TransactionType" AS ENUM ('INCOME', 'EXPENSE');

ALTER TABLE "Bank" RENAME TO "Account";
ALTER TABLE "Account" RENAME COLUMN "balance" TO "openingBalance";
ALTER TABLE "Account" RENAME CONSTRAINT "Bank_pkey" TO "Account_pkey";
ALTER TABLE "Account" RENAME CONSTRAINT "Bank_userId_fkey" TO "Account_userId_fkey";
ALTER INDEX "Bank_userId_name_key" RENAME TO "Account_userId_name_key";

ALTER TABLE "Expense" RENAME TO "Transaction";
ALTER TABLE "Transaction" RENAME COLUMN "spentAt" TO "occurredAt";
ALTER TABLE "Transaction" RENAME COLUMN "bankId" TO "accountId";
ALTER TABLE "Transaction"
  ADD COLUMN "type" "TransactionType" NOT NULL DEFAULT 'EXPENSE';
ALTER TABLE "Transaction" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "Transaction" RENAME CONSTRAINT "Expense_pkey" TO "Transaction_pkey";
ALTER TABLE "Transaction" RENAME CONSTRAINT "Expense_bankId_fkey" TO "Transaction_accountId_fkey";
ALTER INDEX "Expense_bankId_spentAt_idx" RENAME TO "Transaction_accountId_occurredAt_idx";
