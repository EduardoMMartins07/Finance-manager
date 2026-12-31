import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  datePattern,
  dueDateForInvoice,
  monthPattern,
  parseDateOnly,
  positiveDecimalPattern,
} from '../utils/billing.js';
import { parseInput, requireUserId } from '../utils/validation.js';

const querySchema = z
  .object({
    month: z.string().regex(monthPattern),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((value) => new Date(value.from) < new Date(value.to));
const idSchema = z.object({ id: z.string().uuid() });
const incomeSchema = z.object({
  description: z.string().trim().min(1).max(200),
  amount: z
    .string()
    .trim()
    .regex(positiveDecimalPattern)
    .refine((value) => /[1-9]/.test(value)),
  date: z.string().regex(datePattern),
  occurredAt: z.iso.datetime({ offset: true }),
  isRecurring: z.boolean(),
  accountId: z.string().uuid().nullable(),
});

const incomesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const query = parseInput(querySchema, request.query, reply);
    if (!query) return;
    const from = new Date(query.from);
    const to = new Date(query.to);
    const items = await app.prisma.transaction.findMany({
      where: {
        userId,
        type: 'INCOME',
        OR: [
          { occurredAt: { gte: from, lt: to } },
          { isRecurring: true, occurredAt: { lt: from } },
        ],
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    });
    return items.map((item) => {
      const isProjection = item.occurredAt < from;
      return {
        id: item.id,
        description: item.description,
        amount: item.amount.toFixed(2),
        occurredAt: item.occurredAt.toISOString(),
        accountId: item.accountId,
        isRecurring: item.isRecurring,
        isProjection,
        occurrenceDate: isProjection
          ? dueDateForInvoice(query.month, item.recurrenceDay ?? item.occurredAt.getUTCDate())
          : item.occurredAt.toISOString(),
      };
    });
  });

  for (const method of ['POST', 'PUT'] as const) {
    app.route({
      method,
      url: method === 'POST' ? '/' : '/:id',
      handler: async (request, reply) => {
        const userId = requireUserId(request.userId, reply);
        if (userId === null) return;
        const input = parseInput(incomeSchema, request.body, reply);
        const params = method === 'PUT' ? parseInput(idSchema, request.params, reply) : null;
        if (!input || (method === 'PUT' && !params)) return;
        let date: Date;
        try {
          date = parseDateOnly(input.date);
        } catch {
          return reply.code(400).send({ error: 'INVALID_DATE' });
        }
        if (input.accountId) {
          const account = await app.prisma.account.findFirst({
            where: { id: input.accountId, userId },
            select: { id: true },
          });
          if (!account) return reply.code(404).send({ error: 'ACCOUNT_NOT_FOUND' });
        }
        const data = {
          description: input.description,
          amount: new Prisma.Decimal(input.amount),
          occurredAt: new Date(input.occurredAt),
          isRecurring: input.isRecurring,
          recurrenceDay: date.getUTCDate(),
          accountId: input.accountId,
        };
        if (params) {
          const result = await app.prisma.transaction.updateMany({
            where: { id: params.id, userId, type: 'INCOME' },
            data,
          });
          if (!result.count) return reply.code(404).send({ error: 'INCOME_NOT_FOUND' });
          return reply.code(204).send();
        }
        const income = await app.prisma.transaction.create({
          data: { ...data, userId, type: 'INCOME' },
        });
        return reply.code(201).send({ id: income.id });
      },
    });
  }

  app.delete('/:id', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(idSchema, request.params, reply);
    if (!params) return;
    const result = await app.prisma.transaction.deleteMany({
      where: { id: params.id, userId, type: 'INCOME' },
    });
    if (!result.count) return reply.code(404).send({ error: 'INCOME_NOT_FOUND' });
    return reply.code(204).send();
  });
};

export default incomesRoutes;
