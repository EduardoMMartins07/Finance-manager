import { Prisma } from '../generated/prisma/client.js';
import type { TransactionType } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseInput, requireUserId } from '../utils/validation.js';

const positiveDecimalPattern = /^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;

const positiveAmountSchema = z
  .string()
  .trim()
  .regex(positiveDecimalPattern)
  .refine((value) => /[1-9]/.test(value), 'O valor deve ser maior que zero.');

const createTransactionSchema = z
  .object({
    accountId: z.string().uuid().optional(),
    type: z.enum(['INCOME', 'EXPENSE']),
    description: z.string().trim().min(1).max(200),
    amount: positiveAmountSchema,
    occurredAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((input) => input.type === 'INCOME' || input.accountId !== undefined, {
    path: ['accountId'],
    message: 'Informe a conta para registrar uma saída à vista.',
  });

const listTransactionsSchema = z
  .object({
    accountId: z.string().uuid().optional(),
    type: z.enum(['INCOME', 'EXPENSE']).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    message: 'A data final deve ser igual ou posterior à data inicial.',
  });

const transactionsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const query = parseInput(listTransactionsSchema, request.query, reply);
    if (query === null) return;

    const where: Prisma.TransactionWhereInput = {
      userId,
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(query.type ? { type: query.type as TransactionType } : {}),
      ...(query.from || query.to
        ? {
            occurredAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
    };

    const transactions = await app.prisma.transaction.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
    });

    return transactions.map((transaction) => ({
      id: transaction.id,
      accountId: transaction.accountId,
      type: transaction.type,
      description: transaction.description,
      amount: transaction.amount.toFixed(2),
      occurredAt: transaction.occurredAt.toISOString(),
    }));
  });

  app.post('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const input = parseInput(createTransactionSchema, request.body, reply);
    if (input === null) return;

    const account = input.accountId
      ? await app.prisma.account.findFirst({
          where: { id: input.accountId, userId },
          select: { id: true },
        })
      : null;

    if (input.accountId && account === null) {
      return reply.code(404).send({ error: 'ACCOUNT_NOT_FOUND' });
    }

    const transaction = await app.prisma.transaction.create({
      data: {
        userId,
        ...(account ? { accountId: account.id } : {}),
        type: input.type,
        description: input.description,
        amount: new Prisma.Decimal(input.amount),
        ...(input.occurredAt ? { occurredAt: new Date(input.occurredAt) } : {}),
      },
    });

    return reply.code(201).send({
      id: transaction.id,
      accountId: transaction.accountId,
      type: transaction.type,
      description: transaction.description,
      amount: transaction.amount.toFixed(2),
      occurredAt: transaction.occurredAt.toISOString(),
    });
  });
};

export default transactionsRoutes;
