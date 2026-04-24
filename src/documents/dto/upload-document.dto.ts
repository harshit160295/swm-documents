import {
  IsEnum,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
} from 'class-validator';
import { DocumentType } from '../document-type.enum';
import { ApiProperty } from '@nestjs/swagger';

export class UploadDocumentDto {
  @IsOptional()
  //@IsEnum(DocumentType)
  documentType: DocumentType;

  @IsOptional()
  doc1?: any;

  @IsOptional()
  doc2?: any;

  @IsNotEmpty()
  @IsNumberString()
  companyId: string;

  @IsNotEmpty()
  @IsNumberString()
  userRegistrationId: string;
}
