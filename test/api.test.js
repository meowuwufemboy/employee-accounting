import 'dotenv/config';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const repo = fileURLToPath(new URL('..', import.meta.url));
const databaseName = `employee_accounting_test_${randomBytes(8).toString('hex')}`;
const testPassword = randomBytes(16).toString('hex');
const leaveDates = { startsOn: '2027-01-11', endsOn: '2027-01-15' };
const employeeEmail = 'aidana@example.test';
const adminEmail = 'admin@example.test';
let maintenance;
let databaseCreated = false;
let prisma;
let server;
let origin;
let admin;
let employee;
let departmentId;

function runPrisma(...args) {
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', ...args], {
    cwd: repo,
    env: process.env,
    timeout: 60000,
    stdio: 'pipe',
  });
}

before(async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  assert.ok(databaseUrl, 'Set DATABASE_URL or TEST_DATABASE_URL to a PostgreSQL role with CREATEDB.');
  maintenance = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  await maintenance.connect();
  await maintenance.query(`CREATE DATABASE "${databaseName}" ENCODING 'UTF8' TEMPLATE template0`);
  databaseCreated = true;

  const testUrl = new URL(databaseUrl);
  testUrl.pathname = '/' + databaseName;
  testUrl.searchParams.delete('schema');
  process.env.DATABASE_URL = testUrl.href;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.SEED_ADMIN_PASSWORD = testPassword;
  process.env.SEED_USER_PASSWORD = testPassword;
  runPrisma('migrate', 'deploy');
  runPrisma('db', 'seed');

  ({ prisma } = await import('../src/config/database.js'));
  const { app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}/api`;
  admin = await login(adminEmail);
  employee = await login(employeeEmail);
  [{ id: departmentId }] = await expectResponse('/departments', 200, { token: admin.token });
}, { timeout: 120000 });

after(async () => {
  try {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    await prisma?.$disconnect();
    if (databaseCreated) await maintenance.query(`DROP DATABASE "${databaseName}"`);
  } finally {
    await maintenance?.end();
  }
});

function api(path, { method = 'GET', token, body, rawBody, headers = {} } = {}) {
  return fetch(origin + path, {
    method,
    headers: {
      ...(body !== undefined || rawBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...headers,
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(6000),
  });
}

async function expectResponse(path, status, options) {
  const response = await api(path, options);
  assert.equal(response.status, status, `${options?.method ?? 'GET'} ${path}`);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/i);
  const data = await response.json();
  if (status >= 400) assert.equal(typeof data.error, 'string');
  assert.equal(JSON.stringify(data).includes('passwordHash'), false);
  return data;
}

function login(email, password = testPassword) {
  return expectResponse('/auth/login', 200, { method: 'POST', body: { email, password } });
}

function register(email, options = {}) {
  return expectResponse('/auth/register', options.status ?? 201, {
    method: 'POST',
    body: { name: 'Тестовый сотрудник', email, password: testPassword, ...options.body },
  });
}

function employeeBody(workEmail, overrides = {}) {
  return {
    fullName: 'Тестовый сотрудник',
    position: 'Инженер',
    workEmail,
    departmentId,
    hiredOn: '2025-10-01',
    ...overrides,
  };
}

test('Регистрация, вход и проверка JWT и роли', async () => {
  const email = 'registration@example.test';
  await expectResponse('/employees', 401);
  await expectResponse('/employees', 401, { token: 'invalid-token' });
  await register(email, { status: 400, body: { role: 'admin' } });
  const account = await register(email.toUpperCase());
  assert.equal(account.user.role, 'user');
  assert.equal(account.user.email, email);
  await register(email, { status: 409 });
  await expectResponse('/auth/login', 401, {
    method: 'POST',
    body: { email, password: 'wrong-password' },
  });
  const { token } = await login(email);
  assert.equal((await expectResponse('/me', 200, { token })).employee, null);
  await expectResponse('/employees', 403, { method: 'POST', token, body: employeeBody('forbidden@example.test') });
});

test('CRUD сотрудника и выборка связанного отдела', async () => {
  const body = employeeBody('employee-crud@example.test');
  const token = admin.token;
  await expectResponse('/employees', 400, { method: 'POST', token, body: { ...body, departmentId: '1' } });
  await expectResponse('/employees', 400, { method: 'POST', token, body: { ...body, hiredOn: '2025-02-30' } });
  const record = await expectResponse('/employees', 201, { method: 'POST', token, body });
  const path = '/employees/' + record.id;
  assert.equal(record.department.id, departmentId);
  assert.equal(typeof record.department.name, 'string');
  assert.equal((await expectResponse(path, 200, { token })).workEmail, body.workEmail);
  await expectResponse(path, 403, { token: employee.token });
  await expectResponse(path, 400, { method: 'PATCH', token, body: {} });
  const updated = await expectResponse(path, 200, { method: 'PATCH', token, body: { position: 'Старший инженер' } });
  assert.equal(updated.position, 'Старший инженер');
  await expectResponse('/employees', 409, { method: 'POST', token, body });
  assert.deepEqual(await expectResponse(path, 200, { method: 'DELETE', token }), { id: record.id });
  await expectResponse(path, 404, { token });
});

test('Обновление с пустым именем поля возвращает 400 и не меняет сотрудника', async () => {
  const token = admin.token;
  const body = employeeBody('field-validation@example.test');
  const { id } = await expectResponse('/employees', 201, { method: 'POST', token, body });
  const path = '/employees/' + id;
  try {
    await expectResponse(path, 400, { method: 'PATCH', token, body: { position: 'Аналитик', '': 'значение' } });
    assert.equal((await expectResponse(path, 200, { token })).position, body.position);
  } finally {
    await expectResponse(path, 200, { method: 'DELETE', token });
  }
});

test('Справочник раскрывает только разрешённые поля', async () => {
  const query = new URLSearchParams({ q: 'FrOnTeNd' });
  const [record] = await expectResponse('/employees?' + query, 200, { token: employee.token });
  assert.ok(record);
  assert.deepEqual(Object.keys(record).sort(), ['department', 'fullName', 'position']);
  assert.deepEqual(Object.keys(record.department), ['name']);
});

test('Страницы содержат все записи в заданном порядке без повторов', async () => {
  const token = admin.token;
  const directory = await expectResponse('/employees', 200, { token });
  const byDescendingName = [...directory].reverse();
  const requests = [1, 2, 3].map(page => expectResponse(
    `/employees?page=${page}&sortBy=fullName&order=desc`,
    200,
    { token },
  ));
  const pages = await Promise.all(requests);
  assert.deepEqual(pages.map(result => result.items.length), [10, 10, 6]);
  assert.deepEqual(pages.flatMap(result => result.items.map(item => item.id)), byDescendingName.map(item => item.id));
  for (const [index, result] of pages.entries()) {
    assert.deepEqual(result.pagination, { page: index + 1, limit: 10, total: 26, totalPages: 3 });
  }
  const outside = await expectResponse('/employees?page=4', 200, { token });
  assert.deepEqual(outside, { items: [], pagination: { page: 4, limit: 10, total: 26, totalPages: 3 } });
});

test('Отдел, поиск, сортировка и пагинация совместимы с правами пользователя', async () => {
  const token = employee.token;
  const departments = await expectResponse('/departments', 200, { token });
  const development = departments.find(item => item.name === 'Разработка');
  const query = new URLSearchParams({
    q: 'Frontend', departmentId: String(development.id), sortBy: 'position', order: 'desc',
  });
  const allMatches = await expectResponse('/employees?' + query, 200, { token });
  assert.equal(allMatches.length, 2);
  query.set('limit', '1');
  query.set('page', '2');
  const page = await expectResponse('/employees?' + query, 200, { token });
  assert.deepEqual(page, { items: [allMatches[1]], pagination: { page: 2, limit: 1, total: 2, totalPages: 2 } });
  assert.deepEqual(Object.keys(page.items[0]).sort(), ['department', 'fullName', 'position']);

  const byDepartment = await expectResponse('/employees?sortBy=department&order=desc&limit=100', 200, { token });
  assert.deepEqual(
    [...new Set(byDepartment.items.map(item => item.department.name))],
    departments.map(item => item.name).reverse(),
  );
  const noMatches = await expectResponse('/employees?page=1&q=no-results-expected', 200, { token });
  assert.deepEqual(noMatches, { items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } });
});

test('Пагинация и сортировка отклоняют некорректные параметры', async () => {
  for (const query of ['page=0', 'page=1.5', 'page=1&page=2', 'page=9007199254740992', 'limit=101', 'sortBy=workEmail', 'order=random']) {
    await expectResponse('/employees?' + query, 400, { token: admin.token });
  }
});

test('Справочник ищет символы процента, подчёркивания и обратного слеша буквально', async () => {
  const token = admin.token;
  const record = await expectResponse('/employees', 201, {
    method: 'POST',
    token,
    body: employeeBody('search@example.test', { position: 'QA 100%_\\' }),
  });
  try {
    for (const q of ['%', '_', '\\']) {
      const matches = await expectResponse('/employees?' + new URLSearchParams({ q }), 200, { token });
      assert.deepEqual(matches.map(item => item.id), [record.id]);
    }
  } finally {
    await expectResponse('/employees/' + record.id, 200, { method: 'DELETE', token });
  }
});

test('Неподдерживаемые кодировки и неправильный JSON возвращают 4xx', async () => {
  const path = '/auth/login';
  await expectResponse(path, 400, { method: 'POST', rawBody: '{"email":' });
  await expectResponse(path, 413, { method: 'POST', rawBody: JSON.stringify({ value: 'x'.repeat(17000) }) });
  await expectResponse(path, 415, {
    method: 'POST', rawBody: '{}', headers: { 'Content-Type': 'application/json; charset=invalid' },
  });
  await expectResponse(path, 415, {
    method: 'POST', rawBody: '{}', headers: { 'Content-Encoding': 'invalid' },
  });
  await expectResponse('/employees/%ZZ', 400, { token: admin.token });
});

test('Текст с нулевым символом отклоняется валидацией до записи в базу', async () => {
  await register('invalid-text@example.test', { status: 400, body: { name: 'Имя' + String.fromCharCode(0) + 'Фамилия' } });
});

test('Заявка остаётся у автора при смене привязанного аккаунта', async () => {
  const authorEmail = 'leave-author@example.test';
  const successorEmail = 'leave-successor@example.test';
  await register(authorEmail);
  await register(successorEmail);
  const author = await login(authorEmail);
  const successor = await login(successorEmail);
  const record = await expectResponse('/employees', 201, {
    method: 'POST',
    token: admin.token,
    body: employeeBody('leave-record@example.test', { accountEmail: authorEmail }),
  });
  const submit = { method: 'POST', token: author.token };
  await expectResponse('/leave-requests', 400, { ...submit, body: { ...leaveDates, employeeId: record.id } });
  await expectResponse('/leave-requests', 400, { ...submit, body: { ...leaveDates, endsOn: '2027-01-10' } });
  const leave = await expectResponse('/leave-requests', 201, { ...submit, body: leaveDates });
  assert.equal(leave.status, 'pending');
  const path = '/employees/' + record.id;
  await expectResponse(path, 200, {
    method: 'PATCH', token: admin.token, body: { accountEmail: successorEmail },
  });
  assert.deepEqual(await expectResponse('/leave-requests', 200, { token: successor.token }), []);
  assert.deepEqual((await expectResponse('/leave-requests', 200, { token: author.token })).map(item => item.id), [leave.id]);
  const decisions = await expectResponse('/leave-requests', 200, { token: admin.token });
  assert.ok(decisions.some(item => item.id === leave.id && item.employee.fullName === record.fullName));
});

test('При двух одновременных решениях по заявке сохраняется одно', async () => {
  const leave = await expectResponse('/leave-requests', 201, {
    method: 'POST', token: employee.token, body: leaveDates,
  });
  const path = '/leave-requests/' + leave.id + '/decision';
  const decide = (token, status) => api(path, { method: 'PATCH', token, body: { status } });
  await expectResponse(path, 403, { method: 'PATCH', token: employee.token, body: { status: 'approved' } });
  const responses = await Promise.all([decide(admin.token, 'approved'), decide(admin.token, 'rejected')]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  const accepted = await responses.find(response => response.ok).json();
  await responses.find(response => !response.ok).json();
  const list = await expectResponse('/leave-requests', 200, { token: employee.token });
  assert.equal(list.find(item => item.id === leave.id).status, accepted.status);
  assert.equal(list.find(item => item.id === leave.id).reviewedAt, accepted.reviewedAt);
});

test('Миграция сохраняет заявки из предыдущей схемы', async () => {
  const connection = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await connection.connect();
  try {
    await connection.query('CREATE SCHEMA previous_schema');
    await connection.query('SET search_path TO previous_schema');
    const original = new URL('../prisma/migrations/20261126000000_initial/migration.sql', import.meta.url);
    const upgrade = new URL('../prisma/migrations/20261126103000_leave_request_owner/migration.sql', import.meta.url);
    await connection.query(await readFile(original, 'utf8'));
    await connection.query(`
      INSERT INTO "User" ("email", "name", "passwordHash") VALUES ('previous@example.test', 'Демо', 'fixture');
      INSERT INTO "Department" ("name") VALUES ('Демо-отдел');
      INSERT INTO "Employee" ("fullName", "position", "workEmail", "hiredOn", "departmentId", "userId")
        VALUES ('Демо', 'Инженер', 'previous@example.test', '2025-01-01', 1, 1);
      INSERT INTO "LeaveRequest" ("employeeId", "startsOn", "endsOn", "comment")
        VALUES (1, '2027-01-11', '2027-01-15', 'Старая заявка');
    `);
    await connection.query(await readFile(upgrade, 'utf8'));
    const { rows } = await connection.query('SELECT "requestedById", "comment", "status" FROM "LeaveRequest"');
    assert.deepEqual(rows, [{ requestedById: null, comment: 'Старая заявка', status: 'pending' }]);
  } finally {
    await connection.end();
  }
});
