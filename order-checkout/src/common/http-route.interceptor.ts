import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { context } from '@opentelemetry/api';
import { getRPCMetadata, RPCType } from '@opentelemetry/core';
import type { Request } from 'express';
import { Observable } from 'rxjs';

/**
 * Gives the HTTP server span its route template ("POST /api/v1/orders/:id/cancel" instead of
 * "POST"), so traces and the RED metrics derived from them are grouped per endpoint.
 */
@Injectable()
export class HttpRouteInterceptor implements NestInterceptor {
  intercept(execution: ExecutionContext, next: CallHandler): Observable<unknown> {
    const rpc = getRPCMetadata(context.active());
    const route = execution.switchToHttp().getRequest<Request>().route as
      { path?: string } | undefined;
    if (rpc?.type === RPCType.HTTP && route?.path) rpc.route = route.path;
    return next.handle();
  }
}
