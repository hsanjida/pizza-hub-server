import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import { connectDB } from './config/db';

// Import routes
import authRoutes from './routes/auth';
import menuItemRoutes from './routes/menuItems';
import orderRoutes from './routes/orders';
import userRoutes from './routes/users';
import stripeRoutes from './routes/stripe';
import reviewRoutes from './routes/reviews';
import favoriteRoutes from './routes/favorites';

const app = express();
const PORT = process.env.PORT || 5000;

// Connect to MongoDB on startup when not running in Vercel serverless
if (!process.env.VERCEL) {
  connectDB();
}

// CORS configuration supporting multiple origins, regex for vercel.app, and localhost
const allowedOrigins = [
  'http://localhost:3000',
  process.env.CLIENT_URL,
].filter(Boolean) as string[];

app.use(cors({
  origin: (origin, callback) => {
    // allow requests with no origin (like mobile apps, curl, server-to-server)
    if (!origin) return callback(null, true);
    if (
      allowedOrigins.includes(origin) ||
      /\.vercel\.app$/.test(origin) ||
      origin.includes('localhost')
    ) {
      return callback(null, true);
    }
    return callback(null, true); // Permissive for production deployment to avoid blocking cross-site client
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Raw body parser for Stripe webhook (must come before JSON parser)
app.use('/api/stripe/webhook', express.raw({ type: 'application/json' }));

// JSON body parser for all other routes
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Ensure DB is connected for serverless invocations
app.use(async (_req, _res, next) => {
  try {
    await connectDB();
  } catch (err) {
    console.error('Database connection middleware error:', err);
  }
  next();
});

// Mount routes
app.use('/api/auth', authRoutes);
app.use('/api/menu-items', menuItemRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/users', userRoutes);
app.use('/api/stripe', stripeRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/favorites', favoriteRoutes);

// Root & Health check
app.get('/', (_req, res) => {
  res.json({ status: 'ok', message: 'PizzaHub API is running' });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', message: 'PizzaHub API is running' });
});

// Global error handling middleware
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🍕 PizzaHub server running on port ${PORT}`);
  });
}

export default app;
