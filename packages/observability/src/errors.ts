export interface AppErrorOptions {
  errorCode: string;
  statusCode: number;
  message: string;
  details?: Record<string, unknown>;
  cause?: unknown;
}

/**
 * Domain/application error carrying a stable machine-readable errorCode and HTTP statusCode.
 */
export class AppError extends Error {
  public readonly errorCode: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;
  public readonly isOperational = true;

  public constructor(options: AppErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.errorCode = options.errorCode;
    this.statusCode = options.statusCode;
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}
