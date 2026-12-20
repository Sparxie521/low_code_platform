import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 ** 2 },
      (error, hash) => {
        if (error) reject(error);
        else resolve(hash);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  stored?: string,
): Promise<boolean> {
  const [salt, hash] = (stored ?? DUMMY_HASH).split(':');
  const actual = await derive(password, Buffer.from(salt!, 'hex'));
  return (
    timingSafeEqual(actual, Buffer.from(hash!, 'hex')) && stored !== undefined
  );
}
