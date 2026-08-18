import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  FinancialSpaceNameConflictError,
  InvalidFinancialSpaceDataError,
} from '../errors/financial-space-errors.js';
import { CreateFinancialSpaceUseCase } from './create-financial-space-use-case.js';
import { GetFinancialSpacesUseCase } from './get-financial-spaces-use-case.js';

test('CreateFinancialSpaceUseCase creates a financial space', async () => {
  const ownerId = randomUUID();
  const createdFinancialSpace = {
    id: randomUUID(),
    ownerId,
    name: 'Finanças pessoais',
  };
  const calls = [];
  const repository = {
    async findByName(...args) {
      calls.push(['findByName', ...args]);
      return null;
    },
    async create(data) {
      calls.push(['create', data]);
      return createdFinancialSpace;
    },
  };

  const result = await new CreateFinancialSpaceUseCase(repository).execute({
    ownerId,
    name: '  Finanças pessoais  ',
  });

  assert.deepEqual(result, createdFinancialSpace);
  assert.deepEqual(calls, [
    ['findByName', ownerId, 'Finanças pessoais'],
    ['create', { ownerId, name: 'Finanças pessoais' }],
  ]);
});

test('CreateFinancialSpaceUseCase rejects a duplicate name for the same owner', async () => {
  const ownerId = randomUUID();
  const repository = {
    async findByName() {
      return { id: randomUUID() };
    },
    async create() {
      throw new Error('create must not be called');
    },
  };

  await assert.rejects(
    () =>
      new CreateFinancialSpaceUseCase(repository).execute({
        ownerId,
        name: 'Tesouraria',
      }),
    FinancialSpaceNameConflictError,
  );
});

test('CreateFinancialSpaceUseCase allows the same name for different owners', async () => {
  const firstOwnerId = randomUUID();
  const secondOwnerId = randomUUID();
  const created = [];
  const repository = {
    async findByName(ownerId) {
      return created.find((space) => space.ownerId === ownerId) ?? null;
    },
    async create(data) {
      const financialSpace = { id: randomUUID(), ...data };
      created.push(financialSpace);
      return financialSpace;
    },
  };
  const useCase = new CreateFinancialSpaceUseCase(repository);

  await useCase.execute({ ownerId: firstOwnerId, name: 'Tesouraria' });
  const result = await useCase.execute({ ownerId: secondOwnerId, name: 'Tesouraria' });

  assert.equal(result.name, 'Tesouraria');
  assert.equal(created.length, 2);
});

test('CreateFinancialSpaceUseCase rejects invalid data', async () => {
  const repository = {
    async findByName() {
      throw new Error('findByName must not be called');
    },
  };

  await assert.rejects(
    () => new CreateFinancialSpaceUseCase(repository).execute({ ownerId: 'invalid', name: 'Space' }),
    InvalidFinancialSpaceDataError,
  );
});

test('GetFinancialSpacesUseCase returns spaces for the requested owner', async () => {
  const ownerId = randomUUID();
  const expected = [{ id: randomUUID(), ownerId, name: 'Pessoal' }];
  const repository = {
    async findMany(receivedOwnerId) {
      assert.equal(receivedOwnerId, ownerId);
      return expected;
    },
  };

  const result = await new GetFinancialSpacesUseCase(repository).execute({ ownerId });

  assert.deepEqual(result, expected);
});

test('GetFinancialSpacesUseCase returns an empty array when there are no spaces', async () => {
  const repository = {
    async findMany() {
      return [];
    },
  };

  const result = await new GetFinancialSpacesUseCase(repository).execute({
    ownerId: randomUUID(),
  });

  assert.deepEqual(result, []);
});
