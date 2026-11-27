import mongoose, { Schema, Document } from 'mongoose';

export interface IMenuItem extends Document {
  vendorId: mongoose.Types.ObjectId;
  itemName: string;
  category: string;
  description: string;
  price: number;
  location: string;
  images: string[];
  status: 'pending' | 'approved' | 'rejected' | 'inactive';
  createdAt: Date;
}

const MenuItemSchema: Schema = new Schema({
  vendorId: { type: Schema.Types.ObjectId, ref: 'user', required: true },
  itemName: { type: String, required: true },
  category: {
    type: String,
    enum: [
      'Classic Pizzas',
      'Vegetarian Pizzas',
      'Meat Lovers',
      'Specialty / Gourmet Pizzas',
      'Sides & Appetizers',
      'Beverages & Desserts',
    ],
    required: true,
  },
  description: { type: String, required: true },
  price: { type: Number, required: true },
  location: { type: String, required: true },
  images: [{ type: String }],
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'inactive'],
    default: 'pending',
  },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model<IMenuItem>('MenuItem', MenuItemSchema);
