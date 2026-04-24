import { ExceptionFilter, Catch, BadRequestException } from '@nestjs/common';
import { MulterError } from 'multer';

const configuredFileSizeLimitMb = Number(process.env.FILE_SIZE_LIMIT);
const fileSizeLimitMessage =
  Number.isFinite(configuredFileSizeLimitMb) && configuredFileSizeLimitMb > 0
    ? `File size must not exceed ${configuredFileSizeLimitMb} MB`
    : 'Uploaded file exceeds the configured size limit';

@Catch(MulterError)
export class MulterExceptionFilter implements ExceptionFilter {
  catch(exception: MulterError) {
    if (exception.code === 'LIMIT_FILE_SIZE') {
      throw new BadRequestException(fileSizeLimitMessage);
    }
    throw exception;
  }
}
