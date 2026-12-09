import { prisma } from '../config/database.js';
import { HttpError } from '../middleware/errors.js';
import { dateField, departmentId, email, readBody, recordId, textField } from './validation.js';

const directorySelect = {
  fullName: true,
  position: true,
  department: { select: { name: true } },
};

export const employeeProfileSelect = {
  ...directorySelect,
  workEmail: true,
  hiredOn: true,
};

const adminSelect = {
  ...employeeProfileSelect,
  id: true,
  department: { select: { id: true, name: true } },
  user: { select: { email: true } },
};

const employeeFields = {
  fullName: textField('ФИО', 120),
  position: textField('Должность', 120),
  workEmail: email,
  hiredOn: dateField('Приём на работу'),
  departmentId,
};
const optionalFields = {
  accountEmail: value => value === null ? null : email(value),
};

export function listDepartments() {
  return prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
}

function directoryOrder(sortBy = 'fullName', order = 'asc') {
  if (!['fullName', 'department', 'position'].includes(sortBy)) {
    throw new HttpError(400, 'Параметр sortBy должен быть fullName, department или position.');
  }
  if (order !== 'asc' && order !== 'desc') {
    throw new HttpError(400, 'Параметр order должен быть asc или desc.');
  }

  if (sortBy === 'fullName') return [{ fullName: order }, { id: 'asc' }];
  const primary = sortBy === 'department' ? { department: { name: order } } : { position: order };
  return [primary, { fullName: 'asc' }, { id: 'asc' }];
}

function pageNumber(value, name, max) {
  const number = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number > max) {
    throw new HttpError(400, `Параметр ${name} должен быть целым числом от 1 до ${max}.`);
  }
  return number;
}

export function listEmployees(user, query) {
  const where = {};
  if (query.departmentId !== undefined) where.departmentId = recordId(query.departmentId);
  if (query.q !== undefined && query.q !== '') {
    const text = textField('Поиск', 100)(query.q);
    const contains = text.replace(/[\\%_]/g, '\\$&');
    where.OR = [
      { fullName: { contains, mode: 'insensitive' } },
      { position: { contains, mode: 'insensitive' } },
    ];
  }
  const selection = {
    where,
    select: user.role === 'admin' ? adminSelect : directorySelect,
    orderBy: directoryOrder(query.sortBy, query.order),
  };
  if (query.page === undefined && query.limit === undefined) {
    return prisma.employee.findMany(selection);
  }

  const page = query.page === undefined ? 1 : pageNumber(query.page, 'page', Number.MAX_SAFE_INTEGER);
  const limit = query.limit === undefined ? 10 : pageNumber(query.limit, 'limit', 100);

  return prisma.$transaction(async tx => {
    const total = await tx.employee.count({ where });
    const totalPages = Math.ceil(total / limit);
    const items = page <= totalPages
      ? await tx.employee.findMany({ ...selection, skip: (page - 1) * limit, take: limit })
      : [];
    return { items, pagination: { page, limit, total, totalPages } };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function getEmployee(id) {
  const employee = await prisma.employee.findUnique({ where: { id }, select: adminSelect });
  if (!employee) throw new HttpError(404, 'Сотрудник не найден.');
  return employee;
}

async function resolveRelations(input) {
  const { accountEmail, ...data } = input;
  if (data.departmentId !== undefined) {
    const department = await prisma.department.findUnique({ where: { id: data.departmentId }, select: { id: true } });
    if (!department) throw new HttpError(400, 'Выберите существующий отдел.');
  }
  if (accountEmail === null) {
    data.userId = null;
  } else if (accountEmail !== undefined) {
    const account = await prisma.user.findUnique({ where: { email: accountEmail }, select: { id: true, role: true } });
    if (!account || account.role !== 'user') {
      throw new HttpError(400, 'Укажите почту зарегистрированного сотрудника.');
    }
    data.userId = account.id;
  }
  return data;
}

export async function createEmployee(body) {
  const input = readBody(body, employeeFields, optionalFields);
  const data = await resolveRelations(input);
  return prisma.employee.create({ data, select: adminSelect });
}

export async function updateEmployee(id, body) {
  const input = readBody(body, {}, { ...employeeFields, ...optionalFields });
  if (Object.keys(input).length === 0) throw new HttpError(400, 'Укажите хотя бы одно поле.');
  const data = await resolveRelations(input);
  return prisma.employee.update({ where: { id }, data, select: adminSelect });
}

export async function deleteEmployee(id) {
  const employee = await prisma.employee.findUnique({
    where: { id },
    select: { _count: { select: { leaveRequests: true } } },
  });
  if (!employee) throw new HttpError(404, 'Сотрудник не найден.');
  if (employee._count.leaveRequests) {
    throw new HttpError(409, 'У сотрудника есть заявки. Запись нужна для сохранения истории.');
  }
  return prisma.employee.delete({ where: { id }, select: { id: true } });
}
