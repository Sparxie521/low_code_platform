import { AppController } from './app.controller';

describe('AppController', () => {
  it('health 返回用户数量', async () => {
    const prisma = { user: { count: vi.fn().mockResolvedValue(8) } };
    const controller = new AppController(prisma as never);
    await expect(controller.health()).resolves.toEqual({
      status: 'ok',
      userCount: 8,
    });
  });
});
