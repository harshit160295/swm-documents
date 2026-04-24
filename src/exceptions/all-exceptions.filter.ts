import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  PrismaClientKnownRequestError,
  PrismaClientUnknownRequestError,
  PrismaClientValidationError,
} from '@prisma/client/runtime/client';
import util from 'util';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const timestamp = new Date().toISOString();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    // Handle NestJS HttpException (400, 404, 401, etc.)
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        message = (res as any).message || (res as any).errorMsg || message;
      }
    }

    // ───────────────────────────────────────
    // Handle Prisma Client Known Errors
    // ───────────────────────────────────────
    if (exception instanceof PrismaClientKnownRequestError) {
      this.logger.error(`Prisma Error: ${JSON.stringify(exception)}`);

      switch (exception.code) {
        case 'P2002':
          // Unique constraint failed
          status = HttpStatus.CONFLICT;
          message = `A record with this ${exception.meta?.target} already exists`;
          break;

        case 'P2003':
          // Foreign key constraint failed
          status = HttpStatus.BAD_REQUEST;
          message = `Invalid reference for field: ${exception.meta?.field_name}`;
          break;

        case 'P2025':
          // Record not found
          status = HttpStatus.NOT_FOUND;
          message = `Record not found`;
          break;

        default:
          status = HttpStatus.BAD_REQUEST;
          message = `Database error (code: ${exception.code})`;
      }
    }

    // ───────────────────────────────────────
    // Handle Prisma Unknown Errors
    // ───────────────────────────────────────
    else if (exception instanceof PrismaClientUnknownRequestError) {
      this.logger.error(`Prisma Unknown Error: ${exception.message}`);
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message = 'Unknown database error';
    }

    // ───────────────────────────────────────
    // Handle Prisma Validation Errors
    // ───────────────────────────────────────
    else if (exception instanceof PrismaClientValidationError) {
      this.logger.error(`Prisma Validation Error: ${exception.message}`);
      status = HttpStatus.BAD_REQUEST;
      message = 'Invalid data for database operation';
    }

    // ───────────────────────────────────────
    // Handle NestJS HttpExceptions
    // ───────────────────────────────────────
    else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object') {
        message = (res as any).message || message;
      }
    }

    // ───────────────────────────────────────
    // All Other Unhandled Errors
    // ───────────────────────────────────────
    else {
      this.logger.error(
        `Unhandled Error: ${util.inspect(exception, { showHidden: true, depth: null })}`,
      );
    }

    // Standard JSON response
    response.status(status).json({
      statusCode: status,
      path: request.url,
      timestamp,
      message,
    });
  }
}
