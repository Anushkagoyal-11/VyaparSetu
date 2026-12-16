import { Injectable } from '@nestjs/common';
import { type Prisma } from '@vyaparsetu/database';
import { getCorrelationId } from '@vyaparsetu/logger';
import { DatabaseService } from '../database/database.service';

export interface RecordAuditInput {
  actorId?: string | null;
  actorType: 'USER' | 'SYSTEM' | 'WORKER' | 'ANONYMOUS';
  merchantId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(private readonly databaseService: DatabaseService) {}

  async record(input: RecordAuditInput, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.databaseService.client;
    await client.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorType: input.actorType,
        merchantId: input.merchantId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        correlationId: getCorrelationId() ?? null,
        ipAddress: input.ipAddress ?? null,
        metadata: input.metadata ?? {},
      },
    });
  }
}
