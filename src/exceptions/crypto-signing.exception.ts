import { HttpException, HttpStatus } from '@nestjs/common';

export class CryptoSigningException extends HttpException {
  constructor(message: string, cause?: unknown) {
    super(
      {
        message,
        error: 'CRYPTO_SIGNING_ERROR',
      },
      HttpStatus.INTERNAL_SERVER_ERROR,
      { cause },
    );
  }
}
