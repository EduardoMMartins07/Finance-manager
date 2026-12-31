-- Keep the purchase date and the chosen bank account on planned installments.
ALTER TABLE "Bill"
ADD COLUMN "purchaseDate" TIMESTAMP(3),
ADD COLUMN "plannedAccountId" UUID;

CREATE INDEX "Bill_plannedAccountId_idx" ON "Bill"("plannedAccountId");

ALTER TABLE "Bill"
ADD CONSTRAINT "Bill_plannedAccountId_fkey"
FOREIGN KEY ("plannedAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
