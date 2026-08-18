import { CreateFinancialSpaceController } from '../controllers/create-financial-space-controller.js';
import { GetFinancialSpacesController } from '../controllers/get-financial-spaces-controller.js';
import { PrismaFinancialSpaceRepository } from '../repositories/prisma-financial-space-repository.js';
import { CreateFinancialSpaceUseCase } from '../use-cases/create-financial-space-use-case.js';
import { GetFinancialSpacesUseCase } from '../use-cases/get-financial-spaces-use-case.js';

const uuidSchema = {
  type: 'string',
  format: 'uuid',
};

const repository = new PrismaFinancialSpaceRepository();
const createFinancialSpaceController = new CreateFinancialSpaceController(
  new CreateFinancialSpaceUseCase(repository),
);
const getFinancialSpacesController = new GetFinancialSpacesController(
  new GetFinancialSpacesUseCase(repository),
);

export async function financialSpaceRoutes(app) {
  app.post(
    '/financial-spaces',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ownerId', 'name'],
          properties: {
            ownerId: uuidSchema,
            name: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
            },
          },
        },
      },
    },
    createFinancialSpaceController.handle.bind(createFinancialSpaceController),
  );

  app.get(
    '/financial-spaces',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['ownerId'],
          properties: {
            ownerId: uuidSchema,
          },
        },
      },
    },
    getFinancialSpacesController.handle.bind(getFinancialSpacesController),
  );
}
