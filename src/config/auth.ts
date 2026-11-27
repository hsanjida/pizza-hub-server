import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { MongoClient } from 'mongodb';

// Create a separate MongoClient for Better Auth adapter
const mongoClient = new MongoClient(process.env.MONGODB_URI || '');
const db = mongoClient.db();

export const auth = betterAuth({
  database: mongodbAdapter(db),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:5000',
  trustedOrigins: [process.env.CLIENT_URL || 'http://localhost:3000'],

  emailAndPassword: {
    enabled: true,
  },

  plugins: [jwt()],

  user: {
    additionalFields: {
      role: {
        type: 'string',
        defaultValue: 'customer',
        required: false,
        input: true,
      },
      isBlocked: {
        type: 'boolean',
        defaultValue: false,
        required: false,
        input: false,
      },
      businessName: {
        type: 'string',
        required: false,
        input: true,
      },
      subscriptionPlan: {
        type: 'string',
        defaultValue: 'free',
        required: false,
        input: false,
      },
      subscriptionExpiresAt: {
        type: 'string',
        required: false,
        input: false,
      },
    },
  },
});

export type Auth = typeof auth;
