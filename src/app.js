import Fastify from 'fastify';
import { prisma } from './infrastructure/database/prisma.js';

export const buildApp = () => {
  const app = Fastify({
    logger: true,
  });

  app.decorate('prisma', prisma);

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  app.get('/', async () => {
    return {
      message: 'API funcionando',
    };
  });

  return app;
};
