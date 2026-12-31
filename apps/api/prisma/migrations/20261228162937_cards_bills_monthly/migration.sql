-- CreateEnum
CREATE TYPE "CardPurchaseSource" AS ENUM ('MANUAL', 'PDF');

-- CreateEnum
CREATE TYPE "BillKind" AS ENUM ('BOLETO', 'OTHER');

-- CreateTable
CREATE TABLE "CreditCard" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "closingDay" INTEGER NOT NULL,
    "dueDay" INTEGER NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "CreditCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardPurchase" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL,
    "installmentCount" INTEGER NOT NULL,
    "source" "CardPurchaseSource" NOT NULL DEFAULT 'MANUAL',
    "importFingerprint" TEXT,
    "cardId" UUID NOT NULL,

    CONSTRAINT "CardPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardInstallment" (
    "id" UUID NOT NULL,
    "invoiceMonth" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "purchaseId" UUID NOT NULL,

    CONSTRAINT "CardInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardInvoicePayment" (
    "id" UUID NOT NULL,
    "invoiceMonth" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cardId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,

    CONSTRAINT "CardInvoicePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "kind" "BillKind" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "userId" UUID NOT NULL,
    "paymentTransactionId" UUID,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CreditCard_userId_name_key" ON "CreditCard"("userId", "name");

-- CreateIndex
CREATE INDEX "CardPurchase_cardId_importFingerprint_idx" ON "CardPurchase"("cardId", "importFingerprint");

-- CreateIndex
CREATE INDEX "CardInstallment_invoiceMonth_idx" ON "CardInstallment"("invoiceMonth");

-- CreateIndex
CREATE UNIQUE INDEX "CardInstallment_purchaseId_number_key" ON "CardInstallment"("purchaseId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "CardInvoicePayment_transactionId_key" ON "CardInvoicePayment"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "CardInvoicePayment_cardId_invoiceMonth_key" ON "CardInvoicePayment"("cardId", "invoiceMonth");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_paymentTransactionId_key" ON "Bill"("paymentTransactionId");

-- CreateIndex
CREATE INDEX "Bill_userId_dueDate_idx" ON "Bill"("userId", "dueDate");

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardPurchase" ADD CONSTRAINT "CardPurchase_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardInstallment" ADD CONSTRAINT "CardInstallment_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "CardPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardInvoicePayment" ADD CONSTRAINT "CardInvoicePayment_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardInvoicePayment" ADD CONSTRAINT "CardInvoicePayment_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
