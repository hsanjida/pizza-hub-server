import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { categories, items, mongo, premium, users } from './db.js';
import { fail, guard, id } from './security.js';

export const menu = Router();
const category = z.enum(categories);
const text = (min, max) => z.string().trim().min(min).max(max);
const images = z.array(z.url({ protocol: /^https$/ }).refine(value => new URL(value).hostname === 'i.ibb.co', 'Upload menu images through ImgBB.')).min(1).max(5);
const fields = z.object({
  itemName: text(2, 90), category, description: text(10, 1600),
  price: z.number().positive().max(100000).refine(price => Math.abs(price * 100 - Math.round(price * 100)) < 0.00001),
  location: text(2, 100), images,
});
export const regex = (value) => new RegExp(String(value || '').slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export const vendorSummary = (user) => ({
  id: String(user._id), name: user.businessName || user.name, image: user.image,
  location: user.businessLocation, description: user.businessDescription, premium: premium(user),
  reviews: user.restaurantReviews || [],
});

export async function decorate(records, { privateView = false } = {}) {
  const vendors = await users.find({ _id: { $in: records.map(item => item.vendorId) } }).toArray();
  const byId = new Map(vendors.map(vendor => [String(vendor._id), vendor]));
  const freeVendors = privateView ? [] : vendors.filter(vendor => !premium(vendor) && !vendor.isBlocked);
  const permitted = new Map();
  if (freeVendors.length) {
    const published = await items.find({
      vendorId: { $in: freeVendors.map(vendor => vendor._id) }, status: 'approved', deletedAt: { $exists: false },
    }).project({ vendorId: 1 }).sort({ createdAt: 1, _id: 1 }).toArray();
    for (const vendor of freeVendors) permitted.set(String(vendor._id), new Set());
    for (const item of published) {
      const vendorSlots = permitted.get(String(item.vendorId));
      if (vendorSlots.size < 3) vendorSlots.add(String(item._id));
    }
  }
  return records.flatMap(item => {
    const vendor = byId.get(String(item.vendorId));
    const vendorSlots = permitted.get(String(item.vendorId));
    if (!privateView && (!vendor || vendor.isBlocked || (vendorSlots && !vendorSlots.has(String(item._id))))) return [];
    const { reviews, ...data } = item;
    return [{ ...data, reviews: reviews || [], vendor: vendor && vendorSummary(vendor) }];
  });
}

export async function publicItems(query = {}) {
  const filter = { status: 'approved', deletedAt: { $exists: false } };
  const { q, location, category: chosen, sort } = query;
  if (q) filter.$or = ['itemName', 'description'].map(key => ({ [key]: regex(q) }));
  if (location) filter.location = regex(location);
  if (chosen) filter.category = category.parse(chosen);
  const published = await decorate(await items.find(filter).sort({ createdAt: -1 }).toArray());
  published.sort((a, b) => Number(b.vendor.premium) - Number(a.vendor.premium));
  if (sort === 'price-asc') published.sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') published.sort((a, b) => b.price - a.price);
  return published;
}

export async function approvedItem(value) {
  const item = await items.findOne({ _id: id(value), status: 'approved', deletedAt: { $exists: false } });
  const [result] = item ? await decorate([item]) : [];
  if (!result) fail(404, 'This menu item is unavailable.');
  return result;
}

async function updateStatus(item, status, extra = {}) {
  return mongo.withSession(session => session.withTransaction(async () => {
    const vendor = await users.findOneAndUpdate({ _id: item.vendorId }, { $inc: { menuRevision: 1 } }, { session });
    if (!vendor) fail(404, 'Vendor not found.');
    if (status === 'approved' && item.status !== 'approved' && !premium(vendor)) {
      const count = await items.countDocuments({ vendorId: item.vendorId, status: 'approved', deletedAt: { $exists: false } }, { session });
      if (count >= 3) fail(409, 'The Free plan allows three active items. Deactivate an item or upgrade to Premium.');
    }
    const result = await items.updateOne({
      _id: item._id, status: item.status, deletedAt: { $exists: false },
    }, { $set: { status, ...extra, updatedAt: new Date() } }, { session });
    if (!result.matchedCount) fail(409, 'This item changed. Refresh and try again.');
  }));
}

menu.get('/menu', async (req, res) => res.json(await publicItems(req.query)));
menu.get('/menu/:id', guard(), async (req, res) => res.json(await approvedItem(req.params.id)));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
menu.post('/uploads/menu', guard('vendor'), upload.single('image'), async (req, res) => {
  if (!req.file || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(req.file.mimetype)) fail(400, 'Choose a JPEG, PNG, WebP or GIF under 3 MB.');
  if (!process.env.IMGBB_API_KEY) fail(503, 'Image uploads are not configured.');
  const body = new FormData();
  body.set('key', process.env.IMGBB_API_KEY);
  body.set('image', req.file.buffer.toString('base64'));
  const result = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body, signal: AbortSignal.timeout(15000) });
  const data = await result.json();
  if (!result.ok || !data.data?.url) fail(502, 'The image host could not upload your file.');
  res.json({ url: data.data.url });
});

menu.get('/vendor/menu', guard('vendor'), async (req, res) => {
  res.json(await items.find({ vendorId: req.user._id, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).toArray());
});

menu.post('/vendor/menu', guard('vendor'), async (req, res) => {
  const data = fields.parse(req.body);
  const result = await items.insertOne({ ...data, vendorId: req.user._id, status: 'pending', createdAt: new Date() });
  res.status(201).json({ id: String(result.insertedId) });
});

menu.patch('/vendor/menu/:id', guard('vendor'), async (req, res) => {
  const item = await items.findOne({ _id: id(req.params.id), vendorId: req.user._id, deletedAt: { $exists: false } });
  if (!item) fail(404, 'Menu item not found.');
  if (req.body.action === 'activate' || req.body.action === 'deactivate') {
    const enabling = req.body.action === 'activate';
    if (enabling ? item.status !== 'inactive' : item.status !== 'approved') fail(409, 'Only previously approved items can toggle availability.');
    await updateStatus(item, enabling ? 'approved' : 'inactive');
  } else {
    await updateStatus(item, 'pending', fields.parse(req.body));
  }
  res.json({ ok: true });
});

menu.delete('/vendor/menu/:id', guard('vendor'), async (req, res) => {
  const item = await items.findOne({ _id: id(req.params.id), vendorId: req.user._id, deletedAt: { $exists: false } });
  if (!item) fail(404, 'Menu item not found.');
  await updateStatus(item, 'inactive', { deletedAt: new Date() });
  res.json({ ok: true });
});

menu.get('/admin/menu', guard('admin'), async (req, res) => {
  const filter = { deletedAt: { $exists: false } };
  if (req.query.q) filter.itemName = regex(req.query.q);
  if (req.query.status) filter.status = z.enum(['pending', 'approved', 'rejected', 'inactive']).parse(req.query.status);
  if (req.query.category) filter.category = category.parse(req.query.category);
  res.json(await decorate(await items.find(filter).sort({ createdAt: -1 }).toArray(), { privateView: true }));
});

menu.patch('/admin/menu/:id', guard('admin'), async (req, res) => {
  const item = await items.findOne({ _id: id(req.params.id), deletedAt: { $exists: false } });
  if (!item) fail(404, 'Menu item not found.');
  const status = z.enum(['approved', 'rejected', 'pending', 'inactive']).parse(req.body.status);
  if (status === 'inactive' && !['approved', 'inactive'].includes(item.status)) fail(409, 'Only published items can be set inactive.');
  await updateStatus(item, status);
  res.json({ ok: true });
});

menu.delete('/admin/menu/:id', guard('admin'), async (req, res) => {
  const item = await items.findOne({ _id: id(req.params.id), deletedAt: { $exists: false } });
  if (!item) fail(404, 'Menu item not found.');
  await updateStatus(item, 'inactive', { deletedAt: new Date() });
  res.json({ ok: true });
});


