import 'dotenv/config';

export const settings = {
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  port: Number(process.env.PORT ?? 3000),
};

export function validateSettings() {
  if (!settings.databaseUrl) throw new Error('Укажите DATABASE_URL в .env.');
  if (!settings.jwtSecret || Buffer.byteLength(settings.jwtSecret) < 32) {
    throw new Error('Укажите JWT_SECRET длиной от 32 байт в .env.');
  }
  if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535.');
  }
}
