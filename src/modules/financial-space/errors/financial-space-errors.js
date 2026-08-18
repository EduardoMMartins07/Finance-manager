export class InvalidFinancialSpaceDataError extends Error {
  constructor(message = 'Invalid financial space data') {
    super(message);
    this.name = 'InvalidFinancialSpaceDataError';
  }
}

export class FinancialSpaceNameConflictError extends Error {
  constructor() {
    super('Financial space already exists');
    this.name = 'FinancialSpaceNameConflictError';
  }
}

export class FinancialSpaceOwnerNotFoundError extends Error {
  constructor() {
    super('Financial space owner not found');
    this.name = 'FinancialSpaceOwnerNotFoundError';
  }
}
