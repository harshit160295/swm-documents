import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';
import { ValidationPipe } from '@nestjs/common';
import { NoAuthGuard } from './guards/no-auth.guard'; // <-- create this file
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './exceptions/all-exceptions.filter';
import { join } from 'path';
import * as express from 'express';
import { sessionIdMiddleware } from './common/logger/session.middleware';
import { LoggingInterceptor } from './common/logger/logging.interceptor';
import * as crypto from 'crypto';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // SECURITY: Reduced body size limit - 80MB is sufficient for most API operations
  app.use(express.json({ limit: '80mb' }));
  app.use(express.urlencoded({ limit: '80mb', extended: true }));

  // Security middlewares
  app.use((req, res, next) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res.locals.nonce = nonce;
    helmet({
      // Content Security Policy
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", `'nonce-${nonce}'`],
          styleSrc: ["'self'"],
          imgSrc: ["'self'"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: [],
        },
      },

      // XSS Protection (legacy)
      xssFilter: true,

      // Prevent clickjacking
      frameguard: {
        action: 'sameorigin',
      },

      // No caching of sensitive data
      noSniff: true,
      hidePoweredBy: true,

      // HSTS
      hsts: {
        maxAge: 31536000, // 1 year
        includeSubDomains: true,
        preload: true,
      },
      // Cache-Control
      // noCache: true, // Removed: not a valid helmet option
    })(req, res, next);
  });

  const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:4200',
    'http://localhost:4201',
    'http://localhost:3000',
    'http://localhost:8081',
    'http://localhost:8086',
    'https://cpcb-dev.dpgongcp.com',
    'https://cpcb.dpgongcp.com',
    'https://cpcb-uat.dpgongcp.com',
    'https://cpcb-dev.dpgongcp.com/',
    'https://eprusedoil.cpcb.gov.in/',
    'https://etp.mstcindia.co.in/',
    'https://epr-v3.cpcbeprplastic.in:8091/#/',
    'https://vpat-battery.writso.com/',
    'https://ewastestg.cpcb.gov.in/',
    'https://uat-tyre.writso.com/',
    'https://epr.cpcb.gov.in',
    'http://115.112.199.60',
    'http://localhost:4202',
    'https://swm-dev.dpgongcp.com',
  ];

  //Allowed origin is set to true for Testing
  app.enableCors({
    origin: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  /* app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        console.error('❌ CORS blocked:', origin);
        callback(new Error('Not allowed by CORS'));
      }
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  }); */

  // Global DTO validation & sanitization
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // Strip unknown fields
      forbidNonWhitelisted: true, // Throw error for extra fields
      transform: true, // Auto-transform primitives
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global prefix for all routes
  app.setGlobalPrefix('api/v1');

  // serve uploads folder (be careful in prod)
  app.use(
    '/uploads/documents',
    express.static(join(process.cwd(), 'uploads', 'documents')),
  );

  // ------------------------------
  // Global AuthGuard setup
  const isAuthEnabled = process.env.DISABLE_AUTH !== 'true';
  if (isAuthEnabled) {
    // AuthGuard is already registered as global guard in app.module.ts
    console.log('✅ Authentication enabled with Keycloak');
  } else {
    const noAuthGuard = new NoAuthGuard();
    app.useGlobalGuards(noAuthGuard);
    console.log('⚠️  Authentication disabled - using NoAuthGuard');
  }
  // ------------------------------

  // Swagger configuration
  const config = new DocumentBuilder()
    .setTitle('SWM-DOCUMENT REST API')
    .setDescription('API documentation for SWM-DOCUMENT')
    .setVersion('1.0')
    .addBearerAuth() // Optional: for JWT auth
    .addServer('/swmdocument')
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    ignoreGlobalPrefix: false,
  });
  SwaggerModule.setup(process.env.SWAGGER_PATH || 'api', app, document);
  app.useGlobalFilters(new AllExceptionsFilter());

  (BigInt.prototype as any).toJSON = function () {
    return this.toString();
  };
  app.use(sessionIdMiddleware);
  app.useGlobalInterceptors(new LoggingInterceptor());
  await app.listen(process.env.APP_PORT || 8086);
}

bootstrap();
