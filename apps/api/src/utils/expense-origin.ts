import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import {
  dueDateForInvoice,
  invoiceMonthForPurchase,
  parseDateOnly,
  shiftMonth,
  splitInstallments,
} from './billing.js';

interface OriginEdit {
  description: string;
  amount: string;
  installmentCount: number;
  date?: string | undefined;
  occurredAt?: string | undefined;
  origin:
    { type: 'ACCOUNT'; accountId: string } | { type: 'BOLETO' } | { type: 'CARD'; cardId: string };
}

export async function changeExpenseOrigin(
  tx: Prisma.TransactionClient,
  userId: string,
  kind: 'DIRECT' | 'BILL' | 'PLAN' | 'CARD',
  id: string,
  input: OriginEdit,
) {
  if (!input.date || input.date.length !== 10) throw new Error('INVALID_DATE');
  const purchaseDate = parseDateOnly(input.date);
  const amounts = splitInstallments(input.amount, input.installmentCount);
  let firstNumber = 1;
  let originalDueDate: Date | null = null;
  let originalGroupId: string | null = null;
  let imported = false;
  let clear: () => Promise<void>;

  if (kind === 'DIRECT') {
    const where: Prisma.TransactionWhereInput = {
      id,
      userId,
      type: 'EXPENSE',
      cardInvoicePayment: { is: null },
      billPayment: { is: null },
    };
    const expense = await tx.transaction.findFirst({ where });
    if (!expense) throw new Error('EXPENSE_NOT_FOUND');
    clear = async () => {
      const result = await tx.transaction.deleteMany({ where });
      if (result.count !== 1) throw new Error('EXPENSE_NOT_FOUND');
    };
  } else if (kind === 'CARD') {
    const purchase = await tx.cardPurchase.findFirst({
      where: { id, card: { userId } },
      include: { installments: { orderBy: { number: 'asc' } } },
    });
    if (!purchase || !purchase.installments.length) throw new Error('EXPENSE_NOT_FOUND');
    firstNumber = purchase.installments[0]?.number ?? 1;
    imported = purchase.source === 'PDF';
    if (firstNumber > 1 && input.origin.type !== 'CARD')
      throw new Error('PARTIAL_PURCHASE_ORIGIN_LOCKED');
    if (input.installmentCount < firstNumber) throw new Error('INVALID_INSTALLMENTS');
    const payment = await tx.cardInvoicePayment.findFirst({
      where: {
        cardId: purchase.cardId,
        invoiceMonth: { in: purchase.installments.map((item) => item.invoiceMonth) },
      },
    });
    if (payment) throw new Error('INVOICE_ALREADY_PAID');
    clear = async () => {
      await tx.cardInstallment.deleteMany({ where: { purchaseId: purchase.id } });
      await tx.cardPurchase.delete({ where: { id: purchase.id } });
    };
  } else {
    const bills = await tx.bill.findMany({
      where: {
        userId,
        ...(kind === 'PLAN' ? { installmentGroupId: id } : { id, installmentGroupId: null }),
      },
      orderBy: [{ installmentNumber: 'asc' }, { dueDate: 'asc' }],
    });
    const first = bills[0];
    if (!first) throw new Error('EXPENSE_NOT_FOUND');
    if (bills.some((bill) => bill.paidAt !== null)) throw new Error('BILL_ALREADY_PAID');
    originalDueDate = first.dueDate;
    originalGroupId = first.installmentGroupId;
    clear = async () => {
      const result = await tx.bill.deleteMany({
        where: { userId, id: { in: bills.map((bill) => bill.id) }, paidAt: null },
      });
      if (result.count !== bills.length) throw new Error('BILL_ALREADY_PAID');
    };
  }

  // Validate the destination and paid invoices before removing any source records.
  const account =
    input.origin.type === 'ACCOUNT'
      ? await tx.account.findFirst({
          where: { id: input.origin.accountId, userId },
          select: { id: true },
        })
      : null;
  if (input.origin.type === 'ACCOUNT' && !account) throw new Error('ACCOUNT_NOT_FOUND');

  if (input.origin.type === 'CARD') {
    const card = await tx.creditCard.findFirst({ where: { id: input.origin.cardId, userId } });
    if (!card) throw new Error('CARD_NOT_FOUND');
    const firstMonth = invoiceMonthForPurchase(input.date, card.closingDay, card.dueDay);
    const schedule = amounts.flatMap((amount, index) =>
      index + 1 < firstNumber
        ? []
        : [
            {
              amount,
              number: index + 1,
              invoiceMonth: shiftMonth(firstMonth, index),
            },
          ],
    );
    const paid = await tx.cardInvoicePayment.findFirst({
      where: { cardId: card.id, invoiceMonth: { in: schedule.map((item) => item.invoiceMonth) } },
    });
    if (paid) throw new Error('INVOICE_ALREADY_PAID');
    await clear();
    await tx.cardPurchase.create({
      data: {
        ...(kind === 'CARD' ? { id } : {}),
        cardId: card.id,
        description: input.description,
        totalAmount: new Prisma.Decimal(input.amount),
        purchasedAt: purchaseDate,
        installmentCount: input.installmentCount,
        source: imported ? 'PDF' : 'MANUAL',
        installments: { create: schedule },
      },
    });
    return;
  }

  await clear();
  if (account && input.installmentCount === 1 && (kind === 'DIRECT' || kind === 'CARD')) {
    // An existing bank debit stays a bank debit; moving a card purchase to a
    // bank account follows the same cash-payment behavior as a new bank expense.
    await tx.transaction.create({
      data: {
        ...(kind === 'DIRECT' ? { id } : {}),
        userId,
        type: 'EXPENSE',
        accountId: account.id,
        description: input.description,
        amount: new Prisma.Decimal(input.amount),
        occurredAt: input.occurredAt
          ? new Date(input.occurredAt)
          : new Date(`${input.date}T12:00:00.000Z`),
      },
    });
    return;
  }

  const startDate = originalDueDate ?? purchaseDate;
  const firstMonth = startDate.toISOString().slice(0, 7);
  const groupId = originalGroupId ?? (amounts.length > 1 ? randomUUID() : null);
  await tx.bill.createMany({
    data: amounts.map((amount, index) => ({
      ...(kind === 'BILL' && amounts.length === 1 ? { id } : {}),
      userId,
      kind: input.origin.type === 'BOLETO' ? 'BOLETO' : 'OTHER',
      description:
        amounts.length === 1
          ? input.description
          : `Parcela ${index + 1}/${amounts.length} de ${input.description}`,
      amount,
      dueDate: parseDateOnly(
        dueDateForInvoice(shiftMonth(firstMonth, index), startDate.getUTCDate()),
      ),
      purchaseDate,
      plannedAccountId: account?.id ?? null,
      installmentGroupId: groupId,
      installmentNumber: groupId ? index + 1 : null,
    })),
  });
}
