import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';

@Injectable()
export class NoAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    // Always allow requests in local/dev mode
    return true;
  }
}
