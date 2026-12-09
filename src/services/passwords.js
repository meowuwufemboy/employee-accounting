import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from '../middleware/errors.js';

const derive = promisify(scrypt);

export function validatePassword(value, minimum = 8) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 128) {
    throw new HttpError(400, `Пароль должен содержать от ${minimum} до 128 символов.`);
  }
  return value;
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = await derive(password, salt, 64);
  return timingSafeEqual(Buffer.from(hash, 'hex'), candidate);
}
