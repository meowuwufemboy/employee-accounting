import jwt from 'jsonwebtoken';
import { prisma } from '../config/database.js';
import { settings } from '../config/settings.js';
import { HttpError } from './errors.js';

export const accountSelect = { id: true, name: true, email: true, role: true };
const issuer = 'employee-accounting';

export function issueToken(user) {
  return jwt.sign({}, settings.jwtSecret, {
    algorithm: 'HS256',
    issuer,
    subject: String(user.id),
    expiresIn: '2h',
  });
}

export async function requireAuth(request, _response, next) {
  const token = request.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];
  if (!token) throw new HttpError(401, 'Войдите в аккаунт.');

  let payload;
  try {
    payload = jwt.verify(token, settings.jwtSecret, { algorithms: ['HS256'], issuer });
  } catch {
    throw new HttpError(401, 'Сеанс истёк или токен недействителен.');
  }

  const id = Number(payload.sub);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new HttpError(401, 'Токен недействителен.');
  }
  const user = await prisma.user.findUnique({ where: { id }, select: accountSelect });
  if (!user) throw new HttpError(401, 'Аккаунт не найден.');
  request.user = user;
  next();
}

export function requireRole(role) {
  return (request, _response, next) => {
    if (request.user.role !== role) throw new HttpError(403, 'Для этого действия недостаточно прав.');
    next();
  };
}
