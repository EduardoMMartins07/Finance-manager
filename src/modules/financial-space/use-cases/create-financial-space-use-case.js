import {
  FinancialSpaceNameConflictError,
  InvalidFinancialSpaceDataError,
} from '../errors/financial-space-errors.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_NAME_LENGTH = 120;

const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

export class CreateFinancialSpaceUseCase {
  constructor(financialSpaceRepository) {
    this.financialSpaceRepository = financialSpaceRepository;
  }

  async execute({ ownerId, name } = {}) {
    if (!isUuid(ownerId)) {
      throw new InvalidFinancialSpaceDataError('ownerId must be a valid UUID');
    }

    if (typeof name !== 'string') {
      throw new InvalidFinancialSpaceDataError('name must be a string');
    }

    const normalizedName = name.trim();

    if (!normalizedName || normalizedName.length > MAX_NAME_LENGTH) {
      throw new InvalidFinancialSpaceDataError(
        `name must contain between 1 and ${MAX_NAME_LENGTH} characters`,
      );
    }

    const existingFinancialSpace = await this.financialSpaceRepository.findByName(
      ownerId,
      normalizedName,
    );

    if (existingFinancialSpace) {
      throw new FinancialSpaceNameConflictError();
    }

    return this.financialSpaceRepository.create({
      ownerId,
      name: normalizedName,
    });
  }
}
