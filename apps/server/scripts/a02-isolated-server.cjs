// Isolated HTTP fixture. No PrismaClient, AppModule, or business database is loaded.
require('reflect-metadata');
const { randomBytes } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { Module, Controller, Get, Post } = require('@nestjs/common');
const {
  ApiError,
  ApiExceptionFilter,
} = require('../dist/src/common/api-error.filter');
const { TransfersService } = require('../dist/src/accounts/transfers.service');

const token = process.env.A02_TEST_TOKEN || randomBytes(24).toString('hex');
const windowMs = 3000;
let windowStart = 0;
let hits = 0;
let task;
let transfer;
function reset() {
  task = { id: 900001, assignee: 'a02-owner', status: 'PENDING_TRANSFER' };
  transfer = {
    id: 900001,
    taskId: task.id,
    fromUser: 'a02-owner',
    toUser: 'a02-receiver',
    status: 'PENDING',
    expiresAt: new Date(Date.now() - 1000),
  };
}
reset();
// Stateful in-memory repository replaces the database; H09 runs the actual service method.
const repository = {
  transferRequest: {
    findUnique: async ({ where }) =>
      where.id === transfer.id ? transfer : null,
    update: async ({ data }) => Object.assign(transfer, data),
  },
  task: {
    updateMany: async ({ where, data }) => {
      if (task.id !== where.id || task.status !== where.status)
        return { count: 0 };
      Object.assign(task, data);
      return { count: 1 };
    },
  },
};
repository.$transaction = async (callback) => callback(repository);
const service = new TransfersService(repository, {
  requireUser: async () => ({ username: 'a02-receiver' }),
});
class Fixture {
  reset() {
    reset();
    return { task, transfer };
  }
  accept() {
    return service.accept('a02-receiver', 900001);
  }
  state() {
    return { task, transfer };
  }
  limited() {
    const now = Date.now();
    if (now - windowStart >= windowMs) {
      windowStart = now;
      hits = 0;
    }
    if (++hits > 2)
      throw new ApiError(
        'RATE_LIMITED',
        undefined,
        undefined,
        Math.max(1, Math.ceil((windowMs - (now - windowStart)) / 1000)),
      );
    return { ok: true, remaining: 2 - hits };
  }
  internal() {
    JSON.parse('{intentional-invalid-json');
  }
  unavailable() {
    throw Object.assign(new Error('Isolated dependency failure'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P1001',
    });
  }
}
Controller('a02')(Fixture);
for (const [method, path, decorator] of [
  ['reset', 'reset', Post],
  ['accept', 'transfers/900001/accept', Post],
  ['state', 'state', Get],
  ['limited', 'limited', Post],
  ['internal', 'internal', Post],
  ['unavailable', 'unavailable', Post],
])
  decorator(path)(
    Fixture.prototype,
    method,
    Object.getOwnPropertyDescriptor(Fixture.prototype, method),
  );
class FixtureModule {}
Module({ controllers: [Fixture] })(FixtureModule);
(async () => {
  const app = await NestFactory.create(FixtureModule, { logger: false });
  app.use((req, res, next) => {
    if (req.headers['x-a02-token'] !== token)
      return res.status(403).json({ message: 'A02 test token required' });
    next();
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(
    Number(process.env.A02_TEST_PORT || 3001),
    process.env.A02_TEST_HOST || '127.0.0.1',
  );
  console.log(
    `A02 isolated fixture port=${process.env.A02_TEST_PORT || 3001} token=${token}`,
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
