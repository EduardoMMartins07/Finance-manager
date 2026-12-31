ALTER TABLE "Transaction"
  ADD COLUMN "isRecurring" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "recurrenceDay" INTEGER;

ALTER TABLE "Transaction"
  ADD CONSTRAINT "Transaction_recurrenceDay_check"
    CHECK ("recurrenceDay" IS NULL OR "recurrenceDay" BETWEEN 1 AND 31),
  ADD CONSTRAINT "Transaction_recurring_income_check"
    CHECK (NOT "isRecurring" OR "type" = 'INCOME');
