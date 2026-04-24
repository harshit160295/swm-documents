import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super();

    // Extend Prisma queries globally
    this.$extends({
      query: {
        $allModels: {
          $allOperations: async (params: any, next: any, info: any) => {
            try {
              // Debug log to ensure middleware triggers
              this.logger.log(
                `Middleware triggered: ${params.model} - ${params.action}`,
              );

              const auditableOps = ['create', 'update', 'delete'];
              const isAuditable = auditableOps.includes(params.action);
              const isAuditModel = params.model === 'AuditLog';

              let before: any = null;

              // BEFORE snapshot for update/delete
              if (
                isAuditable &&
                !isAuditModel &&
                (params.action === 'update' || params.action === 'delete')
              ) {
                if (params.args.where) {
                  before = await (this as any)[params.model].findUnique({
                    where: params.args.where,
                  });
                }
              }

              // Execute the actual query
              const result = await next(params);

              let after: any = null;

              // AFTER snapshot for create/update
              if (
                isAuditable &&
                !isAuditModel &&
                (params.action === 'create' || params.action === 'update')
              ) {
                after = result;
              }

              // Insert audit record
              if (isAuditable && !isAuditModel) {
                const entityId = Number(after?.id ?? before?.id ?? 0);
                try {
                  await (this as any).auditLog.create({
                    data: {
                      entity: params.model,
                      action: params.action.toUpperCase(),
                      entityId,
                      data: this.convertBigInt(after || before || {}),
                    },
                  });
                  this.logger.log(
                    `Audit log saved for ${params.model} - ${params.action}`,
                  );
                } catch (err: any) {
                  this.logger.error(
                    `Failed to save audit log for ${params.model}: ${err.message}`,
                  );
                }
              }

              return result;
            } catch (err) {
              this.logger.error(`Middleware error: ${err.message}`);
              throw err;
            }
          },
        },
      },
    } as any);

    this.logger.log('Prisma 6 audit middleware initialized');
  }

  /**
   * Converts BigInt values to string for safe JSON serialization
   */
  private convertBigInt(obj: any): any {
    return JSON.parse(
      JSON.stringify(obj, (_, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    );
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
