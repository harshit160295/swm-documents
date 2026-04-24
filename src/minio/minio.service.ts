import { Injectable, Inject, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import * as Minio from 'minio';
import { minioConfig } from './minio.config';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class MinioService {
  private minioClient: Minio.Client;
  private readonly logger = new Logger(MinioService.name);

  constructor(
    @Inject(minioConfig.KEY)
    private readonly config: ConfigType<typeof minioConfig>,
  ) {
    this.minioClient = new Minio.Client({
      endPoint: this.config.endPoint,
      port: this.config.port,
      useSSL: this.config.useSSL,
      accessKey: this.config.accessKey,
      secretKey: this.config.secretKey,
      region: this.config.region,
    });
  }

  /**
   * Upload a file to MinIO
   */
  async uploadFile(
    bucketName: string,
    objectName: string,
    filePath: string,
    metadata?: { [key: string]: string },
  ): Promise<string> {
    try {
      // Ensure bucket exists
      const exists = await this.minioClient.bucketExists(bucketName);
      if (!exists) {
        await this.minioClient.makeBucket(bucketName, this.config.region);
        this.logger.log(`Bucket ${bucketName} created`);
      }

      // Upload file
      const fileStream = fs.createReadStream(filePath);
      const stats = fs.statSync(filePath);

      await this.minioClient.putObject(
        bucketName,
        objectName,
        fileStream,
        stats.size,
        metadata || {},
      );

      this.logger.log(`File ${objectName} uploaded to ${bucketName}`);
      return objectName;
    } catch (error) {
      this.logger.error(`Error uploading file: ${error.message}`);
      throw error;
    }
  }

  /**
   * Upload file from buffer
   */
  async uploadFileFromBuffer(
    bucketName: string,
    objectName: string,
    buffer: Buffer,
    metadata?: { [key: string]: string },
    tags?: { [key: string]: string },
  ): Promise<string> {
    try {
      // Ensure bucket exists
      const exists = await this.minioClient.bucketExists(bucketName);
      if (!exists) {
        await this.minioClient.makeBucket(bucketName, this.config.region);
        this.logger.log(`Bucket ${bucketName} created`);
      }

      await this.minioClient.putObject(
        bucketName,
        objectName,
        buffer,
        buffer.length,
        metadata || {},
      );

      // Set tags if provided
      if (tags && Object.keys(tags).length > 0) {
        try {
          await this.minioClient.setObjectTagging(bucketName, objectName, tags);
          this.logger.log(
            `Tags set for ${objectName}: ${JSON.stringify(tags)}`,
          );
        } catch (tagError) {
          this.logger.warn(
            `Warning: Could not set tags for ${objectName}: ${tagError.message}. File uploaded successfully but tags may not be set.`,
          );
        }
      }

      this.logger.log(`File ${objectName} uploaded to ${bucketName}`);
      return objectName;
    } catch (error) {
      this.logger.error(`Error uploading file from buffer: ${error.message}`);
      throw error;
    }
  }

  /**
   * Download file from MinIO
   */
  async downloadFile(bucketName: string, objectName: string): Promise<Buffer> {
    try {
      const dataStream = await this.minioClient.getObject(
        bucketName,
        objectName,
      );

      return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];

        dataStream.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });

        dataStream.on('end', () => {
          resolve(Buffer.concat(chunks));
        });

        dataStream.on('error', (error) => {
          this.logger.error(`Error downloading file: ${error.message}`);
          reject(error);
        });
      });
    } catch (error) {
      this.logger.error(`Error downloading file: ${error.message}`);
      throw error;
    }
  }

  /**
   * Delete file from MinIO
   */
  async deleteFile(bucketName: string, objectName: string): Promise<void> {
    try {
      await this.minioClient.removeObject(bucketName, objectName);
      this.logger.log(`File ${objectName} deleted from ${bucketName}`);
    } catch (error) {
      this.logger.error(`Error deleting file: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get file metadata
   */
  async getFileMetadata(
    bucketName: string,
    objectName: string,
  ): Promise<Minio.BucketItemStat> {
    try {
      const stat = await this.minioClient.statObject(bucketName, objectName);
      return stat;
    } catch (error) {
      this.logger.error(`Error getting file metadata: ${error.message}`);
      throw error;
    }
  }

  /**
   * List objects in bucket
   */
  async listObjects(bucketName: string, prefix?: string): Promise<string[]> {
    try {
      const objects: string[] = [];
      const objectsList = this.minioClient.listObjects(
        bucketName,
        prefix,
        true,
      );

      return new Promise((resolve, reject) => {
        objectsList.on('data', (obj) => {
          if (obj.name) {
            objects.push(obj.name);
          }
        });

        objectsList.on('error', (error) => {
          this.logger.error(`Error listing objects: ${error.message}`);
          reject(error);
        });

        objectsList.on('end', () => {
          resolve(objects);
        });
      });
    } catch (error) {
      this.logger.error(`Error listing objects: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get presigned URL for download
   */
  async getDownloadUrl(
    bucketName: string,
    objectName: string,
    expirySeconds: number = 24 * 60 * 60, // 24 hours by default
  ): Promise<string> {
    try {
      const url = await this.minioClient.presignedGetObject(
        bucketName,
        objectName,
        expirySeconds,
      );
      return url;
    } catch (error) {
      this.logger.error(`Error generating presigned URL: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get presigned URL for upload
   */
  async getUploadUrl(
    bucketName: string,
    objectName: string,
    expirySeconds: number = 24 * 60 * 60, // 24 hours by default
  ): Promise<string> {
    try {
      const url = await this.minioClient.presignedPutObject(
        bucketName,
        objectName,
        expirySeconds,
      );
      return url;
    } catch (error) {
      this.logger.error(
        `Error generating presigned upload URL: ${error.message}`,
      );
      throw error;
    }
  }

  /**
   * Get object tags
   */
  async getObjectTags(
    bucketName: string,
    objectName: string,
  ): Promise<{ [key: string]: string }> {
    try {
      const tags = await this.minioClient.getObjectTagging(
        bucketName,
        objectName,
      );
      // Convert Tag[] to object format
      const tagsObj: { [key: string]: string } = {};
      if (Array.isArray(tags)) {
        tags.forEach((tag) => {
          tagsObj[tag.Key] = tag.Value;
        });
      }
      return tagsObj;
    } catch (error) {
      this.logger.error(`Error getting object tags: ${error.message}`);
      throw error;
    }
  }

  /**
   * Get configured bucket name
   */
  getBucketName(): string {
    return this.config.bucketName;
  }
}
