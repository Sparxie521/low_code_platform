import { Controller, Get, HttpException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiExceptionFilter } from '../src/common/api-error.filter';

// Independent HTTP fixture; never imported by AppModule and never connects to the database.
class ErrorFixture {
  limited() {
    throw new HttpException('A02 rate limit fixture', 429);
  }
  internal() {
    throw new Error('A02 internal error fixture');
  }
  dependency() {
    throw Object.assign(new Error('A02 database unavailable fixture'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P1001',
    });
  }
}
Controller('a02-fixture')(ErrorFixture);
for (const [method, path] of [
  ['limited', 'rate-limit'],
  ['internal', 'internal'],
  ['dependency', 'dependency'],
] as const) {
  Get(path)(
    ErrorFixture.prototype,
    method,
    Object.getOwnPropertyDescriptor(ErrorFixture.prototype, method)!,
  );
}

describe('A02 H13–H15 isolated HTTP error contract', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ErrorFixture],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  it.each([
    ['rate-limit', 429, 'RATE_LIMITED'],
    ['internal', 500, 'INTERNAL_ERROR'],
    ['dependency', 503, 'SERVICE_UNAVAILABLE'],
  ])('%s returns the contract through HTTP', async (path, status, code) => {
    const response = await request(app.getHttpServer())
      .get(`/a02-fixture/${path}`)
      .set('x-request-id', `a02-${path}`);
    expect(response.status).toBe(status);
    expect(response.body.error).toMatchObject({
      code,
      requestId: `a02-${path}`,
      path: `/a02-fixture/${path}`,
    });
    expect(Number.isNaN(Date.parse(response.body.error.timestamp))).toBe(false);
    expect(response.headers['x-request-id']).toBe(`a02-${path}`);
    if (status === 500)
      expect(response.body.error.message).not.toContain(
        'A02 internal error fixture',
      );
    if (status === 429)
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});
