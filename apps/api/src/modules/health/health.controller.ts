import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { type ApiErrorDetail, ErrorCode, type HealthCheckResponse } from '@vyaparsetu/shared-types';
import { HealthService } from './health.service';

@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  getLiveness(): HealthCheckResponse {
    return this.healthService.getLiveness();
  }

  @Get('ready')
  async getReadiness(): Promise<HealthCheckResponse> {
    const report = await this.healthService.getReadiness();
    if (report.status !== 'up') {
      const details: ApiErrorDetail[] = Object.entries(report.dependencies).map(([name, dep]) => ({
        field: name,
        message: dep?.status === 'up' ? 'up' : `down: ${dep?.message ?? 'unavailable'}`,
      }));

      throw new ServiceUnavailableException({
        code: ErrorCode.DEPENDENCY_UNAVAILABLE,
        message: 'One or more required dependencies are unavailable',
        details,
      });
    }

    return report;
  }
}
