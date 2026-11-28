import express from 'express';
import { ZodError } from 'zod';
import { toNodeHandler } from 'better-auth/node';
import { MongoError, MongoNetworkError, MongoServerSelectionError, MongoTopologyClosedError } from 'mongodb';
import { auth, categories, mongo, origin } from './db.js';
import { accounts } from './accounts.js';
import { menu } from './menu.js';
import { orderRoutes } from './orders.js';
import { checkout, portal, webhook } from './billing.js';

const app = express();
app.disable('x-powered-by');
app.get(['/', '/api/health'], (req, res) => res.json({ service: 'PizzaHub', ok: true }));
app.get('/api/categories', (req, res) => res.json(categories));

app.use('/api', (req, res, next) => {
  const requestOrigin = req.get('origin');
  if (requestOrigin === origin) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.vary('Origin');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(requestOrigin === origin ? 204 : 403);
  if (!['GET', 'HEAD'].includes(req.method) && requestOrigin && requestOrigin !== origin) {
    return res.status(403).json({ message: 'Request origin is not allowed.' });
  }
  if (req.method !== 'GET' || /^\/(auth|session|profile|vendor|admin|orders|favorites|overview|restaurants|menu\/)/.test(req.path)) {
    res.set('Cache-Control', 'private, no-store');
  }
  next();
});

app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) });
});

app.use('/api', async (req, res, next) => {
  // The driver reuses a healthy topology and reopens a closed one before the route accesses MongoDB.
  await mongo.connect();
  next();
});

app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), webhook);
app.all('/api/auth/{*path}', toNodeHandler(auth));
app.use(express.json({ limit: '64kb' }));
app.use('/api', menu, orderRoutes, accounts);
app.post('/api/billing/checkout', ...checkout);
app.post('/api/billing/portal', ...portal);
app.use((req, res) => res.status(404).json({ message: 'API route not found.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return res.status(400).json({ message: [issue.path.join(' '), issue.message].filter(Boolean).join(' — ') });
  }
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'Your image must be under 3 MB.' });
  if (error.code === 11000) return res.status(409).json({ message: 'A record with these details already exists.' });
  const dnsFailure = error.syscall === 'querySrv' || error.syscall === 'queryTxt';
  if (dnsFailure || error instanceof MongoError) {
    const detail = error.cause?.code ?? error.code ?? error.codeName;
    const code = !process.env.MONGODB_URI ? 'DATABASE_NOT_CONFIGURED'
      : dnsFailure ? 'DATABASE_DNS'
      : error.code === 18 || error.code === 8000 ? 'DATABASE_AUTH'
      : error instanceof MongoServerSelectionError || error instanceof MongoNetworkError || error instanceof MongoTopologyClosedError ? 'DATABASE_NETWORK'
      : 'DATABASE_ERROR';
    console.error('MongoDB request failed', { code, name: error.name, detail });
    return res.status(503).json({ code, message: 'PizzaHub could not connect to its database. Try again shortly.' });
  }
  const status = typeof error.statusCode === 'number' ? error.statusCode : typeof error.status === 'number' ? error.status : 500;
  if (status >= 500) console.error(error.name, error.code || status);
  res.status(status).json({ message: status === 500 ? 'The service could not complete your request. Try again.' : error.body?.message || error.message });
});

if (!process.env.VERCEL) app.listen(process.env.PORT || 4000, () => console.log('PizzaHub API listening'));
export default app;

