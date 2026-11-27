import mongoose, { Schema, Document } from 'mongoose';

export interface IOrder extends Document {
  itemId: mongoose.Types.ObjectId;
  vendorId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  deliveryDate: Date;
  deliveryAddress: string;
  message?: string;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  createdAt: Date;
}

const OrderSchema: Schema = new Schema({
  itemId: { type: Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  vendorId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  deliveryDate: { type: Date, required: true },
  deliveryAddress: { type: String, required: true },
  message: { type: String },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'rejected', 'cancelled'],
    default: 'pending',
  },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model<IOrder>('Order', OrderSchema);
