import mongoose, { Schema, Document } from 'mongoose';

export interface IReview extends Document {
  itemId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  rating: number;
  comment?: string;
  createdAt: Date;
}

const ReviewSchema: Schema = new Schema({
  itemId: { type: Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model<IReview>('Review', ReviewSchema);
