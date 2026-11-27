import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  name: string;
  email: string;
  password?: string;
  image?: string;
  firebaseUid?: string;
  role: 'customer' | 'vendor' | 'admin';
  isBlocked: boolean;
  businessName?: string;
  subscriptionPlan: 'free' | 'premium';
  subscriptionExpiresAt?: Date;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String },
    image: { type: String },
    firebaseUid: { type: String },
    role: { type: String, enum: ['customer', 'vendor', 'admin'], default: 'customer' },
    isBlocked: { type: Boolean, default: false },
    businessName: { type: String },
    subscriptionPlan: { type: String, enum: ['free', 'premium'], default: 'free' },
    subscriptionExpiresAt: { type: Date },
    emailVerified: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    collection: 'user', // Uses the existing 'user' collection
  }
);

export const User = mongoose.model<IUser>('User', UserSchema);
