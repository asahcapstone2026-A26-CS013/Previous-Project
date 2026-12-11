import { pbkdf2, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const pbkdf2Async = promisify(pbkdf2)
const ITERATIONS = 100000
const KEY_LENGTH = 32
const DIGEST = 'sha256'

export async function hashPassword(password: string): Promise<{ salt: string; hash: string }> {
  const saltBytes = randomBytes(16)
  const derived = await pbkdf2Async(password, saltBytes, ITERATIONS, KEY_LENGTH, DIGEST)
  return {
    salt: saltBytes.toString('hex'),
    hash: derived.toString('hex'),
  }
}

export async function verifyPassword(password: string, salt: string, hash: string): Promise<boolean> {
  try {
    const saltBytes = Buffer.from(salt, 'hex')
    const expected = Buffer.from(hash, 'hex')
    const derived = await pbkdf2Async(password, saltBytes, ITERATIONS, KEY_LENGTH, DIGEST)
    if (derived.length !== expected.length) return false
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function newToken(): string {
  return randomBytes(32).toString('hex')
}

export function newId(): string {
  return randomUUID().replace(/-/g, '').slice(0, 16)
}
