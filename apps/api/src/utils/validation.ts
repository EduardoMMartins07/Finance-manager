import type { FastifyReply } from 'fastify';
import type { ZodType } from 'zod';

export function parseInput<T>(schema: ZodType<T>, input: unknown, reply: FastifyReply): T | null {
  const result = schema.safeParse(input);

  if (!result.success) {
    reply.code(400).send({
      error: 'VALIDATION_ERROR',
      details: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return null;
  }

  return result.data;
}

export function requireUserId(userId: string | null, reply: FastifyReply): string | null {
  if (userId === null) {
    reply.code(401).send({ error: 'UNAUTHENTICATED' });
    return null;
  }

  return userId;
}
