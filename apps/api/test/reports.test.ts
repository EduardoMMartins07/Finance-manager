import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '../src/generated/prisma/client.js';
import reportsRoutes from '../src/routes/reports.js';

const userId = '11111111-1111-4111-8111-111111111111';
const url =
  '/reports/monthly?month=2026-12&from=2026-12-01T03:00:00.000Z&to=2027-01-01T03:00:00.000Z';

async function reportApp(empty = false, recurringAmount = '0.00') {
  const app = Fastify();
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  app.decorate('prisma', {
    transaction: {
      aggregate: async ({
        where,
      }: {
        where: { userId: string; isRecurring?: boolean; occurredAt: Record<string, Date> };
      }) => {
        assert.equal(where.userId, userId);
        if (where.isRecurring) {
          // Repeat only earlier entries; this month's original is counted by the other aggregate.
          assert.deepEqual(where.occurredAt, { lt: new Date('2026-12-01T03:00:00.000Z') });
        }
        return { _sum: { amount: new Prisma.Decimal(where.isRecurring ? recurringAmount : 500) } };
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.deepEqual(where.cardInvoicePayment, { is: null });
        assert.deepEqual(where.billPayment, { is: null });
        return empty
          ? []
          : Array.from({ length: 7 }, (_, index) => ({
              id: `direct-${index}`,
              description: `Gasto ${index}`,
              amount: new Prisma.Decimal(10),
              occurredAt: new Date(`2026-12-${String(10 + index).padStart(2, '0')}T12:00:00Z`),
            }));
      },
    },
    cardInstallment: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.invoiceMonth, '2026-12');
        assert.deepEqual(where.purchase, { card: { userId } });
        return empty
          ? []
          : [
              {
                id: 'installment',
                number: 2,
                amount: new Prisma.Decimal(92),
                purchase: {
                  description: 'Processador',
                  purchasedAt: new Date('2026-12-29T00:00:00Z'),
                  installmentCount: 3,
                  card: { id: 'card', name: 'Meu cartão' },
                },
              },
            ];
      },
    },
    bill: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        return empty
          ? []
          : [
              {
                id: 'boleto',
                description: 'Internet',
                kind: 'BOLETO',
                amount: new Prisma.Decimal(50),
                dueDate: new Date('2026-12-30T00:00:00Z'),
                purchaseDate: null,
              },
              {
                id: 'bill',
                description: 'Compra parcelada',
                kind: 'OTHER',
                amount: new Prisma.Decimal(20),
                dueDate: new Date('2026-12-31T00:00:00Z'),
                purchaseDate: new Date('2026-12-01T00:00:00Z'),
              },
            ];
      },
    },
  } as unknown as FastifyInstance['prisma']);
  await app.register(reportsRoutes, { prefix: '/reports' });
  return app;
}

test('últimos gastos reúnem compras individuais, boletos e saídas por data, sem duplicar faturas', async () => {
  const app = await reportApp();
  try {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200);
    const report = response.json();
    assert.equal(report.income, '500.00');
    assert.equal(report.expenses, '232.00');
    assert.equal(report.cardInvoices, '92.00');
    assert.equal(report.recentExpenses.length, 6);
    assert.deepEqual(report.recentExpenses.slice(0, 2), [
      {
        id: 'bill:boleto',
        kind: 'BOLETO',
        label: 'Internet',
        amount: '50.00',
        date: '2026-12-30',
        dateLabel: 'Vencimento',
        detail: null,
      },
      {
        id: 'installment:installment',
        kind: 'CARD',
        label: 'Processador',
        amount: '92.00',
        date: '2026-12-29',
        dateLabel: 'Compra',
        detail: 'Meu cartão · Parcela 2/3',
      },
    ]);
    assert.equal(report.recentExpenses[2].id, 'transaction:direct-6');
    assert.equal(report.recentExpenses[2].kind, 'DIRECT');
    assert.ok(report.recentExpenses.every((item: { id: string }) => !item.id.startsWith('card:')));
  } finally {
    await app.close();
  }
});

test('mês sem gastos retorna uma lista vazia', async () => {
  const app = await reportApp(true);
  try {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().recentExpenses, []);
    assert.equal(response.json().expenses, '0.00');
  } finally {
    await app.close();
  }
});

test('relatório soma entradas do mês e repetições anteriores sem duplicar o lançamento original', async () => {
  const app = await reportApp(true, '250.50');
  try {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().income, '750.50');
    assert.equal(response.json().remaining, '750.50');
  } finally {
    await app.close();
  }
});
