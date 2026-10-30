import { Controller, Get } from '@nestjs/common';

import { AppService } from './app.service';
import type { HealthStatus } from './app.service';

@Controller('health')
export class AppController {
  constructor(private readonly appService: AppService) {}

  /** GET /api/health —— 部署后第一件事就是访问它 */
  @Get()
  getHealth(): HealthStatus {
    return this.appService.getHealth();
  }
}
