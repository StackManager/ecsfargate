import { type ApiErrorDetail } from '../types/api';

export class ApiClientError extends Error {
  public readonly detail: ApiErrorDetail;

  public constructor(detail: ApiErrorDetail) {
    super(detail.message);
    this.name = 'ApiClientError';
    this.detail = detail;
  }
}

function generateCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `web-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  correlationId?: string;
}

export class HttpClient {
  public constructor(private readonly baseUrl: string) {}

  public async request<T>(path: string, options: HttpRequestOptions = {}): Promise<T> {
    const correlationId = options.correlationId ?? generateCorrelationId();
    const headers: Record<string, string> = {
      'x-correlation-id': correlationId,
    };

    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch {
      throw new ApiClientError({
        errorCode: 'NETWORK_UNREACHABLE',
        message: 'No se pudo conectar con la API',
        statusCode: 0,
        correlationId,
        service: 'web',
      });
    }

    const responseCid = response.headers.get('x-correlation-id') ?? correlationId;

    if (!response.ok) {
      let parsedBody: Partial<ApiErrorDetail> = {};
      try {
        parsedBody = (await response.json()) as Partial<ApiErrorDetail>;
      } catch {
        // Fallback when upstream returns non-JSON error payload
      }

      throw new ApiClientError({
        errorCode: parsedBody.errorCode ?? `HTTP_${response.status}`,
        message: parsedBody.message ?? `Error HTTP ${response.status}`,
        statusCode: parsedBody.statusCode ?? response.status,
        correlationId: parsedBody.correlationId ?? responseCid,
        ...(parsedBody.service !== undefined ? { service: parsedBody.service } : {}),
      });
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }
}
