import { Module } from '@nestjs/common';
import { EmSignerController } from './em-signer.controller';
import { EmSignerService } from './em-signer.service';
import { MinioModule } from '../minio/minio.module';
import { PrismaService } from '../prisma/prisma.service';
import { AppLogger } from '../common/logger/app-logger.service';
import { KeycloakConnectModule } from 'nest-keycloak-connect';
import { DocumentsService } from 'src/documents/documents.service';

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
  controllers: [EmSignerController],
  providers: [EmSignerService, PrismaService, AppLogger, DocumentsService],
})
export class EmSignerModule {}
