import type { ErrorResponseDto } from './generated/types.gen';

/** Error thrown for Vizbl API, validation, upload, auth, and timeout failures. */
export class VizblApiError extends Error {
  /** HTTP status code when the failure came from an HTTP response. */
  public readonly statusCode?: number;

  /** Stable SDK or API error code when available. */
  public readonly code?: string;

  /** Original API error payload, SDK details, or failed job response. */
  public readonly details?: unknown;

  /** Original HTTP response when available. */
  public readonly response?: Response;

  constructor(
    message: string,
    options: {
      statusCode?: number;
      code?: string;
      details?: unknown;
      response?: Response;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'VizblApiError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.response = options.response;
  }

  /** Returns true when the API rejected the request because the API key is missing or invalid. */
  isAuthError(): boolean {
    return this.statusCode === 401;
  }

  /** Returns true when the API key is valid but does not have permission for the request. */
  isForbidden(): boolean {
    return this.statusCode === 403;
  }

  /** Returns true when the requested resource was not found. */
  isNotFound(): boolean {
    return this.statusCode === 404;
  }

  /** Returns true when the API rate limit was exceeded. */
  isRateLimited(): boolean {
    return this.statusCode === 429;
  }
}

/** Error thrown by high-level import helpers when an import job fails or times out. */
export class VizblImportError extends VizblApiError {
  constructor(message: string, options: ConstructorParameters<typeof VizblApiError>[1] = {}) {
    super(message, options);
    this.name = 'VizblImportError';
  }
}

function isErrorResponseDto(error: unknown): error is ErrorResponseDto {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    'error' in error &&
    Array.isArray((error as ErrorResponseDto).error)
  );
}

const MAX_ERROR_MESSAGE_LENGTH = 2_000;

function errorMessage(error: unknown): string {
  if (typeof error === 'string' && error.trim()) {
    return truncate(error, MAX_ERROR_MESSAGE_LENGTH);
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (isErrorResponseDto(error)) {
    return error.error.join(', ');
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }

  return 'Vizbl API request failed';
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

/** Convert generated-client or HTTP errors into a normalized Vizbl SDK error. */
export function parseApiError(error: unknown, response?: Response): VizblApiError {
  if (error instanceof VizblApiError) {
    return error;
  }

  const statusCode = response?.status ?? (isErrorResponseDto(error) ? error.status : undefined);

  return new VizblApiError(errorMessage(error), {
    statusCode,
    details: error,
    response,
    cause: error instanceof Error ? error : undefined,
  });
}
