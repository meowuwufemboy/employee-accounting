const byId = id => document.getElementById(id);
const themeButtons = [...document.querySelectorAll('[data-theme-option]')];
const viewButtons = [...document.querySelectorAll('[data-view]')];
const filters = byId('employees-filter');
const directoryPagination = byId('directory-pagination');
const previousPage = byId('directory-previous');
const nextPage = byId('directory-next');
const authForm = byId('auth-form');
const action = byId('section-action');
const title = byId('section-title');
const summary = byId('section-summary');
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const statusText = { pending: 'На рассмотрении', approved: 'Одобрена', rejected: 'Отклонена' };
const plurals = new Intl.PluralRules('ru');

function countLabel(count, one, few, many) {
  const form = plurals.select(count);
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

let token = null;
try { token = sessionStorage.getItem('staff-token'); } catch {}
let account;
let authMode = 'login';
let currentView = 'employees';
let viewVersion = 0;
let directoryVersion = 0;
let dialogVersion = 0;
let directoryPage = 1;
let searchTimer;
let departments = [];
let originalEmployeeFields;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(label, onClick, variant = '') {
  const element = node('button', `button ${variant}`.trim(), label);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

function message(element, text = '') {
  element.textContent = text;
  element.hidden = !text;
}

function applyTheme(theme) {
  const validTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = validTheme;
  for (const toggle of themeButtons) {
    toggle.setAttribute('aria-pressed', String(toggle.dataset.themeOption === validTheme));
  }
}

function saveInBrowser(storageName, key, value) {
  try {
    const storage = window[storageName];
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // The current page still works when browser storage is disabled.
  }
}

applyTheme(document.documentElement.dataset.theme);
for (const toggle of themeButtons) {
  toggle.addEventListener('click', () => {
    applyTheme(toggle.dataset.themeOption);
    saveInBrowser('localStorage', 'staff-theme', toggle.dataset.themeOption);
  });
}

async function api(path, { method = 'GET', body, authenticated = true } = {}) {
  const requestToken = authenticated ? token : null;
  const headers = { Accept: 'application/json' };
  if (requestToken) headers.Authorization = `Bearer ${requestToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Не удалось связаться с сервером.');
  }
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401 && requestToken && requestToken === token) {
    endSession('Сеанс завершён. Войдите снова.');
  }
  if (!response.ok) throw new Error(payload.error ?? 'Не удалось выполнить запрос.');
  return payload;
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === 'register';
  byId('auth-title').textContent = registering ? 'Создать аккаунт' : 'Вход в Штат';
  byId('auth-switch').textContent = registering ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт';
  byId('auth-submit').textContent = registering ? 'Зарегистрироваться' : 'Войти';
  byId('name-field').hidden = !registering;
  authForm.elements.name.required = registering;
  authForm.elements.password.value = '';
  setPasswordVisible(false);
  authForm.elements.password.minLength = registering ? 8 : 1;
  authForm.elements.password.autocomplete = registering ? 'new-password' : 'current-password';
  byId('password-hint').hidden = !registering;
  if (registering) authForm.elements.password.setAttribute('aria-describedby', 'password-hint');
  else authForm.elements.password.removeAttribute('aria-describedby');
  message(byId('auth-error'));
  message(byId('auth-notice'));
}

function setPasswordVisible(visible) {
  const toggle = byId('password-toggle');
  authForm.elements.password.type = visible ? 'text' : 'password';
  const label = visible ? 'Скрыть пароль' : 'Показать пароль';
  toggle.title = label;
  toggle.setAttribute('aria-label', label);
  toggle.classList.toggle('revealed', visible);
}

byId('password-toggle').addEventListener('click', () => setPasswordVisible(authForm.elements.password.type === 'password'));

function endSession(notice = '') {
  delete document.documentElement.dataset.resuming;
  token = null;
  account = null;
  saveInBrowser('sessionStorage', 'staff-token', null);
  ++viewVersion;
  ++directoryVersion;
  clearTimeout(searchTimer);
  departments = [];
  originalEmployeeFields = undefined;
  directoryPage = 1;
  directoryPagination.hidden = true;
  byId('employee-empty').hidden = true;
  filters.reset();
  for (const id of ['employee-rows', 'profile-details', 'request-list']) byId(id).replaceChildren();
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  byId('workspace').hidden = true;
  byId('auth-screen').hidden = false;
  authForm.reset();
  setAuthMode('login');
  message(byId('auth-notice'), notice);
}

byId('auth-switch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
byId('logout').addEventListener('click', () => endSession());

authForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = byId('auth-submit');
  const switchMode = byId('auth-switch');
  submit.disabled = true;
  switchMode.disabled = true;
  message(byId('auth-error'));
  message(byId('auth-notice'));

  try {
    const { name, email, password } = Object.fromEntries(new FormData(authForm));
    if (authMode === 'register') {
      await api('/auth/register', { method: 'POST', body: { name, email, password }, authenticated: false });
      setAuthMode('login');
      message(byId('auth-notice'), 'Аккаунт создан. Войдите с указанной почтой и паролем.');
    } else {
      const result = await api('/auth/login', { method: 'POST', body: { email, password }, authenticated: false });
      token = result.token;
      saveInBrowser('sessionStorage', 'staff-token', token);
      startSession(result.user);
    }
  } catch (error) {
    message(byId('auth-error'), error.message);
  } finally {
    submit.disabled = false;
    switchMode.disabled = false;
  }
});

function initials(name) {
  return name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
}

function startSession(user) {
  delete document.documentElement.dataset.resuming;
  account = user;
  byId('account-name').textContent = user.name;
  byId('account-avatar').textContent = initials(user.name);
  const roleLabel = user.role === 'admin' ? 'Администратор' : 'Сотрудник';
  message(byId('account-role'), user.name === roleLabel ? '' : roleLabel);
  byId('workspace').hidden = false;
  byId('auth-screen').hidden = true;
  authForm.reset();
  for (const tab of viewButtons) {
    if (tab.dataset.view === 'profile') tab.hidden = user.role === 'admin';
  }
  byId('requests-nav-label').textContent = user.role === 'admin' ? 'Заявки на отпуск' : 'Мои заявки';
  for (const cell of document.querySelectorAll('[data-admin-only]')) cell.hidden = user.role !== 'admin';
  void showView('employees');
}

function showPageError(error) {
  message(byId('page-error-text'), error.message);
  byId('page-error').hidden = false;
}

function configureAction(label, onClick, disabled = false) {
  action.hidden = !label;
  action.textContent = label;
  action.onclick = onClick;
  action.disabled = disabled;
}

async function showView(view, notice = '') {
  clearTimeout(searchTimer);
  const version = ++viewVersion;
  currentView = view;
  const isAdmin = account.role === 'admin';
  message(byId('page-notice'), notice);
  byId('page-error').hidden = true;
  summary.textContent = 'Загрузка…';

  for (const tab of viewButtons) {
    const active = tab.dataset.view === view;
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
    byId(`${tab.dataset.view}-view`).hidden = !active;
  }

  configureAction('', null);
  try {
    if (view === 'employees') {
      title.textContent = isAdmin ? 'Сотрудники' : 'Справочник сотрудников';
      if (isAdmin) configureAction('Добавить сотрудника', () => openEmployee(), true);
      if (departments.length === 0) {
        const records = await api('/departments');
        if (version !== viewVersion) return;
        departments = records;
        populateDepartments();
      }
      if (isAdmin) action.disabled = departments.length === 0;
      await loadDirectory(version);
    } else if (view === 'profile') {
      title.textContent = 'Мой профиль';
      byId('profile-details').replaceChildren();
      const profile = await api('/me');
      if (version !== viewVersion) return;
      renderProfile(profile.employee);
      summary.textContent = '';
    } else {
      title.textContent = isAdmin ? 'Заявки на отпуск' : 'Мои заявки';
      byId('request-list').replaceChildren();
      const [requests, profile] = await Promise.all([api('/leave-requests'), isAdmin ? null : api('/me')]);
      if (version !== viewVersion) return;
      if (!isAdmin) configureAction('Подать заявку', openLeave, !profile.employee);
      renderRequests(requests, isAdmin, isAdmin || Boolean(profile.employee));
      summary.textContent = countLabel(requests.length, 'заявка', 'заявки', 'заявок');
    }
  } catch (error) {
    if (version === viewVersion) {
      summary.textContent = '';
      showPageError(error);
    }
  }
}

for (const tab of viewButtons) tab.addEventListener('click', () => void showView(tab.dataset.view));
byId('page-retry').addEventListener('click', () => void showView(currentView));

function populateDepartments() {
  const filter = byId('directory-department');
  const selected = filter.value;
  filter.replaceChildren(new Option('Все отделы', ''), ...departments.map(item => new Option(item.name, item.id)));
  filter.value = departments.some(item => String(item.id) === selected) ? selected : '';
  byId('employee-department').replaceChildren(
    new Option('Выберите отдел', ''),
    ...departments.map(item => new Option(item.name, item.id)),
  );
}

async function loadDirectory(version, scrollToResults = false) {
  const directoryRequest = ++directoryVersion;
  const active = () => version === viewVersion && directoryRequest === directoryVersion;
  const [sortBy, order] = filters.elements.sort.value.split(':');
  const params = new URLSearchParams({ page: String(directoryPage), limit: '10', sortBy, order });
  const q = filters.elements.q.value.trim();
  const departmentId = filters.elements.departmentId.value;
  if (q) params.set('q', q);
  if (departmentId) params.set('departmentId', departmentId);
  const area = byId('directory-results');
  disableDirectoryPagination();
  area.inert = true;
  area.setAttribute('aria-busy', 'true');
  byId('page-error').hidden = true;

  try {
    const { items, pagination } = await api(`/employees?${params}`);
    if (!active()) return;

    if (pagination.totalPages > 0 && pagination.page > pagination.totalPages) {
      directoryPage = pagination.totalPages;
      await loadDirectory(version, scrollToResults);
      return;
    }
    directoryPage = pagination.totalPages > 0 ? pagination.page : 1;
    byId('employee-rows').replaceChildren(...items.map(renderEmployee));
    area.hidden = items.length === 0;
    area.scrollTop = 0;
    byId('employee-empty').hidden = items.length !== 0;
    byId('clear-filters').hidden = !q && !departmentId;
    const people = countLabel(pagination.total, 'сотрудник', 'сотрудника', 'сотрудников');
    summary.textContent = q || departmentId ? `По фильтру · ${people}` :
      `${people} · ${countLabel(departments.length, 'отдел', 'отдела', 'отделов')}`;
    directoryPagination.hidden = pagination.totalPages < 2;
    byId('directory-page-label').textContent = pagination.totalPages > 1
      ? `Страница ${directoryPage} из ${pagination.totalPages}` : '';
    previousPage.disabled = directoryPage <= 1;
    nextPage.disabled = directoryPage >= pagination.totalPages;
    if (scrollToResults && items.length && area.getBoundingClientRect().top < 0) area.scrollIntoView({ block: 'start' });
  } catch (error) {
    if (active()) {
      byId('employee-rows').replaceChildren();
      area.hidden = true;
      byId('employee-empty').hidden = true;
      directoryPagination.hidden = true;
      summary.textContent = '';
      showPageError(error);
    }
  } finally {
    if (active()) {
      area.inert = false;
      area.setAttribute('aria-busy', 'false');
    }
  }
}

function disableDirectoryPagination() {
  previousPage.disabled = true;
  nextPage.disabled = true;
}

function refreshDirectory(debounce = false) {
  clearTimeout(searchTimer);
  message(byId('page-notice'));
  directoryPage = 1;
  const version = viewVersion;
  if (debounce) {
    ++directoryVersion;
    disableDirectoryPagination();
    byId('directory-results').inert = true;
    byId('directory-results').setAttribute('aria-busy', 'true');
    searchTimer = setTimeout(() => void loadDirectory(version), 200);
  } else {
    void loadDirectory(version);
  }
}

filters.addEventListener('submit', event => {
  event.preventDefault();
  refreshDirectory();
});
filters.elements.q.addEventListener('input', () => refreshDirectory(true));
filters.elements.departmentId.addEventListener('change', () => refreshDirectory());
filters.elements.sort.addEventListener('change', () => refreshDirectory());
byId('clear-filters').addEventListener('click', () => {
  filters.elements.q.value = '';
  filters.elements.departmentId.value = '';
  refreshDirectory();
  filters.elements.q.focus();
});
function changeDirectoryPage(offset) {
  message(byId('page-notice'));
  directoryPage += offset;
  void loadDirectory(viewVersion, true);
}
previousPage.addEventListener('click', () => changeDirectoryPage(-1));
nextPage.addEventListener('click', () => changeDirectoryPage(1));

function person(employee) {
  const wrapper = node('div', 'person');
  const avatar = node('div', 'avatar', initials(employee.fullName));
  avatar.setAttribute('aria-hidden', 'true');
  const text = node('div', 'person-info');
  text.append(node('strong', '', employee.fullName), node('span', '', employee.position));
  wrapper.append(avatar, text);
  return wrapper;
}

function renderEmployee(employee) {
  const row = document.createElement('tr');
  row.setAttribute('role', 'row');
  row.insertCell().append(person(employee));
  const department = row.insertCell();
  department.className = 'department-cell';
  department.append(node('span', 'department-tag', employee.department.name));
  if (account.role === 'admin') {
    const email = row.insertCell();
    email.className = 'table-secondary';
    email.append(node('span', 'mobile-label', 'Рабочая почта'), document.createTextNode(employee.workEmail));
    const actions = node('div', 'cell-actions');
    const edit = button('Изменить', () => void loadEmployeeForEdit(employee.id, edit), 'row-action edit-action');
    edit.setAttribute('aria-label', `Изменить данные — ${employee.fullName}`);
    const remove = button('Удалить', () => openDelete(employee), 'row-action remove-action');
    remove.setAttribute('aria-label', `Удалить запись — ${employee.fullName}`);
    actions.append(edit, remove);
    const controls = row.insertCell();
    controls.className = 'actions-cell';
    controls.append(actions);
  }
  for (const cell of row.cells) cell.setAttribute('role', 'cell');
  return row;
}

function emptyState(iconName, heading, detail) {
  const box = node('div', 'empty-state');
  const icon = node('span', `empty-icon icon icon-${iconName}`);
  icon.setAttribute('aria-hidden', 'true');
  box.append(icon, node('h2', '', heading));
  if (detail) box.append(node('p', 'muted', detail));
  return box;
}

function renderProfile(employee) {
  const target = byId('profile-details');
  if (!employee) {
    target.replaceChildren(emptyState('profile', 'Карточка ещё не привязана', 'Попросите администратора привязать вашу почту к карточке сотрудника.'));
    return;
  }
  const panel = node('div', 'profile-panel');
  const entries = node('dl', 'profile-grid');
  for (const [label, value] of [
    ['Отдел', employee.department.name],
    ['Рабочая почта', employee.workEmail],
    ['Дата приёма', formatDate(employee.hiredOn)],
  ]) {
    const item = document.createElement('div');
    item.append(node('dt', '', label), node('dd', '', value));
    entries.append(item);
  }
  panel.append(person(employee), entries);
  target.replaceChildren(panel);
}

function formatDate(date) {
  return dateFormat.format(new Date(date));
}

function requestPeriod(request) {
  return dateFormat.formatRange(new Date(request.startsOn), new Date(request.endsOn));
}

function renderRequests(requests, isAdmin, linked) {
  const target = byId('request-list');
  const linkAdvice = 'Чтобы подать заявку, попросите администратора привязать вашу почту к карточке сотрудника.';
  if (requests.length === 0) {
    const detail = !linked ? linkAdvice : isAdmin ? 'Здесь появятся заявки сотрудников на согласование.' : 'Выберите «Подать заявку» и укажите даты отпуска.';
    target.replaceChildren(emptyState('calendar', 'Заявок пока нет', detail));
    return;
  }
  target.replaceChildren(...requests.map(request => {
    const card = node('article', 'request');
    const top = node('div', 'request-top');
    const details = document.createElement('div');
    details.append(node('h2', '', request.employee ? request.employee.fullName : 'Отпуск'));
    if (request.employee) details.append(node('p', 'muted', request.employee.department.name));
    details.append(node('p', '', requestPeriod(request)));
    top.append(details, node('span', `status ${request.status}`, statusText[request.status]));
    card.append(top);

    for (const [label, comment] of [['Комментарий сотрудника', request.comment], ['Комментарий администратора', request.reviewComment]]) {
      if (!comment) continue;
      const note = node('p', 'request-note');
      note.append(node('strong', '', label), document.createTextNode(comment));
      card.append(note);
    }
    if (isAdmin && request.status === 'pending') {
      const buttons = node('div', 'cell-actions');
      buttons.append(
        button('Одобрить', () => openDecision(request, 'approved'), 'primary'),
        button('Отклонить', () => openDecision(request, 'rejected')),
      );
      card.append(buttons);
    }
    return card;
  }));
  if (!linked) target.prepend(node('p', 'notice', linkAdvice));
}

for (const close of document.querySelectorAll('[data-close-dialog]')) {
  close.addEventListener('click', () => close.closest('dialog').close());
}

function openDialog(id) {
  ++dialogVersion;
  const dialog = byId(id);
  const form = dialog.querySelector('form');
  form.reset();
  message(form.querySelector('.form-error'));
  dialog.showModal();
  return form;
}

async function loadEmployeeForEdit(id, editButton) {
  const version = viewVersion;
  const directory = directoryVersion;
  const request = ++dialogVersion;
  // За время загрузки пользователь может выбрать другую карточку или открыть другую форму.
  const isCurrent = () => version === viewVersion && directory === directoryVersion && request === dialogVersion;
  editButton.disabled = true;
  try {
    const employee = await api(`/employees/${id}`);
    if (isCurrent()) openEmployee(employee);
  } catch (error) {
    if (isCurrent()) showPageError(error);
  } finally {
    editButton.disabled = false;
  }
}

function openEmployee(employee) {
  byId('employee-dialog-title').textContent = employee ? 'Изменить сотрудника' : 'Добавить сотрудника';
  const form = openDialog('employee-dialog');
  form.dataset.id = employee?.id ?? '';
  originalEmployeeFields = undefined;
  if (!employee) return;
  form.elements.fullName.value = employee.fullName;
  form.elements.position.value = employee.position;
  form.elements.workEmail.value = employee.workEmail;
  form.elements.hiredOn.value = employee.hiredOn.slice(0, 10);
  form.elements.departmentId.value = employee.department.id;
  form.elements.accountEmail.value = employee.user?.email ?? '';
  originalEmployeeFields = employeeFields(form);
}

function openDelete(employee) {
  byId('delete-details').textContent = employee.fullName;
  const form = openDialog('delete-dialog');
  form.dataset.id = employee.id;
}

function openLeave() {
  const form = openDialog('leave-dialog');
  form.elements.endsOn.removeAttribute('min');
}

byId('leave-form').elements.startsOn.addEventListener('change', event => {
  byId('leave-form').elements.endsOn.min = event.target.value;
});

function openDecision(request, status) {
  const approving = status === 'approved';
  byId('decision-dialog-title').textContent = approving ? 'Одобрить заявку' : 'Отклонить заявку';
  byId('decision-details').textContent = `${request.employee.fullName} · ${requestPeriod(request)}`;
  const submit = byId('decision-submit');
  submit.textContent = approving ? 'Одобрить' : 'Отклонить';
  submit.classList.toggle('primary', approving);
  submit.classList.toggle('danger', !approving);
  const form = openDialog('decision-dialog');
  form.dataset.id = request.id;
  form.dataset.status = status;
}

function bindForm(id, submitRequest) {
  const form = byId(id);
  const dialog = form.closest('dialog');
  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector('[data-close-dialog]');
  const errorElement = form.querySelector('.form-error');
  dialog.addEventListener('cancel', event => {
    if (submit.disabled) event.preventDefault();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    cancel.disabled = true;
    message(errorElement);
    try {
      const notice = await submitRequest(form);
      dialog.close();
      if (account) void showView(currentView, notice);
    } catch (error) {
      if (dialog.open) message(errorElement, error.message);
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  });
}

function employeeFields(form) {
  const { fullName, position, workEmail, hiredOn, departmentId, accountEmail } = Object.fromEntries(new FormData(form));
  return {
    fullName: fullName.trim(),
    position: position.trim(),
    workEmail: workEmail.trim().toLowerCase(),
    hiredOn,
    departmentId: Number(departmentId),
    accountEmail: accountEmail.trim().toLowerCase() || null,
  };
}

bindForm('employee-form', async form => {
  const id = form.dataset.id;
  const body = employeeFields(form);
  if (id) {
    const changed = Object.fromEntries(Object.entries(body).filter(([key, value]) => value !== originalEmployeeFields[key]));
    if (!Object.keys(changed).length) return '';
    await api(`/employees/${id}`, { method: 'PATCH', body: changed });
    return 'Данные сотрудника обновлены.';
  }
  await api('/employees', { method: 'POST', body });
  return 'Сотрудник добавлен.';
});

bindForm('delete-form', async form => {
  await api(`/employees/${form.dataset.id}`, { method: 'DELETE' });
  return 'Запись удалена.';
});

bindForm('leave-form', async form => {
  await api('/leave-requests', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
  return 'Заявка отправлена.';
});

bindForm('decision-form', async form => {
  await api(`/leave-requests/${form.dataset.id}/decision`, {
    method: 'PATCH',
    body: { status: form.dataset.status, reviewComment: form.elements.reviewComment.value },
  });
  return 'Решение по заявке сохранено.';
});

async function restoreSession() {
  if (!token) return;
  document.documentElement.dataset.resuming = '';
  byId('restore-actions').hidden = true;
  byId('restore-message').textContent = 'Открываем кабинет…';
  try {
    const profile = await api('/me');
    startSession(profile.user);
  } catch (error) {
    if (token) {
      byId('restore-message').textContent = error.message;
      byId('restore-actions').hidden = false;
      byId('restore-retry').focus();
    }
  }
}

byId('restore-retry').addEventListener('click', () => void restoreSession());
byId('restore-login').addEventListener('click', () => endSession());
void restoreSession();
