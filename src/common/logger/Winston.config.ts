import * as winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { utilities as nestWinstonModuleUtilities } from 'nest-winston';

const logFormat = winston.format.printf(({ level, message }) => {
  return `${level.toUpperCase()} - ${message}`;
});

export const winstonConfig = winston.createLogger({
  level: 'info',
  format: logFormat,
  transports: [
    // Console
    new winston.transports.Console(),

    // Daily Application Logs
    new DailyRotateFile({
      dirname: 'logs',
      filename: 'SWM_DOCUMENT_APPLICATION-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxSize: '20m',
      maxFiles: '14d',
      level: 'info',
    }),

    // Error Logs (separate file)
    new DailyRotateFile({
      dirname: 'logs',
      filename: 'SWM_ADMIN_ERROR-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxSize: '20m',
      maxFiles: '30d',
      level: 'error',
    }),
  ],
});
