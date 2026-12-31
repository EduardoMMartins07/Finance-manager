import Fastify from 'fastify';
import accountsRoutes from './routes/accounts.js';
import cardsRoutes from './routes/cards.js';
import billsRoutes from './routes/bills.js';
import expensesRoutes from './routes/expenses.js';
import incomesRoutes from './routes/incomes.js';
import reportsRoutes from './routes/reports.js';
import savingsRoutes from './routes/savings.js';
import simulationsRoutes from './routes/simulations.js';
import transactionsRoutes from './routes/transactions.js';
import currentUserPlugin from './plugins/current-user.js';
import prismaPlugin from './plugins/prisma.js';

export function buildApp() {
  const app = Fastify({ logger: true });

  app.register(prismaPlugin);
  app.register(currentUserPlugin);

  app.get('/health', async () => {
    await app.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', database: 'ok' };
  });

  app.register(accountsRoutes, { prefix: '/accounts' });
  app.register(cardsRoutes, { prefix: '/cards' });
  app.register(billsRoutes, { prefix: '/bills' });
  app.register(expensesRoutes, { prefix: '/expenses' });
  app.register(incomesRoutes, { prefix: '/incomes' });
  app.register(reportsRoutes, { prefix: '/reports' });
  app.register(transactionsRoutes, { prefix: '/transactions' });
  app.register(savingsRoutes, { prefix: '/savings' });
  app.register(simulationsRoutes, { prefix: '/simulations' });

  return app;
}
