import { Router, Request, Response } from 'express';
import Review from '../models/Review';
import MenuItem from '../models/MenuItem';
import { verifyToken, verifyRole } from '../middleware/auth';

const router = Router();

// POST /api/reviews - Customer only: add review
router.post('/', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId, rating, comment } = req.body;

    // Validate required fields
    if (!itemId || !rating) {
      res.status(400).json({ success: false, message: 'Item ID and rating are required' });
      return;
    }

    // Validate rating range
    if (rating < 1 || rating > 5) {
      res.status(400).json({ success: false, message: 'Rating must be between 1 and 5' });
      return;
    }

    // Check if item exists
    const item = await MenuItem.findById(itemId);
    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    const customerId = req.user!.userId;

    // Check for existing review (one review per customer per item)
    const existingReview = await Review.findOne({ itemId, customerId });
    if (existingReview) {
      res.status(400).json({ success: false, message: 'You have already reviewed this item' });
      return;
    }

    const review = new Review({
      itemId,
      customerId,
      rating,
      comment,
    });

    await review.save();

    res.status(201).json({
      success: true,
      message: 'Review added successfully',
      review,
    });
  } catch (error: any) {
    console.error('Create review error:', error);
    res.status(500).json({ success: false, message: 'Failed to add review' });
  }
});

// GET /api/reviews/item/:itemId - Public: get reviews for an item
router.get('/item/:itemId', async (req: Request, res: Response): Promise<void> => {
  try {
    const reviews = await Review.find({ itemId: req.params.itemId })
      .sort({ createdAt: -1 })
      .populate('customerId', 'name image');

    // Calculate average rating
    const totalRating = reviews.reduce((sum, r) => sum + r.rating, 0);
    const averageRating = reviews.length > 0 ? totalRating / reviews.length : 0;

    res.json({
      success: true,
      reviews,
      averageRating: Math.round(averageRating * 10) / 10,
      totalReviews: reviews.length,
    });
  } catch (error: any) {
    console.error('Get item reviews error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch reviews' });
  }
});

// GET /api/reviews/my-reviews - Customer only: get own reviews
router.get('/my-reviews', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const reviews = await Review.find({ customerId: req.user!.userId })
      .sort({ createdAt: -1 })
      .populate('itemId', 'itemName images price');

    res.json({ success: true, reviews });
  } catch (error: any) {
    console.error('Get my reviews error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch reviews' });
  }
});

// PUT /api/reviews/:id - Customer only: update own review
router.put('/:id', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      res.status(404).json({ success: false, message: 'Review not found' });
      return;
    }

    // Verify ownership
    if (review.customerId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only update your own reviews' });
      return;
    }

    const { rating, comment } = req.body;

    if (rating && (rating < 1 || rating > 5)) {
      res.status(400).json({ success: false, message: 'Rating must be between 1 and 5' });
      return;
    }

    if (rating) review.rating = rating;
    if (comment !== undefined) review.comment = comment;

    await review.save();

    res.json({ success: true, message: 'Review updated successfully', review });
  } catch (error: any) {
    console.error('Update review error:', error);
    res.status(500).json({ success: false, message: 'Failed to update review' });
  }
});

// DELETE /api/reviews/:id - Customer only: delete own review
router.delete('/:id', verifyToken, verifyRole('customer'), async (req: Request, res: Response): Promise<void> => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      res.status(404).json({ success: false, message: 'Review not found' });
      return;
    }

    // Verify ownership
    if (review.customerId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only delete your own reviews' });
      return;
    }

    await Review.findByIdAndDelete(req.params.id);

    res.json({ success: true, message: 'Review deleted successfully' });
  } catch (error: any) {
    console.error('Delete review error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete review' });
  }
});

export default router;
