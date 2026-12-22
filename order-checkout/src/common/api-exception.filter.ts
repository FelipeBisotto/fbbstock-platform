import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { ConflictError, DomainError, NotFoundError } from './errors';

/**
 * Turns domain errors and the framework's own HTTP errors (validation, malformed JSON, unknown
 * route) into the same JSON shape as FbbStock: {"error": {"code", "message"}}.
 */
@Catch(DomainError, HttpException)
export class ApiExceptionFilter implements ExceptionFilter {
  catch(error: DomainError | HttpException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof DomainError) {
      response.status(domainStatus(error)).json(body(error.code, error.message));
      return;
    }
    const status = error.getStatus();
    const payload = error.getResponse();
    const message = typeof payload === 'string' ? payload : (payload as ErrorPayload).message;
    if (message === undefined) {
      // A structured body, such as the readiness report, is returned as it is.
      response.status(status).json(payload);
      return;
    }
    response
      .status(status)
      .json(body(httpCode(status), Array.isArray(message) ? message.join('; ') : message));
  }
}

interface ErrorPayload {
  message?: string | string[];
}

function body(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}

function domainStatus(error: DomainError): HttpStatus {
  if (error instanceof NotFoundError) return HttpStatus.NOT_FOUND;
  if (error instanceof ConflictError) return HttpStatus.CONFLICT;
  return HttpStatus.UNPROCESSABLE_ENTITY;
}

function httpCode(status: number): string {
  if (status === 400) return 'validation_error';
  if (status === 404) return 'not_found';
  return 'http_error';
}
