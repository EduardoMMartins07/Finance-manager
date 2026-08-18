import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/infrastructure/database/prisma.js';

const ownerIds = [randomUUID()];
let app;

test.before(async () => {
  await prisma.user.create({ data: { id: ownerIds[0] } });
  app = buildApp();
  await app.ready();
});

test.after(async () => {
  await prisma.financialSpace.deleteMany({
    where: { ownerId: { in: ownerIds } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: ownerIds } },
  });

  await app.close();
});

test('POST /financial-spaces creates a financial space', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/financial-spaces',
    payload: {
      ownerId: ownerIds[0],
      name: 'Finanças pessoais',
    },
  });

  assert.equal(response.statusCode, 201);
  const financialSpace = JSON.parse(response.body);
  assert.match(financialSpace.id, /^[0-9a-f-]{36}$/i);
  assert.equal(financialSpace.name, 'Finanças pessoais');
  assert.equal(financialSpace.ownerId, ownerIds[0]);
  assert.match(financialSpace.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(financialSpace.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('POST /financial-spaces rejects duplicate names for the same owner', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/financial-spaces',
    payload: {
      ownerId: ownerIds[0],
      name: 'Finanças pessoais',
    },
  });

  assert.equal(response.statusCode, 409);
  assert.deepEqual(JSON.parse(response.body), {
    message: 'Financial space already exists',
  });
});

test('POST /financial-spaces allows the same name for different owners', async () => {
  const secondOwnerId = randomUUID();
  ownerIds.push(secondOwnerId);
  await prisma.user.create({ data: { id: secondOwnerId } });

  const response = await app.inject({
    method: 'POST',
    url: '/financial-spaces',
    payload: {
      ownerId: secondOwnerId,
      name: 'Finanças pessoais',
    },
  });

  assert.equal(response.statusCode, 201);
});

test('POST /financial-spaces validates the request body', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/financial-spaces',
    payload: {
      ownerId: 'invalid-uuid',
      name: 'Espaço inválido',
    },
  });

  assert.equal(response.statusCode, 400);
});

test('GET /financial-spaces lists only spaces for the requested owner', async () => {
  const secondSpaceResponse = await app.inject({
    method: 'POST',
    url: '/financial-spaces',
    payload: {
      ownerId: ownerIds[0],
      name: 'Tesouraria',
    },
  });
  assert.equal(secondSpaceResponse.statusCode, 201);

  const response = await app.inject({
    method: 'GET',
    url: `/financial-spaces?ownerId=${ownerIds[0]}`,
  });

  assert.equal(response.statusCode, 200);
  const financialSpaces = JSON.parse(response.body);
  assert.equal(financialSpaces.length, 2);
  assert.deepEqual(
    financialSpaces.map(({ name }) => name),
    ['Finanças pessoais', 'Tesouraria'],
  );
  assert.ok(financialSpaces.every(({ ownerId }) => ownerId === ownerIds[0]));
});

test('GET /financial-spaces validates ownerId', async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/financial-spaces?ownerId=invalid-uuid',
  });

  assert.equal(response.statusCode, 400);
});
