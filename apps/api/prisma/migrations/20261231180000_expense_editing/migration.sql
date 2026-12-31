ALTER TABLE "Bill" ADD COLUMN "installmentGroupId" UUID, ADD COLUMN "installmentNumber" INTEGER;
CREATE INDEX "Bill_userId_installmentGroupId_idx" ON "Bill"("userId", "installmentGroupId");

-- Link complete, unambiguous legacy plans. Incomplete or duplicate plans remain individual bills.
WITH parsed AS (
  SELECT "id", "userId", "purchaseDate", "plannedAccountId", "kind",
    regexp_match("description", '^Parcela ([1-9][0-9]?)/([1-9][0-9]?) de (.+)$') AS parts
  FROM "Bill" WHERE "purchaseDate" IS NOT NULL
), plans AS (
  SELECT "userId", "purchaseDate", "plannedAccountId", "kind", parts[3] AS description,
    parts[2] AS count, gen_random_uuid() AS group_id
  FROM parsed WHERE parts IS NOT NULL
  GROUP BY "userId", "purchaseDate", "plannedAccountId", "kind", parts[3], parts[2]
  HAVING parts[2]::int BETWEEN 2 AND 36
    AND count(*) = parts[2]::int AND count(DISTINCT parts[1]::int) = parts[2]::int
    AND min(parts[1]::int) = 1 AND max(parts[1]::int) = parts[2]::int
)
UPDATE "Bill" b SET "installmentGroupId" = plans.group_id, "installmentNumber" = parsed.parts[1]::int
FROM parsed JOIN plans ON parsed."userId" = plans."userId"
  AND parsed."purchaseDate" = plans."purchaseDate"
  AND parsed."plannedAccountId" IS NOT DISTINCT FROM plans."plannedAccountId"
  AND parsed."kind" = plans."kind" AND parsed.parts[3] = plans.description AND parsed.parts[2] = plans.count
WHERE b."id" = parsed."id";
