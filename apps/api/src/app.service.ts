import { Injectable } from '@nestjs/common';

export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  /** ISO 时间戳，便于确认服务不是缓存的旧响应 */
  time: string;
}

@Injectable()
export class AppService {
  getHealth(): HealthStatus {
    return {
      status: 'ok',
      service: 'lowcode-api',
      version: '0.1.0',
      time: new Date().toISOString(),
    };
  }
}
