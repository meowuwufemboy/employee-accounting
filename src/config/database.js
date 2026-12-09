import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/index.js';
import { settings } from './settings.js';

const adapter = new PrismaPg({ connectionString: settings.databaseUrl });
export const prisma = new PrismaClient({ adapter });
