import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseInput, requireUserId } from '../utils/validation.js';
import { monthDateRange, monthPattern } from '../utils/billing.js';

const monthlyQuerySchema = z
  .object({
    month: z.string().regex(monthPattern),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((query) => new Date(query.from) < new Date(query.to), {
    path: ['to'],
    message: 'O fim do mês deve ser posterior ao início.',
  });

const reportsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/monthly', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const query = parseInput(monthlyQuerySchema, request.query, reply);
    if (query === null) return;

    const occurredAt = { gte: new Date(query.from), lt: new Date(query.to) };
    const dueDate = monthDateRange(query.month);
    const [incomeTotal, directExpenses, installments, monthlyBills, recurringIncomeTotal] =
      await Promise.all([
        app.prisma.transaction.aggregate({
          where: { userId, type: 'INCOME', occurredAt },
          _sum: { amount: true },
        }),
        app.prisma.transaction.findMany({
          where: {
            userId,
            type: 'EXPENSE',
            occurredAt,
            cardInvoicePayment: { is: null },
            billPayment: { is: null },
          },
          select: { id: true, description: true, amount: true, occurredAt: true },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        }),
        app.prisma.cardInstallment.findMany({
          where: { invoiceMonth: query.month, purchase: { card: { userId } } },
          select: {
            id: true,
            amount: true,
            number: true,
            purchase: {
              select: {
                description: true,
                purchasedAt: true,
                installmentCount: true,
                card: { select: { id: true, name: true } },
              },
            },
          },
        }),
        app.prisma.bill.findMany({
          where: { userId, dueDate: { gte: dueDate.from, lt: dueDate.to } },
          select: {
            id: true,
            description: true,
            kind: true,
            amount: true,
            dueDate: true,
            purchaseDate: true,
          },
          orderBy: [{ dueDate: 'asc' }, { description: 'asc' }],
        }),
        app.prisma.transaction.aggregate({
          where: { userId, type: 'INCOME', isRecurring: true, occurredAt: { lt: occurredAt.gte } },
          _sum: { amount: true },
        }),
      ]);

    const income = (incomeTotal._sum.amount ?? new Prisma.Decimal(0)).plus(
      recurringIncomeTotal._sum.amount ?? new Prisma.Decimal(0),
    );
    const cardAmounts = new Map<string, { name: string; amount: Prisma.Decimal }>();
    for (const installment of installments) {
      const card = installment.purchase.card;
      const current = cardAmounts.get(card.id);
      cardAmounts.set(card.id, {
        name: card.name,
        amount: (current?.amount ?? new Prisma.Decimal(0)).plus(installment.amount),
      });
    }

    const sumAmounts = (items: { amount: Prisma.Decimal }[]) =>
      items.reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0));
    const otherExpenses = sumAmounts(directExpenses);
    const cardInvoices = sumAmounts([...cardAmounts.values()]);
    const bills = sumAmounts(monthlyBills);
    const expenses = otherExpenses.plus(cardInvoices).plus(bills);

    const expenseSources = [
      ...[...cardAmounts.entries()]
        .sort((a, b) => a[1].name.localeCompare(b[1].name, 'pt-BR'))
        .map(([id, card]) => ({
          id: `card:${id}`,
          kind: 'CARD' as const,
          label: `Fatura ${card.name}`,
          amount: card.amount.toFixed(2),
          date: null,
        })),
      ...monthlyBills.map((bill) => ({
        id: `bill:${bill.id}`,
        kind: bill.kind === 'BOLETO' ? ('BOLETO' as const) : ('BILL' as const),
        label: bill.description,
        amount: bill.amount.toFixed(2),
        date: bill.dueDate.toISOString().slice(0, 10),
      })),
      ...directExpenses.map((transaction) => ({
        id: `transaction:${transaction.id}`,
        kind: 'DIRECT' as const,
        label: transaction.description,
        amount: transaction.amount.toFixed(2),
        date: transaction.occurredAt.toISOString(),
      })),
    ];

    const recentExpenses = [
      ...directExpenses.map((transaction) => ({
        id: `transaction:${transaction.id}`,
        kind: 'DIRECT' as const,
        label: transaction.description,
        amount: transaction.amount.toFixed(2),
        date: transaction.occurredAt.toISOString(),
        dateLabel: 'Data',
        detail: null,
      })),
      ...monthlyBills.map((bill) => ({
        id: `bill:${bill.id}`,
        kind: bill.kind === 'BOLETO' ? ('BOLETO' as const) : ('BILL' as const),
        label: bill.description,
        amount: bill.amount.toFixed(2),
        date: (bill.purchaseDate ?? bill.dueDate).toISOString().slice(0, 10),
        dateLabel: bill.purchaseDate ? 'Compra' : 'Vencimento',
        detail: null,
      })),
      ...installments.map((installment) => ({
        id: `installment:${installment.id}`,
        kind: 'CARD' as const,
        label: installment.purchase.description,
        amount: installment.amount.toFixed(2),
        date: installment.purchase.purchasedAt.toISOString().slice(0, 10),
        dateLabel: 'Compra',
        detail:
          installment.purchase.installmentCount > 1
            ? `${installment.purchase.card.name} · Parcela ${installment.number}/${installment.purchase.installmentCount}`
            : installment.purchase.card.name,
      })),
    ]
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id))
      .slice(0, 6);

    return {
      income: income.toFixed(2),
      expenses: expenses.toFixed(2),
      remaining: income.minus(expenses).toFixed(2),
      cardInvoices: cardInvoices.toFixed(2),
      bills: bills.toFixed(2),
      otherExpenses: otherExpenses.toFixed(2),
      expenseSources,
      recentExpenses,
    };
  });
};

export default reportsRoutes;
