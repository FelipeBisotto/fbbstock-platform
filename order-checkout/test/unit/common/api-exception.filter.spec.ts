import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ApiExceptionFilter } from '../../../src/common/api-exception.filter';
import { ConflictError, DomainError, NotFoundError } from '../../../src/common/errors';

function handle(error: DomainError | HttpException): { status: number; body: unknown } {
  const sent: { status: number; body: unknown } = { status: 0, body: undefined };
  const json = (body: unknown): void => void (sent.body = body);
  const status = (code: number): { json: typeof json } => {
    sent.status = code;
    return { json };
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  new ApiExceptionFilter().catch(error, host);
  return sent;
}

describe('ApiExceptionFilter', () => {
  it.each([
    [new NotFoundError('No order.'), 404, 'not_found', 'No order.'],
    [new ConflictError('order_rejected', 'Rejected.'), 409, 'order_rejected', 'Rejected.'],
    [new DomainError('some_rule', 'Broken.'), 422, 'some_rule', 'Broken.'],
    [
      new BadRequestException(['a is wrong', 'b is wrong']),
      400,
      'validation_error',
      'a is wrong; b is wrong',
    ],
    [new NotFoundException('Cannot GET /nope'), 404, 'not_found', 'Cannot GET /nope'],
    [new HttpException('Too large', 413), 413, 'http_error', 'Too large'],
  ])('maps %s to the shared error shape', (error, status, code, message) => {
    expect(handle(error)).toEqual({ status, body: { error: { code, message } } });
  });

  it('keeps the readiness report as it is', () => {
    const report = { status: 'down', database: 'ok', broker: 'down' };
    expect(handle(new ServiceUnavailableException(report))).toEqual({ status: 503, body: report });
  });
});
