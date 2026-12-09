import { prisma } from '../config/database.js';
import { HttpError } from '../middleware/errors.js';
import { dateField, optionalText, readBody } from './validation.js';

const requestSelect = {
  id: true,
  startsOn: true,
  endsOn: true,
  comment: true,
  status: true,
  reviewComment: true,
  reviewedAt: true,
  createdAt: true,
};
const adminSelect = {
  ...requestSelect,
  employee: {
    select: { fullName: true, position: true, department: { select: { name: true } } },
  },
};

export function listLeaveRequests(user) {
  const admin = user.role === 'admin';
  return prisma.leaveRequest.findMany({
    where: admin ? {} : { requestedById: user.id },
    select: admin ? adminSelect : requestSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

export async function createLeaveRequest(user, body) {
  const input = readBody(body, {
    startsOn: dateField('Начало отпуска'),
    endsOn: dateField('Конец отпуска'),
  }, { comment: optionalText('Комментарий', 500) });

  if (input.endsOn < input.startsOn) {
    throw new HttpError(400, 'Последний день отпуска должен быть не раньше первого.');
  }
  return prisma.$transaction(async tx => {
    const employee = await tx.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (!employee) throw new HttpError(409, 'Администратор должен привязать аккаунт к карточке сотрудника.');
    return tx.leaveRequest.create({
      data: { ...input, employeeId: employee.id, requestedById: user.id },
      select: requestSelect,
    });
  }, { isolationLevel: 'Serializable' });
}

function decision(value) {
  if (value !== 'approved' && value !== 'rejected') {
    throw new HttpError(400, 'Выберите решение approved или rejected.');
  }
  return value;
}

export async function reviewLeaveRequest(user, id, body) {
  const { status, reviewComment = null } = readBody(body, { status: decision }, {
    reviewComment: optionalText('Комментарий администратора', 500),
  });
  return prisma.$transaction(async tx => {
    const update = await tx.leaveRequest.updateMany({
      where: { id, status: 'pending' },
      data: { status, reviewComment, reviewedAt: new Date(), reviewedById: user.id },
    });
    const result = await tx.leaveRequest.findUnique({ where: { id }, select: adminSelect });
    if (!result) throw new HttpError(404, 'Заявка не найдена.');
    if (update.count === 0) throw new HttpError(409, 'По заявке уже принято решение.');
    return result;
  });
}
