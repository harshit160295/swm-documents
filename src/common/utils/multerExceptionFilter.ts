import { ExceptionFilter, Catch, BadRequestException } from '@nestjs/common';
import { MulterError } from 'multer';

@Catch(MulterError)
export class MulterExceptionFilter implements ExceptionFilter {
  catch(exception: MulterError) {
    if (exception.code === 'LIMIT_FILE_SIZE') {
      throw new BadRequestException(
        `File size must not exceed ${Number(process.env.FILE_SIZE_LIMIT)} MB`,
      );
    }
    throw exception;
  }
}
