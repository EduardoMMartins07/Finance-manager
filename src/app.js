import Fastify from 'fastify';
import { prisma } from './infrastructure/database/prisma.js';
import { financialSpaceRoutes } from './modules/financial-space/routes/financial-space-routes.js';

export const buildApp = () => {
  const app = Fastify({
    logger: true,
  });

  app.decorate('prisma', prisma);

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  app.register(financialSpaceRoutes);

  app.get('/', async () => {
    return {
      message: 'API funcionando',
    };
  });

  return app;
};
