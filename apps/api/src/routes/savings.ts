import { Prisma } from '../generated/prisma/client.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseInput, requireUserId } from '../utils/validation.js';

const savedAmountSchema = z.object({
  amount: z
    .string()
    .trim()
    .regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/),
});

const savingsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const user = await app.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { savedAmount: true },
    });

    return { savedAmount: user.savedAmount.toFixed(2) };
  });

  app.put('/', async (request, reply) => {
    const userId = requireUserId(request.userId, reply);
    if (userId === null) return;

    const input = parseInput(savedAmountSchema, request.body, reply);
    if (input === null) return;

    const user = await app.prisma.user.update({
      where: { id: userId },
      data: { savedAmount: new Prisma.Decimal(input.amount) },
      select: { savedAmount: true },
    });

    return { savedAmount: user.savedAmount.toFixed(2) };
  });
};

export default savingsRoutes;
