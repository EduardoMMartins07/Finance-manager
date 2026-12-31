import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { monthPattern, positiveDecimalPattern, splitInstallments } from '../utils/billing.js';
import { parseInput, requireUserId } from '../utils/validation.js';

const listSchema = z.object({ month: z.string().regex(monthPattern) });
const idSchema = z.object({ id: z.string().uuid() });
const createSchema = z.object({
  description: z.string().trim().min(1).max(170),
  source: z.string().trim().max(80).optional(),
  totalAmount: z
    .string()
    .trim()
    .regex(positiveDecimalPattern)
    .refine((value) => /[1-9]/.test(value)),
  startMonth: z.string().regex(monthPattern),
  installmentCount: z.number().int().min(1).max(36),
});

function monthOffset(startMonth: string, month: string): number {
  return (
    (Number(month.slice(0, 4)) - Number(startMonth.slice(0, 4))) * 12 +
    Number(month.slice(5, 7)) -
    Number(startMonth.slice(5, 7))
  );
}

const simulationsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const query = parseInput(listSchema, request.query, reply);
    if (query === null) return;

    const plans = await app.prisma.simulation.findMany({
      where: { userId, startMonth: { lte: query.month } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return plans.flatMap((plan) => {
      const offset = monthOffset(plan.startMonth, query.month);
      if (offset < 0 || offset >= plan.installmentCount) return [];
      const amounts = splitInstallments(plan.totalAmount.toFixed(2), plan.installmentCount);
      return [
        {
          id: plan.id,
          description: plan.description,
          source: plan.source,
          month: query.month,
          installmentNumber: offset + 1,
          installmentCount: plan.installmentCount,
          amount: amounts[offset]!.toFixed(2),
        },
      ];
    });
  });

  app.post('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const input = parseInput(createSchema, request.body, reply);
    if (input === null) return;

    try {
      splitInstallments(input.totalAmount, input.installmentCount);
    } catch {
      return reply.code(400).send({ error: 'INVALID_INSTALLMENTS' });
    }

    const plan = await app.prisma.simulation.create({
      data: {
        userId,
        description: input.description,
        source: input.source || null,
        totalAmount: new Prisma.Decimal(input.totalAmount),
        startMonth: input.startMonth,
        installmentCount: input.installmentCount,
      },
    });

    return reply.code(201).send({
      id: plan.id,
      description: plan.description,
      source: plan.source,
      totalAmount: plan.totalAmount.toFixed(2),
      startMonth: plan.startMonth,
      installmentCount: plan.installmentCount,
    });
  });

  app.delete('/:id', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;
    const params = parseInput(idSchema, request.params, reply);
    if (params === null) return;

    const result = await app.prisma.simulation.deleteMany({
      where: { id: params.id, userId },
    });
    if (result.count === 0) return reply.code(404).send({ error: 'SIMULATION_NOT_FOUND' });
    return reply.code(204).send();
  });
};

export default simulationsRoutes;
