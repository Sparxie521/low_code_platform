import { describe, expect, it } from 'vitest';

import { AppService } from './app.service';

describe('AppService', () => {
  it('健康检查返回 ok 和时间戳', () => {
    const status = new AppService().getHealth();

    expect(status.status).toBe('ok');
    expect(status.service).toBe('lowcode-api');
    expect(Number.isNaN(Date.parse(status.time))).toBe(false);
  });
});
