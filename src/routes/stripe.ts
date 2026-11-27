import { Router, Request, Response } from 'express';
import { getStripe } from '../config/stripe';
import { verifyToken, verifyRole } from '../middleware/auth';
import Transaction from '../models/Transaction';
import mongoose from 'mongoose';

const router = Router();

// POST /api/stripe/create-checkout-session - Vendor only: create checkout session for premium
router.post('/create-checkout-session', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const vendorId = req.user!.userId;
    const priceId = process.env.STRIPE_PRICE_ID;

    if (!priceId) {
      res.status(500).json({ success: false, message: 'Stripe price ID not configured' });
      return;
    }

    // Check if already premium
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const vendor = await db.collection('user').findOne({
      _id: new mongoose.Types.ObjectId(vendorId),
    });

    if (!vendor) {
      res.status(404).json({ success: false, message: 'Vendor not found' });
      return;
    }

    if (
      vendor.subscriptionPlan === 'premium' &&
      vendor.subscriptionExpiresAt &&
      new Date(vendor.subscriptionExpiresAt) > new Date()
    ) {
      res.status(400).json({ success: false, message: 'You already have an active premium subscription' });
      return;
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      metadata: {
        vendorId,
        plan: 'premium',
      },
      success_url: `${process.env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.CLIENT_URL}/payment/cancel`,
    });

    // Create pending transaction
    await Transaction.create({
      vendorId,
      plan: 'premium',
      amount: session.amount_total ? session.amount_total / 100 : 0,
      currency: session.currency || 'usd',
      stripeSessionId: session.id,
      status: 'pending',
    });

    res.json({ success: true, url: session.url });
  } catch (error: any) {
    console.error('Create checkout session error:', error);
    res.status(500).json({ success: false, message: 'Failed to create checkout session' });
  }
});

// POST /api/stripe/webhook - Stripe webhook handler
router.post('/webhook', async (req: Request, res: Response): Promise<void> => {
  const sig = req.headers['stripe-signature'] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    res.status(500).json({ success: false, message: 'Webhook secret not configured' });
    return;
  }

  let event;

  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message);
    res.status(400).json({ success: false, message: `Webhook Error: ${err.message}` });
    return;
  }

  // Handle the event
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as any;
      const vendorId = session.metadata?.vendorId;
      const plan = session.metadata?.plan;

      if (vendorId && plan === 'premium') {
        try {
          const db = mongoose.connection.db;
          if (db) {
            // Set subscription expiration to 1 year from now
            const expiresAt = new Date();
            expiresAt.setFullYear(expiresAt.getFullYear() + 1);

            // Update vendor subscription
            await db.collection('user').updateOne(
              { _id: new mongoose.Types.ObjectId(vendorId) },
              {
                $set: {
                  subscriptionPlan: 'premium',
                  subscriptionExpiresAt: expiresAt,
                },
              }
            );

            // Update transaction status
            await Transaction.updateOne(
              { stripeSessionId: session.id },
              {
                $set: {
                  status: 'completed',
                  stripeSubscriptionId: session.subscription || undefined,
                },
              }
            );

            console.log(`Vendor ${vendorId} upgraded to premium`);
          }
        } catch (error) {
          console.error('Webhook processing error:', error);
        }
      }
      break;
    }
    default:
      console.log(`Unhandled event type: ${event.type}`);
  }

  res.json({ received: true });
});

// GET /api/stripe/transactions - Admin only: get all transactions
router.get('/transactions', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { page = '1', limit = '20' } = req.query;
    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const [transactions, total] = await Promise.all([
      Transaction.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('vendorId', 'name email businessName'),
      Transaction.countDocuments(),
    ]);

    res.json({
      success: true,
      transactions,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
        itemsPerPage: limitNum,
      },
    });
  } catch (error: any) {
    console.error('Get transactions error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch transactions' });
  }
});

// GET /api/stripe/my-subscription - Vendor only: get own subscription status
router.get('/my-subscription', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const vendor = await db.collection('user').findOne({
      _id: new mongoose.Types.ObjectId(req.user!.userId),
    });

    if (!vendor) {
      res.status(404).json({ success: false, message: 'Vendor not found' });
      return;
    }

    const isActive =
      vendor.subscriptionPlan === 'premium' &&
      vendor.subscriptionExpiresAt &&
      new Date(vendor.subscriptionExpiresAt) > new Date();

    res.json({
      success: true,
      subscription: {
        plan: vendor.subscriptionPlan || 'free',
        isActive,
        expiresAt: vendor.subscriptionExpiresAt,
      },
    });
  } catch (error: any) {
    console.error('Get subscription error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch subscription status' });
  }
});

export default router;
