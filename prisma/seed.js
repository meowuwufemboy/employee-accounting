import { prisma } from '../src/config/database.js';
import { hashPassword, validatePassword } from '../src/services/passwords.js';

const departments = ['Разработка', 'Дизайн', 'Кадры'];
const staff = [
  ['Амина Касымова', 'Frontend-разработчик', 'aidana@example.test', '2024-06-10', 'Разработка'],
  ['Ерасыл Жумабаев', 'Backend-разработчик', 'daniyar@example.test', '2024-09-02', 'Разработка'],
  ['Лейла Нуртаева', 'Продуктовый дизайнер', 'alina@example.test', '2025-01-13', 'Дизайн'],
  ['Арсен Бекжанов', 'HR-специалист', 'marat@example.test', '2024-12-05', 'Кадры'],
  ['Жанель Турсынова', 'UX-дизайнер', 'sofia@example.test', '2025-11-24', 'Дизайн'],
  ['Ильяс Сейткалиев', 'QA-инженер', 'timur@example.test', '2025-06-16', 'Разработка'],
  ['Аделя Кудайбергенова', 'Fullstack-разработчик', 'adelya.kudaibergenova@example.test', '2023-04-03', 'Разработка'],
  ['Алдияр Бекенов', 'Backend-разработчик', 'aldiyar.bekenov@example.test', '2024-02-12', 'Разработка'],
  ['Карина Абилова', 'Frontend-разработчик', 'karina.abilova@example.test', '2025-08-25', 'Разработка'],
  ['Нурлан Исабаев', 'DevOps-инженер', 'nurlan.isabaev@example.test', '2023-10-09', 'Разработка'],
  ['Рената Муратова', 'QA-инженер', 'renata.muratova@example.test', '2026-01-26', 'Разработка'],
  ['Руслан Сагдиев', 'Системный аналитик', 'ruslan.sagdiev@example.test', '2024-09-16', 'Разработка'],
  ['Назерке Алимжанова', 'Инженер по данным', 'nazerke.alimzhanova@example.test', '2025-03-10', 'Разработка'],
  ['Арман Тлеубаев', 'Разработчик мобильных приложений', 'arman.tleubaev@example.test', '2024-11-18', 'Разработка'],
  ['Дамир Сарсенов', 'Технический руководитель', 'damir.sarsenov@example.test', '2022-07-04', 'Разработка'],
  ['Камилла Уразбаева', 'UX-исследователь', 'kamilla.urazbaeva@example.test', '2024-05-20', 'Дизайн'],
  ['Аружан Есенова', 'UX/UI-дизайнер', 'aruzhan.esenova@example.test', '2025-02-17', 'Дизайн'],
  ['Диас Калымов', 'Дизайнер интерфейсов', 'dias.kalymov@example.test', '2026-03-02', 'Дизайн'],
  ['Полина Самойлова', 'Графический дизайнер', 'polina.samoilova@example.test', '2023-06-05', 'Дизайн'],
  ['Айсулу Оразалина', 'Арт-директор', 'aisulu.orazalina@example.test', '2022-11-14', 'Дизайн'],
  ['Рауль Баймуратов', 'Дизайнер продукта', 'raul.baimuratov@example.test', '2025-09-08', 'Дизайн'],
  ['Сабина Ниязова', 'Рекрутер', 'sabina.niyazova@example.test', '2024-01-15', 'Кадры'],
  ['Олжас Рахимов', 'HR-менеджер', 'olzhas.rakhimov@example.test', '2023-09-04', 'Кадры'],
  ['Инна Досмагамбетова', 'Специалист по кадровому учёту', 'inna.dosmagambetova@example.test', '2022-03-21', 'Кадры'],
  ['Нурсултан Агибаев', 'Координатор обучения', 'nursultan.agibaev@example.test', '2025-04-07', 'Кадры'],
  ['Томирис Кожахметова', 'HR-аналитик', 'tomiris.kozhakhmetova@example.test', '2026-02-09', 'Кадры'],
];

async function seed() {
  const adminPassword = validatePassword(process.env.SEED_ADMIN_PASSWORD);
  const userPassword = validatePassword(process.env.SEED_USER_PASSWORD);
  const [adminHash, userHash] = await Promise.all([hashPassword(adminPassword), hashPassword(userPassword)]);

  await prisma.$transaction(async tx => {
    const admin = await tx.user.upsert({
      where: { email: 'admin@example.test' },
      create: { email: 'admin@example.test', name: 'Администратор', role: 'admin', passwordHash: adminHash },
      update: {},
    });
    if (admin.role !== 'admin') throw new Error('Демо-адрес администратора уже занят.');

    const user = await tx.user.upsert({
      where: { email: 'aidana@example.test' },
      create: { email: 'aidana@example.test', name: 'Амина Касымова', role: 'user', passwordHash: userHash },
      update: {},
    });
    if (user.role !== 'user') throw new Error('Демо-адрес сотрудника уже занят.');

    const records = new Map();
    for (const name of departments) {
      records.set(name, await tx.department.upsert({ where: { name }, create: { name }, update: {} }));
    }
    for (const [fullName, position, workEmail, hiredOn, department] of staff) {
      await tx.employee.upsert({
        where: { workEmail },
        create: {
          fullName,
          position,
          workEmail,
          hiredOn: new Date(`${hiredOn}T00:00:00.000Z`),
          departmentId: records.get(department).id,
          userId: workEmail === user.email ? user.id : null,
        },
        update: {},
      });
    }
  });
}

try {
  await seed();
  console.log('Демо-данные готовы. Аккаунты admin@example.test и aidana@example.test.');
} catch (error) {
  console.error(error.name === 'Error' ? error.message : `Не удалось заполнить базу (${error.code ?? error.name}).`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
