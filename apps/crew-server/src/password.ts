import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

// Format: scrypt:<cost>:<blockSize>:<parallelization>:<salt b64url>:<hash b64url>
const DEFAULT_COST = 2 ** 15;
const KEY_LENGTH = 32;

function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { ...options, maxmem: 128 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string, { cost = DEFAULT_COST } = {}): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { cost, blockSize: 8, parallelization: 1 });
  return ["scrypt", cost, 8, 1, salt.toString("base64url"), key.toString("base64url")].join(":");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [cost, blockSize, parallelization] = parts.slice(1, 4).map(Number);
  if (![cost, blockSize, parallelization].every((n) => Number.isInteger(n) && n! > 0)) return false;
  const salt = Buffer.from(parts[4]!, "base64url");
  const expected = Buffer.from(parts[5]!, "base64url");
  if (expected.length !== KEY_LENGTH) return false;
  try {
    const key = await derive(password, salt, { cost: cost!, blockSize: blockSize!, parallelization: parallelization! });
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}
