import { app } from './app.js';
import { prisma } from './config/database.js';
import { settings, validateSettings } from './config/settings.js';

async function start() {
  await prisma.leaveRequest.findFirst({ select: { requestedById: true } });
  const server = app.listen(settings.port, '127.0.0.1', () => {
    console.log(`Штат · http://127.0.0.1:${settings.port}`);
  });
  server.on('error', async error => {
    console.error('Не удалось открыть HTTP-сервер.', error.code ?? '');
    await prisma.$disconnect();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => prisma.$disconnect()));
  }
}

let configured = false;
try {
  validateSettings();
  configured = true;
  await start();
} catch (error) {
  if (configured) {
    console.error(`База недоступна или миграция ещё не применена (${error.code ?? error.name}).`);
  } else {
    console.error(error.message);
  }
  await prisma.$disconnect();
  process.exitCode = 1;
}
