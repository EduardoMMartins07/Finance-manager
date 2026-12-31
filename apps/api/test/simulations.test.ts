import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '../src/generated/prisma/client.js';
import simulationsRoutes from '../src/routes/simulations.js';

const userId = '11111111-1111-4111-8111-111111111111';
const planId = '22222222-2222-4222-8222-222222222222';

function appWithPrisma(prisma: unknown) {
  const app = Fastify();
  app.decorate('prisma', prisma as FastifyInstance['prisma']);
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  app.register(simulationsRoutes, { prefix: '/simulations' });
  return app;
}

test('simulações parceladas ficam salvas e aparecem apenas nos meses correspondentes', async () => {
  const plans: {
    id: string;
    userId: string;
    description: string;
    source: string | null;
    totalAmount: Prisma.Decimal;
    startMonth: string;
    installmentCount: number;
    createdAt: Date;
  }[] = [];
  const app = appWithPrisma({
    simulation: {
      create: async ({ data }: { data: (typeof plans)[number] }) => {
        const plan = { ...data, id: planId, createdAt: new Date() };
        plans.push(plan);
        return plan;
      },
      findMany: async ({ where }: { where: { userId: string; startMonth: { lte: string } } }) =>
        plans.filter(
          (plan) => plan.userId === where.userId && plan.startMonth <= where.startMonth.lte,
        ),
    },
  });

  try {
    const created = await app.inject({
      method: 'POST',
      url: '/simulations',
      payload: {
        description: 'Notebook',
        source: 'Cartão Nubank',
        totalAmount: '100.00',
        startMonth: '2027-01',
        installmentCount: 3,
      },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().id, planId);
    assert.equal(created.json().source, 'Cartão Nubank');

    for (const [month, number, amount] of [
      ['2027-01', 1, '33.34'],
      ['2027-02', 2, '33.33'],
      ['2027-03', 3, '33.33'],
    ] as const) {
      const response = await app.inject({ method: 'GET', url: `/simulations?month=${month}` });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), [
        {
          id: planId,
          description: 'Notebook',
          source: 'Cartão Nubank',
          month,
          installmentNumber: number,
          installmentCount: 3,
          amount,
        },
      ]);
    }

    for (const month of ['2026-12', '2027-04']) {
      const response = await app.inject({ method: 'GET', url: `/simulations?month=${month}` });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), []);
    }
  } finally {
    await app.close();
  }
});

test('simulação não aceita parcelas menores que um centavo nem descrição vazia', async () => {
  const app = appWithPrisma({});
  try {
    const amount = await app.inject({
      method: 'POST',
      url: '/simulations',
      payload: {
        description: 'Compra',
        totalAmount: '0.01',
        startMonth: '2027-01',
        installmentCount: 2,
      },
    });
    assert.equal(amount.statusCode, 400);
    assert.equal(amount.json().error, 'INVALID_INSTALLMENTS');

    const description = await app.inject({
      method: 'POST',
      url: '/simulations',
      payload: {
        description: ' ',
        totalAmount: '30.00',
        startMonth: '2027-01',
        installmentCount: 2,
      },
    });
    assert.equal(description.statusCode, 400);
    assert.equal(description.json().error, 'VALIDATION_ERROR');
  } finally {
    await app.close();
  }
});

test('remoção da simulação fica limitada ao usuário atual', async () => {
  let deletedWhere: unknown;
  const app = appWithPrisma({
    simulation: {
      deleteMany: async ({ where }: { where: unknown }) => {
        deletedWhere = where;
        return { count: 1 };
      },
    },
  });

  try {
    const response = await app.inject({ method: 'DELETE', url: `/simulations/${planId}` });
    assert.equal(response.statusCode, 204);
    assert.deepEqual(deletedWhere, { id: planId, userId });
  } finally {
    await app.close();
  }
});
