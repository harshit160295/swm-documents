import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { DocumentType } from './document-type.enum';
import { MinioService } from '../minio/minio.service';

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly minioService: MinioService,
  ) {}

  async saveFilesMetadata(params: {
    documentType: DocumentType;
    doc1?: Express.Multer.File;
    doc2?: Express.Multer.File;
    uploadedBy: number | null;
    companyId?: number | null;
    userId?: number | null;
  }) {
    const { documentType, doc1, doc2, uploadedBy, companyId, userId } = params;

    try {
      // The path where files are stored
      const basePath = process.env.UPLOAD_BASE_URL || '/uploads/documents';

      const filesJson: any = {};
      if (doc1) {
        filesJson.doc1 = {
          filename: doc1.filename,
          originalname: doc1.originalname,
          mimetype: doc1.mimetype,
          size: doc1.size,
          path: join(basePath, doc1.filename),
        };
      }
      if (doc2) {
        filesJson.doc2 = {
          filename: doc2.filename,
          originalname: doc2.originalname,
          mimetype: doc2.mimetype,
          size: doc2.size,
          path: join(basePath, doc2.filename),
        };
      }
      console.log(`Files JSON: ${JSON.stringify(filesJson)}`);
      // Save to DB using Prisma
      const savedRecord = await this.prisma.document.create({
        data: {
          documentType,
          uploadedBy: uploadedBy ? BigInt(uploadedBy) : null,
          files: filesJson,
          companyId: companyId ? BigInt(companyId) : null,
          userRegistrationId: userId ? BigInt(userId) : null,
        },
      });

      return savedRecord;
    } catch (error) {
      console.error('Document Save Error:', error);
      throw new InternalServerErrorException(
        'Failed to save document metadata',
      );
    }
  }

  /**
   * Upload file to MinIO and save metadata
   */
  async SaveDocumentMetadata(params: {
    bucketName?: string;
    moduleName?: string;
    documentType?: DocumentType;
    fileName?: string | null;
    createdBy?: string | null;
    updatedBy?: string | null;
  }) {
    const {
      bucketName,
      moduleName,
      documentType,
      fileName,
      createdBy,
      updatedBy,
    } = params;

    try {
      const bucket = bucketName || this.minioService.getBucketName();

      const savedRecord = await this.prisma.documentDetails.create({
        data: {
          documentType: documentType || '',
          moduleName: moduleName || '',
          path: bucket,
          fileName: fileName || '',
          updatedOn: new Date(),
          createdBy: createdBy ? String(createdBy) : null,
          updatedBy: updatedBy ? String(updatedBy) : null,
        },
      });

      return savedRecord;
    } catch (error) {
      console.error('MinIO Upload Error:', error);
      throw new InternalServerErrorException('Failed to upload file to MinIO');
    }
  }

  /**
   * Upload file to MinIO and save metadata
   */
  async uploadToMinioAndSaveMetadata(params: {
    file: Express.Multer.File;
    bucketName?: string;
    objectName?: string;
    documentType?: DocumentType;
    uploadedBy?: number | null;
    companyId?: number | null;
    userId?: number | null;
  }) {
    const {
      file,
      bucketName,
      objectName,
      documentType,
      uploadedBy,
      companyId,
      userId,
    } = params;

    try {
      const bucket = bucketName || this.minioService.getBucketName();
      const objectNameToUse =
        objectName || `${Date.now()}-${file.originalname}`;

      // Upload to MinIO
      await this.minioService.uploadFileFromBuffer(
        bucket,
        objectNameToUse,
        file.buffer,
        {
          'Content-Type': file.mimetype,
          'Original-Name': file.originalname,
        },
      );

      // Save metadata to database
      const filesJson = {
        minio: {
          bucketName: bucket,
          objectName: objectNameToUse,
          originalname: file.originalname,
          mimetype: file.mimetype,
          size: file.size,
        },
      };

      const savedRecord = await this.prisma.document.create({
        data: {
          documentType: documentType || '',
          uploadedBy: uploadedBy ? BigInt(uploadedBy) : null,
          files: filesJson,
          companyId: companyId ? BigInt(companyId) : null,
          userRegistrationId: userId ? BigInt(userId) : null,
        },
      });

      return savedRecord;
    } catch (error) {
      console.error('MinIO Upload Error:', error);
      throw new InternalServerErrorException('Failed to upload file to MinIO');
    }
  }

  /**
   * Get presigned download URL for MinIO object
   */
  async getDownloadUrl(
    bucketName: string,
    objectName: string,
    expirySeconds?: number,
  ): Promise<string> {
    try {
      return await this.minioService.getDownloadUrl(
        bucketName,
        objectName,
        expirySeconds,
      );
    } catch (error) {
      console.error('Get Download URL Error:', error);
      throw new InternalServerErrorException('Failed to generate download URL');
    }
  }

  /**
   * Delete file from MinIO and optionally from database
   */
  async deleteFromMinioAndDb(
    documentId: bigint,
    bucketName: string,
    objectName: string,
  ): Promise<void> {
    try {
      // Delete from MinIO
      await this.minioService.deleteFile(bucketName, objectName);

      // Delete from database
      await this.prisma.document.delete({
        where: { id: documentId },
      });
    } catch (error) {
      console.error('Delete from MinIO Error:', error);
      throw new InternalServerErrorException(
        'Failed to delete file from MinIO',
      );
    }
  }
}
