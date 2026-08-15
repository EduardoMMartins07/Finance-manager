-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('BANK', 'CASH', 'CREDIT_CARD');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "InstallmentStatus" AS ENUM ('PENDING', 'PAID', 'OVERDUE', 'CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialSpace" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "ownerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialSpace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "financialSpaceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "financialSpaceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "type" "TransactionType" NOT NULL,
    "financialSpaceId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "categoryId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL,
    "financialSpaceId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "categoryId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Installment" (
    "id" UUID NOT NULL,
    "installmentNumber" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "InstallmentStatus" NOT NULL DEFAULT 'PENDING',
    "purchaseId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Installment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinancialSpace_ownerId_idx" ON "FinancialSpace"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialSpace_ownerId_name_key" ON "FinancialSpace"("ownerId", "name");

-- CreateIndex
CREATE INDEX "Account_financialSpaceId_idx" ON "Account"("financialSpaceId");

-- CreateIndex
CREATE INDEX "Account_financialSpaceId_type_idx" ON "Account"("financialSpaceId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Account_id_financialSpaceId_key" ON "Account"("id", "financialSpaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_financialSpaceId_name_key" ON "Category"("financialSpaceId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_id_financialSpaceId_key" ON "Category"("id", "financialSpaceId");

-- CreateIndex
CREATE INDEX "Transaction_financialSpaceId_accountId_occurredAt_idx" ON "Transaction"("financialSpaceId", "accountId", "occurredAt");

-- CreateIndex
CREATE INDEX "Transaction_financialSpaceId_categoryId_idx" ON "Transaction"("financialSpaceId", "categoryId");

-- CreateIndex
CREATE INDEX "Transaction_financialSpaceId_type_occurredAt_idx" ON "Transaction"("financialSpaceId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "Purchase_financialSpaceId_accountId_purchasedAt_idx" ON "Purchase"("financialSpaceId", "accountId", "purchasedAt");

-- CreateIndex
CREATE INDEX "Purchase_financialSpaceId_categoryId_idx" ON "Purchase"("financialSpaceId", "categoryId");

-- CreateIndex
CREATE INDEX "Installment_status_dueDate_idx" ON "Installment"("status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Installment_purchaseId_installmentNumber_key" ON "Installment"("purchaseId", "installmentNumber");

-- AddForeignKey
ALTER TABLE "FinancialSpace" ADD CONSTRAINT "FinancialSpace_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_financialSpaceId_fkey" FOREIGN KEY ("financialSpaceId") REFERENCES "FinancialSpace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_financialSpaceId_fkey" FOREIGN KEY ("financialSpaceId") REFERENCES "FinancialSpace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_financialSpaceId_fkey" FOREIGN KEY ("financialSpaceId") REFERENCES "FinancialSpace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_financialSpaceId_fkey" FOREIGN KEY ("accountId", "financialSpaceId") REFERENCES "Account"("id", "financialSpaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_categoryId_financialSpaceId_fkey" FOREIGN KEY ("categoryId", "financialSpaceId") REFERENCES "Category"("id", "financialSpaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_financialSpaceId_fkey" FOREIGN KEY ("financialSpaceId") REFERENCES "FinancialSpace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_accountId_financialSpaceId_fkey" FOREIGN KEY ("accountId", "financialSpaceId") REFERENCES "Account"("id", "financialSpaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_categoryId_financialSpaceId_fkey" FOREIGN KEY ("categoryId", "financialSpaceId") REFERENCES "Category"("id", "financialSpaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Installment" ADD CONSTRAINT "Installment_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
