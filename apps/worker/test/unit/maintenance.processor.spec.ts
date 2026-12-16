import { createLogger, getCorrelationId } from '@vyaparsetu/logger';
import { type Job } from 'bullmq';
import {
  createMaintenanceProcessor,
  type MaintenanceJobPayload,
} from '../../src/queues/maintenance.processor';

describe('MaintenanceProcessor', () => {
  const logger = createLogger({ service: 'worker-test', level: 'silent' });

  it('processes system.heartbeat with correlation context', async () => {
    const processor = createMaintenanceProcessor(logger);
    const mockJob = {
      id: 'job-1',
      name: 'system.heartbeat',
      attemptsMade: 0,
      data: { correlationId: 'corr-worker-1' },
    } as unknown as Job<MaintenanceJobPayload>;

    const result = await processor(mockJob);
    expect(result.handled).toBe(true);
    expect(result.jobName).toBe('system.heartbeat');
    expect(result.correlationId).toBe('corr-worker-1');
    expect(getCorrelationId()).toBeUndefined();
  });

  it('throws on unsupported job names so BullMQ retries/dead-letters cleanly', async () => {
    const processor = createMaintenanceProcessor(logger);
    const mockJob = {
      id: 'job-2',
      name: 'unknown.task',
      attemptsMade: 0,
      data: {},
    } as unknown as Job<MaintenanceJobPayload>;

    await expect(processor(mockJob)).rejects.toThrow('Unsupported maintenance job name');
  });
});
