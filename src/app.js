import express from 'express';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './routes/api.js';
import { handleError, notFound } from './middleware/errors.js';

const assets = fileURLToPath(new URL('../public/', import.meta.url));

export const app = express();
app.disable('x-powered-by');
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
}, express.json({ limit: '16kb' }), apiRouter, notFound);
app.use(express.static(assets));
app.use(notFound);
app.use(handleError);
