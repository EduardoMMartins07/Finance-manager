import Fastify from 'fastify';

export const buildApp = () => {
  const app = Fastify({
    logger: true,
  });

  app.get('/', async () => {
    return {
      message: 'API funcionando',
    };
  });

  return app;
};
