import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../prisma/prisma.service';
import { KeycloakConnectModule } from 'nest-keycloak-connect';
import { MinioModule } from '../minio/minio.module';
import { AppLogger } from '../common/logger/app-logger.service';

const isAuthEnabled = process.env.DISABLE_AUTH !== 'true';

@Module({
  imports: [
    MinioModule,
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
  ],
  controllers: [DocumentsController],
  providers: [DocumentsService, PrismaService, AppLogger],
})
export class DocumentsModule {}
