import { Router } from 'express';
import { z } from 'zod';
import { approvedItem, vendorSummary } from './menu.js';
import { ensureIndexes, items, orders, users } from './db.js';
import { fail, guard, id } from './security.js';

export const orderRoutes = Router();
const orderInput = z.object({
  deliveryDate: z.iso.date(), deliveryAddress: z.string().trim().min(8).max(400),
  message: z.string().trim().max(600).default(''),
});
const reviewInput = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().min(3).max(500) });

orderRoutes.post('/orders/:itemId', guard('customer'), async (req, res) => {
  const item = await approvedItem(req.params.itemId);
  if (item.vendorId.equals(req.user._id)) fail(403, 'You cannot order your own item.');
  const body = orderInput.parse(req.body);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (body.deliveryDate < today) fail(400, 'Choose today or a future delivery date.');
  const createdAt = new Date();
  await ensureIndexes();
  try {
    const result = await orders.insertOne({
      ...body, itemId: item._id, vendorId: item.vendorId, customerId: req.user._id, active: true,
      item: { name: item.itemName, image: item.images[0], price: item.price },
      vendor: { name: item.vendor.name, location: item.location },
      customer: { name: req.user.name, email: req.user.email },
      status: 'pending', createdAt, timeline: [{ status: 'pending', at: createdAt }],
    });
    res.status(201).json({ id: String(result.insertedId) });
  } catch (error) {
    if (error.code === 11000) fail(409, 'You already have an active order for this item on that date.');
    throw error;
  }
});

const ownership = (user) => user.role === 'vendor' ? { vendorId: user._id } : { customerId: user._id };

orderRoutes.get('/orders', guard('vendor', 'customer'), async (req, res) => {
  res.json(await orders.find(ownership(req.user)).sort({ createdAt: -1 }).toArray());
});

orderRoutes.get('/orders/detail/:id', guard('vendor', 'customer'), async (req, res) => {
  const data = await orders.findOne({ _id: id(req.params.id), ...ownership(req.user) });
  if (!data) fail(404, 'Order not found.');
  res.json(data);
});

async function notify(order) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json', 'Idempotency-Key': 'order-' + order._id + '-' + order.status },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [order.customer.email],
        subject: 'PizzaHub order ' + order.status,
        text: order.vendor.name + ' ' + order.status + ' your order for ' + order.item.name + ' on ' + order.deliveryDate + '.' }),
      signal: AbortSignal.timeout(7000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

orderRoutes.patch('/orders/:id', guard('vendor', 'customer'), async (req, res) => {
  const allowed = req.user.role === 'vendor' ? ['accepted', 'rejected'] : ['cancelled'];
  const status = z.enum(allowed).parse(req.body.status);
  const order = await orders.findOneAndUpdate({
    _id: id(req.params.id), ...ownership(req.user), status: 'pending',
  }, { $set: { status, active: status === 'accepted' }, $push: { timeline: { status, at: new Date() } } }, { returnDocument: 'after' });
  if (!order) fail(409, 'This order is unavailable or no longer pending.');
  const emailSent = req.user.role === 'vendor' ? await notify(order) : undefined;
  res.json({ ...order, emailSent });
});

orderRoutes.post('/reviews/:kind/:id', guard('customer'), async (req, res) => {
  const target = id(req.params.id);
  const item = req.params.kind === 'item';
  if (!item && req.params.kind !== 'restaurant') fail(404, 'Review target not found.');
  const order = await orders.findOne({
    customerId: req.user._id, status: 'accepted', [item ? 'itemId' : 'vendorId']: target,
  });
  if (!order) fail(403, 'An accepted order is required to review this target.');
  const field = item ? 'reviews' : 'restaurantReviews';
  const collection = item ? items : users;
  const data = { ...reviewInput.parse(req.body), customerId: req.user._id, name: req.user.name, createdAt: new Date() };
  const result = await collection.updateOne({ _id: target, [field + '.customerId']: { $ne: req.user._id } },
    { $push: { [field]: data } });
  if (!result.modifiedCount) {
    const changed = await collection.updateOne({ _id: target, [field + '.customerId']: req.user._id }, { $set: { [field + '.$']: data } });
    if (!changed.matchedCount) fail(404, 'Review target not found.');
  }
  res.json({ ok: true });
});

orderRoutes.get('/restaurants/:id', guard(), async (req, res) => {
  const vendor = await users.findOne({ _id: id(req.params.id), role: 'vendor', isBlocked: { $ne: true } });
  if (!vendor) fail(404, 'Restaurant not found.');
  res.json(vendorSummary(vendor));
});

