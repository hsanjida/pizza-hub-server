import { Router, Request, Response } from 'express';
import Order from '../models/Order';
import MenuItem from '../models/MenuItem';
import { verifyToken, verifyRole } from '../middleware/auth';
import mongoose from 'mongoose';
import { sendOrderStatusEmail } from '../utils/email';

const router = Router();

// POST /api/orders - Customer only: create order
router.post('/', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId, deliveryDate, deliveryAddress, message } = req.body;

    // Validate required fields
    if (!itemId || !deliveryDate || !deliveryAddress) {
      res.status(400).json({ success: false, message: 'Item ID, delivery date, and delivery address are required' });
      return;
    }

    // Check if item exists and is approved
    const item = await MenuItem.findById(itemId);
    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    if (item.status !== 'approved') {
      res.status(400).json({ success: false, message: 'Item is not available for ordering' });
      return;
    }

    const customerId = req.user!.userId;

    // Cannot order own item
    if (item.vendorId.toString() === customerId) {
      res.status(400).json({ success: false, message: 'You cannot order your own item' });
      return;
    }

    // Check for duplicate active order for same item+date
    const existingOrder = await Order.findOne({
      customerId,
      itemId,
      deliveryDate: new Date(deliveryDate),
      status: { $in: ['pending', 'accepted'] },
    });

    if (existingOrder) {
      res.status(400).json({ success: false, message: 'You already have an active order for this item on the same date' });
      return;
    }

    const order = new Order({
      itemId,
      vendorId: item.vendorId,
      customerId,
      deliveryDate: new Date(deliveryDate),
      deliveryAddress,
      message,
      status: 'pending',
    });

    await order.save();

    res.status(201).json({
      success: true,
      message: 'Order placed successfully',
      order,
    });
  } catch (error: any) {
    console.error('Create order error:', error);
    res.status(500).json({ success: false, message: 'Failed to create order' });
  }
});

// GET /api/orders/my-orders - Customer only: get own orders
router.get('/my-orders', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const orders = await Order.find({ customerId: req.user!.userId })
      .sort({ createdAt: -1 })
      .populate('itemId', 'itemName price images category')
      .populate('vendorId', 'name businessName');

    res.json({ success: true, orders });
  } catch (error: any) {
    console.error('Get customer orders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
});

// GET /api/orders/vendor-orders - Vendor only: get orders for own items
router.get('/vendor-orders', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const orders = await Order.find({ vendorId: req.user!.userId })
      .sort({ createdAt: -1 })
      .populate('itemId', 'itemName price images category')
      .populate('customerId', 'name email');

    res.json({ success: true, orders });
  } catch (error: any) {
    console.error('Get vendor orders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
});

// GET /api/orders/admin/all - Admin only: get all orders
router.get('/admin/all', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, page = '1', limit = '20' } = req.query;

    const query: any = {};
    if (status) query.status = status;

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const [orders, total] = await Promise.all([
      Order.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('itemId', 'itemName price images')
        .populate('customerId', 'name email')
        .populate('vendorId', 'name businessName'),
      Order.countDocuments(query),
    ]);

    res.json({
      success: true,
      orders,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
        itemsPerPage: limitNum,
      },
    });
  } catch (error: any) {
    console.error('Admin get all orders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
});

// GET /api/orders/:id - Protected: get order details
router.get('/:id', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('itemId', 'itemName price images category description')
      .populate('customerId', 'name email')
      .populate('vendorId', 'name businessName');

    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    // Verify ownership (customer or vendor or admin)
    const userId = req.user!.userId;
    const userRole = req.user!.role;
    if (
      order.customerId._id.toString() !== userId &&
      order.vendorId._id.toString() !== userId &&
      userRole !== 'admin'
    ) {
      res.status(403).json({ success: false, message: 'Access denied' });
      return;
    }

    res.json({ success: true, order });
  } catch (error: any) {
    console.error('Get order error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch order' });
  }
});

// PATCH /api/orders/:id/status - Vendor only: accept/reject order
router.patch('/:id/status', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { status } = req.body;

    if (!status || !['accepted', 'rejected'].includes(status)) {
      res.status(400).json({ success: false, message: 'Status must be accepted or rejected' });
      return;
    }

    const order = await Order.findById(req.params.id).populate('itemId', 'itemName');

    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    // Only pending orders can be updated
    if (order.status !== 'pending') {
      res.status(400).json({ success: false, message: 'Only pending orders can be updated' });
      return;
    }

    // Verify vendor owns the item
    if (order.vendorId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only manage orders for your own items' });
      return;
    }

    order.status = status;
    await order.save();

    // Send email notification (optional feature #5)
    try {
      const db = mongoose.connection.db;
      if (db) {
        const customer = await db.collection('user').findOne({
          _id: new mongoose.Types.ObjectId(order.customerId.toString()),
        });

        if (customer && customer.email) {
          const itemData = order.itemId as any;
          await sendOrderStatusEmail(
            customer.email,
            {
              itemName: itemData?.itemName || 'Pizza Item',
              deliveryDate: order.deliveryDate.toLocaleDateString(),
              deliveryAddress: order.deliveryAddress,
              customerName: customer.name,
            },
            status
          );
        }
      }
    } catch (emailError) {
      console.error('Email notification error:', emailError);
      // Don't fail the request if email fails
    }

    res.json({ success: true, message: `Order ${status} successfully`, order });
  } catch (error: any) {
    console.error('Update order status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update order status' });
  }
});

// PATCH /api/orders/:id/cancel - Customer only: cancel own pending order
router.patch('/:id/cancel', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    // Verify ownership
    if (order.customerId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only cancel your own orders' });
      return;
    }

    // Only pending orders can be cancelled
    if (order.status !== 'pending') {
      res.status(400).json({ success: false, message: 'Only pending orders can be cancelled' });
      return;
    }

    order.status = 'cancelled';
    await order.save();

    res.json({ success: true, message: 'Order cancelled successfully', order });
  } catch (error: any) {
    console.error('Cancel order error:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel order' });
  }
});

export default router;
