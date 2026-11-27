import mongoose, { Schema, Document } from 'mongoose';

export interface ITransaction extends Document {
  vendorId: mongoose.Types.ObjectId;
  plan: string;
  amount: number;
  currency: string;
  stripeSessionId: string;
  stripeSubscriptionId?: string;
  status: string;
  createdAt: Date;
}

const TransactionSchema: Schema = new Schema({
  vendorId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  plan: { type: String, required: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'usd' },
  stripeSessionId: { type: String, required: true },
  stripeSubscriptionId: { type: String },
  status: { type: String, default: 'pending' },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model<ITransaction>('Transaction', TransactionSchema);
