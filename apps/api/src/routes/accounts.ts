import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseInput, requireUserId } from '../utils/validation.js';

const decimalPattern = /^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;

const createAccountSchema = z.object({
  name: z.string().trim().min(1).max(100),
  openingBalance: z.string().trim().regex(decimalPattern).default('0'),
});

const accountsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const accounts = await app.prisma.account.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });

    const totals = await app.prisma.transaction.groupBy({
      by: ['accountId', 'type'],
      where: {
        accountId: { in: accounts.map((account) => account.id) },
        // Future income belongs in forecasts until its entry date.
        OR: [{ type: 'EXPENSE' }, { occurredAt: { lte: new Date() } }],
      },
      _sum: { amount: true },
    });

    const totalsByAccount = new Map<string, { income: Prisma.Decimal; expense: Prisma.Decimal }>();

    for (const total of totals) {
      if (total.accountId === null) continue;
      const accountTotals = totalsByAccount.get(total.accountId) ?? {
        income: new Prisma.Decimal(0),
        expense: new Prisma.Decimal(0),
      };

      const amount = total._sum.amount ?? new Prisma.Decimal(0);
      if (total.type === 'INCOME') accountTotals.income = amount;
      if (total.type === 'EXPENSE') accountTotals.expense = amount;
      totalsByAccount.set(total.accountId, accountTotals);
    }

    return accounts.map((account) => {
      const total = totalsByAccount.get(account.id) ?? {
        income: new Prisma.Decimal(0),
        expense: new Prisma.Decimal(0),
      };

      return {
        id: account.id,
        name: account.name,
        openingBalance: account.openingBalance.toFixed(2),
        currentBalance: account.openingBalance.add(total.income).minus(total.expense).toFixed(2),
      };
    });
  });

  app.post('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const input = parseInput(createAccountSchema, request.body, reply);
    if (input === null) return;

    let account;
    try {
      account = await app.prisma.account.create({
        data: {
          userId,
          name: input.name,
          openingBalance: new Prisma.Decimal(input.openingBalance),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return reply.code(409).send({ error: 'ACCOUNT_NAME_ALREADY_EXISTS' });
      }
      throw error;
    }

    return reply.code(201).send({
      id: account.id,
      name: account.name,
      openingBalance: account.openingBalance.toFixed(2),
      currentBalance: account.openingBalance.toFixed(2),
    });
  });
};

export default accountsRoutes;
