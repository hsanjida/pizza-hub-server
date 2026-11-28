import { Router } from 'express';
import { z } from 'zod';
import { auth, db, items, orders, transactions, users, vendorSignup } from './db.js';
import { decorate, regex } from './menu.js';
import { fail, guard, id, issueToken, publicUser } from './security.js';

export const accounts = Router();
const profileFields = z.object({
  name: z.string().trim().min(2).max(80), image: z.union([z.url({ protocol: /^https$/ }), z.literal('')]),
  phone: z.string().trim().max(30).optional(),
  businessName: z.string().trim().max(100).optional(),
  businessLocation: z.string().trim().max(100).optional(),
  businessDescription: z.string().trim().max(600).optional(),
});

accounts.post('/register', async (req, res) => {
  const data = profileFields.pick({ name: true }).extend({
    email: z.email().max(254), password: z.string().max(128), role: z.enum(['customer', 'vendor']),
    image: profileFields.shape.image.optional(),
  }).parse(req.body);
  const { role, image, ...body } = data;
  const response = await vendorSignup.run(role === 'vendor', () => auth.api.signUpEmail({
    body: { ...body, email: body.email.toLowerCase(), ...(image ? { image } : {}) }, asResponse: true,
  }));
  for (const cookie of response.headers.getSetCookie()) res.append('Set-Cookie', cookie);
  res.status(response.status).json(await response.json());
});

accounts.get('/session/token', issueToken);
accounts.get('/config', (req, res) => res.json({ google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) }));
accounts.get('/profile', guard(), (req, res) => res.json(publicUser(req.user)));
accounts.patch('/profile', guard(), async (req, res) => {
  const { name, image, phone, ...business } = profileFields.parse(req.body);
  const user = await users.findOneAndUpdate({ _id: req.user._id }, {
    $set: { name, image, phone: phone || '', ...(req.user.role === 'vendor' ? business : {}), updatedAt: new Date() },
  }, { returnDocument: 'after' });
  res.json(publicUser(user));
});

accounts.post('/onboarding/google', guard('customer', 'vendor'), async (req, res) => {
  const role = z.enum(['vendor', 'customer']).parse(req.body.role);
  const createdRecently = new Date(req.user.createdAt) > new Date(Date.now() - 5 * 60_000);
  const google = createdRecently && await db.collection('account').findOne({
    providerId: 'google', userId: { $in: [req.user._id, String(req.user._id)] },
  });
  if (!google) fail(409, 'Google role selection is available for new accounts.');
  const updated = await users.findOneAndUpdate({
    _id: req.user._id, role: 'customer', googleOnboarded: { $ne: true },
  }, { $set: { role, googleOnboarded: true } }, { returnDocument: 'after' });
  res.json(publicUser(updated || req.user));
});

accounts.get('/favorites', guard('customer'), async (req, res) => {
  res.json(await decorate(await items.find({ _id: { $in: req.user.favorites || [] }, status: 'approved', deletedAt: { $exists: false } }).toArray()));
});

accounts.put('/favorites/:id', guard('customer'), async (req, res) => {
  const itemId = id(req.params.id);
  const saved = z.boolean().parse(req.body.saved);
  if (saved && !await items.findOne({ _id: itemId, status: 'approved' })) fail(404, 'Menu item not found.');
  const change = saved ? { $addToSet: { favorites: itemId } } : { $pull: { favorites: itemId } };
  const user = await users.findOneAndUpdate({ _id: req.user._id }, change, { returnDocument: 'after' });
  res.json(publicUser(user));
});

accounts.get('/admin/users', guard('admin'), async (req, res) => {
  const filter = {};
  if (req.query.q) filter.$or = ['name', 'email'].map(key => ({ [key]: regex(req.query.q) }));
  if (req.query.role) filter.role = z.enum(['admin', 'vendor', 'customer']).parse(req.query.role);
  res.json((await users.find(filter).sort({ createdAt: -1 }).toArray()).map(publicUser));
});

accounts.patch('/admin/users/:id', guard('admin'), async (req, res) => {
  const isBlocked = z.boolean().parse(req.body.isBlocked);
  const result = await users.updateOne({
    _id: id(req.params.id), role: { $in: ['customer', 'vendor'] },
  }, { $set: { isBlocked } });
  if (!result.matchedCount) fail(404, 'Customer or vendor not found.');
  res.json({ ok: true });
});

accounts.get('/admin/transactions', guard('admin'), async (req, res) => {
  const records = await transactions.find().sort({ createdAt: -1 }).toArray();
  const vendors = await users.find({ _id: { $in: records.map(row => row.vendorId) } }).toArray();
  const byId = new Map(vendors.map(vendor => [String(vendor._id), publicUser(vendor)]));
  res.json(records.map(row => ({ ...row, vendor: byId.get(String(row.vendorId)) })));
});

accounts.get('/overview', guard(), async (req, res) => {
  const user = req.user;
  const counters = user.role === 'admin' ? {
    Users: [users, {}], Vendors: [users, { role: 'vendor' }], Customers: [users, { role: 'customer' }],
    'Menu items': [items, { deletedAt: { $exists: false } }],
    'Pending items': [items, { status: 'pending' }], Transactions: [transactions, {}],
  } : user.role === 'vendor' ? {
    'Menu items': [items, { vendorId: user._id, deletedAt: { $exists: false } }],
    'Active items': [items, { vendorId: user._id, status: 'approved' }],
    'Pending orders': [orders, { vendorId: user._id, status: 'pending' }],
    'Accepted orders': [orders, { vendorId: user._id, status: 'accepted' }],
  } : {
    'Total orders': [orders, { customerId: user._id }],
    Pending: [orders, { customerId: user._id, status: 'pending' }],
    Accepted: [orders, { customerId: user._id, status: 'accepted' }],
    Rejected: [orders, { customerId: user._id, status: 'rejected' }],
    Cancelled: [orders, { customerId: user._id, status: 'cancelled' }],
  };
  res.json(Object.fromEntries(await Promise.all(Object.entries(counters).map(async ([key, [collection, filter]]) =>
    [key, await collection.countDocuments(filter)]
  ))));
});


