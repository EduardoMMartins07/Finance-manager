import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '../src/generated/prisma/client.js';
import expensesRoutes from '../src/routes/expenses.js';
import { api as webApi } from '../../web/src/api.js';

const userId = '11111111-1111-4111-8111-111111111111';
const expenseId = '22222222-2222-4222-8222-222222222222';
const groupId = '33333333-3333-4333-8333-333333333333';
const body = { description: 'Compra corrigida', amount: '100.00', installmentCount: 3 };

async function appWithPrisma(prisma: unknown) {
  const app = Fastify();
  app.decorate('prisma', prisma as FastifyInstance['prisma']);
  app.decorateRequest('userId', null);
  app.addHook('preHandler', async (request) => {
    request.userId = userId;
  });
  await app.register(expensesRoutes, { prefix: '/expenses' });
  return app;
}

function transactional(tx: unknown) {
  return {
    $transaction: async (fn: (client: unknown) => Promise<void>, options: unknown) => {
      assert.deepEqual(options, { isolationLevel: 'Serializable' });
      return fn(tx);
    },
  };
}

test('editar saída à vista preserva conta e data e só modifica gastos diretos do usuário', async () => {
  let changed = false;
  const app = await appWithPrisma(
    transactional({
      transaction: {
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          assert.deepEqual(where, {
            id: expenseId,
            userId,
            type: 'EXPENSE',
            cardInvoicePayment: { is: null },
            billPayment: { is: null },
          });
          assert.deepEqual(data, {
            description: body.description,
            amount: new Prisma.Decimal(body.amount),
          });
          changed = true;
          return { count: 1 };
        },
      },
    }),
  );
  try {
    const result = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: { ...body, installmentCount: 1 },
    });
    assert.equal(result.statusCode, 204);
    assert.ok(changed);
  } finally {
    await app.close();
  }
});

test('excluir saída de outro usuário ou pagamento vinculado retorna 404', async () => {
  const app = await appWithPrisma(
    transactional({
      transaction: {
        deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
          assert.equal(where.userId, userId);
          assert.deepEqual(where.billPayment, { is: null });
          assert.deepEqual(where.cardInvoicePayment, { is: null });
          return { count: 0 };
        },
      },
    }),
  );
  try {
    const result = await app.inject({ method: 'DELETE', url: `/expenses/DIRECT/${expenseId}` });
    assert.equal(result.statusCode, 404);
  } finally {
    await app.close();
  }
});

function cardPrisma({ paid = false, firstNumber = 1 } = {}) {
  let deleted = false;
  let saved: Record<string, unknown> | null = null;
  let checkedMonths: string[] = [];
  const prisma = transactional({
    cardPurchase: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { id: expenseId, card: { userId } });
        return {
          id: expenseId,
          cardId: 'card',
          purchasedAt: new Date('2026-12-10T00:00:00Z'),
          card: { closingDay: 15, dueDay: 25 },
          installments: [
            { number: firstNumber, invoiceMonth: '2026-12', amount: new Prisma.Decimal(50) },
          ],
        };
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        saved = data;
      },
    },
    cardInstallment: {
      deleteMany: async () => {
        deleted = true;
      },
    },
    cardInvoicePayment: {
      findFirst: async ({ where }: { where: { invoiceMonth: { in: string[] } } }) => {
        checkedMonths = where.invoiceMonth.in;
        return paid ? {} : null;
      },
    },
  });
  return { prisma, getResult: () => ({ deleted, saved, checkedMonths }) };
}

test('recalcular cartão distribui centavos e verifica faturas antigas e novas', async () => {
  const fixture = cardPrisma();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const result = await app.inject({
      method: 'PUT',
      url: `/expenses/CARD/${expenseId}`,
      payload: body,
    });
    assert.equal(result.statusCode, 204);
    const { saved, checkedMonths } = fixture.getResult();
    assert.deepEqual(checkedMonths, ['2026-12', '2027-01', '2027-02']);
    const schedule = (
      saved?.installments as {
        create: { amount: Prisma.Decimal; number: number; invoiceMonth: string }[];
      }
    ).create;
    assert.deepEqual(
      schedule.map((item) => item.amount.toFixed(2)),
      ['33.34', '33.33', '33.33'],
    );
    assert.deepEqual(
      schedule.map((item) => item.number),
      [1, 2, 3],
    );
  } finally {
    await app.close();
  }
});

test('fatura paga bloqueia edição e exclusão antes de remover parcelas', async () => {
  for (const method of ['PUT', 'DELETE'] as const) {
    const fixture = cardPrisma({ paid: true });
    const app = await appWithPrisma(fixture.prisma);
    try {
      const result = await app.inject({
        method,
        url: `/expenses/CARD/${expenseId}`,
        ...(method === 'PUT' ? { payload: body } : {}),
      });
      assert.equal(result.statusCode, 409);
      assert.equal(result.json().error, 'INVOICE_ALREADY_PAID');
      assert.equal(fixture.getResult().deleted, false);
    } finally {
      await app.close();
    }
  }
});

test('edição de PDF a partir da segunda parcela não cria parcelas anteriores ausentes', async () => {
  const fixture = cardPrisma({ firstNumber: 2 });
  const app = await appWithPrisma(fixture.prisma);
  try {
    const result = await app.inject({
      method: 'PUT',
      url: `/expenses/CARD/${expenseId}`,
      payload: body,
    });
    assert.equal(result.statusCode, 204);
    const schedule = (
      fixture.getResult().saved?.installments as {
        create: { number: number; invoiceMonth: string }[];
      }
    ).create;
    assert.deepEqual(
      schedule.map((item) => [item.number, item.invoiceMonth]),
      [
        [2, '2026-12'],
        [3, '2027-01'],
      ],
    );
  } finally {
    await app.close();
  }
});

function planPrisma(paid = false) {
  let removed = false;
  let created: {
    amount: Prisma.Decimal;
    dueDate: Date;
    installmentGroupId: string;
    installmentNumber: number;
    purchaseDate: Date;
  }[] = [];
  const prisma = transactional({
    bill: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { userId, installmentGroupId: groupId });
        return [1, 2].map((number) => ({
          id: `bill-${number}`,
          kind: 'BOLETO',
          installmentGroupId: groupId,
          installmentNumber: number,
          paidAt: paid && number === 2 ? new Date() : null,
          dueDate: new Date(number === 1 ? '2027-01-31T00:00:00Z' : '2027-02-28T00:00:00Z'),
          purchaseDate: new Date('2027-01-31T00:00:00Z'),
          plannedAccountId: null,
        }));
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.equal(where.paidAt, null);
        removed = true;
        return { count: 2 };
      },
      createMany: async ({ data }: { data: typeof created }) => {
        created = data;
      },
    },
  });
  return { prisma, result: () => ({ removed, created }) };
}

test('alterar número de boletos preserva vínculo e ajusta os vencimentos no fim do mês', async () => {
  const fixture = planPrisma();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const result = await app.inject({
      method: 'PUT',
      url: `/expenses/PLAN/${groupId}`,
      payload: body,
    });
    assert.equal(result.statusCode, 204);
    assert.deepEqual(
      fixture.result().created.map((bill) => bill.dueDate.toISOString().slice(0, 10)),
      ['2027-01-31', '2027-02-28', '2027-03-31'],
    );
    assert.deepEqual(
      fixture.result().created.map((bill) => bill.amount.toFixed(2)),
      ['33.34', '33.33', '33.33'],
    );
    assert.ok(fixture.result().created.every((bill) => bill.installmentGroupId === groupId));
  } finally {
    await app.close();
  }
});

test('plano com parcela paga não pode ser recalculado nem excluído', async () => {
  for (const method of ['PUT', 'DELETE'] as const) {
    const fixture = planPrisma(true);
    const app = await appWithPrisma(fixture.prisma);
    try {
      const result = await app.inject({
        method,
        url: `/expenses/PLAN/${groupId}`,
        ...(method === 'PUT' ? { payload: body } : {}),
      });
      assert.equal(result.statusCode, 409);
      assert.equal(fixture.result().removed, false);
    } finally {
      await app.close();
    }
  }
});

test('valor inválido é rejeitado antes de iniciar uma alteração', async () => {
  const app = await appWithPrisma({});
  try {
    for (const amount of ['0', '-1', '12.345']) {
      const result = await app.inject({
        method: 'PUT',
        url: `/expenses/DIRECT/${expenseId}`,
        payload: { ...body, amount, installmentCount: 1 },
      });
      assert.equal(result.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});

test('lista reúne cada plano uma vez, separando valor total e valor do mês', async () => {
  const bills = [1, 2].map((number) => ({
    id: `bill-${number}`,
    description: `Parcela ${number}/2 de Curso`,
    kind: 'BOLETO',
    amount: new Prisma.Decimal(50),
    dueDate: new Date(`2026-${number === 1 ? '12' : '11'}-10T00:00:00Z`),
    purchaseDate: new Date('2026-11-10T00:00:00Z'),
    installmentGroupId: groupId,
    installmentNumber: number,
    plannedAccount: null,
    paidAt: null,
  }));
  const app = await appWithPrisma({
    transaction: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.deepEqual(where.billPayment, { is: null });
        return [];
      },
    },
    bill: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        return where.installmentGroupId ? bills : [bills[0]];
      },
    },
    cardPurchase: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where.card, { userId });
        return [];
      },
    },
  });
  try {
    const result = await app.inject({
      method: 'GET',
      url: '/expenses?month=2026-12&from=2026-12-01T03:00:00Z&to=2027-01-01T03:00:00Z',
    });
    assert.equal(result.statusCode, 200);
    const items = result.json();
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'PLAN');
    assert.equal(items[0].description, 'Curso');
    assert.equal(items[0].amount, '100.00');
    assert.equal(items[0].monthAmount, '50.00');
    assert.equal(items[0].installmentCount, 2);
    assert.equal(items[0].purchaseDate, '2026-11-10');
  } finally {
    await app.close();
  }
});

test('editar a data de uma saída persiste o dia no fuso enviado pelo navegador', async () => {
  let occurredAt: Date | undefined;
  const app = await appWithPrisma(
    transactional({
      transaction: {
        updateMany: async ({ data }: { data: { occurredAt: Date } }) => {
          occurredAt = data.occurredAt;
          return { count: 1 };
        },
      },
    }),
  );
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: { ...body, installmentCount: 1, date: '2027-01-02T12:00:00-03:00' },
    });
    assert.equal(response.statusCode, 204);
    assert.equal(occurredAt?.toISOString(), '2027-01-02T15:00:00.000Z');
  } finally {
    await app.close();
  }
});

test('mudar a data do cartão para depois do fechamento move as parcelas para as próximas faturas', async () => {
  const fixture = cardPrisma();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/CARD/${expenseId}`,
      payload: { ...body, date: '2027-01-20' },
    });
    assert.equal(response.statusCode, 204);
    const result = fixture.getResult();
    assert.deepEqual(result.checkedMonths, ['2027-02', '2027-03', '2027-04', '2026-12']);
    assert.deepEqual(result.saved?.purchasedAt, new Date('2027-01-20T00:00:00Z'));
    const schedule = (result.saved?.installments as { create: { invoiceMonth: string }[] }).create;
    assert.deepEqual(
      schedule.map((item) => item.invoiceMonth),
      ['2027-02', '2027-03', '2027-04'],
    );
  } finally {
    await app.close();
  }
});

test('alterar data da compra em boleto preserva os vencimentos de todas as parcelas', async () => {
  const fixture = planPrisma();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/PLAN/${groupId}`,
      payload: { ...body, installmentCount: 2, date: '2026-12-28' },
    });
    assert.equal(response.statusCode, 204);
    assert.ok(
      fixture
        .result()
        .created.every((bill) => bill.purchaseDate.toISOString() === '2026-12-28T00:00:00.000Z'),
    );
    assert.deepEqual(
      fixture.result().created.map((bill) => bill.dueDate.toISOString().slice(0, 10)),
      ['2027-01-31', '2027-02-28'],
    );
  } finally {
    await app.close();
  }
});

test('datas inexistentes são rejeitadas antes de qualquer alteração', async () => {
  const app = await appWithPrisma({});
  try {
    for (const date of ['2027-02-30', '2026-13-01', 'data inválida']) {
      const response = await app.inject({
        method: 'PUT',
        url: `/expenses/CARD/${expenseId}`,
        payload: { ...body, date },
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});

test('parcelar gasto à vista substitui o débito por parcelas na conta original, sem duplicar o gasto', async () => {
  const accountId = '44444444-4444-4444-8444-444444444444';
  let deleted = false;
  let created: {
    userId: string;
    amount: Prisma.Decimal;
    dueDate: Date;
    purchaseDate: Date;
    plannedAccountId: string;
    installmentGroupId: string;
    installmentNumber: number;
    paidAt?: Date;
  }[] = [];
  const app = await appWithPrisma(
    transactional({
      transaction: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          assert.equal(where.id, expenseId);
          assert.equal(where.userId, userId);
          assert.equal(where.type, 'EXPENSE');
          assert.deepEqual(where.cardInvoicePayment, { is: null });
          assert.deepEqual(where.billPayment, { is: null });
          return { id: expenseId, accountId, occurredAt: new Date('2027-02-01T01:00:00Z') };
        },
        deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
          assert.equal(where.id, expenseId);
          assert.equal(where.userId, userId);
          deleted = true;
          return { count: 1 };
        },
      },
      bill: {
        createMany: async ({ data }: { data: typeof created }) => {
          assert.ok(deleted);
          created = data;
        },
      },
    }),
  );
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: { ...body, amount: '92.00', installmentCount: 3, date: '2027-01-31' },
    });
    assert.equal(response.statusCode, 204);
    assert.ok(deleted);
    assert.deepEqual(
      created.map((bill) => bill.amount.toFixed(2)),
      ['30.67', '30.67', '30.66'],
    );
    assert.deepEqual(
      created.map((bill) => bill.dueDate.toISOString().slice(0, 10)),
      ['2027-01-31', '2027-02-28', '2027-03-31'],
    );
    assert.deepEqual(
      created.map((bill) => bill.installmentNumber),
      [1, 2, 3],
    );
    assert.equal(new Set(created.map((bill) => bill.installmentGroupId)).size, 1);
    assert.ok(created[0]?.installmentGroupId);
    assert.ok(
      created.every((bill) => bill.plannedAccountId === accountId && bill.userId === userId),
    );
    assert.ok(
      created.every((bill) => bill.purchaseDate.toISOString() === '2027-01-31T00:00:00.000Z'),
    );
    assert.ok(created.every((bill) => !bill.paidAt));
  } finally {
    await app.close();
  }
});

test('parcelamento não altera um gasto inexistente ou de outro usuário', async () => {
  const app = await appWithPrisma(
    transactional({
      transaction: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          assert.equal(where.userId, userId);
          return null;
        },
      },
    }),
  );
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: { ...body, date: '2026-12-31' },
    });
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().error, 'EXPENSE_NOT_FOUND');
  } finally {
    await app.close();
  }
});

test('valor insuficiente para as parcelas é rejeitado antes de remover o débito original', async () => {
  const app = await appWithPrisma(transactional({}));
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: { ...body, amount: '0.01', date: '2026-12-31' },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error, 'INVALID_INSTALLMENTS');
  } finally {
    await app.close();
  }
});

test('um plano pendente pode voltar para uma única parcela sem perder o vínculo', async () => {
  const fixture = planPrisma();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/PLAN/${groupId}`,
      payload: { ...body, installmentCount: 1 },
    });
    assert.equal(response.statusCode, 204);
    const bills = fixture.result().created;
    assert.equal(bills.length, 1);
    assert.equal(bills[0]?.amount.toFixed(2), '100.00');
    assert.equal(bills[0]?.installmentGroupId, groupId);
    assert.equal(bills[0]?.installmentNumber, 1);
  } finally {
    await app.close();
  }
});

const destinationAccountId = '44444444-4444-4444-8444-444444444444';
const destinationCardId = '55555555-5555-4555-8555-555555555555';
const originalCardId = '66666666-6666-4666-8666-666666666666';

function originFixture({
  missingAccount = false,
  paidOld = false,
  paidNew = false,
  firstNumber = 1,
} = {}) {
  const deleted: string[] = [];
  let bankExpense: Record<string, unknown> | null = null;
  let cardExpense: Record<string, unknown> | null = null;
  let billExpenses: Record<string, unknown>[] = [];
  const prisma = transactional({
    transaction: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.deepEqual(where.billPayment, { is: null });
        assert.deepEqual(where.cardInvoicePayment, { is: null });
        return { id: expenseId, accountId: 'original-account' };
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        deleted.push('DIRECT');
        return { count: 1 };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        bankExpense = data;
      },
    },
    account: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { id: destinationAccountId, userId });
        return missingAccount ? null : { id: destinationAccountId };
      },
    },
    creditCard: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where, { id: destinationCardId, userId });
        return { id: destinationCardId, closingDay: 15, dueDay: 25 };
      },
    },
    cardPurchase: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.deepEqual(where.card, { userId });
        return {
          id: expenseId,
          cardId: originalCardId,
          source: 'MANUAL',
          installments: [
            { number: firstNumber, invoiceMonth: '2026-12', amount: new Prisma.Decimal(100) },
          ],
        };
      },
      delete: async () => {
        deleted.push('CARD');
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        cardExpense = data;
      },
    },
    cardInstallment: {
      deleteMany: async () => {
        deleted.push('CARD_INSTALLMENTS');
      },
    },
    cardInvoicePayment: {
      findFirst: async ({ where }: { where: { cardId: string } }) =>
        (where.cardId === originalCardId ? paidOld : paidNew) ? { id: 'paid' } : null,
    },
    bill: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        return [1, 2].map((number) => ({
          id: `bill-${number}`,
          installmentGroupId: groupId,
          paidAt: paidOld ? new Date() : null,
          dueDate: new Date(number === 1 ? '2026-12-31T00:00:00Z' : '2027-01-31T00:00:00Z'),
        }));
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.userId, userId);
        assert.equal(where.paidAt, null);
        deleted.push('PLAN');
        return { count: 2 };
      },
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        billExpenses = data;
      },
    },
  });
  return { prisma, result: () => ({ deleted, bankExpense, cardExpense, billExpenses }) };
}

test('trocar conta bancária transfere o débito para a conta escolhida sem duplicá-lo', async () => {
  const fixture = originFixture();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: {
        ...body,
        installmentCount: 1,
        date: '2026-12-29',
        occurredAt: '2026-12-29T18:45:00Z',
        origin: { type: 'ACCOUNT', accountId: destinationAccountId },
      },
    });
    assert.equal(response.statusCode, 204);
    const result = fixture.result();
    assert.deepEqual(result.deleted, ['DIRECT']);
    assert.equal(result.bankExpense?.accountId, destinationAccountId);
    assert.equal(result.bankExpense?.id, expenseId);
    assert.deepEqual(result.bankExpense?.occurredAt, new Date('2026-12-29T18:45:00Z'));
    assert.equal(result.billExpenses.length, 0);
    assert.equal(result.cardExpense, null);
  } finally {
    await app.close();
  }
});

test('mover gasto bancário para cartão remove o débito e cria parcelas nas faturas corretas', async () => {
  const fixture = originFixture();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: {
        ...body,
        amount: '92.00',
        date: '2026-12-20',
        origin: { type: 'CARD', cardId: destinationCardId },
      },
    });
    assert.equal(response.statusCode, 204);
    const result = fixture.result();
    assert.deepEqual(result.deleted, ['DIRECT']);
    assert.equal(result.cardExpense?.cardId, destinationCardId);
    const installments = (
      result.cardExpense?.installments as {
        create: { amount: Prisma.Decimal; invoiceMonth: string }[];
      }
    ).create;
    assert.deepEqual(
      installments.map((item) => item.invoiceMonth),
      ['2027-01', '2027-02', '2027-03'],
    );
    assert.deepEqual(
      installments.map((item) => item.amount.toFixed(2)),
      ['30.67', '30.67', '30.66'],
    );
    assert.equal(result.bankExpense, null);
  } finally {
    await app.close();
  }
});

test('conta de destino inexistente ou de outro usuário não remove o gasto original', async () => {
  const fixture = originFixture({ missingAccount: true });
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/DIRECT/${expenseId}`,
      payload: {
        ...body,
        date: '2026-12-20',
        origin: { type: 'ACCOUNT', accountId: destinationAccountId },
      },
    });
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().error, 'ACCOUNT_NOT_FOUND');
    assert.deepEqual(fixture.result().deleted, []);
  } finally {
    await app.close();
  }
});

test('troca de cartão é bloqueada quando a fatura de origem ou de destino está paga', async () => {
  for (const flags of [{ paidOld: true }, { paidNew: true }]) {
    const fixture = originFixture(flags);
    const app = await appWithPrisma(fixture.prisma);
    try {
      const response = await app.inject({
        method: 'PUT',
        url: `/expenses/CARD/${expenseId}`,
        payload: {
          ...body,
          date: '2026-12-20',
          origin: { type: 'CARD', cardId: destinationCardId },
        },
      });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error, 'INVOICE_ALREADY_PAID');
      assert.deepEqual(fixture.result().deleted, []);
    } finally {
      await app.close();
    }
  }
});

test('alterar origem de plano para boleto preserva vencimentos e remove vínculo bancário', async () => {
  const fixture = originFixture();
  const app = await appWithPrisma(fixture.prisma);
  try {
    const response = await app.inject({
      method: 'PUT',
      url: `/expenses/PLAN/${groupId}`,
      payload: {
        ...body,
        installmentCount: 2,
        date: '2026-12-20',
        origin: { type: 'BOLETO' },
      },
    });
    assert.equal(response.statusCode, 204);
    assert.deepEqual(fixture.result().deleted, ['PLAN']);
    const bills = fixture.result().billExpenses;
    assert.ok(bills.every((bill) => bill.kind === 'BOLETO' && bill.plannedAccountId === null));
    assert.ok(bills.every((bill) => bill.installmentGroupId === groupId));
    assert.deepEqual(
      bills.map((bill) => (bill.dueDate as Date).toISOString().slice(0, 10)),
      ['2026-12-31', '2027-01-31'],
    );
  } finally {
    await app.close();
  }
});

test('exclusão de gastos diretos, planos e compras de cartão remove os registros correspondentes', async () => {
  for (const kind of ['DIRECT', 'PLAN', 'CARD']) {
    const fixture = originFixture();
    const app = await appWithPrisma(fixture.prisma);
    try {
      const response = await app.inject({
        method: 'DELETE',
        url: `/expenses/${kind}/${kind === 'PLAN' ? groupId : expenseId}`,
      });
      assert.equal(response.statusCode, 204);
      assert.ok(fixture.result().deleted.includes(kind));
      if (kind === 'CARD') assert.ok(fixture.result().deleted.includes('CARD_INSTALLMENTS'));
      assert.equal(fixture.result().bankExpense, null);
      assert.equal(fixture.result().cardExpense, null);
    } finally {
      await app.close();
    }
  }
});

test('origem sem conta ou cartão é rejeitada antes de alterar registros', async () => {
  const app = await appWithPrisma({});
  try {
    for (const origin of [
      { type: 'ACCOUNT' },
      { type: 'CARD' },
      { type: 'BOLETO', accountId: destinationAccountId },
    ]) {
      const response = await app.inject({
        method: 'PUT',
        url: `/expenses/DIRECT/${expenseId}`,
        payload: { ...body, date: '2026-12-20', origin },
      });
      assert.equal(response.statusCode, 400);
    }
  } finally {
    await app.close();
  }
});

test('cliente web consegue excluir gastos enviando uma requisição sem corpo JSON', async (context) => {
  for (const kind of ['DIRECT', 'PLAN', 'CARD'] as const) {
    const fixture = originFixture();
    const app = await appWithPrisma(fixture.prisma);
    const legacyRequest = await app.inject({
      method: 'DELETE',
      url: `/expenses/${kind}/${kind === 'PLAN' ? groupId : expenseId}`,
      headers: { 'content-type': 'application/json' },
    });
    assert.equal(legacyRequest.statusCode, 400);
    assert.equal(legacyRequest.json().code, 'FST_ERR_CTP_EMPTY_JSON_BODY');
    assert.deepEqual(fixture.result().deleted, []);
    const fetchMock = context.mock.method(globalThis, 'fetch', async (input, options) => {
      const request = new Request(new URL(String(input), 'http://localhost'), options);
      const response = await app.inject({
        method: 'DELETE',
        url: new URL(request.url).pathname.replace(/^\/api/, ''),
        headers: Object.fromEntries(request.headers),
      });
      return new Response(response.statusCode === 204 ? null : response.body, {
        status: response.statusCode,
      });
    });
    try {
      await webApi.deleteExpense(kind, kind === 'PLAN' ? groupId : expenseId);
      assert.ok(fixture.result().deleted.includes(kind));
    } finally {
      fetchMock.mock.restore();
      await app.close();
    }
  }
});

test('cliente web mantém o envio JSON nas edições com dados', async (context) => {
  const fixture = originFixture();
  const app = await appWithPrisma(fixture.prisma);
  const fetchMock = context.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(new URL(String(input), 'http://localhost'), options);
    assert.equal(request.headers.get('Content-Type'), 'application/json');
    const response = await app.inject({
      method: 'PUT',
      url: new URL(request.url).pathname.replace(/^\/api/, ''),
      headers: Object.fromEntries(request.headers),
      payload: await request.text(),
    });
    return new Response(response.statusCode === 204 ? null : response.body, {
      status: response.statusCode,
    });
  });
  try {
    await webApi.updateExpense('DIRECT', expenseId, {
      ...body,
      date: '2026-12-20',
      origin: { type: 'CARD', cardId: destinationCardId },
    });
    assert.equal(fixture.result().cardExpense?.cardId, destinationCardId);
  } finally {
    fetchMock.mock.restore();
    await app.close();
  }
});
