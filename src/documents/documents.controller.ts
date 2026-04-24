import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  UploadedFiles,
  UseInterceptors,
  BadRequestException,
  HttpCode,
  HttpStatus,
  Req,
  InternalServerErrorException,
  UseGuards,
  NotFoundException,
  Param,
  Res,
  Query,
  Logger,
  UseFilters,
} from '@nestjs/common';
import {
  ApiTags,
  ApiConsumes,
  ApiOperation,
  ApiBody,
  ApiResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { UploadDocumentDto } from './dto/upload-document.dto';
import { DocumentsService } from './documents.service';
import type { Request, Response } from 'express';
import { DocumentType } from './document-type.enum';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser, AuthGuard, Public, Resource, Scopes } from 'nest-keycloak-connect';
import { NoAuthGuard } from '../guards/no-auth.guard';
import { MinioService } from '../minio/minio.service';
import { AppLogger } from '../common/logger/app-logger.service';
import { create } from 'domain';
import { ALLOWED_MIME_TYPES } from '../common/utils/fileFilters';
import { MulterExceptionFilter } from '../common/utils/multerExceptionFilter';
import { join } from 'path';
import { createReadStream, existsSync } from 'fs';

const isAuthEnabled = process.env.DISABLE_AUTH !== 'true';
const guard = isAuthEnabled ? AuthGuard : NoAuthGuard;
const configuredFileSizeLimitMb = Number(process.env.FILE_SIZE_LIMIT);
const fileSizeLimitBytes =
  Number.isFinite(configuredFileSizeLimitMb) && configuredFileSizeLimitMb > 0
    ? configuredFileSizeLimitMb * 1024 * 1024
    : undefined;

@ApiTags('documents')
@Controller('documents')
@UseGuards(NoAuthGuard)
@Resource('documents')
export class DocumentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly documentsService: DocumentsService,
    private readonly minioService: MinioService,
    private readonly logger: AppLogger,
  ) {}

  // Original upload endpoint - commented out as it requires removed services
  // Uncomment and adjust if needed based on your actual service structure
  /*
  @Post('upload')
  @Public()
  @UseGuards(NoAuthGuard)
  @Scopes('documents:upload')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Upload two documents along with document type' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'Upload two documents and choose document type',
    schema: {
      type: 'object',
      properties: {
        documentType: {
          type: 'string',
          enum: Object.values(DocumentType),
        },
        doc1: {
          type: 'string',
          format: 'binary',
        },
        doc2: {
          type: 'string',
          format: 'binary',
        },
        companyId: {
          type: 'string',
          description: 'Company ID for which document is being uploaded',
        },
        userRegistrationId: {
          type: 'string',
          description: 'User Registration ID who is uploading the document',
        },
      },
      required: [],
    },
  })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'doc1', maxCount: 1 },
        { name: 'doc2', maxCount: 1 },
      ],
      multerOptions,
    ),
  )
  @ApiResponse({
    status: 201,
    description: 'Documents uploaded successfully',
  })
  async upload(
    @UploadedFiles()
    files: { doc1?: Express.Multer.File[]; doc2?: Express.Multer.File[] } = {},
    @Body() body: UploadDocumentDto,
    @Req() req: Request,
  ) {
    const uploadedBy = (req as any).user?.id || null;
    const companyId = body.companyId ? parseInt(body.companyId, 10) : null;
    const userId = body.userRegistrationId
      ? parseInt(body.userRegistrationId, 10)
      : null;

    if (!userId) {
      throw new BadRequestException('userRegistrationId is required.');
    }
    // Extract files safely (documents optional)
    const doc1: Express.Multer.File | undefined =
      Array.isArray(files?.doc1) && files.doc1.length > 0
        ? files.doc1[0]
        : undefined;

    const doc2: Express.Multer.File | undefined =
      Array.isArray(files?.doc2) && files.doc2.length > 0
        ? files.doc2[0]
        : undefined;

    // 1. Save the documents metadata (even if both docs are null)
    const saved = await this.documentsService.saveFilesMetadata({
      documentType: body.documentType ?? '',
      doc1: doc1,
      doc2: doc2,
      uploadedBy,
      companyId: companyId,
      userId: userId,
    });

    //2. Fetch UserRegistration Data
    const regUser = await this.prisma.userRegistration.findUnique({
      where: { id: userId ? BigInt(userId) : BigInt(0) },
    });

    if (!regUser) {
      throw new InternalServerErrorException(
        'User Registration record not found',
      );
    }

    // 3. Prevent Duplicate Users
    const existingUser = await this.prisma.user.findUnique({
      where: { email: regUser.email },
    });

    let user;
    // 4. Insert into USERS table
    if (!existingUser) {
      user = await this.userService.create({
        email: regUser.email,
        username: '',
        name: regUser.name ?? '',
        designation: regUser.designation ?? '',
        panNumber: regUser.pan ?? '',
        mobile: regUser.mobile ?? '',
        password: regUser.password ?? '',
        keycloakUserId: '',
        companyId: companyId ? companyId : 0,
        status: 'ACTIVE',
      });
      const emailTemplateName = 'Registration Successful';
      await this.notificationsService.newEmailOTPSent(
        emailTemplateName,
        user.data.email,
        user.data.id,
        { ceprId: user.data.ceprId },
        {
          ceprId: user.data.ceprId,
          panNo: user.data.panNumber,
          helpdesk: process.env.HELPDESK_EMAIL,
        },
        {},
      );
      const smsTemplateName = 'Registration Successful';
      await this.notificationsService.newSMSOTPSent(
        smsTemplateName,
        user.data.mobile,
        user.data.id,
        {
          ceprId: user.data.username,
          panNo: user.data.panNumber,
        },
        {},
      );
      console.log('User created with ID:', user);
    } else {
      let smsTemplateName = 'Registration Failed';
      await this.notificationsService.newSMSOTPSent(
        smsTemplateName,
        regUser.mobile,
        regUser.id,
        {
          helpDesk: process.env.HELPDESK_URL,
        },
        {},
      );
      console.log('User already exists with email:', regUser.email);
      return {
        message: 'User already exists',
        data: saved,
      };
    }

    return {
      message: 'Documents uploaded successfully',
      data: { ...saved, ceprId: user.data.username },
    };
  }
  */

  @Post('upload')
  @Public()
  @UseGuards(NoAuthGuard)
  @UseFilters(MulterExceptionFilter)
  @Scopes('documents:upload')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Upload file to MinIO with optional tags' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description:
      'Upload file to MinIO using configured bucket with optional tags',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
        moduleName: {
          type: 'string',
          description: 'Module name (will be used as folder path)',
          example: 'registration',
        },
        docType: {
          type: 'string',
          description: 'Document type (will be used as folder path)',
          example: 'invoice',
        },
        tags: {
          type: 'string',
          description:
            'Optional JSON string with custom tags (e.g., {"tag1":"value1","tag2":"value2"})',
          example: '{"department":"finance","status":"active"}',
        },
        createdBy: {
          type: 'string',
          description: 'User who created the document',
          example: 'admin_user',
        },
        updatedBy: {
          type: 'string',
          description: 'User who last updated the document',
          example: 'admin_user',
        },
      },
      required: ['file', 'moduleName', 'docType'],
    },
  })
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'file', maxCount: 1 }], {
      ...(fileSizeLimitBytes
        ? { limits: { fileSize: fileSizeLimitBytes } }
        : {}),
      fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              `Invalid file type. Allowed: zip, image, pdf, doc, excel `,
            ),
            false,
          );
        }
      },
    }),
  )
  @ApiResponse({
    status: 201,
    description: 'File uploaded successfully',
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string' },
        data: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            moduleName: { type: 'string' },
            documentType: { type: 'string' },
            path: { type: 'string' },
            createdOn: { type: 'string', format: 'date-time' },
            createdBy: { type: 'string' },
            updatedOn: { type: 'string', format: 'date-time' },
            updatedBy: { type: 'string' },
            objectName: { type: 'string' },
            bucketName: { type: 'string' },
            size: { type: 'number' },
            mimetype: { type: 'string' },
            tags: { type: 'object' },
          },
        },
      },
    },
  })
  async uploadFile(
    @UploadedFiles() files: { file?: Express.Multer.File[] },
    @Body()
    body: {
      moduleName: string;
      docType: string;
      tags?: string;
      createdBy?: string;
      updatedBy?: string;
    },
  ) {
    this.logger.info(
      'Received file upload request to MinIO' + JSON.stringify(body),
    );
    if (!files?.file || files.file.length === 0) {
      throw new BadRequestException('File is required');
    }

    if (!body.docType || body.docType.trim() === '') {
      throw new BadRequestException('docType is required');
    }

    if (!body.moduleName || body.moduleName.trim() === '') {
      throw new BadRequestException('moduleName is required');
    }

    const file = files.file[0];
    if (!file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Uploaded file is empty');
    }

    const bucketName = this.minioService.getBucketName();
    const docType = body.docType.trim();
    const moduleName = body.moduleName.trim();
    const fileName = `${Date.now()}-${file.originalname}`;
    const objectName = `${moduleName}/${docType}/${fileName}`;

    // Create default tag with original filename
    const defaultTags = {
      file_name: file.originalname,
    };

    // Merge with user-provided tags if any
    let allTags = { ...defaultTags };
    if (body.tags) {
      try {
        const userTags =
          typeof body.tags === 'string' ? JSON.parse(body.tags) : body.tags;
        allTags = { ...allTags, ...userTags };
      } catch (error) {
        throw new BadRequestException(
          'Invalid tags format. Must be valid JSON object',
        );
      }
    }

    try {
      const uploadResponse = await this.minioService.uploadFileFromBuffer(
        bucketName,
        objectName,
        file.buffer,
        {
          'Content-Type': file.mimetype,
          'Original-Name': file.originalname,
        },
        allTags,
      );
      this.logger.info(
        `File uploaded to MinIO: ${objectName} in bucket ${bucketName}`,
      );

      const response = await this.documentsService.SaveDocumentMetadata({
        bucketName: uploadResponse,
        moduleName: body.moduleName,
        documentType: docType ? (docType as DocumentType) : undefined,
        fileName: file.originalname,
        createdBy: body.createdBy || 'SYSTEM',
        updatedBy: body.updatedBy || 'SYSTEM',
      });
      this.logger.info(
        `Document metadata saved for file ${objectName} in bucket ${bucketName}`,
      );

      return {
        message: 'File uploaded to MinIO successfully',
        data: {
          ...response,
          objectName,
          bucketName,
          size: file.size,
          mimetype: file.mimetype,
          originalName: file.originalname,
          tags: allTags,
        },
      };
    } catch (error) {
      this.logger.error('Failed to upload file to MinIO: ' + error.message);
      throw new InternalServerErrorException(
        `Failed to upload file to MinIO: ${error.message}`,
      );
    }
  }

  @Get('metadata')
  @Public()
  @UseGuards(NoAuthGuard)
  @ApiOperation({ summary: 'Get document metadata from MinIO' })
  @ApiQuery({
    name: 'filePath',
    type: 'string',
    description: 'File path (e.g., teams/1735564800000-document.pdf)',
    example:
      'teams/1767079738149-teams_error_Screenshot%202025-12-11%20220614.png',
  })
  @ApiResponse({
    status: 200,
    description: 'Document metadata retrieved successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'File not found',
  })
  async getMetadata(@Query() query: { filePath: string }) {
    try {
      let { filePath } = query;
      this.logger.info(
        'Received request for file metadata from MinIO: ' + filePath,
      );
      // Decode URL-encoded characters (e.g., spaces as %20)
      filePath = decodeURIComponent(filePath);
      if (!filePath || filePath.trim() === '') {
        throw new BadRequestException('File path is required');
      }
      const bucketName = this.minioService.getBucketName();
      const objectName = filePath;

      const metadata = await this.minioService.getFileMetadata(
        bucketName,
        objectName,
      );
      this.logger.info(
        `Metadata retrieved for file ${objectName} in bucket ${bucketName}`,
      );
      return {
        message: 'Document metadata retrieved successfully',
        data: {
          objectName,
          bucketName,
          size: metadata.size,
          etag: metadata.etag,
          lastModified: metadata.lastModified,
          contentType:
            metadata.metaData?.['content-type'] || 'application/octet-stream',
        },
      };
    } catch (error) {
      this.logger.error(
        'Failed to retrieve metadata from MinIO: ' + error.message,
      );
      if (error.code === 'NoSuchKey') {
        throw new NotFoundException('File not found in MinIO');
      }
      throw new InternalServerErrorException(
        `Failed to retrieve metadata: ${error.message}`,
      );
    }
  }

  @Get('metadataById')
  @Public()
  @UseGuards(NoAuthGuard)
  @ApiOperation({ summary: 'Get document metadata from MinIO' })
  @ApiQuery({
    name: 'documentId',
    type: 'number',
    description: 'Document ID (e.g., 1)',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Document metadata retrieved successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'File not found',
  })
  async getMetadataById(@Query() query: { documentId: number }) {
    try {
      let { documentId } = query;
      const documentDetails: any = await this.prisma.documentDetails.findUnique(
        {
          where: { id: BigInt(documentId) },
        },
      );
      if (!documentDetails)
        throw new NotFoundException('Document Id not found');
      let filePath = documentDetails?.path ?? null;
      this.logger.info(
        'Received request for file metadata from MinIO: ' + filePath,
      );
      // Decode URL-encoded characters (e.g., spaces as %20)
      filePath = decodeURIComponent(filePath);
      if (!filePath || filePath.trim() === '') {
        throw new BadRequestException('File path is required');
      }
      const bucketName = this.minioService.getBucketName();
      const objectName = filePath;

      const metadata = await this.minioService.getFileMetadata(
        bucketName,
        objectName,
      );
      this.logger.info(
        `Metadata retrieved for file ${objectName} in bucket ${bucketName}`,
      );
      return {
        message: 'Document metadata retrieved successfully',
        data: {
          objectName,
          bucketName,
          size: metadata.size,
          etag: metadata.etag,
          lastModified: metadata.lastModified,
          contentType:
            metadata.metaData?.['content-type'] || 'application/octet-stream',
        },
      };
    } catch (error) {
      this.logger.error(
        'Failed to retrieve metadata from MinIO: ' + error.message,
      );
      if (error.code === 'NoSuchKey') {
        throw new NotFoundException('File not found in MinIO');
      }
      throw new InternalServerErrorException(
        `Failed to retrieve metadata: ${error.message}`,
      );
    }
  }

  @Get('download')
  @Public()
  @UseGuards(NoAuthGuard)
  @ApiOperation({ summary: 'Download file from configured MinIO bucket' })
  @ApiQuery({
    name: 'filePath',
    type: 'string',
    description: 'File path (e.g., teams/1735564800000-document.pdf)',
    example:
      'teams/1767079738149-teams_error_Screenshot%202025-12-11%20220614.png',
  })
  @ApiResponse({
    status: 200,
    description: 'File downloaded successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'File not found',
  })
  async downloadFile(
    @Query() query: { filePath: string },
    @Res() res: Response,
  ) {
    try {
      // Decode URL-encoded characters (e.g., spaces as %20)
      let { filePath } = query;
      this.logger.info(
        'Received file download request from MinIO: ' + filePath,
      );
      filePath = decodeURIComponent(filePath);
      if (!filePath || filePath.trim() === '') {
        throw new BadRequestException('File path is required');
      }
      const bucketName = this.minioService.getBucketName();
      const objectName = filePath;

      const fileBuffer = await this.minioService.downloadFile(
        bucketName,
        objectName,
      );

      const metadata = await this.minioService.getFileMetadata(
        bucketName,
        objectName,
      );

      const fileName = filePath.split('/').pop() || 'download';
      res.set({
        'Content-Type':
          metadata.metaData?.['content-type'] || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': fileBuffer.length,
      });
      this.logger.info(
        `File downloaded from MinIO: ${objectName} in bucket ${bucketName}`,
      );
      res.send(fileBuffer);
    } catch (error) {
      this.logger.error('Failed to download file from MinIO: ' + error.message);
      if (error.code === 'NoSuchKey') {
        throw new NotFoundException('File not found in MinIO');
      }
      throw new InternalServerErrorException(
        `Failed to download file: ${error.message}`,
      );
    }
  }

  @Get('downloadById')
  // @Public()
  // @UseGuards(NoAuthGuard)
  @ApiOperation({ summary: 'Download file from configured MinIO bucket' })
  @ApiQuery({
    name: 'documentId',
    type: 'number',
    description: 'Document ID (e.g., 1)',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'File downloaded successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'File not found',
  })
  async downloadByIDFile(
    @Query() query: { documentId: number },
    @Res() res: Response,
    @AuthenticatedUser() userDetails: any,
  ) {
    try {
      let { documentId } = query;
      const documentDetails: any = await this.prisma.documentDetails.findUnique(
        {
          where: { 
            id: BigInt(documentId), 
            createdBy: userDetails.sub
          },

        },
      );
      if (!documentDetails)
        throw new NotFoundException('Document Id not found');
      let filePath = documentDetails?.path ?? null;
      this.logger.info(
        'Received file download request from MinIO: ' + filePath,
      );
      filePath = decodeURIComponent(filePath);
      if (!filePath || filePath.trim() === '') {
        throw new BadRequestException('File path is required');
      }
      const bucketName = this.minioService.getBucketName();
      const objectName = filePath;

      const fileBuffer = await this.minioService.downloadFile(
        bucketName,
        objectName,
      );

      const metadata = await this.minioService.getFileMetadata(
        bucketName,
        objectName,
      );

      const fileName = filePath.split('/').pop() || 'download';
      res.set({
        'Content-Type':
          metadata.metaData?.['content-type'] || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': fileBuffer.length,
      });
      this.logger.info(
        `File downloaded from MinIO: ${objectName} in bucket ${bucketName}`,
      );
      res.send(fileBuffer);
    } catch (error) {
      this.logger.error('Failed to download file from MinIO: ' + error.message);
      if (error.code === 'NoSuchKey') {
        throw new NotFoundException('File not found in MinIO');
      }
      throw new InternalServerErrorException(
        `Failed to download file: ${error.message}`,
      );
    }
  }


  @Get('downloadPublicFilesById')
  @Public()
  @UseGuards(NoAuthGuard)
  @ApiOperation({ summary: 'Download public file from configured MinIO bucket' })
  @ApiQuery({
    name: 'documentId',
    type: 'number',
    description: 'Document ID (e.g., 1)',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'File downloaded successfully',
  })
  @ApiResponse({
    status: 404,
    description: 'File not found',
  })
  async downloadPublicFilesByID(
    @Query() query: { documentId: number },
    @Res() res: Response,
//    @AuthenticatedUser() userDetails: any,
  ) {
    try {
      let { documentId } = query;
      const documentDetails: any = await this.prisma.documentDetails.findUnique(
        {
          where: { 
            id: BigInt(documentId), 
  //          createdBy: userDetails.sub
          },

        },
      );
      
      if (!documentDetails)
        throw new NotFoundException('Document Id not found');
      
      // const publicDocumentsType = ['CIRCULAR', 'COMPLAINT_ATTACHMENT', 'SUPPORTING_DOCUMENT', 'EVIDENCE', 'HISTORY_ATTACHMENT'];
      // if (!publicDocumentsType.includes(documentDetails.documentType)) {
      //     this.logger.info(
      //       `File download request received | source=MinIO | documentType=${documentDetails.documentType}`
      //     );  
      //     throw new NotFoundException('Access denied: You do not have permission to view this file.');
      // }
      let filePath = documentDetails?.path ?? null;
      this.logger.info(
        'Received file download request from MinIO: ' + filePath,
      );
      filePath = decodeURIComponent(filePath);
      if (!filePath || filePath.trim() === '') {
        throw new BadRequestException('File path is required');
      }
      const bucketName = this.minioService.getBucketName();
      const objectName = filePath;

      const fileBuffer = await this.minioService.downloadFile(
        bucketName,
        objectName,
      );

      const metadata = await this.minioService.getFileMetadata(
        bucketName,
        objectName,
      );

      const fileName = filePath.split('/').pop() || 'download';
      res.set({
        'Content-Type':
          metadata.metaData?.['content-type'] || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': fileBuffer.length,
      });
      this.logger.info(
        `File downloaded from MinIO: ${objectName} in bucket ${bucketName}`,
      );
      res.send(fileBuffer);
    } catch (error) {
      this.logger.error('Failed to download file from MinIO: ' + error.message);
      if (error.code === 'NoSuchKey') {
        throw new NotFoundException('File not found in MinIO');
      }
      throw new InternalServerErrorException(
        `Failed to download file: ${error.message}`,
      );
    }
  }


  // @Delete('delete')
  // @Public()
  // @UseGuards(NoAuthGuard)
  // @Scopes('documents:delete')
  // @HttpCode(HttpStatus.OK)
  // @ApiOperation({ summary: 'Delete file from configured MinIO bucket' })
  // @ApiParam({
  //   name: 'filePath',
  //   type: 'string',
  //   description: 'File path (e.g., teams/1735564800000-document.pdf)',
  //   example:
  //     'teams/1767079738149-teams_error_Screenshot%202025-12-11%20220614.png',
  // })
  // @ApiResponse({
  //   status: 200,
  //   description: 'File deleted successfully',
  // })
  // @ApiResponse({
  //   status: 404,
  //   description: 'File not found',
  // })
  // async deleteFile(@Query() query: { filePath: string }) {
  //   try {
  //     let { filePath } = query;
  //     // Decode URL-encoded characters (e.g., spaces as %20)
  //     filePath = decodeURIComponent(filePath);
  //     if (!filePath || filePath.trim() === '') {
  //       throw new BadRequestException('File path is required');
  //     }
  //     const bucketName = this.minioService.getBucketName();
  //     const objectName = filePath;

  //     await this.minioService.deleteFile(bucketName, objectName);

  //     // 2️⃣ Delete from DB
  //     await this.prisma.documentDetails.deleteMany({
  //       where: {
  //         path: objectName,
  //       },
  //     });
  //     return {
  //       message: 'File deleted successfully',
  //       data: {
  //         objectName,
  //         bucketName,
  //       },
  //     };
  //   } catch (error) {
  //     if (error.code === 'NoSuchKey') {
  //       throw new NotFoundException('File not found in MinIO');
  //     }
  //     throw new InternalServerErrorException(
  //       `Failed to delete file: ${error.message}`,
  //     );
  //   }
  // }

  @Get('download-log')
  @Public()
  @ApiOperation({ summary: "Download today's application log file" })
  async downloadLog(
    @Body() body: any,
    @Query() query: any,
    @Res() res: Response,
  ) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');

    const { error = false } = query;
    let logFileName: string;
    if (error) {
      logFileName = `SWP_DOCUMENT_ERROR-${yyyy}-${mm}-${dd}.log`;
    } else {
      logFileName = `SWP_DOCUMENT_APPLICATION-${yyyy}-${mm}-${dd}.log`;
    }
    /* const { logFileName = `SWP_ADMIN_APPLICATION-${yyyy}-${mm}-${dd}.log` } =
      query; */
    const logFilePath = join(process.cwd(), 'logs', logFileName);
    if (!existsSync(logFilePath)) {
      return res
        .status(404)
        .json({ error: true, message: 'Log file not found' });
    }
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${logFileName}"`,
    );
    res.setHeader('Content-Type', 'text/plain');
    const fileStream = createReadStream(logFilePath);
    fileStream.pipe(res);
  }
  @Get('download-error-log')
  @Public()
  @ApiOperation({ summary: "Download today's application log file" })
  async downloadErrorLog(
    @Body() body: any,
    @Query() query: any,
    @Res() res: Response,
  ) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const logFileName = `error-${yyyy}-${mm}-${dd}.log`;
    const logFilePath = join(process.cwd(), 'logs', logFileName);
    if (!existsSync(logFilePath)) {
      return res
        .status(404)
        .json({ error: true, message: 'Log file not found' });
    }
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${logFileName}"`,
    );
    res.setHeader('Content-Type', 'text/plain');
    const fileStream = createReadStream(logFilePath);
    fileStream.pipe(res);
  }
}
