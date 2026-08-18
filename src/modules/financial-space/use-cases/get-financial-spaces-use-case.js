import { InvalidFinancialSpaceDataError } from '../errors/financial-space-errors.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class GetFinancialSpacesUseCase {
  constructor(financialSpaceRepository) {
    this.financialSpaceRepository = financialSpaceRepository;
  }

  async execute({ ownerId } = {}) {
    if (typeof ownerId !== 'string' || !UUID_PATTERN.test(ownerId)) {
      throw new InvalidFinancialSpaceDataError('ownerId must be a valid UUID');
    }

    return this.financialSpaceRepository.findMany(ownerId);
  }
}
