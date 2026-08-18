import {
  FinancialSpaceNameConflictError,
  FinancialSpaceOwnerNotFoundError,
  InvalidFinancialSpaceDataError,
} from '../errors/financial-space-errors.js';

export class CreateFinancialSpaceController {
  constructor(createFinancialSpaceUseCase) {
    this.createFinancialSpaceUseCase = createFinancialSpaceUseCase;
  }

  async handle(request, reply) {
    try {
      const financialSpace = await this.createFinancialSpaceUseCase.execute(request.body);

      return reply.code(201).send(financialSpace);
    } catch (error) {
      if (error instanceof InvalidFinancialSpaceDataError) {
        return reply.code(400).send({ message: error.message });
      }

      if (error instanceof FinancialSpaceNameConflictError) {
        return reply.code(409).send({ message: error.message });
      }

      if (error instanceof FinancialSpaceOwnerNotFoundError) {
        return reply.code(404).send({ message: error.message });
      }

      request.log.error({ errorName: error?.name }, 'Failed to create financial space');
      return reply.code(500).send({ message: 'Internal server error' });
    }
  }
}
