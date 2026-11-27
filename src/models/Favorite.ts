import mongoose, { Schema, Document } from 'mongoose';

export interface IFavorite extends Document {
  customerId: mongoose.Types.ObjectId;
  itemId: mongoose.Types.ObjectId;
  createdAt: Date;
}

const FavoriteSchema: Schema = new Schema({
  customerId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  itemId: { type: Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  createdAt: { type: Date, default: Date.now },
});

// Unique compound index to prevent duplicate favorites
FavoriteSchema.index({ customerId: 1, itemId: 1 }, { unique: true });

export default mongoose.model<IFavorite>('Favorite', FavoriteSchema);
