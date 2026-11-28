import Stripe from 'stripe';
import { fail, guard, id } from './security.js';
import { ensureIndexes, items, mongo, origin, premium, transactions, users } from './db.js';

function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) fail(503, 'Stripe is not configured.');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

export const checkout = [guard('vendor'), async (req, res) => {
  if (premium(req.user)) fail(409, 'Your Premium plan is already active.');
  if (!process.env.STRIPE_PRICE_ID) fail(503, 'Premium pricing is not configured.');
  const existingCustomer = req.user.stripeCustomerId;
  const processor = stripe();
  if (existingCustomer) {
    const { data } = await processor.subscriptions.list({ customer: existingCustomer, status: 'all', limit: 100 });
    if (data.some(sub => ['active', 'trialing', 'past_due', 'unpaid', 'incomplete'].includes(sub.status))) {
      fail(409, 'A subscription already exists. Check Manage Billing or wait for payment confirmation.');
    }
  }
  const vendorId = String(req.user._id);
  const customer = existingCustomer || (await processor.customers.create({
    email: req.user.email, metadata: { vendorId },
  }, { idempotencyKey: 'pizzahub-customer-' + vendorId })).id;
  await users.updateOne({ _id: req.user._id }, { $set: { stripeCustomerId: customer } });
  const open = await processor.checkout.sessions.list({ customer, status: 'open', limit: 100 });
  const pending = open.data.find(session => session.mode === 'subscription' && session.client_reference_id === vendorId && session.url);
  if (pending) return res.json({ url: pending.url });

  const expiresAt = Math.ceil(Date.now() / (30 * 60 * 1000)) * 30 * 60 + 30 * 60;
  const session = await processor.checkout.sessions.create({
    customer, mode: 'subscription', line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    client_reference_id: vendorId, subscription_data: { metadata: { vendorId, product: 'pizzahub-premium' } },
    success_url: origin + '/payment/success', cancel_url: origin + '/payment/cancel', expires_at: expiresAt,
  }, { idempotencyKey: 'pizzahub-checkout-' + vendorId + '-' + expiresAt });
  if (!session.url) fail(409, 'This checkout is already complete. Check your billing dashboard.');
  res.json({ url: session.url });
}];

export const portal = [guard('vendor'), async (req, res) => {
  if (!req.user.stripeCustomerId) fail(404, 'There is no billing account yet.');
  const session = await stripe().billingPortal.sessions.create({
    customer: req.user.stripeCustomerId, return_url: origin + '/dashboard/vendor/subscription',
  });
  res.json({ url: session.url });
}];

function stripeId(value) {
  return typeof value === 'string' ? value : value?.id;
}

export async function webhook(req, res) {
  if (!process.env.STRIPE_WEBHOOK_SECRET) fail(503, 'Stripe webhooks are not configured.');
  const processor = stripe();
  let event;
  try {
    event = processor.webhooks.constructEvent(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    fail(400, 'Invalid Stripe webhook signature.');
  }
  const object = event.data.object;
  const invoiceEvent = ['invoice.paid', 'invoice.payment_failed'].includes(event.type);
  const subscriptionEvent = ['customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type);
  if (!invoiceEvent && !subscriptionEvent) return res.json({ received: true });

  const subscriptionId = invoiceEvent
    ? stripeId(object.parent?.subscription_details?.subscription ?? object.subscription)
    : object.id;
  if (!subscriptionId) return res.json({ received: true });
  const sub = await processor.subscriptions.retrieve(subscriptionId);
  if (sub.metadata.product !== 'pizzahub-premium' || !sub.metadata.vendorId) return res.json({ received: true });
  const vendorId = id(sub.metadata.vendorId);
  const stripeCustomerId = stripeId(sub.customer);
  const period = sub.items.data.find(item => item.price.id === process.env.STRIPE_PRICE_ID);
  const invoice = invoiceEvent ? await processor.invoices.retrieve(object.id) : undefined;
  const billedLine = invoice?.lines.data.find(line => stripeId(line.pricing?.price_details?.price ?? line.price) === process.env.STRIPE_PRICE_ID);
  const periodEnd = new Date(1000 * Math.min(period?.current_period_end ?? sub.current_period_end ?? 0, billedLine?.period.end ?? 0));
  const phase = ['active', 'past_due'].includes(sub.status);
  const grant = event.type === 'invoice.paid' && invoice?.status === 'paid' && phase && periodEnd > new Date();
  const checkoutSession = invoice?.billing_reason === 'subscription_create'
    ? (await processor.checkout.sessions.list({ subscription: subscriptionId, limit: 1 })).data[0]
    : undefined;
  const revoke = ['canceled', 'unpaid', 'incomplete_expired', 'paused'].includes(sub.status);

  await ensureIndexes();
  await mongo.withSession(session => session.withTransaction(async () => {
    const vendor = await users.findOneAndUpdate({ _id: vendorId, stripeCustomerId, role: 'vendor' }, { $inc: { billingRevision: 1 } }, { session });
    if (!vendor) return;
    if (invoice) {
      await transactions.updateOne({ stripeInvoiceId: invoice.id }, { $set: {
        vendorId, plan: 'premium', amount: invoice.status === 'paid' ? invoice.amount_paid : invoice.amount_due,
        currency: invoice.currency, stripeSubscriptionId: subscriptionId,
        ...(checkoutSession ? { stripeSessionId: checkoutSession.id } : {}),
        status: invoice.status === 'paid' ? 'paid' : 'failed', createdAt: new Date(invoice.created * 1000),
      } }, { upsert: true, session });
    }
    if (grant) {
      await users.updateOne({ _id: vendorId }, { $set: { subscriptionPlan: 'premium', stripeSubscriptionId: subscriptionId },
        $max: { subscriptionExpiresAt: periodEnd } }, { session });
    }
    if (revoke && vendor.stripeSubscriptionId === subscriptionId) {
      await users.updateOne({ _id: vendorId }, { $set: { subscriptionPlan: 'free', subscriptionExpiresAt: new Date(0) } }, { session });
      const extras = await items.find({ vendorId, status: 'approved' }, { session }).sort({ createdAt: 1, _id: 1 }).skip(3).project({ _id: 1 }).toArray();
      await items.updateMany({ _id: { $in: extras.map(item => item._id) } }, { $set: { status: 'inactive' } }, { session });
    }
  }));
  res.json({ received: true });
}


