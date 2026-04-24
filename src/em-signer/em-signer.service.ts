import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import axios from 'axios';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { MinioService } from '../minio/minio.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppLogger } from '../common/logger/app-logger.service';
import { RequestContext } from '../common/context/request-context.service';

import { v4 as uuidv4 } from 'uuid';
import * as moment from 'moment-timezone';
import { DocumentsService } from '../documents/documents.service';
import { DocumentType } from '../documents/document-type.enum';

type EmSignerPayload = {
  redirectUrl: string;
  sessionKey: string;
  Parameter1: string;
  Parameter2: string;
  Parameter3: string;
};

@Injectable()
export class EmSignerService {
  private readonly documentStore = new Map<string, string>();
  private readonly signerSessionKeys = new Map<string, string>();
  private readonly publicKeyPath =
    process.env.EMSIGNER_PUBLIC_KEY_PATH ??
    path.join(process.cwd(), 'cert', 'certificate 5 (1).cer');

  constructor(
    private readonly prisma: PrismaService,
    private readonly minioService: MinioService,
    private readonly logger: AppLogger,
    private readonly documentsService: DocumentsService,
  ) {}

  private generateSessionKey(): Buffer {
    return crypto.randomBytes(32);
  }

  private encryptWithCertificate(data: Buffer, publicKeyPath: string): string {
    try {
      const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
      const encrypted = crypto.publicEncrypt(
        {
          key: publicKey,
          padding: crypto.constants.RSA_PKCS1_PADDING,
        },
        data,
      );
      return encrypted.toString('base64');
    } catch {
      throw new InternalServerErrorException(
        `Unable to read certificate or encrypt session key from path: ${publicKeyPath}`,
      );
    }
  }

  private encryptJsonDataAES(toEncrypt: string | Buffer, key: Buffer): string {
    const cipher = crypto.createCipheriv('aes-256-ecb', key, Buffer.alloc(0));
    cipher.setAutoPadding(true);
    let encrypted = Buffer.isBuffer(toEncrypt)
      ? cipher.update(toEncrypt, undefined, 'base64')
      : cipher.update(toEncrypt, 'utf8', 'base64');
    encrypted += cipher.final('base64');
    return encrypted;
  }

  private generateSHA256Hash(message: string): Buffer {
    const hash = crypto.createHash('sha256');
    hash.update(message);
    return hash.digest();
  }
  // AES Decryption Function
  private decryptDataAES(text: Buffer, key: Buffer): Buffer {
    try {
      const decipher = crypto.createDecipheriv('aes-256-ecb', key, null);
      decipher.setAutoPadding(true);

      const decrypted = Buffer.concat([
        decipher.update(text),
        decipher.final(),
      ]);

      return decrypted;
    } catch (error) {
      this.logger.info('AES Decryption Error:' + error);
      throw error;
    }
  }

  private getResponseValue(body: Record<string, any>, key: string) {
    return (
      body[key] ??
      body[key.toLowerCase()] ??
      body[key.toUpperCase()] ??
      body[key.charAt(0).toLowerCase() + key.slice(1)]
    );
  }

  private normalizeBase64Payload(value: string): string {
    return value.trim().replace(/ /g, '+').replace(/\r?\n/g, '');
  }

  private buildGatewayRedirectUrl(params: {
    referenceNumber?: string;
    success: boolean;
    documentId?: string | number | bigint;
    errorMessage?: string;
  }): string {
    const baseUrl =
      process.env.EMSIGNER_REDIRECT_URL?.trim() ||
      'https://cpcb-dev.dpgongcp.com/admin/signed_document';
    const redirectUrl = new URL(baseUrl);

    if (params.referenceNumber) {
      redirectUrl.searchParams.set('referenceNumber', params.referenceNumber);
    }

    redirectUrl.searchParams.set('success', String(params.success));

    if (params.documentId !== undefined) {
      redirectUrl.searchParams.set('documentId', String(params.documentId));
    }

    if (params.errorMessage) {
      redirectUrl.searchParams.set('errorMessage', params.errorMessage);
    }

    return redirectUrl.toString();
  }

  private buildIncomingData(params: {
    applicationId: string;
    fileBase64: string;
    user: { id: string; email: string; name: string } | null;
  }) {
    const { applicationId, fileBase64 } = params;
    const callbackUrl = process.env.EMSIGNER_CALLBACK_URL;
    this.logger.info(
      `Constructed callback URL for e-Signer response: ${callbackUrl} for applicationId: ${applicationId}`,
    );
    const configuredPageNumber = Number.parseInt(
      process.env.EMSIGNER_SIGNATURE_PAGE ?? '3',
      10,
    );
    const pageNumber =
      Number.isFinite(configuredPageNumber) && configuredPageNumber > 0
        ? configuredPageNumber
        : 3;
    const pageLevelCoordinates = process.env.EMSIGNER_PAGELEVEL_COORDINATES
      ? `${pageNumber},${process.env.EMSIGNER_PAGELEVEL_COORDINATES}`
      : `${pageNumber},430,110,560,40`;

    return {
      Name: params.user?.name,
      FileType: 'PDF',
      SignatureMode: process.env.EMSIGNER_SIGNATURE_MODE ?? '12,1,2,3',
      AuthToken: process.env.EMSIGNER_AUTH_TOKEN ?? '',
      File: fileBase64,
      PageNumber: pageNumber,
      PreviewRequired: true,
      PagelevelCoordinates: pageLevelCoordinates,
      CustomizeCoordinates: '',
      SUrl: callbackUrl,
      FUrl: callbackUrl,
      CUrl: callbackUrl,
      ReferenceNumber: uuidv4(),
      Enableuploadsignature: true,
      Enablefontsignature: true,
      EnableDrawSignature: true,
      EnableeSignaturePad: false,
      IsCompressed: false,
      IsCosign: false,
      Storetodb: false,
      IsGSTN: false,
      IsGSTN3B: false,
      IsCustomized: false,
      eSign_SignerId: '',
      AuthenticationMode: 1,
      EnableInitials: false,
      IsInitialsCustomized: false,
      InitialsPosition: '',
      InitialsCustomizeCoordinates: '',
      InitialsPagelevelCordinates: '',
      InitialsPageNumbers: '',
      ValidateAllPlaceholders: false,
      Searchtext: '',
      Anchor: 'Middle',
      InitialSearchtext: '',
      InitialsAnchor: '',
      Reason: '',
      DynamicContent:
        process.env.EMSIGNER_DYNAMIC_CONTENT ??
        'W3siS2V5IjoiU2lnbmVkIGJ5IiwiVmFsdWUiOiJrc2hpdGl6In0seyJLZXkiOiJEb2MgSWQiLCJWYWx1ZSI6IjgwRUQyQThGMzYifSx7IktleSI6IkRhdGUiLCJWYWx1ZSI6IjA1IE5vdmVtYmVyIDIwMjUgMTY6MTU6NDIgSVNUIn1d',
      eSignGatewayCustomUI: '',
      eMudhraV2SignatureType: 2,
      eMudhraV2SignatureImage: null,
      eMudhraV2SignatureImageExtension: null,
    };
  }

  private async getDocumentByApplicationId(applicationId: string) {
    if (!applicationId) {
      throw new BadRequestException('applicationId is required');
    }

    let documentId: bigint;
    try {
      const certificateDetails = await this.prisma.certificateDetails.findFirst(
        {
          where: { applicationId: BigInt(applicationId) },
        },
      );

      if (!certificateDetails || !certificateDetails.certificateDocId) {
        this.logger.error(
          `Certificate details not found for applicationId: ${applicationId}`,
        );
        throw new NotFoundException(
          `Certificate details not found for applicationId: ${applicationId}`,
        );
      }

      documentId = certificateDetails?.certificateDocId ?? 0n;
    } catch {
      throw new BadRequestException('applicationId must be a valid numeric id');
    }

    const document = await this.prisma.documentDetails.findUnique({
      where: { id: documentId },
    });

    if (!document) {
      this.logger.error(
        `Document not found for applicationId: ${applicationId}, documentId: ${documentId}`,
      );
      throw new NotFoundException(
        `Document not found for applicationId: ${applicationId}`,
      );
    }

    return document;
  }

  private async readRemoteFile(filePath: string): Promise<Buffer> {
    try {
      const response = await axios.get<ArrayBuffer>(filePath, {
        responseType: 'arraybuffer',
      });
      return Buffer.from(response.data);
    } catch {
      throw new NotFoundException(
        `Unable to download file from URL: ${filePath}`,
      );
    }
  }

  private async readLocalFile(filePath: string): Promise<Buffer> {
    const normalizedPath = filePath.replace(/^[/\\]+/, '');
    const resolvedPath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), normalizedPath);

    try {
      await fs.promises.access(resolvedPath, fs.constants.F_OK);
      return await fs.promises.readFile(resolvedPath);
    } catch {
      throw new NotFoundException(
        `Unable to read file from path: ${resolvedPath}`,
      );
    }
  }

  private async downloadSourceDocument(documentPath: string): Promise<Buffer> {
    if (!documentPath?.trim()) {
      throw new NotFoundException(
        'Document path is missing in DocumentDetails',
      );
    }

    if (/^https?:\/\//i.test(documentPath)) {
      return this.readRemoteFile(documentPath);
    }

    if (path.isAbsolute(documentPath) || documentPath.startsWith('./')) {
      return this.readLocalFile(documentPath);
    }

    try {
      return await this.minioService.downloadFile(
        this.minioService.getBucketName(),
        documentPath,
      );
    } catch {
      try {
        return await this.readLocalFile(documentPath);
      } catch {
        throw new NotFoundException(
          `Unable to download file for DocumentDetails path: ${documentPath}`,
        );
      }
    }
  }

  private buildPayload(
    incomingData: Record<string, unknown>,
    sessionKey: Buffer,
  ): EmSignerPayload {
    const incomingDataString = JSON.stringify(incomingData);
    const encryptedParameter1 = this.encryptWithCertificate(
      sessionKey,
      this.publicKeyPath,
    );
    const encryptedParameter2 = this.encryptJsonDataAES(
      incomingDataString,
      sessionKey,
    );

    const hashedParameter3 = this.generateSHA256Hash(incomingDataString);
    const encryptedParameter3 = this.encryptJsonDataAES(
      hashedParameter3,
      sessionKey,
    );

    return {
      redirectUrl:
        process.env.EMSIGNER_GATEWAY_URL ??
        'https://demogateway-core.emsigner.com/Secure/index',
      sessionKey: sessionKey.toString('base64'),
      Parameter1: encryptedParameter1,
      Parameter2: encryptedParameter2,
      Parameter3: encryptedParameter3,
    };
  }

  async getParameters(user, applicationId: string): Promise<EmSignerPayload> {
    const document = await this.getDocumentByApplicationId(applicationId);
    const fileBuffer = await this.downloadSourceDocument(document.path);
    if (!user) {
      this.logger.warn(
        `Authenticated user details are missing. applicationId: ${applicationId}`,
      );

      new HttpException(
        {
          error: true,
          errorMsg: 'Authenticated user details are missing',
        },
        500,
      );
    }

    //Internal user details
    const userInfo = await this.prisma.user.findFirst({
      where: { username: user.preferred_username, keycloakUserId: user.sub },
    });
    if (!userInfo) {
      this.logger.warn(
        `User not found in database for authenticated user. username: ${user.preferred_username}, keycloakUserId: ${user.sub}`,
      );

      new HttpException(
        {
          error: true,
          errorMsg: 'User not found in database for authenticated user',
        },
        500,
      );
    }

    const incomingData = this.buildIncomingData({
      applicationId,
      fileBase64: fileBuffer.toString('base64'),
      user: user ? { id: user.sub, email: user.email, name: user.name } : null,
    });

    const sessionKey = this.generateSessionKey();
    const payloadData = this.buildPayload(incomingData, sessionKey);
    const referenceNumber = String(incomingData.ReferenceNumber);
    this.signerSessionKeys.set(referenceNumber, sessionKey.toString('base64'));
    this.logger.info(
      `Generated e-Signer payload for applicationId: ${applicationId}, user: ${user?.email ?? 'Unknown User'}`,
    );

    this.logger.info(
      `Storing session key for referenceNumber: ${referenceNumber} with sessionKey: ${sessionKey.toString('base64')}`,
    );

    try {
      await this.prisma.certificateDetails.updateMany({
        where: { applicationId: BigInt(applicationId) },
        data: {
          referenceNo: referenceNumber,
          digitalSignStatus: 0,
          signedBy: userInfo ? BigInt(userInfo.id) : null,
          dateOfSign: moment.tz('Asia/Kolkata').toDate(),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to update certificate details for applicationId: ${applicationId}, referenceNumber: ${referenceNumber} during Initiate Sign Certificate. Error: ${error.message}`,
      );
      throw new HttpException(
        {
          error: true,
          errorMsg: `Failed to update certificate details for applicationId: ${applicationId}`,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return payloadData;
  }

  async handleSignerResponse(body: any): Promise<{
    redirectUrl: string;
  }> {
    const returnStatus = this.getResponseValue(body, 'ReturnStatus');
    const returnValue = this.getResponseValue(body, 'Returnvalue');
    const transactionnumber = this.getResponseValue(body, 'TransactionNumber');
    const referenceNumber = this.getResponseValue(body, 'ReferenceNumber');
    const errorMessage = this.getResponseValue(body, 'ErrorMessage');

    this.logger.info(
      `Handling e-Signer response for referenceNumber: ${referenceNumber}, returnStatus: ${returnStatus}, errorMessage: ${errorMessage ?? 'None'}`,
    );

    if (!referenceNumber) {
      return {
        redirectUrl: this.buildGatewayRedirectUrl({
          success: false,
          errorMessage: 'Missing reference number in e-Signer response',
        }),
      };
    }

    if (returnStatus !== 'Success') {
      this.logger.error(
        `e-Signer process failed for referenceNumber: ${referenceNumber}, errorMessage: ${errorMessage ?? 'No error message provided'}`,
      );
      this.signerSessionKeys.delete(String(referenceNumber));

      await this.prisma.certificateDetails.updateMany({
        where: { referenceNo: referenceNumber },
        data: {
          digitalSignStatus: 0,
          remarks: errorMessage
            ? `e-Signer failed: ${errorMessage}`
            : 'e-Signer process failed',
        },
      });

      return {
        redirectUrl: this.buildGatewayRedirectUrl({
          referenceNumber,
          success: false,
          errorMessage: errorMessage ?? 'e-Signer process failed',
        }),
      };
    }

    if (!returnValue) {
      this.signerSessionKeys.delete(String(referenceNumber));

      await this.prisma.certificateDetails.updateMany({
        where: { referenceNo: referenceNumber },
        data: {
          digitalSignStatus: 0,
          remarks: 'Missing signed payload from e-Signer response',
        },
      });

      return {
        redirectUrl: this.buildGatewayRedirectUrl({
          referenceNumber,
          success: false,
          errorMessage: 'Missing signed payload from e-Signer response',
        }),
      };
    }

    try {
      const bucketName = this.minioService.getBucketName();
      const docType = DocumentType.DIGITAL_SIGNED_DOCUMENT;
      const moduleName = 'e-signer';
      const fileName = `${Date.now()}-signed_${'document'}`;
      const objectName = `${moduleName}/${docType}/${fileName}.pdf`;
      const sessionKey = this.signerSessionKeys.get(String(referenceNumber));
      if (!sessionKey) {
        throw new BadRequestException(
          'Missing session key for signed document response',
        );
      }
      this.logger.info(
        `Session key retrieved for referenceNumber: ${referenceNumber} and sessionKey: ${sessionKey}`,
      );
      this.logger.info(
        `Processing signed document for bucketName: ${bucketName}, objectName: ${objectName}, referenceNumber: ${referenceNumber}`,
      );

      const encryptionKey = Buffer.from(sessionKey, 'base64');
      const encrypted = Buffer.from(
        this.normalizeBase64Payload(String(returnValue)),
        'base64',
      );

      const decrypted = this.decryptDataAES(encrypted, encryptionKey);

      //const base64Decoded = Buffer.from(decrypted).toString('base64');

      const uploadResponse = await this.minioService.uploadFileFromBuffer(
        bucketName,
        objectName,
        decrypted,
        {
          'Content-Type': 'application/pdf',
          'Original-Name': fileName,
        },
        {
          documentType: 'SIGNED_DOCUMENT',
          fileName: fileName,
          referenceNumber: referenceNumber,
        },
      );
      this.logger.info(
        `File uploaded to MinIO: ${objectName} in bucket ${bucketName}`,
      );

      const response = await this.documentsService.SaveDocumentMetadata({
        bucketName: uploadResponse,
        moduleName: moduleName,
        documentType: docType ? (docType as DocumentType) : undefined,
        fileName: fileName,
        createdBy: 'SYSTEM',
        updatedBy: 'SYSTEM',
      });
      this.logger.info(
        `Document metadata saved for file ${objectName} in bucket ${bucketName}`,
      );

      await this.prisma.certificateDetails.updateMany({
        where: { referenceNo: referenceNumber },
        data: {
          signedCertificateDocId: response.id,
          digitalSignStatus: returnStatus === 'Success' ? 1 : 0,
        },
      });
      this.signerSessionKeys.delete(String(referenceNumber));
      this.logger.info(
        `Certificate details updated for referenceNumber: ${referenceNumber} with signedDocId: ${response.id} and digitalSignStatus: ${returnStatus === 'S' ? 1 : 2}`,
      );

      return {
        redirectUrl: this.buildGatewayRedirectUrl({
          referenceNumber,
          success: returnStatus === 'Success',
          documentId: response.id,
        }),
      };
    } catch (error) {
      this.logger.error(
        'Failed to upload file to MinIO after Digital Signed: ' + error.message,
      );
      return {
        redirectUrl: this.buildGatewayRedirectUrl({
          referenceNumber,
          success: false,
          errorMessage:
            'Failed to process signed document after e-Signer completion',
        }),
      };
    }
  }

  getSignedPdfByRef(ref: string): { buffer: Buffer; fileName: string } {
    if (!ref || !this.documentStore.has(ref)) {
      throw new NotFoundException('Document not found or link expired');
    }

    const base64Data = this.documentStore.get(ref) as string;
    return {
      buffer: Buffer.from(base64Data, 'base64'),
      fileName: `${ref}_signed.pdf`,
    };
  }
}
