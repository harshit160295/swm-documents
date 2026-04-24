import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { DocumentsModule } from './documents/documents.module';
import { PrismaService } from './prisma/prisma.service';
import { AuthGuard } from 'nest-keycloak-connect';
import { KeycloakConnectModule } from 'nest-keycloak-connect';
import { APP_GUARD } from '@nestjs/core';
import { PermissionsPolicyMiddleware } from './common/middleware/permissions-policy.middleware';
import { EmSignerModule } from './em-signer/em-signer.module';

const isAuthEnabled = process.env.DISABLE_AUTH !== 'true';

@Module({
  imports: [
    // Conditionally register Keycloak only if auth is enabled
    ...(isAuthEnabled
      ? [
          KeycloakConnectModule.register({
            authServerUrl: process.env.KEYCLOAK_AUTH_SERVER_URL,
            realm: process.env.KEYCLOAK_REALM,
            clientId: process.env.KEYCLOAK_CLIENT_ID,
            secret: process.env.KEYCLOAK_CLIENT_SECRET!,
          }),
        ]
      : []),

    DocumentsModule,

    EmSignerModule,
  ],
  providers: [
    PrismaService,
    ...(isAuthEnabled
      ? [
          {
            provide: APP_GUARD,
            useClass: AuthGuard,
          },
        ]
      : []),
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(PermissionsPolicyMiddleware).forRoutes('*');
  }
}
