export type ServiceStatus = 'up' | 'down' | 'degraded';

export interface DependencyCheck {
  status: 'up' | 'down';
  latencyMs?: number;
  message?: string;
}

export interface HealthCheckResponse {
  status: ServiceStatus;
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  dependencies: {
    database?: DependencyCheck;
    redis?: DependencyCheck;
    queue?: DependencyCheck;
  };
}
