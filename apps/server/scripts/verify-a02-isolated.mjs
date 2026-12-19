import { writeFile } from 'node:fs/promises';
const base = process.argv[2] || 'http://127.0.0.1:3001';
const results = [];
async function call(path, method = 'POST') {
  const response = await fetch(`${base}/a02/${path}`, {
    method,
    headers: { 'x-a02-token': process.env.A02_TEST_TOKEN || '' },
    signal: AbortSignal.timeout(5000),
  });
  const result = {
    path,
    status: response.status,
    retryAfter: response.headers.get('retry-after'),
    body: await response.json(),
  };
  results.push(result);
  return result;
}
function check(value, name) {
  if (!value) throw new Error(`${name} failed`);
}
try {
  await call('reset');
  let r = await call('transfers/900001/accept');
  check(
    r.status === 409 && r.body.error.code === 'TRANSFER_EXPIRED',
    'H09 response',
  );
  r = await call('state', 'GET');
  check(
    r.body.task.status === 'PENDING' && r.body.transfer.status === 'EXPIRED',
    'H09 state',
  );
  await new Promise((resolve) => setTimeout(resolve, 3100));
  await call('limited');
  await call('limited');
  r = await call('limited');
  check(r.status === 429 && Number(r.retryAfter) > 0, 'H13 limit');
  await new Promise((resolve) =>
    setTimeout(resolve, Number(r.retryAfter) * 1000 + 100),
  );
  r = await call('limited');
  check(r.status === 201, 'H13 recovery');
  r = await call('internal');
  check(r.status === 500 && r.body.error.code === 'INTERNAL_ERROR', 'H14');
  r = await call('unavailable');
  check(r.status === 503 && r.body.error.code === 'SERVICE_UNAVAILABLE', 'H15');
  console.log('H09/H13/H14/H15 isolated HTTP checks passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(
    'a02-isolated-evidence.json',
    JSON.stringify(
      {
        base,
        checkedAt: new Date().toISOString(),
        passed: !process.exitCode,
        results,
      },
      null,
      2,
    ),
  );
}
