import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable, tap, catchError } from 'rxjs';

import { winstonConfig } from '../logger/Winston.config';
import { RequestContext } from '../context/request-context.service';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const start = process.hrtime();

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();

    const controller = context.getClass().name;
    const handler = context.getHandler().name;

    const { method, originalUrl } = req;
    const ip = req.clientIp;
    const requestId = req.requestId;
    const userId = req.user?.id || 'Anonymous';
    const protocol =
      (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() ||
      req.protocol ||
      'http';
    const host =
      (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() ||
      req.headers.host ||
      'localhost';

    // Set context values for logger
    RequestContext.set('requestId', requestId);
    RequestContext.set('controller', controller);
    RequestContext.set('handler', handler);
    RequestContext.set('protocol', protocol);
    RequestContext.set('host', host);

    const startTimestamp = new Date().toISOString();
    winstonConfig.info(
      `${startTimestamp} | ${ip} | Request Started: ${method} ${originalUrl} | Status: ${res.statusCode} | Duration: 0ms | RequestID: ${requestId} | Controller: ${controller} | Handler: ${handler} | User: ${userId}`,
    );

    return next.handle().pipe(
      tap(() => {
        const diff = process.hrtime(start);
        const durationMs = (diff[0] * 1e3 + diff[1] / 1e6).toFixed(2);
        const endTimestamp = new Date().toISOString();

        winstonConfig.info(
          `${endTimestamp} | ${ip} | Request Completed: ${method} ${originalUrl} | Status: ${res.statusCode} | Duration: ${durationMs}ms | RequestID: ${requestId} | Controller: ${controller} | Handler: ${handler} | User: ${userId}`,
        );
      }),
      catchError((err) => {
        const diff = process.hrtime(start);
        const durationMs = (diff[0] * 1e3 + diff[1] / 1e6).toFixed(2);

        winstonConfig.error(
          `${new Date().toISOString()} | ${ip} | ERROR: ${method} ${originalUrl} | Status: ${res.statusCode} | Duration: ${durationMs}ms | RequestID: ${requestId} | Controller: ${controller} | Handler: ${handler} | User: ${userId} | Message: ${err}`,
        );

        throw err;
      }),
    );
  }
}
