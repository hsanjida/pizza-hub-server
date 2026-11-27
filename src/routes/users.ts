import { Router, Request, Response } from 'express';
import { verifyToken, verifyRole } from '../middleware/auth';
import mongoose from 'mongoose';
import MenuItem from '../models/MenuItem';
import Order from '../models/Order';

const router = Router();

// GET /api/users - Admin only: get all users
router.get('/', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, role, page = '1', limit = '20' } = req.query;
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const query: any = {};
    if (search) {
      query.$or = [
        { name: { $regex: search as string, $options: 'i' } },
        { email: { $regex: search as string, $options: 'i' } },
      ];
    }
    if (role) query.role = role;

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const [users, total] = await Promise.all([
      db
        .collection('user')
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .project({ password: 0 })
        .toArray(),
      db.collection('user').countDocuments(query),
    ]);

    res.json({
      success: true,
      users,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
        itemsPerPage: limitNum,
      },
    });
  } catch (error: any) {
    console.error('Get users error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch users' });
  }
});

// GET /api/users/stats/admin - Admin only: get admin dashboard stats
router.get('/stats/admin', verifyToken, verifyRole('admin'), async (_req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const [totalUsers, totalVendors, totalCustomers, totalMenuItems, pendingItems, totalOrders, pendingOrders] =
      await Promise.all([
        db.collection('user').countDocuments(),
        db.collection('user').countDocuments({ role: 'vendor' }),
        db.collection('user').countDocuments({ role: 'customer' }),
        MenuItem.countDocuments(),
        MenuItem.countDocuments({ status: 'pending' }),
        Order.countDocuments(),
        Order.countDocuments({ status: 'pending' }),
      ]);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalVendors,
        totalCustomers,
        totalMenuItems,
        pendingItems,
        totalOrders,
        pendingOrders,
      },
    });
  } catch (error: any) {
    console.error('Get admin stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch admin stats' });
  }
});

// GET /api/users/stats/vendor - Vendor only: get vendor dashboard stats
router.get('/stats/vendor', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const vendorId = req.user!.userId;

    const [totalItems, approvedItems, pendingItems, totalOrders, pendingOrders, acceptedOrders] =
      await Promise.all([
        MenuItem.countDocuments({ vendorId }),
        MenuItem.countDocuments({ vendorId, status: 'approved' }),
        MenuItem.countDocuments({ vendorId, status: 'pending' }),
        Order.countDocuments({ vendorId }),
        Order.countDocuments({ vendorId, status: 'pending' }),
        Order.countDocuments({ vendorId, status: 'accepted' }),
      ]);

    res.json({
      success: true,
      stats: {
        totalItems,
        approvedItems,
        pendingItems,
        totalOrders,
        pendingOrders,
        acceptedOrders,
      },
    });
  } catch (error: any) {
    console.error('Get vendor stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch vendor stats' });
  }
});

// GET /api/users/stats/customer - Customer only: get customer dashboard stats
router.get('/stats/customer', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const customerId = req.user!.userId;

    const [totalOrders, pendingOrders, acceptedOrders, cancelledOrders] = await Promise.all([
      Order.countDocuments({ customerId }),
      Order.countDocuments({ customerId, status: 'pending' }),
      Order.countDocuments({ customerId, status: 'accepted' }),
      Order.countDocuments({ customerId, status: 'cancelled' }),
    ]);

    res.json({
      success: true,
      stats: {
        totalOrders,
        pendingOrders,
        acceptedOrders,
        cancelledOrders,
      },
    });
  } catch (error: any) {
    console.error('Get customer stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch customer stats' });
  }
});

// GET /api/users/:id - Admin only: get user details
router.get('/:id', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const userId = req.params.id as string;
    const user = await db.collection('user').findOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { projection: { password: 0 } }
    );

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, user });
  } catch (error: any) {
    console.error('Get user error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch user' });
  }
});

// PATCH /api/users/:id/block - Admin only: block user
router.patch('/:id/block', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const userId = req.params.id as string;
    const result = await db.collection('user').updateOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { $set: { isBlocked: true } }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, message: 'User blocked successfully' });
  } catch (error: any) {
    console.error('Block user error:', error);
    res.status(500).json({ success: false, message: 'Failed to block user' });
  }
});

// PATCH /api/users/:id/unblock - Admin only: unblock user
router.patch('/:id/unblock', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const userId = req.params.id as string;
    const result = await db.collection('user').updateOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { $set: { isBlocked: false } }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, message: 'User unblocked successfully' });
  } catch (error: any) {
    console.error('Unblock user error:', error);
    res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
});

// PUT /api/users/profile - Protected: update own profile
router.put('/profile', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image } = req.body;
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const updateData: any = {};
    if (name) updateData.name = name;
    if (image) updateData.image = image;

    if (Object.keys(updateData).length === 0) {
      res.status(400).json({ success: false, message: 'Nothing to update' });
      return;
    }

    const result = await db.collection('user').updateOne(
      { _id: new mongoose.Types.ObjectId(req.user!.userId) },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const updatedUser = await db.collection('user').findOne(
      { _id: new mongoose.Types.ObjectId(req.user!.userId) },
      { projection: { password: 0 } }
    );

    res.json({ success: true, message: 'Profile updated successfully', user: updatedUser });
  } catch (error: any) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
});

export default router;
