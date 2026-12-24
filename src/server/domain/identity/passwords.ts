import "server-only";
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

// One of OWASP's recommended scrypt settings: 32 MB per guess, small enough for a serverless function.
const N = 2 ** 15, r = 8, p = 3;
const KEY_BYTES = 32;

const derive = (password: string, salt: Buffer, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    // The same password can be typed as different Unicode sequences on different devices.
    scrypt(password.normalize("NFKC"), salt, KEY_BYTES, { ...options, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))),
  );

/** Settings are stored with the hash, so they can be raised later without breaking old accounts. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r, p });
  return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

const NOBODY = ["scrypt", N, r, p, randomBytes(16).toString("base64url"), randomBytes(KEY_BYTES).toString("base64url")].join("$");

/** With no stored hash it does the same work and fails, so timing doesn't reveal which emails have accounts. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [, storedN, storedR, storedP, salt = "", key = ""] = (stored ?? NOBODY).split("$");
  const expected = Buffer.from(key, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), { N: Number(storedN), r: Number(storedR), p: Number(storedP) });
  return expected.length === actual.length && timingSafeEqual(expected, actual) && stored !== null;
}
