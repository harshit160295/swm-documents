import { Injectable, Scope } from '@nestjs/common';
import { winstonConfig } from '../logger/Winston.config';
import { RequestContext } from '../context/request-context.service';

@Injectable({ scope: Scope.DEFAULT })
export class AppLogger {
  /**
   * Formats the log message with context from ALS or static RequestContext.
   */
  private formatMessage(message: string) {
    // Try to get context from ALS (AsyncLocalStorage)
    const ip = RequestContext.get('ip') || 'N/A';
    const user = RequestContext.get('user');
    const requestId = RequestContext.get('requestId') || 'N/A';
    const controller = RequestContext.get('controller') || 'N/A';
    const handler = RequestContext.get('handler') || 'N/A';
    const userId = user?.sub || user?.id || 'Anonymous';
    const timestamp = new Date().toISOString();
    return `${timestamp} | ${ip} | ${message} | RequestID: ${requestId} | Controller: ${controller} | Handler: ${handler} | User: ${userId}`;
  }

  info(message: string) {
    winstonConfig.info(this.formatMessage(message));
  }

  warn(message: string) {
    winstonConfig.warn(this.formatMessage(message));
  }

  error(message: string) {
    winstonConfig.error(this.formatMessage(message));
  }
}
