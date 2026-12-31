import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  datePattern,
  dueDateForInvoice,
  importFingerprint,
  invoiceMonthForPurchase,
  monthPattern,
  parseDateOnly,
  positiveDecimalPattern,
  shiftMonth,
  splitInstallments,
} from '../utils/billing.js';
import { parseInput, requireUserId } from '../utils/validation.js';

const positiveAmount = z
  .string()
  .trim()
  .regex(positiveDecimalPattern)
  .refine((value) => /[1-9]/.test(value));
const cardParams = z.object({ id: z.string().uuid() });
const invoiceParams = cardParams.extend({ month: z.string().regex(monthPattern) });
const purchaseParams = cardParams.extend({ purchaseId: z.string().uuid() });
const cardSchema = z.object({
  name: z.string().trim().min(1).max(100),
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
});
const purchaseSchema = z.object({
  description: z.string().trim().min(1).max(200),
  amount: positiveAmount,
  purchasedAt: z.string().regex(datePattern),
  installmentCount: z.number().int().min(1).max(36),
});
const importRowSchema = z
  .object({
    description: z.string().trim().min(1).max(200),
    amount: positiveAmount,
    purchasedAt: z.string().regex(datePattern),
    installmentNumber: z.number().int().min(1).max(36),
    installmentCount: z.number().int().min(1).max(36),
    allowDuplicate: z.boolean().default(false),
  })
  .refine((row) => row.installmentNumber <= row.installmentCount, {
    path: ['installmentNumber'],
    message: 'A parcela atual deve ser menor ou igual ao total.',
  });
const importSchema = z.object({
  invoiceMonth: z.string().regex(monthPattern),
  rows: z.array(importRowSchema).min(1).max(200),
});
const paySchema = z.object({ accountId: z.string().uuid() });

function serializeCard(card: { id: string; name: string; closingDay: number; dueDay: number }) {
  return { id: card.id, name: card.name, closingDay: card.closingDay, dueDay: card.dueDay };
}

const cardsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const cards = await app.prisma.creditCard.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
    return cards.map(serializeCard);
  });

  app.post('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const input = parseInput(cardSchema, request.body, reply);
    if (input === null) return;
    try {
      const card = await app.prisma.creditCard.create({ data: { ...input, userId } });
      return reply.code(201).send(serializeCard(card));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return reply.code(409).send({ error: 'CARD_NAME_ALREADY_EXISTS' });
      }
      throw error;
    }
  });

  app.get('/:id/invoices/:month', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(invoiceParams, request.params, reply);
    if (params === null) return;
    const card = await app.prisma.creditCard.findFirst({ where: { id: params.id, userId } });
    if (card === null) return reply.code(404).send({ error: 'CARD_NOT_FOUND' });

    const [installments, payment] = await Promise.all([
      app.prisma.cardInstallment.findMany({
        where: { invoiceMonth: params.month, purchase: { cardId: card.id } },
        include: { purchase: true },
        orderBy: [{ purchase: { purchasedAt: 'asc' } }, { number: 'asc' }],
      }),
      app.prisma.cardInvoicePayment.findUnique({
        where: { cardId_invoiceMonth: { cardId: card.id, invoiceMonth: params.month } },
        include: { transaction: { include: { account: true } } },
      }),
    ]);

    const total = installments.reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0));
    return {
      card: serializeCard(card),
      month: params.month,
      dueDate: dueDateForInvoice(params.month, card.dueDay),
      total: total.toFixed(2),
      paid: payment !== null,
      payment: payment
        ? {
            amount: payment.amount.toFixed(2),
            paidAt: payment.paidAt.toISOString(),
            accountName: payment.transaction.account?.name ?? 'Conta não encontrada',
          }
        : null,
      items: installments.map((item) => ({
        id: item.id,
        purchaseId: item.purchaseId,
        description: item.purchase.description,
        amount: item.amount.toFixed(2),
        purchasedAt: item.purchase.purchasedAt.toISOString().slice(0, 10),
        installmentNumber: item.number,
        installmentCount: item.purchase.installmentCount,
        source: item.purchase.source,
      })),
    };
  });

  app.post('/:id/purchases', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(cardParams, request.params, reply);
    const input = parseInput(purchaseSchema, request.body, reply);
    if (params === null || input === null) return;
    const card = await app.prisma.creditCard.findFirst({ where: { id: params.id, userId } });
    if (card === null) return reply.code(404).send({ error: 'CARD_NOT_FOUND' });

    let purchasedAt: Date;
    let amounts: Prisma.Decimal[];
    try {
      purchasedAt = parseDateOnly(input.purchasedAt);
      amounts = splitInstallments(input.amount, input.installmentCount);
    } catch {
      return reply.code(400).send({ error: 'INVALID_PURCHASE' });
    }
    const firstMonth = invoiceMonthForPurchase(input.purchasedAt, card.closingDay, card.dueDay);
    const months = amounts.map((_, index) => shiftMonth(firstMonth, index));
    const paidInvoice = await app.prisma.cardInvoicePayment.findFirst({
      where: { cardId: card.id, invoiceMonth: { in: months } },
    });
    if (paidInvoice) return reply.code(409).send({ error: 'INVOICE_ALREADY_PAID' });

    const purchase = await app.prisma.cardPurchase.create({
      data: {
        cardId: card.id,
        description: input.description,
        totalAmount: new Prisma.Decimal(input.amount),
        purchasedAt,
        installmentCount: input.installmentCount,
        installments: {
          create: amounts.map((amount, index) => ({
            invoiceMonth: months[index] ?? firstMonth,
            number: index + 1,
            amount,
          })),
        },
      },
    });
    return reply.code(201).send({ id: purchase.id, firstInvoiceMonth: firstMonth });
  });

  app.delete('/:id/purchases/:purchaseId', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(purchaseParams, request.params, reply);
    if (params === null) return;
    const purchase = await app.prisma.cardPurchase.findFirst({
      where: { id: params.purchaseId, cardId: params.id, card: { userId } },
      include: { installments: true },
    });
    if (purchase === null) return reply.code(404).send({ error: 'PURCHASE_NOT_FOUND' });
    const paid = await app.prisma.cardInvoicePayment.findFirst({
      where: {
        cardId: params.id,
        invoiceMonth: { in: purchase.installments.map((item) => item.invoiceMonth) },
      },
    });
    if (paid) return reply.code(409).send({ error: 'INVOICE_ALREADY_PAID' });
    await app.prisma.$transaction([
      app.prisma.cardInstallment.deleteMany({ where: { purchaseId: purchase.id } }),
      app.prisma.cardPurchase.delete({ where: { id: purchase.id } }),
    ]);
    return reply.code(204).send();
  });

  app.post('/:id/invoices/:month/pay', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(invoiceParams, request.params, reply);
    const input = parseInput(paySchema, request.body, reply);
    if (params === null || input === null) return;
    const [card, account] = await Promise.all([
      app.prisma.creditCard.findFirst({ where: { id: params.id, userId } }),
      app.prisma.account.findFirst({ where: { id: input.accountId, userId } }),
    ]);
    if (card === null) return reply.code(404).send({ error: 'CARD_NOT_FOUND' });
    if (account === null) return reply.code(404).send({ error: 'ACCOUNT_NOT_FOUND' });

    try {
      const payment = await app.prisma.$transaction(async (tx) => {
        const existing = await tx.cardInvoicePayment.findUnique({
          where: { cardId_invoiceMonth: { cardId: card.id, invoiceMonth: params.month } },
        });
        if (existing) throw new Error('INVOICE_ALREADY_PAID');
        const total = await tx.cardInstallment.aggregate({
          where: { invoiceMonth: params.month, purchase: { cardId: card.id } },
          _sum: { amount: true },
        });
        const amount = total._sum.amount ?? new Prisma.Decimal(0);
        if (amount.lte(0)) throw new Error('EMPTY_INVOICE');
        const transaction = await tx.transaction.create({
          data: {
            userId,
            accountId: account.id,
            type: 'EXPENSE',
            description: `Fatura ${card.name} ${params.month}`,
            amount,
          },
        });
        return tx.cardInvoicePayment.create({
          data: {
            cardId: card.id,
            invoiceMonth: params.month,
            amount,
            transactionId: transaction.id,
          },
        });
      });
      return reply
        .code(201)
        .send({ amount: payment.amount.toFixed(2), paidAt: payment.paidAt.toISOString() });
    } catch (error) {
      if (error instanceof Error && error.message === 'EMPTY_INVOICE')
        return reply.code(409).send({ error: 'EMPTY_INVOICE' });
      if (error instanceof Error && error.message === 'INVOICE_ALREADY_PAID')
        return reply.code(409).send({ error: 'INVOICE_ALREADY_PAID' });
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        return reply.code(409).send({ error: 'INVOICE_ALREADY_PAID' });
      throw error;
    }
  });

  app.post('/:id/import/preview', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(cardParams, request.params, reply);
    const input = parseInput(importSchema, request.body, reply);
    if (params === null || input === null) return;
    const card = await app.prisma.creditCard.findFirst({ where: { id: params.id, userId } });
    if (card === null) return reply.code(404).send({ error: 'CARD_NOT_FOUND' });
    const fingerprints = input.rows.map((row) =>
      importFingerprint(
        card.id,
        input.invoiceMonth,
        row.description,
        row.amount,
        row.installmentNumber,
        row.installmentCount,
      ),
    );
    const existing = await app.prisma.cardPurchase.findMany({
      where: { cardId: card.id, importFingerprint: { in: fingerprints } },
      select: { importFingerprint: true },
    });
    const existingKeys = new Set(existing.map((purchase) => purchase.importFingerprint));
    const seen = new Set<string>();
    return {
      duplicates: fingerprints.map((key) => {
        const duplicate = existingKeys.has(key) || seen.has(key);
        seen.add(key);
        return duplicate;
      }),
    };
  });

  app.post('/:id/import', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(cardParams, request.params, reply);
    const input = parseInput(importSchema, request.body, reply);
    if (params === null || input === null) return;
    const card = await app.prisma.creditCard.findFirst({ where: { id: params.id, userId } });
    if (card === null) return reply.code(404).send({ error: 'CARD_NOT_FOUND' });

    const fingerprints = input.rows.map((row) =>
      importFingerprint(
        card.id,
        input.invoiceMonth,
        row.description,
        row.amount,
        row.installmentNumber,
        row.installmentCount,
      ),
    );
    const existing = await app.prisma.cardPurchase.findMany({
      where: { cardId: card.id, importFingerprint: { in: fingerprints } },
      select: { importFingerprint: true },
    });
    const seen = new Set(existing.map((purchase) => purchase.importFingerprint));
    const duplicateIndexes: number[] = [];
    const months = new Set<string>();
    for (const [index, row] of input.rows.entries()) {
      const key = fingerprints[index] ?? '';
      if (seen.has(key) && !row.allowDuplicate) duplicateIndexes.push(index);
      seen.add(key);
      for (let number = row.installmentNumber; number <= row.installmentCount; number++) {
        months.add(shiftMonth(input.invoiceMonth, number - row.installmentNumber));
      }
    }
    if (duplicateIndexes.length > 0)
      return reply.code(409).send({ error: 'DUPLICATE_IMPORT_ROWS', duplicateIndexes });
    const paidInvoice = await app.prisma.cardInvoicePayment.findFirst({
      where: { cardId: card.id, invoiceMonth: { in: [...months] } },
    });
    if (paidInvoice) return reply.code(409).send({ error: 'INVOICE_ALREADY_PAID' });

    try {
      await app.prisma.$transaction(async (tx) => {
        for (const [index, row] of input.rows.entries()) {
          const purchasedAt = parseDateOnly(row.purchasedAt);
          const remainingCount = row.installmentCount - row.installmentNumber + 1;
          const perInstallment = new Prisma.Decimal(row.amount);
          const totalAmount = perInstallment.mul(row.installmentCount);
          if (totalAmount.gte('10000000000000')) throw new Error('INVALID_AMOUNT');
          await tx.cardPurchase.create({
            data: {
              cardId: card.id,
              description: row.description,
              totalAmount,
              purchasedAt,
              installmentCount: row.installmentCount,
              source: 'PDF',
              importFingerprint: fingerprints[index] ?? null,
              installments: {
                create: Array.from({ length: remainingCount }, (_, offset) => ({
                  invoiceMonth: shiftMonth(input.invoiceMonth, offset),
                  number: row.installmentNumber + offset,
                  amount: perInstallment,
                })),
              },
            },
          });
        }
      });
    } catch (error) {
      if (error instanceof Error && ['INVALID_DATE', 'INVALID_AMOUNT'].includes(error.message)) {
        return reply.code(400).send({ error: error.message });
      }
      throw error;
    }
    return reply.code(201).send({ imported: input.rows.length });
  });
};

export default cardsRoutes;
