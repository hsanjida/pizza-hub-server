import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { MongoClient } from 'mongodb';
import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { createAuthMiddleware, APIError } from 'better-auth/api';

export const origin = (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');
export const mongo = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017', {
  serverSelectionTimeoutMS: 5000,
});
export const db = mongo.db(process.env.MONGODB_DB || 'pizzahub');
export const users = db.collection('users');
export const items = db.collection('menuItems');
export const orders = db.collection('orders');
export const transactions = db.collection('transactions');
export const categories = ['Classic Pizzas', 'Vegetarian Pizzas', 'Meat Lovers', 'Specialty / Gourmet', 'Sides & Appetizers', 'Beverages & Desserts'];
export const passwordRule = /^(?=.*[a-z])(?=.*[A-Z]).{6,128}$/;

export const vendorSignup = new AsyncLocalStorage();

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || origin,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: [origin],
  database: mongodbAdapter(db, { client: mongo }),
  emailAndPassword: { enabled: true, minPasswordLength: 6, maxPasswordLength: 128 },
  socialProviders: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? {
    google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET },
  } : {},
  user: {
    modelName: 'users',
    additionalFields: {
      role: { type: 'string', defaultValue: 'customer', input: false },
      isBlocked: { type: 'boolean', defaultValue: false, input: false },
    },
  },
  databaseHooks: {
    user: { create: { before: async (user) => ({
      data: { ...user, role: vendorSignup.getStore() ? 'vendor' : 'customer', isBlocked: false },
    }) } },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (['/sign-up/email', '/change-password', '/reset-password', '/set-password'].includes(ctx.path)) {
        if (!passwordRule.test(ctx.body?.password ?? ctx.body?.newPassword ?? '')) {
          throw new APIError('BAD_REQUEST', { message: 'Use at least 6 characters with uppercase and lowercase letters.' });
        }
      }
    }),
  },
});

export function premium(user) {
  return user.subscriptionPlan === 'premium' && user.subscriptionExpiresAt > new Date();
}

let indexes;
export function ensureIndexes() {
  indexes ??= Promise.all([
    items.createIndex({ vendorId: 1, status: 1 }),
    orders.createIndex({ customerId: 1, itemId: 1, deliveryDate: 1 }, {
      unique: true, partialFilterExpression: { active: true },
    }),
    orders.createIndex({ vendorId: 1, createdAt: -1 }),
    transactions.createIndex({ stripeInvoiceId: 1 }, { unique: true, sparse: true }),
    transactions.createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true }),
  ]).catch((err) => { indexes = undefined; throw err; });
  return indexes;
}



