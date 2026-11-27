import { Injectable, type PipeTransform } from '@nestjs/common';
import { AppError } from '@osecs/observability';
import { type ZodSchema } from 'zod';

@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  public constructor(private readonly schema: ZodSchema<T>) {}

  public transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppError({
        errorCode: 'VALIDATION_ERROR',
        statusCode: 400,
        message: 'Invalid request payload',
        details: { issues: result.error.issues },
      });
    }
    return result.data;
  }
}
