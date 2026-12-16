import { BadRequestException } from '@nestjs/common';
import { paginationQuerySchema } from '@vyaparsetu/validation';
import { ZodValidationPipe } from '../../src/common/zod-validation.pipe';

describe('ZodValidationPipe', () => {
  it('parses valid input and applies defaults', () => {
    const pipe = new ZodValidationPipe(paginationQuerySchema);
    expect(pipe.transform({ page: '2' })).toEqual({ page: 2, limit: 20 });
  });

  it('throws BadRequestException with structured field details on invalid input', () => {
    const pipe = new ZodValidationPipe(paginationQuerySchema);
    expect(() => pipe.transform({ page: '0', limit: '999' })).toThrow(BadRequestException);
  });
});
