import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { ErrorCode } from '@vyaparsetu/shared-types';
import { type z } from 'zod';

@Injectable()
export class ZodValidationPipe<TSchema extends z.ZodTypeAny> implements PipeTransform<
  unknown,
  z.infer<TSchema>
> {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): z.infer<TSchema> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Input validation failed',
        details: result.error.issues.map((issue) => ({
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })),
      });
    }
    return result.data;
  }
}
