import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { EmSignerService } from './em-signer.service';
import { AuthenticatedUser, AuthGuard, Public } from 'nest-keycloak-connect';
import { NoAuthGuard } from '../guards/no-auth.guard';
import { AppLogger } from '../common/logger/app-logger.service';
const isAuthEnabled = process.env.DISABLE_AUTH !== 'true';
const guard = isAuthEnabled ? AuthGuard : NoAuthGuard;

@Controller('em-signer')
@UseGuards(guard)
export class EmSignerController {
  constructor(
    private readonly emSignerService: EmSignerService,
    private readonly logger: AppLogger,
  ) {}

  @Post('emSignerParameters')
  async postEmSignerParameters(
    @Body() body: { applicationId: string },
    @AuthenticatedUser() user: any,
  ) {
    return this.emSignerService.getParameters(user, body.applicationId);
  }

  @Public()
  @Post('emSignerResponse')
  async postEmSignerResponse(
    @Body() body: any,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.logger.info(
      `Recieved E-Signer callback with body: ${JSON.stringify(body)}`,
    );
    const payload = body;
    const forwardedFor = req.headers['x-forwarded-for'];
    const forwardedProto = req.headers['x-forwarded-proto'];
    const forwardedHost = req.headers['x-forwarded-host'];
    const userAgent = req.headers['user-agent'];

    this.logger.info(
      `Received e-Signer callback | method=${req.method} | url=${req.originalUrl} | ip=${req.ip} | forwardedFor=${forwardedFor ?? 'N/A'} | host=${req.headers.host ?? 'N/A'} | forwardedHost=${forwardedHost ?? 'N/A'} | forwardedProto=${forwardedProto ?? 'N/A'} | userAgent=${userAgent ?? 'N/A'} | contentType=${req.headers['content-type'] ?? 'N/A'} | body=${JSON.stringify(payload)}`,
    );

    const { redirectUrl } =
      await this.emSignerService.handleSignerResponse(payload);
    return res.redirect(redirectUrl);
  }

  @Get('api/downloadpdf')
  @Public()
  getSignedPdf(@Query('ref') ref: string, @Res() res: Response) {
    const { buffer, fileName } = this.emSignerService.getSignedPdfByRef(ref);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.send(buffer);
  }
}
