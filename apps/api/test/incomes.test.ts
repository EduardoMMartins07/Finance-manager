import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '../src/generated/prisma/client.js';
import incomesRoutes from '../src/routes/incomes.js';
import accountsRoutes from '../src/routes/accounts.js';
import { api as webApi } from '../../web/src/api.js';

const userId = '11111111-1111-4111-8111-111111111111';
const incomeId = '22222222-2222-4222-8222-222222222222';
const accountId = '33333333-3333-4333-8333-333333333333';
const body = {
  description: 'Salário',
  amount: '2000.50',
  date: '2026-12-31',
  occurredAt: '2026-12-31T15:00:00.000Z',
  isRecurring: true,
  accountId: null,
};

async function appWithPrisma(prisma: unknown) {
  const app = Fastify();
  app.decorate('prisma', prisma as FastifyInstance['prisma']);
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  await app.register(incomesRoutes, { prefix: '/incomes' });
  return app;
}

test('cliente web cadastra uma entrada recorrente com descrição, valor, data e sem conta', async (context) => {
  let saved: Record<string, unknown> | null = null;
  const app = await appWithPrisma({
    transaction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        saved = data;
        return { id: incomeId };
      },
    },
  });
  const mock = context.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(new URL(String(input), 'http://localhost'), options);
    const response = await app.inject({
      method: 'POST',
      url: new URL(request.url).pathname.replace(/^\/api/, ''),
      headers: Object.fromEntries(request.headers),
      payload: await request.text(),
    });
    return new Response(response.body, { status: response.statusCode });
  });
  try {
    assert.equal((await webApi.createIncome(body)).id, incomeId);
    assert.deepEqual(saved, {
      userId,
      type: 'INCOME',
      description: 'Salário',
      amount: new Prisma.Decimal('2000.50'),
      occurredAt: new Date(body.occurredAt),
      isRecurring: true,
      recurrenceDay: 31,
      accountId: null,
    });
  } finally {
    mock.mock.restore();
    await app.close();
  }
});

test('edição permite alterar valor, data, descrição e desmarcar recorrência da entrada do usuário', async () => {
  let updated = false;
  const app = await appWithPrisma({
    transaction: {
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        assert.deepEqual(where, { id: incomeId, userId, type: 'INCOME' });
        assert.deepEqual(data, {
          description: 'Freelance',
          amount: new Prisma.Decimal('750.25'),
          occurredAt: new Date('2026-12-15T15:00:00Z'),
          isRecurring: false,
          recurrenceDay: 15,
          accountId: null,
        });
        updated = true;
        return { count: 1 };
      },
    },
  });
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/incomes/${incomeId}`,
      payload: {
        ...body,
        description: 'Freelance',
        amount: '750.25',
        date: '2026-12-15',
        occurredAt: '2026-12-15T15:00:00Z',
        isRecurring: false,
      },
    });
    assert.equal(response.statusCode, 204);
    assert.ok(updated);
  } finally {
    await app.close();
  }
});

test('editar ou excluir não pode alcançar saídas ou entradas de outro usuário', async () => {
  const missing = async ({ where }: { where: Record<string, unknown> }) => {
    assert.deepEqual(where, { id: incomeId, userId, type: 'INCOME' });
    return { count: 0 };
  };
  const app = await appWithPrisma({ transaction: { updateMany: missing, deleteMany: missing } });
  try {
    for (const method of ['PUT', 'DELETE'] as const) {
      const response = await app.inject({
        method,
        url: `/incomes/${incomeId}`,
        ...(method === 'PUT' ? { payload: body } : {}),
      });
      assert.equal(response.statusCode, 404);
      assert.equal(response.json().error, 'INCOME_NOT_FOUND');
    }
  } finally {
    await app.close();
  }
});

test('previsão recorrente respeita fim do mês e leituras repetidas não criam novos recebimentos', async () => {
  let reads = 0;
  const app = await appWithPrisma({
    transaction: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.equal(where.type, 'INCOME');
        assert.deepEqual(where.OR, [
          {
            occurredAt: {
              gte: new Date('2027-02-01T03:00:00Z'),
              lt: new Date('2027-03-01T03:00:00Z'),
            },
          },
          { isRecurring: true, occurredAt: { lt: new Date('2027-02-01T03:00:00Z') } },
        ]);
        reads++;
        return [
          {
            id: incomeId,
            description: 'Salário',
            amount: new Prisma.Decimal('2000.50'),
            occurredAt: new Date(body.occurredAt),
            accountId: null,
            isRecurring: true,
            recurrenceDay: 31,
          },
          {
            id: 'one-off',
            description: 'Extra',
            amount: new Prisma.Decimal(100),
            occurredAt: new Date('2027-02-05T15:00:00Z'),
            accountId: null,
            isRecurring: false,
            recurrenceDay: 5,
          },
        ];
      },
    },
  });
  try {
    const url = '/incomes?month=2027-02&from=2027-02-01T03:00:00Z&to=2027-03-01T03:00:00Z';
    for (let i = 0; i < 2; i++) {
      const response = await app.inject({ method: 'GET', url });
      assert.equal(response.statusCode, 200);
      const items = response.json();
      assert.equal(items.length, 2);
      assert.equal(items[0].occurrenceDate, '2027-02-28');
      assert.equal(items[0].isProjection, true);
      assert.equal(items[1].isProjection, false);
    }
    assert.equal(reads, 2);
  } finally {
    await app.close();
  }
});

test('conta de outro usuário e datas ou valores inválidos são rejeitados antes de gravar', async () => {
  const app = await appWithPrisma({
    account: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { id: accountId, userId });
        return null;
      },
    },
  });
  try {
    const accountResponse = await app.inject({
      method: 'POST',
      url: '/incomes',
      payload: { ...body, accountId },
    });
    assert.equal(accountResponse.statusCode, 404);
    for (const patch of [
      { amount: '0' },
      { amount: '-1' },
      { description: '' },
      { date: '2027-02-30' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/incomes',
        payload: { ...body, ...patch },
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});

test('entrada com data futura entra na previsão, mas não aumenta o saldo bancário atual', async () => {
  const now = Date.now();
  const entries = [
    { type: 'INCOME', amount: 500, occurredAt: new Date(now - 86400000) },
    { type: 'INCOME', amount: 1000, occurredAt: new Date(now + 86400000) },
    { type: 'EXPENSE', amount: 50, occurredAt: new Date(now - 86400000) },
  ];
  const app = Fastify();
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  app.decorate('prisma', {
    account: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { userId });
        return [{ id: accountId, name: 'Conta', openingBalance: new Prisma.Decimal(100) }];
      },
    },
    transaction: {
      groupBy: async ({
        where,
      }: {
        where: { accountId: unknown; OR: [{ type: string }, { occurredAt: { lte: Date } }] };
      }) => {
        assert.deepEqual(where.accountId, { in: [accountId] });
        assert.equal(where.OR[0].type, 'EXPENSE');
        const cutoff = where.OR[1].occurredAt.lte;
        const filtered = entries.filter(
          (item) => item.type === 'EXPENSE' || item.occurredAt <= cutoff,
        );
        return ['INCOME', 'EXPENSE'].map((type) => ({
          accountId,
          type,
          _sum: {
            amount: new Prisma.Decimal(
              filtered
                .filter((item) => item.type === type)
                .reduce((total, item) => total + item.amount, 0),
            ),
          },
        }));
      },
    },
  } as unknown as FastifyInstance['prisma']);
  app.register(accountsRoutes, { prefix: '/accounts' });
  try {
    const response = await app.inject({ method: 'GET', url: '/accounts' });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json()[0].currentBalance, '550.00');
  } finally {
    await app.close();
  }
});
