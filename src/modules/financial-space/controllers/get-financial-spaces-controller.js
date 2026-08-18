import { InvalidFinancialSpaceDataError } from '../errors/financial-space-errors.js';

export class GetFinancialSpacesController {
  constructor(getFinancialSpacesUseCase) {
    this.getFinancialSpacesUseCase = getFinancialSpacesUseCase;
  }

  async handle(request, reply) {
    try {
      const financialSpaces = await this.getFinancialSpacesUseCase.execute(request.query);

      return reply.code(200).send(financialSpaces);
    } catch (error) {
      if (error instanceof InvalidFinancialSpaceDataError) {
        return reply.code(400).send({ message: error.message });
      }

      request.log.error({ errorName: error?.name }, 'Failed to list financial spaces');
      return reply.code(500).send({ message: 'Internal server error' });
    }
  }
}
