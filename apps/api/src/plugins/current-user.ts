import fp from 'fastify-plugin';
import { env } from '../config/env.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
  }
}

export default fp(
  async (app) => {
    if (env.NODE_ENV === 'production') {
      throw new Error('Authentication must be configured before running in production.');
    }

    app.decorateRequest('userId', null);

    await app.prisma.user.upsert({
      where: { id: env.DEV_USER_ID },
      create: { id: env.DEV_USER_ID, name: 'Usuário local' },
      update: {},
    });

    app.addHook('preHandler', async (request) => {
      request.userId = env.DEV_USER_ID;
    });
  },
  { name: 'current-user', dependencies: ['prisma'] },
);
