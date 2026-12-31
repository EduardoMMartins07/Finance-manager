import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  datePattern,
  dueDateForInvoice,
  monthDateRange,
  monthPattern,
  parseDateOnly,
  positiveDecimalPattern,
  shiftMonth,
  splitInstallments,
} from '../utils/billing.js';
import { parseInput, requireUserId } from '../utils/validation.js';

const billSchema = z.object({
  description: z.string().trim().min(1).max(200),
  kind: z.enum(['BOLETO', 'OTHER']),
  amount: z
    .string()
    .trim()
    .regex(positiveDecimalPattern)
    .refine((value) => /[1-9]/.test(value)),
  dueDate: z.string().regex(datePattern),
  purchaseDate: z.string().regex(datePattern).optional(),
});
const listSchema = z.object({ month: z.string().regex(monthPattern) });
const installmentPlanSchema = z
  .object({
    description: z.string().trim().min(1).max(170),
    totalAmount: z
      .string()
      .trim()
      .regex(positiveDecimalPattern)
      .refine((value) => /[1-9]/.test(value)),
    installmentCount: z.number().int().min(2).max(36),
    target: z.enum(['ACCOUNT', 'BOLETO']),
    accountId: z.string().uuid().optional(),
    purchaseDate: z.string().regex(datePattern).optional(),
    firstDueDate: z.string().regex(datePattern).optional(),
  })
  .refine((input) => input.target !== 'ACCOUNT' || input.accountId !== undefined, {
    path: ['accountId'],
    message: 'Escolha uma conta para vincular as parcelas.',
  })
  .refine((input) => input.target !== 'BOLETO' || input.accountId === undefined, {
    path: ['accountId'],
    message: 'Parcelas em boleto não devem ter conta vinculada.',
  });
const idSchema = z.object({ id: z.string().uuid() });
const paySchema = z.object({ accountId: z.string().uuid() });

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function serializeBill(bill: {
  id: string;
  description: string;
  kind: 'BOLETO' | 'OTHER';
  amount: Prisma.Decimal;
  dueDate: Date;
  paidAt: Date | null;
  purchaseDate: Date | null;
  installmentGroupId: string | null;
  plannedAccountId: string | null;
  plannedAccount: { name: string } | null;
  paymentTransaction: { account: { name: string } | null } | null;
}) {
  return {
    id: bill.id,
    description: bill.description,
    kind: bill.kind,
    amount: bill.amount.toFixed(2),
    dueDate: bill.dueDate.toISOString().slice(0, 10),
    purchaseDate: bill.purchaseDate?.toISOString().slice(0, 10) ?? null,
    installmentGroupId: bill.installmentGroupId,
    plannedAccountId: bill.plannedAccountId,
    plannedAccountName: bill.plannedAccount?.name ?? null,
    paidAt: bill.paidAt?.toISOString() ?? null,
    paymentAccountName: bill.paymentTransaction?.account?.name ?? null,
  };
}

const billsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const query = parseInput(listSchema, request.query, reply);
    if (query === null) return;
    const range = monthDateRange(query.month);
    const bills = await app.prisma.bill.findMany({
      where: { userId, dueDate: { gte: range.from, lt: range.to } },
      include: { paymentTransaction: { include: { account: true } }, plannedAccount: true },
      orderBy: [{ dueDate: 'asc' }, { description: 'asc' }],
    });
    return bills.map(serializeBill);
  });

  app.post('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const input = parseInput(billSchema, request.body, reply);
    if (input === null) return;
    let dueDate: Date;
    let purchaseDate: Date | undefined;
    try {
      dueDate = parseDateOnly(input.dueDate);
      if (input.purchaseDate) purchaseDate = parseDateOnly(input.purchaseDate);
    } catch {
      return reply.code(400).send({ error: 'INVALID_DATE' });
    }
    const bill = await app.prisma.bill.create({
      data: {
        userId,
        description: input.description,
        kind: input.kind,
        amount: new Prisma.Decimal(input.amount),
        dueDate,
        ...(purchaseDate ? { purchaseDate } : {}),
      },
    });
    return reply
      .code(201)
      .send(serializeBill({ ...bill, paymentTransaction: null, plannedAccount: null }));
  });

  app.post('/installments', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const input = parseInput(installmentPlanSchema, request.body, reply);
    if (input === null) return;

    let amounts: Prisma.Decimal[];
    const purchaseDateText = input.purchaseDate ?? todayDateOnly();
    const firstDueDateText = input.firstDueDate ?? purchaseDateText;
    let purchaseDate: Date;
    try {
      purchaseDate = parseDateOnly(purchaseDateText);
      parseDateOnly(firstDueDateText);
      amounts = splitInstallments(input.totalAmount, input.installmentCount);
    } catch {
      return reply.code(400).send({ error: 'INVALID_INSTALLMENTS' });
    }

    const account = input.accountId
      ? await app.prisma.account.findFirst({
          where: { id: input.accountId, userId },
          select: { id: true, name: true },
        })
      : null;
    if (input.target === 'ACCOUNT' && account === null)
      return reply.code(404).send({ error: 'ACCOUNT_NOT_FOUND' });

    const firstMonth = firstDueDateText.slice(0, 7);
    const dueDay = Number(firstDueDateText.slice(8, 10));
    const installmentGroupId = randomUUID();
    const installments = amounts.map((amount, index) => {
      const dueDate =
        index === 0 ? firstDueDateText : dueDateForInvoice(shiftMonth(firstMonth, index), dueDay);
      return {
        userId,
        kind: input.target === 'BOLETO' ? ('BOLETO' as const) : ('OTHER' as const),
        description: `Parcela ${index + 1}/${input.installmentCount} de ${input.description}`,
        amount,
        dueDate: parseDateOnly(dueDate),
        purchaseDate,
        installmentGroupId,
        installmentNumber: index + 1,
        plannedAccountId: account?.id ?? null,
      };
    });

    await app.prisma.bill.createMany({ data: installments });
    return reply.code(201).send({
      purchaseDate: purchaseDateText,
      firstDueDate: firstDueDateText,
      target: input.target,
      accountName: account?.name ?? null,
      installments: installments.map((item) => ({
        description: item.description,
        amount: item.amount.toFixed(2),
        dueDate: item.dueDate.toISOString().slice(0, 10),
      })),
    });
  });

  app.put('/:id', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(idSchema, request.params, reply);
    const input = parseInput(billSchema, request.body, reply);
    if (params === null || input === null) return;
    const existing = await app.prisma.bill.findFirst({
      where: { id: params.id, userId },
      include: { plannedAccount: true },
    });
    if (existing === null) return reply.code(404).send({ error: 'BILL_NOT_FOUND' });
    if (existing.paidAt !== null) return reply.code(409).send({ error: 'BILL_ALREADY_PAID' });
    if (existing.installmentGroupId && input.kind !== existing.kind)
      return reply.code(409).send({ error: 'INSTALLMENT_TARGET_LOCKED' });
    let dueDate: Date;
    let purchaseDate: Date | undefined;
    try {
      dueDate = parseDateOnly(input.dueDate);
      if (input.purchaseDate) purchaseDate = parseDateOnly(input.purchaseDate);
    } catch {
      return reply.code(400).send({ error: 'INVALID_DATE' });
    }
    const bill = await app.prisma.bill.update({
      where: { id: existing.id },
      data: {
        description: input.description,
        kind: input.kind,
        amount: new Prisma.Decimal(input.amount),
        dueDate,
        ...(purchaseDate ? { purchaseDate } : {}),
      },
    });
    return serializeBill({
      ...bill,
      paymentTransaction: null,
      plannedAccount: existing.plannedAccount,
    });
  });

  app.delete('/:id', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(idSchema, request.params, reply);
    if (params === null) return;
    const bill = await app.prisma.bill.findFirst({ where: { id: params.id, userId } });
    if (bill === null) return reply.code(404).send({ error: 'BILL_NOT_FOUND' });
    if (bill.paidAt !== null) return reply.code(409).send({ error: 'BILL_ALREADY_PAID' });
    await app.prisma.bill.delete({ where: { id: bill.id } });
    return reply.code(204).send();
  });

  app.post('/:id/pay', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(idSchema, request.params, reply);
    const input = parseInput(paySchema, request.body, reply);
    if (params === null || input === null) return;
    const [bill, account] = await Promise.all([
      app.prisma.bill.findFirst({ where: { id: params.id, userId } }),
      app.prisma.account.findFirst({ where: { id: input.accountId, userId } }),
    ]);
    if (bill === null) return reply.code(404).send({ error: 'BILL_NOT_FOUND' });
    if (account === null) return reply.code(404).send({ error: 'ACCOUNT_NOT_FOUND' });
    if (bill.plannedAccountId && bill.plannedAccountId !== account.id)
      return reply.code(409).send({ error: 'PLAN_ACCOUNT_MISMATCH' });
    if (bill.paidAt !== null) return reply.code(409).send({ error: 'BILL_ALREADY_PAID' });
    try {
      const paid = await app.prisma.$transaction(async (tx) => {
        const updated = await tx.bill.updateMany({
          where: { id: bill.id, userId, paidAt: null },
          data: { paidAt: new Date() },
        });
        if (updated.count !== 1) throw new Error('BILL_ALREADY_PAID');
        const transaction = await tx.transaction.create({
          data: {
            userId,
            accountId: account.id,
            type: 'EXPENSE',
            description: bill.description,
            amount: bill.amount,
          },
        });
        return tx.bill.update({
          where: { id: bill.id },
          data: { paymentTransactionId: transaction.id },
          include: { paymentTransaction: { include: { account: true } }, plannedAccount: true },
        });
      });
      return serializeBill(paid);
    } catch (error) {
      if (error instanceof Error && error.message === 'BILL_ALREADY_PAID')
        return reply.code(409).send({ error: 'BILL_ALREADY_PAID' });
      throw error;
    }
  });
};

export default billsRoutes;
