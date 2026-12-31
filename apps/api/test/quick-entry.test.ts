import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '../src/generated/prisma/client.js';
import transactionsRoutes from '../src/routes/transactions.js';
import billsRoutes from '../src/routes/bills.js';
import { api as webApi } from '../../web/src/api.js';

const userId = '11111111-1111-4111-8111-111111111111';
const accountId = '33333333-3333-4333-8333-333333333333';

function appWithPrisma(prisma: unknown) {
  const app = Fastify();
  app.decorate('prisma', prisma as FastifyInstance['prisma']);
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  return app;
}

test('entrada sem conta é registrada para o usuário sem movimentar uma conta', async () => {
  let created: Record<string, unknown> | null = null;
  const app = appWithPrisma({
    account: {
      findFirst: async () => {
        throw new Error('A conta não deve ser consultada.');
      },
    },
    transaction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created = data;
        return {
          id: '22222222-2222-4222-8222-222222222222',
          accountId: null,
          type: data.type,
          description: data.description,
          amount: data.amount,
          occurredAt: data.occurredAt,
        };
      },
    },
  });
  app.register(transactionsRoutes, { prefix: '/transactions' });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/transactions',
      payload: {
        type: 'INCOME',
        description: 'Entrada de teste',
        amount: '123.45',
        occurredAt: '2026-12-29T12:00:00.000Z',
      },
    });

    assert.equal(response.statusCode, 201);
    assert.deepEqual(created, {
      userId,
      type: 'INCOME',
      description: 'Entrada de teste',
      amount: new Prisma.Decimal('123.45'),
      occurredAt: new Date('2026-12-29T12:00:00.000Z'),
    });
    assert.equal(response.json().accountId, null);
  } finally {
    await app.close();
  }
});

test('saída à vista exige uma conta', async () => {
  const app = appWithPrisma({});
  app.register(transactionsRoutes, { prefix: '/transactions' });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/transactions',
      payload: { type: 'EXPENSE', description: 'Compra', amount: '10.00' },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error, 'VALIDATION_ERROR');
  } finally {
    await app.close();
  }
});

test('parcelas respeitam a data da compra informada, com centavos e fim do mês exatos', async () => {
  let created: {
    description: string;
    amount: Prisma.Decimal;
    dueDate: Date;
    purchaseDate: Date;
    plannedAccountId: string | null;
    kind: 'OTHER' | 'BOLETO';
    userId: string;
  }[] = [];
  const app = appWithPrisma({
    account: { findFirst: async () => ({ id: accountId, name: 'Conta de teste' }) },
    bill: {
      createMany: async ({ data }: { data: typeof created }) => {
        created = data;
        return { count: data.length };
      },
    },
  });
  app.register(billsRoutes, { prefix: '/bills' });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/bills/installments',
      payload: {
        description: 'FullStackClub',
        totalAmount: '100.00',
        purchaseDate: '2026-01-31',
        installmentCount: 3,
        target: 'ACCOUNT',
        accountId,
      },
    });

    assert.equal(response.statusCode, 201);
    const purchaseDate = response.json().purchaseDate as string;
    assert.equal(purchaseDate, '2026-01-31');
    assert.equal(response.json().firstDueDate, '2026-01-31');
    const [year, month, day] = purchaseDate.split('-').map(Number) as [number, number, number];
    const dueDate = (offset: number) => {
      const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
      return new Date(Date.UTC(year, month - 1 + offset, Math.min(day, lastDay)))
        .toISOString()
        .slice(0, 10);
    };
    assert.deepEqual(
      created.map((item) => ({
        description: item.description,
        amount: item.amount.toFixed(2),
        dueDate: item.dueDate.toISOString().slice(0, 10),
        purchaseDate: item.purchaseDate.toISOString().slice(0, 10),
        plannedAccountId: item.plannedAccountId,
        kind: item.kind,
        userId: item.userId,
      })),
      [
        {
          description: 'Parcela 1/3 de FullStackClub',
          amount: '33.34',
          dueDate: dueDate(0),
          purchaseDate,
          plannedAccountId: accountId,
          kind: 'OTHER',
          userId,
        },
        {
          description: 'Parcela 2/3 de FullStackClub',
          amount: '33.33',
          dueDate: dueDate(1),
          purchaseDate,
          plannedAccountId: accountId,
          kind: 'OTHER',
          userId,
        },
        {
          description: 'Parcela 3/3 de FullStackClub',
          amount: '33.33',
          dueDate: dueDate(2),
          purchaseDate,
          plannedAccountId: accountId,
          kind: 'OTHER',
          userId,
        },
      ],
    );
    assert.equal(response.json().installments.length, 3);
    assert.equal(response.json().accountName, 'Conta de teste');
  } finally {
    await app.close();
  }
});

test('parcelas em boleto não têm conta bancária vinculada', async () => {
  let created: { kind: string; plannedAccountId: string | null }[] = [];
  const app = appWithPrisma({
    account: {
      findFirst: async () => {
        throw new Error('Boleto não deve consultar conta bancária.');
      },
    },
    bill: {
      createMany: async ({ data }: { data: typeof created }) => {
        created = data;
        return { count: data.length };
      },
    },
  });
  app.register(billsRoutes, { prefix: '/bills' });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/bills/installments',
      payload: {
        description: 'Curso',
        totalAmount: '20.00',
        installmentCount: 2,
        target: 'BOLETO',
      },
    });
    assert.equal(response.statusCode, 201);
    assert.deepEqual(
      created.map((item) => [item.kind, item.plannedAccountId]),
      [
        ['BOLETO', null],
        ['BOLETO', null],
      ],
    );
  } finally {
    await app.close();
  }
});

test('parcela vinculada não pode ser paga por outra conta', async () => {
  const app = appWithPrisma({
    bill: {
      findFirst: async () => ({ plannedAccountId: accountId, paidAt: null }),
    },
    account: {
      findFirst: async () => ({ id: '44444444-4444-4444-8444-444444444444' }),
    },
  });
  app.register(billsRoutes, { prefix: '/bills' });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/bills/55555555-5555-4555-8555-555555555555/pay',
      payload: { accountId: '44444444-4444-4444-8444-444444444444' },
    });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, 'PLAN_ACCOUNT_MISMATCH');
  } finally {
    await app.close();
  }
});

test('cliente web cadastra boleto com data da compra diferente do vencimento', async (context) => {
  let created: Record<string, unknown> | null = null;
  const app = appWithPrisma({
    bill: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created = data;
        return {
          ...data,
          id: '22222222-2222-4222-8222-222222222222',
          paidAt: null,
          installmentGroupId: null,
          plannedAccountId: null,
        };
      },
    },
  });
  app.register(billsRoutes, { prefix: '/bills' });
  const fetchMock = context.mock.method(globalThis, 'fetch', async (input, options) => {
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
    const result = await webApi.createBill({
      description: 'Notebook',
      kind: 'BOLETO',
      amount: '100.00',
      purchaseDate: '2026-11-20',
      dueDate: '2026-12-10',
    });
    assert.equal(result.purchaseDate, '2026-11-20');
    assert.equal(result.dueDate, '2026-12-10');
    assert.equal(result.installmentGroupId, null);
    assert.deepEqual(created, {
      userId,
      description: 'Notebook',
      kind: 'BOLETO',
      amount: new Prisma.Decimal(100),
      purchaseDate: new Date('2026-11-20T00:00:00Z'),
      dueDate: new Date('2026-12-10T00:00:00Z'),
    });
  } finally {
    fetchMock.mock.restore();
    await app.close();
  }
});

test('boletos parcelados separam a data da compra e o primeiro vencimento', async () => {
  let created: { purchaseDate: Date; dueDate: Date; amount: Prisma.Decimal }[] = [];
  const app = appWithPrisma({
    bill: {
      createMany: async ({ data }: { data: typeof created }) => {
        created = data;
        return { count: data.length };
      },
    },
  });
  app.register(billsRoutes, { prefix: '/bills' });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/bills/installments',
      payload: {
        description: 'Compra antiga',
        totalAmount: '100.00',
        installmentCount: 3,
        target: 'BOLETO',
        purchaseDate: '2026-10-15',
        firstDueDate: '2026-12-31',
      },
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().purchaseDate, '2026-10-15');
    assert.equal(response.json().firstDueDate, '2026-12-31');
    assert.ok(
      created.every((bill) => bill.purchaseDate.toISOString().slice(0, 10) === '2026-10-15'),
    );
    assert.deepEqual(
      created.map((bill) => bill.dueDate.toISOString().slice(0, 10)),
      ['2026-12-31', '2027-01-31', '2027-02-28'],
    );
    assert.deepEqual(
      created.map((bill) => bill.amount.toFixed(2)),
      ['33.34', '33.33', '33.33'],
    );
  } finally {
    await app.close();
  }
});

test('cadastro rejeita datas de compra e primeiro vencimento inexistentes antes de gravar', async () => {
  const app = appWithPrisma({});
  app.register(billsRoutes, { prefix: '/bills' });
  try {
    const single = await app.inject({
      method: 'POST',
      url: '/bills',
      payload: {
        description: 'Boleto',
        kind: 'BOLETO',
        amount: '10.00',
        purchaseDate: '2026-02-30',
        dueDate: '2026-03-10',
      },
    });
    assert.equal(single.statusCode, 400);
    for (const dates of [
      { purchaseDate: '2026-02-30', firstDueDate: '2026-03-10' },
      { purchaseDate: '2026-02-01', firstDueDate: '2026-02-30' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/bills/installments',
        payload: {
          description: 'Parcelas',
          totalAmount: '20.00',
          installmentCount: 2,
          target: 'BOLETO',
          ...dates,
        },
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});
