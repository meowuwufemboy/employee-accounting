import { prisma } from '../config/database.js';
import { accountSelect, issueToken } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { employeeProfileSelect } from './employees.js';
import { hashPassword, validatePassword, verifyPassword } from './passwords.js';
import { email, readBody, textField } from './validation.js';

export async function register(body) {
  const input = readBody(body, { name: textField('Имя', 120), email, password: validatePassword });
  const passwordHash = await hashPassword(input.password);
  return prisma.user.create({
    data: { name: input.name, email: input.email, passwordHash, role: 'user' },
    select: accountSelect,
  });
}

const fallbackHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

export async function login(body) {
  const input = readBody(body, { email, password: value => validatePassword(value, 1) });
  const account = await prisma.user.findUnique({
    where: { email: input.email },
    select: { ...accountSelect, passwordHash: true },
  });
  const valid = await verifyPassword(input.password, account?.passwordHash ?? fallbackHash);
  if (!account || !valid) throw new HttpError(401, 'Неверная почта или пароль.');

  const { id, name, email: accountEmail, role } = account;
  const user = { id, name, email: accountEmail, role };
  return { token: issueToken(user), user };
}

export async function getProfile(user) {
  const employee = await prisma.employee.findUnique({
    where: { userId: user.id },
    select: employeeProfileSelect,
  });
  return { user, employee };
}
