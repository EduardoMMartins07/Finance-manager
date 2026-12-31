-- Preserve ownership for existing transactions before allowing entries without an account.
ALTER TABLE "Transaction" ADD COLUMN "userId" UUID;

UPDATE "Transaction" AS transaction
SET "userId" = account."userId"
FROM "Account" AS account
WHERE transaction."accountId" = account."id";

ALTER TABLE "Transaction" ALTER COLUMN "userId" SET NOT NULL;
ALTER TABLE "Transaction" ALTER COLUMN "accountId" DROP NOT NULL;

CREATE INDEX "Transaction_userId_occurredAt_idx" ON "Transaction"("userId", "occurredAt");

ALTER TABLE "Transaction"
ADD CONSTRAINT "Transaction_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
