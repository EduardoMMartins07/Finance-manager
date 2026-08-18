import { prisma } from '../../../infrastructure/database/prisma.js';
import {
  FinancialSpaceNameConflictError,
  FinancialSpaceOwnerNotFoundError,
} from '../errors/financial-space-errors.js';
import { FinancialSpaceRepository } from './financial-space-repository.js';

const isPrismaError = (error, code) => error?.code === code;

export class PrismaFinancialSpaceRepository extends FinancialSpaceRepository {
  async create({ ownerId, name }) {
    try {
      return await prisma.financialSpace.create({
        data: {
          ownerId,
          name,
        },
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new FinancialSpaceNameConflictError();
      }

      if (isPrismaError(error, 'P2003')) {
        throw new FinancialSpaceOwnerNotFoundError();
      }

      throw error;
    }
  }

  async findByName(ownerId, name) {
    return prisma.financialSpace.findUnique({
      where: {
        ownerId_name: {
          ownerId,
          name,
        },
      },
    });
  }

  async findMany(ownerId) {
    return prisma.financialSpace.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }
}
