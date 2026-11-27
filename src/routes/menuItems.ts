import { Router, Request, Response } from 'express';
import multer from 'multer';
import MenuItem from '../models/MenuItem';
import { verifyToken, verifyRole } from '../middleware/auth';
import mongoose from 'mongoose';

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

// Helper: Upload image to ImgBB
const uploadToImgBB = async (imageBuffer: Buffer): Promise<string> => {
  const apiKey = process.env.IMGBB_API_KEY;
  if (!apiKey) throw new Error('ImgBB API key not configured');

  const formData = new FormData();
  formData.append('key', apiKey);
  formData.append('image', imageBuffer.toString('base64'));

  const response = await fetch('https://api.imgbb.com/1/upload', {
    method: 'POST',
    body: formData,
  });

  const data: any = await response.json();
  if (!data.success) throw new Error('Image upload failed');
  return data.data.display_url;
};

// GET /api/menu-items - Public: get approved+active items with search, filter, sort, pagination
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      search,
      category,
      location,
      sort,
      page = '1',
      limit = '12',
    } = req.query;

    const query: any = { status: 'approved' };

    // Search by name
    if (search) {
      query.itemName = { $regex: search as string, $options: 'i' };
    }

    // Filter by category
    if (category) {
      query.category = category;
    }

    // Filter by location
    if (location) {
      query.location = { $regex: location as string, $options: 'i' };
    }

    // Sort options
    let sortOption: any = { createdAt: -1 };
    if (sort === 'price_asc') sortOption = { price: 1 };
    else if (sort === 'price_desc') sortOption = { price: -1 };

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      MenuItem.find(query)
        .sort(sortOption)
        .skip(skip)
        .limit(limitNum)
        .populate('vendorId', 'name businessName'),
      MenuItem.countDocuments(query),
    ]);

    res.json({
      success: true,
      items,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
        itemsPerPage: limitNum,
      },
    });
  } catch (error: any) {
    console.error('Get menu items error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch menu items' });
  }
});

// GET /api/menu-items/featured - Public: get 6 featured items (prefer premium vendors)
router.get('/featured', async (_req: Request, res: Response): Promise<void> => {
  try {
    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    // Get premium vendor IDs
    const premiumVendors = await db
      .collection('user')
      .find({ subscriptionPlan: 'premium', role: 'vendor' })
      .project({ _id: 1 })
      .toArray();
    const premiumVendorIds = premiumVendors.map((v) => v._id);

    // First try to get items from premium vendors
    let items = await MenuItem.find({
      status: 'approved',
      vendorId: { $in: premiumVendorIds },
    })
      .limit(6)
      .populate('vendorId', 'name businessName subscriptionPlan');

    // If not enough premium items, fill with regular items
    if (items.length < 6) {
      const remaining = 6 - items.length;
      const premiumItemIds = items.map((item) => item._id);
      const regularItems = await MenuItem.find({
        status: 'approved',
        _id: { $nin: premiumItemIds },
      })
        .limit(remaining)
        .populate('vendorId', 'name businessName subscriptionPlan');
      items = [...items, ...regularItems];
    }

    res.json({ success: true, items });
  } catch (error: any) {
    console.error('Get featured items error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch featured items' });
  }
});

// GET /api/menu-items/vendor/my-items - Vendor only: get own items
router.get('/vendor/my-items', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const items = await MenuItem.find({ vendorId: req.user!.userId }).sort({ createdAt: -1 });
    res.json({ success: true, items });
  } catch (error: any) {
    console.error('Get vendor items error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch vendor items' });
  }
});

// GET /api/menu-items/admin/all - Admin only: get all items with filters
router.get('/admin/all', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, category, search, page = '1', limit = '20' } = req.query;

    const query: any = {};
    if (status) query.status = status;
    if (category) query.category = category;
    if (search) query.itemName = { $regex: search as string, $options: 'i' };

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      MenuItem.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('vendorId', 'name email businessName'),
      MenuItem.countDocuments(query),
    ]);

    res.json({
      success: true,
      items,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
        itemsPerPage: limitNum,
      },
    });
  } catch (error: any) {
    console.error('Admin get all items error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch items' });
  }
});

// GET /api/menu-items/:id - Public: get single item details
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await MenuItem.findById(req.params.id).populate(
      'vendorId',
      'name businessName subscriptionPlan'
    );

    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    res.json({ success: true, item });
  } catch (error: any) {
    console.error('Get menu item error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch menu item' });
  }
});

// POST /api/menu-items - Vendor only: create menu item
router.post('/', verifyToken, verifyRole('vendor'), upload.array('images', 5), async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemName, category, description, price, location } = req.body;

    // Validate required fields
    if (!itemName || !category || !description || !price || !location) {
      res.status(400).json({ success: false, message: 'All fields are required' });
      return;
    }

    const vendorId = req.user!.userId;

    // Check subscription plan limits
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

    // Free plan limit: max 3 active items
    if (vendor.subscriptionPlan !== 'premium') {
      const activeItemCount = await MenuItem.countDocuments({
        vendorId,
        status: { $in: ['pending', 'approved'] },
      });
      if (activeItemCount >= 3) {
        res.status(403).json({
          success: false,
          message: 'Free plan limit reached. Upgrade to premium to add more items (max 3 for free plan).',
        });
        return;
      }
    }

    // Upload images to ImgBB
    const imageUrls: string[] = [];
    if (req.files && Array.isArray(req.files)) {
      for (const file of req.files) {
        try {
          const url = await uploadToImgBB(file.buffer);
          imageUrls.push(url);
        } catch (err) {
          console.error('Image upload error:', err);
        }
      }
    }

    const menuItem = new MenuItem({
      vendorId,
      itemName,
      category,
      description,
      price: parseFloat(price),
      location,
      images: imageUrls,
      status: 'pending',
    });

    await menuItem.save();

    res.status(201).json({
      success: true,
      message: 'Menu item created successfully. Pending admin approval.',
      item: menuItem,
    });
  } catch (error: any) {
    console.error('Create menu item error:', error);
    res.status(500).json({ success: false, message: 'Failed to create menu item' });
  }
});

// PUT /api/menu-items/:id - Vendor only: update own item
router.put('/:id', verifyToken, verifyRole('vendor'), upload.array('images', 5), async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await MenuItem.findById(req.params.id);

    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    // Verify ownership
    if (item.vendorId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only update your own items' });
      return;
    }

    const { itemName, category, description, price, location } = req.body;

    // Upload new images if provided
    const imageUrls: string[] = [];
    if (req.files && Array.isArray(req.files) && req.files.length > 0) {
      for (const file of req.files) {
        try {
          const url = await uploadToImgBB(file.buffer);
          imageUrls.push(url);
        } catch (err) {
          console.error('Image upload error:', err);
        }
      }
    }

    const updateData: any = {};
    if (itemName) updateData.itemName = itemName;
    if (category) updateData.category = category;
    if (description) updateData.description = description;
    if (price) updateData.price = parseFloat(price);
    if (location) updateData.location = location;
    if (imageUrls.length > 0) updateData.images = imageUrls;

    const updatedItem = await MenuItem.findByIdAndUpdate(
      req.params.id,
      { $set: updateData },
      { new: true }
    );

    res.json({ success: true, message: 'Menu item updated successfully', item: updatedItem });
  } catch (error: any) {
    console.error('Update menu item error:', error);
    res.status(500).json({ success: false, message: 'Failed to update menu item' });
  }
});

// DELETE /api/menu-items/:id - Vendor only: delete own item
router.delete('/:id', verifyToken, verifyRole('vendor'), async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await MenuItem.findById(req.params.id);

    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    // Verify ownership
    if (item.vendorId.toString() !== req.user!.userId) {
      res.status(403).json({ success: false, message: 'You can only delete your own items' });
      return;
    }

    await MenuItem.findByIdAndDelete(req.params.id);

    res.json({ success: true, message: 'Menu item deleted successfully' });
  } catch (error: any) {
    console.error('Delete menu item error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete menu item' });
  }
});

// PATCH /api/menu-items/:id/status - Admin only: approve/reject/change status
router.patch('/:id/status', verifyToken, verifyRole('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    const { status } = req.body;

    const validStatuses = ['pending', 'approved', 'rejected', 'inactive'];
    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ success: false, message: 'Invalid status' });
      return;
    }

    const item = await MenuItem.findByIdAndUpdate(
      req.params.id,
      { $set: { status } },
      { new: true }
    );

    if (!item) {
      res.status(404).json({ success: false, message: 'Menu item not found' });
      return;
    }

    res.json({ success: true, message: `Menu item status updated to ${status}`, item });
  } catch (error: any) {
    console.error('Update item status error:', error);
    res.status(500).json({ success: false, message: 'Failed to update item status' });
  }
});

export default router;
