import { Router, Request, Response } from 'express';
import Favorite from '../models/Favorite';
import { verifyToken, verifyRole } from '../middleware/auth';

const router = Router();

// POST /api/favorites/:itemId - Customer only: add to favorites
router.post('/:itemId', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId } = req.params;
    const customerId = req.user!.userId;

    // Check if already favorited (compound index will also enforce this)
    const existing = await Favorite.findOne({ customerId, itemId });
    if (existing) {
      res.status(400).json({ success: false, message: 'Item is already in your favorites' });
      return;
    }

    const favorite = new Favorite({ customerId, itemId });
    await favorite.save();

    res.status(201).json({ success: true, message: 'Added to favorites', favorite });
  } catch (error: any) {
    // Handle duplicate key error from compound index
    if (error.code === 11000) {
      res.status(400).json({ success: false, message: 'Item is already in your favorites' });
      return;
    }
    console.error('Add favorite error:', error);
    res.status(500).json({ success: false, message: 'Failed to add to favorites' });
  }
});

// DELETE /api/favorites/:itemId - Customer only: remove from favorites
router.delete('/:itemId', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId } = req.params;
    const customerId = req.user!.userId;

    const result = await Favorite.findOneAndDelete({ customerId, itemId });

    if (!result) {
      res.status(404).json({ success: false, message: 'Favorite not found' });
      return;
    }

    res.json({ success: true, message: 'Removed from favorites' });
  } catch (error: any) {
    console.error('Remove favorite error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove from favorites' });
  }
});

// GET /api/favorites - Customer only: get all favorites
router.get('/', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const favorites = await Favorite.find({ customerId: req.user!.userId })
      .sort({ createdAt: -1 })
      .populate({
        path: 'itemId',
        select: 'itemName price images category status location vendorId',
        populate: { path: 'vendorId', select: 'name businessName' },
      });

    res.json({ success: true, favorites });
  } catch (error: any) {
    console.error('Get favorites error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch favorites' });
  }
});

// GET /api/favorites/check/:itemId - Customer only: check if item is favorited
router.get('/check/:itemId', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId } = req.params;
    const customerId = req.user!.userId;

    const favorite = await Favorite.findOne({ customerId, itemId });

    res.json({ success: true, isFavorited: !!favorite });
  } catch (error: any) {
    console.error('Check favorite error:', error);
    res.status(500).json({ success: false, message: 'Failed to check favorite status' });
  }
});

export default router;
