import { type AppLogger, runWithCorrelationContext } from '@vyaparsetu/logger';
import { type Job } from 'bullmq';

export const SYSTEM_MAINTENANCE_QUEUE = 'system-maintenance';

export interface MaintenanceJobPayload {
  correlationId?: string;
  triggeredAt?: string;
}

export interface MaintenanceJobResult {
  handled: boolean;
  jobName: string;
  correlationId: string;
  processedAt: string;
}

export function createMaintenanceProcessor(logger: AppLogger) {
  return (job: Job<MaintenanceJobPayload>): Promise<MaintenanceJobResult> => {
    const correlationId = job.data?.correlationId ?? job.id ?? 'worker-job';

    return runWithCorrelationContext({ correlationId }, () => {
      logger.info(
        { jobId: job.id, jobName: job.name, attempt: job.attemptsMade + 1 },
        'Processing maintenance job',
      );

      switch (job.name) {
        case 'system.heartbeat':
          return Promise.resolve({
            handled: true,
            jobName: job.name,
            correlationId,
            processedAt: new Date().toISOString(),
          });
        default:
          return Promise.reject(new Error(`Unsupported maintenance job name: ${job.name}`));
      }
    });
  };
}
