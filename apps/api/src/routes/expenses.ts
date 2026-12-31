import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  datePattern,
  dueDateForInvoice,
  invoiceMonthForPurchase,
  monthDateRange,
  monthPattern,
  parseDateOnly,
  positiveDecimalPattern,
  shiftMonth,
  splitInstallments,
} from '../utils/billing.js';
import { changeExpenseOrigin } from '../utils/expense-origin.js';
import { parseInput, requireUserId } from '../utils/validation.js';

const querySchema = z
  .object({
    month: z.string().regex(monthPattern),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((input) => new Date(input.from) < new Date(input.to));
const paramsSchema = z.object({
  kind: z.enum(['DIRECT', 'BILL', 'PLAN', 'CARD']),
  id: z.string().uuid(),
});
const originSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ACCOUNT'), accountId: z.string().uuid() }).strict(),
  z.object({ type: z.literal('BOLETO') }).strict(),
  z.object({ type: z.literal('CARD'), cardId: z.string().uuid() }).strict(),
]);
const editSchema = z.object({
  description: z.string().trim().min(1).max(170),
  amount: z
    .string()
    .trim()
    .regex(positiveDecimalPattern)
    .refine((value) => /[1-9]/.test(value)),
  installmentCount: z.number().int().min(1).max(36),
  date: z.union([z.string().regex(datePattern), z.iso.datetime({ offset: true })]).optional(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  origin: originSchema.optional(),
});

const sum = (items: { amount: Prisma.Decimal }[]) =>
  items.reduce((total, item) => total.plus(item.amount), new Prisma.Decimal(0)).toFixed(2);

const expensesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const query = parseInput(querySchema, request.query, reply);
    if (query === null) return;
    const range = monthDateRange(query.month);
    const [direct, bills, purchases] = await Promise.all([
      app.prisma.transaction.findMany({
        where: {
          userId,
          type: 'EXPENSE',
          occurredAt: { gte: new Date(query.from), lt: new Date(query.to) },
          cardInvoicePayment: { is: null },
          billPayment: { is: null },
        },
        include: { account: true },
      }),
      app.prisma.bill.findMany({
        where: { userId, dueDate: { gte: range.from, lt: range.to } },
        include: { plannedAccount: true },
      }),
      app.prisma.cardPurchase.findMany({
        where: { card: { userId }, installments: { some: { invoiceMonth: query.month } } },
        include: { installments: { orderBy: { number: 'asc' } }, card: true },
      }),
    ]);
    const groupIds = [
      ...new Set(
        bills.flatMap((bill) => (bill.installmentGroupId ? [bill.installmentGroupId] : [])),
      ),
    ];
    const [planBills, payments] = await Promise.all([
      groupIds.length
        ? app.prisma.bill.findMany({
            where: { userId, installmentGroupId: { in: groupIds } },
            orderBy: { installmentNumber: 'asc' },
          })
        : [],
      purchases.length
        ? app.prisma.cardInvoicePayment.findMany({
            where: {
              cardId: { in: purchases.map((purchase) => purchase.cardId) },
              card: { userId },
            },
            select: { cardId: true, invoiceMonth: true },
          })
        : [],
    ]);
    const seenGroups = new Set<string>();
    const items = [
      ...direct.map((item) => ({
        id: item.id,
        kind: 'DIRECT',
        description: item.description,
        amount: item.amount.toFixed(2),
        monthAmount: item.amount.toFixed(2),
        installmentCount: 1,
        minimumInstallments: 1,
        date: item.occurredAt.toISOString(),
        purchaseDate: item.occurredAt.toISOString(),
        originType: 'ACCOUNT',
        accountId: item.accountId,
        cardId: null,
        paymentLabel: 'Pix / conta',
        sourceName: item.account?.name ?? null,
        lockedReason: null,
      })),
      ...bills.flatMap((bill) => {
        const groupId = bill.installmentGroupId;
        if (groupId && seenGroups.has(groupId)) return [];
        if (groupId) seenGroups.add(groupId);
        const group = groupId
          ? planBills.filter((item) => item.installmentGroupId === groupId)
          : [bill];
        const first = group[0] ?? bill;
        return [
          {
            id: groupId ?? bill.id,
            kind: groupId ? 'PLAN' : 'BILL',
            description: groupId
              ? first.description.replace(/^Parcela \d+\/\d+ de /, '')
              : first.description,
            amount: sum(group),
            monthAmount: sum(
              group.filter((item) => item.dueDate >= range.from && item.dueDate < range.to),
            ),
            installmentCount: group.length,
            minimumInstallments: 1,
            date: (first.purchaseDate ?? first.dueDate).toISOString().slice(0, 10),
            purchaseDate: first.purchaseDate?.toISOString().slice(0, 10) ?? null,
            originType: bill.kind === 'BOLETO' ? 'BOLETO' : 'ACCOUNT',
            accountId: bill.plannedAccountId,
            cardId: null,
            paymentLabel: bill.kind === 'BOLETO' ? 'Boleto' : 'Conta',
            sourceName: bill.plannedAccount?.name ?? null,
            lockedReason: group.some((item) => item.paidAt !== null)
              ? 'Há parcelas pagas neste gasto.'
              : null,
          },
        ];
      }),
      ...purchases.map((purchase) => ({
        id: purchase.id,
        kind: 'CARD',
        description: purchase.description,
        amount: purchase.totalAmount.toFixed(2),
        monthAmount: sum(purchase.installments.filter((item) => item.invoiceMonth === query.month)),
        installmentCount: purchase.installmentCount,
        minimumInstallments: purchase.installments[0]?.number ?? 1,
        date: purchase.purchasedAt.toISOString().slice(0, 10),
        purchaseDate: purchase.purchasedAt.toISOString().slice(0, 10),
        originType: 'CARD',
        accountId: null,
        cardId: purchase.cardId,
        paymentLabel: 'Cartão',
        sourceName: purchase.card.name,
        lockedReason: payments.some(
          (payment) =>
            payment.cardId === purchase.cardId &&
            purchase.installments.some((item) => item.invoiceMonth === payment.invoiceMonth),
        )
          ? 'Há faturas pagas nesta compra.'
          : null,
      })),
    ];
    return items.sort(
      (a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id),
    );
  });

  // Read, validate and mutate together so paid records cannot be partially rewritten.
  for (const method of ['PUT', 'DELETE'] as const) {
    app.route({
      method,
      url: '/:kind/:id',
      handler: async (request, reply) => {
        const userId = requireUserId(request.userId, reply);
        if (userId === null) return;
        const params = parseInput(paramsSchema, request.params, reply);
        const input = method === 'PUT' ? parseInput(editSchema, request.body, reply) : null;
        if (params === null || (method === 'PUT' && input === null)) return;
        try {
          const purchaseDate = input?.date
            ? params.kind === 'DIRECT' && input.date.length > 10
              ? new Date(input.date)
              : parseDateOnly(input.date)
            : null;
          await app.prisma.$transaction(
            async (tx) => {
              if (input?.origin) {
                await changeExpenseOrigin(tx, userId, params.kind, params.id, {
                  ...input,
                  origin: input.origin,
                });
                return;
              }
              if (params.kind === 'DIRECT') {
                const where: Prisma.TransactionWhereInput = {
                  id: params.id,
                  userId,
                  type: 'EXPENSE',
                  cardInvoicePayment: { is: null },
                  billPayment: { is: null },
                };
                if (input && input.installmentCount > 1) {
                  // A plan uses calendar dates. Require the day chosen in the form,
                  // rather than deriving it from a timestamp in the server's timezone.
                  if (!input.date || input.date.length !== 10) throw new Error('INVALID_DATE');
                  const startDate = parseDateOnly(input.date);
                  const amounts = splitInstallments(input.amount, input.installmentCount);
                  const firstMonth = input.date.slice(0, 7);
                  const existing = await tx.transaction.findFirst({ where });
                  if (!existing) throw new Error('EXPENSE_NOT_FOUND');
                  if (!existing.accountId) throw new Error('ACCOUNT_NOT_FOUND');
                  const deleted = await tx.transaction.deleteMany({ where });
                  if (deleted.count !== 1) throw new Error('EXPENSE_NOT_FOUND');
                  const installmentGroupId = randomUUID();
                  await tx.bill.createMany({
                    data: amounts.map((amount, index) => ({
                      userId,
                      kind: 'OTHER',
                      description: `Parcela ${index + 1}/${input.installmentCount} de ${input.description}`,
                      amount,
                      dueDate: parseDateOnly(
                        dueDateForInvoice(shiftMonth(firstMonth, index), startDate.getUTCDate()),
                      ),
                      purchaseDate: startDate,
                      plannedAccountId: existing.accountId,
                      installmentGroupId,
                      installmentNumber: index + 1,
                    })),
                  });
                  return;
                }
                const result = input
                  ? await tx.transaction.updateMany({
                      where,
                      data: {
                        description: input.description,
                        amount: new Prisma.Decimal(input.amount),
                        ...(purchaseDate ? { occurredAt: purchaseDate } : {}),
                      },
                    })
                  : await tx.transaction.deleteMany({ where });
                if (!result.count) throw new Error('EXPENSE_NOT_FOUND');
                return;
              }
              if (params.kind === 'CARD') {
                const purchase = await tx.cardPurchase.findFirst({
                  where: { id: params.id, card: { userId } },
                  include: { installments: { orderBy: { number: 'asc' } }, card: true },
                });
                if (!purchase) throw new Error('EXPENSE_NOT_FOUND');
                const first = purchase.installments[0];
                if (!first) throw new Error('EXPENSE_NOT_FOUND');
                let schedule = purchase.installments.map((item) => ({
                  invoiceMonth: item.invoiceMonth,
                  number: item.number,
                  amount: item.amount,
                }));
                if (input) {
                  if (input.installmentCount < first.number)
                    throw new Error('INVALID_INSTALLMENTS');
                  const amounts = splitInstallments(input.amount, input.installmentCount);
                  // PDF imports may start mid-plan. Preserve that first recorded installment.
                  const origin =
                    input.date &&
                    purchaseDate &&
                    purchaseDate.getTime() !== purchase.purchasedAt.getTime()
                      ? invoiceMonthForPurchase(
                          input.date,
                          purchase.card.closingDay,
                          purchase.card.dueDay,
                        )
                      : shiftMonth(first.invoiceMonth, 1 - first.number);
                  schedule = amounts.flatMap((amount, index) =>
                    index + 1 < first.number
                      ? []
                      : [{ amount, number: index + 1, invoiceMonth: shiftMonth(origin, index) }],
                  );
                }
                const months = [
                  ...new Set([
                    ...schedule.map((item) => item.invoiceMonth),
                    ...purchase.installments.map((item) => item.invoiceMonth),
                  ]),
                ];
                const paid = await tx.cardInvoicePayment.findFirst({
                  where: { cardId: purchase.cardId, invoiceMonth: { in: months } },
                });
                if (paid) throw new Error('INVOICE_ALREADY_PAID');
                await tx.cardInstallment.deleteMany({ where: { purchaseId: purchase.id } });
                if (input) {
                  await tx.cardPurchase.update({
                    where: { id: purchase.id },
                    data: {
                      description: input.description,
                      totalAmount: new Prisma.Decimal(input.amount),
                      installmentCount: input.installmentCount,
                      ...(purchaseDate ? { purchasedAt: purchaseDate } : {}),
                      installments: { create: schedule },
                    },
                  });
                } else {
                  await tx.cardPurchase.delete({ where: { id: purchase.id } });
                }
                return;
              }
              const bills = await tx.bill.findMany({
                where: {
                  userId,
                  ...(params.kind === 'PLAN'
                    ? { installmentGroupId: params.id }
                    : { id: params.id, installmentGroupId: null }),
                },
                orderBy: [{ installmentNumber: 'asc' }, { dueDate: 'asc' }],
              });
              const first = bills[0];
              if (!first) throw new Error('EXPENSE_NOT_FOUND');
              if (bills.some((bill) => bill.paidAt !== null)) throw new Error('BILL_ALREADY_PAID');
              const deleted = await tx.bill.deleteMany({
                where: { userId, id: { in: bills.map((bill) => bill.id) }, paidAt: null },
              });
              if (deleted.count !== bills.length) throw new Error('BILL_ALREADY_PAID');
              if (input) {
                const amounts = splitInstallments(input.amount, input.installmentCount);
                const groupId =
                  first.installmentGroupId ?? (input.installmentCount > 1 ? randomUUID() : null);
                const originDate = first.dueDate.toISOString().slice(0, 10);
                const originMonth = originDate.slice(0, 7);
                const day = first.dueDate.getUTCDate();
                await tx.bill.createMany({
                  data: amounts.map((amount, index) => ({
                    // Keep a standalone bill's ID stable when its count stays at one.
                    ...(amounts.length === 1 && !groupId ? { id: first.id } : {}),
                    userId,
                    description:
                      amounts.length === 1
                        ? input.description
                        : `Parcela ${index + 1}/${amounts.length} de ${input.description}`,
                    kind: first.kind,
                    amount,
                    dueDate: parseDateOnly(dueDateForInvoice(shiftMonth(originMonth, index), day)),
                    purchaseDate: purchaseDate ?? first.purchaseDate,
                    plannedAccountId: first.plannedAccountId,
                    installmentGroupId: groupId,
                    installmentNumber: groupId ? index + 1 : null,
                  })),
                });
              }
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
          return reply.code(204).send();
        } catch (cause) {
          if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === 'P2034')
            return reply.code(409).send({ error: 'EXPENSE_CHANGED' });
          const code = cause instanceof Error ? cause.message : '';
          if (code === 'INVALID_DATE') return reply.code(400).send({ error: code });
          if (code === 'EXPENSE_NOT_FOUND') return reply.code(404).send({ error: code });
          if (code === 'CARD_NOT_FOUND') return reply.code(404).send({ error: code });
          if (code === 'PARTIAL_PURCHASE_ORIGIN_LOCKED')
            return reply.code(409).send({ error: code });
          if (code === 'ACCOUNT_NOT_FOUND') return reply.code(404).send({ error: code });
          if (['BILL_ALREADY_PAID', 'INVOICE_ALREADY_PAID'].includes(code))
            return reply.code(409).send({ error: code });
          if (['INVALID_INSTALLMENTS', 'AMOUNT_TOO_SMALL_FOR_INSTALLMENTS'].includes(code))
            return reply.code(400).send({ error: 'INVALID_INSTALLMENTS' });
          throw cause;
        }
      },
    });
  }
};

export default expensesRoutes;
