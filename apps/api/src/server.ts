import { buildApp } from './app.js';
import { env } from './config/env.js';

const app = buildApp();

try {
  const address = await app.listen({ host: env.HOST, port: env.PORT });
  app.log.info(`Server listening at ${address}`);
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
