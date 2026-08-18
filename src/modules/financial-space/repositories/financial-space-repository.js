export class FinancialSpaceRepository {
  async create() {
    throw new Error('FinancialSpaceRepository.create must be implemented');
  }

  async findByName() {
    throw new Error('FinancialSpaceRepository.findByName must be implemented');
  }

  async findMany() {
    throw new Error('FinancialSpaceRepository.findMany must be implemented');
  }
}
