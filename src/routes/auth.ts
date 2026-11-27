import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { isFirebaseConfigured, verifyFirebaseToken } from '../config/firebase';
import { verifyToken } from '../middleware/auth';

const router = Router();

const signUserJwt = (userId: string, email: string, role: string) => {
  const jwtSecret = process.env.JWT_SECRET || 'pizzahub-secret-key-12345';
  return jwt.sign({ userId, email, role }, jwtSecret, { expiresIn: '7d' });
};

// POST /api/auth/register - Standard email/password registration
router.post('/register', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, role, businessName, image } = req.body;

    if (!name || !email || !password) {
      res.status(400).json({ success: false, message: 'Name, email, and password are required' });
      return;
    }

    const validRoles = ['customer', 'vendor'];
    const userRole = role || 'customer';
    if (!validRoles.includes(userRole)) {
      res.status(400).json({ success: false, message: 'Invalid role. Must be customer or vendor' });
      return;
    }

    if (userRole === 'vendor' && !businessName) {
      res.status(400).json({ success: false, message: 'Business name is required for vendors' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      res.status(400).json({ success: false, message: 'Invalid email format' });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      return;
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      res.status(400).json({ success: false, message: 'An account with this email already exists' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await User.create({
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      image: image || undefined,
      role: userRole,
      businessName: userRole === 'vendor' ? businessName : undefined,
      subscriptionPlan: 'free',
      isBlocked: false,
    });

    const token = signUserJwt(newUser._id.toString(), newUser.email, userRole);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      user: {
        id: newUser._id.toString(),
        name: newUser.name,
        email: newUser.email,
        image: newUser.image,
        role: userRole,
        isBlocked: false,
        businessName: newUser.businessName,
        subscriptionPlan: newUser.subscriptionPlan,
      },
      token,
    });
  } catch (error: any) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Registration failed',
    });
  }
});

// POST /api/auth/login - Standard email & password login
router.post('/login', async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({ success: false, message: 'Email and password are required' });
      return;
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user || !user.password) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    if (user.isBlocked) {
      res.status(403).json({ success: false, message: 'Your account has been blocked by an administrator' });
      return;
    }

    const role = user.role || 'customer';
    const token = signUserJwt(user._id.toString(), user.email, role);

    res.json({
      success: true,
      message: 'Login successful',
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image,
        role,
        isBlocked: user.isBlocked,
        businessName: user.businessName,
        subscriptionPlan: user.subscriptionPlan,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
      },
      token,
    });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(401).json({
      success: false,
      message: error.message || 'Invalid email or password',
    });
  }
});

// POST /api/auth/firebase - Exclusive Google / Firebase Auth handler
router.post('/firebase', async (req: Request, res: Response): Promise<void> => {
  try {
    const { idToken, role, businessName } = req.body;

    if (!idToken) {
      res.status(400).json({ success: false, message: 'Firebase ID token is required' });
      return;
    }

    if (!isFirebaseConfigured()) {
      res.status(500).json({ success: false, message: 'Firebase Admin is not configured on the server' });
      return;
    }

    const decodedToken = await verifyFirebaseToken(idToken);
    const { email, name, picture, uid } = decodedToken;

    if (!email) {
      res.status(400).json({ success: false, message: 'Firebase account must have an email address' });
      return;
    }

    let user = await User.findOne({ email: email.toLowerCase() });

    if (!user) {
      // First-time Firebase login creates user
      const userRole = role === 'vendor' ? 'vendor' : 'customer';
      user = await User.create({
        name: name || email.split('@')[0],
        email: email.toLowerCase(),
        emailVerified: true,
        image: picture || undefined,
        firebaseUid: uid,
        role: userRole,
        isBlocked: false,
        businessName: userRole === 'vendor' ? (businessName || `${name || 'My'} Pizza Shop`) : undefined,
        subscriptionPlan: 'free',
      });
    } else if (!user.firebaseUid) {
      // Link existing user to Firebase UID if previously registered via email
      user.firebaseUid = uid;
      if (picture && !user.image) user.image = picture;
      await user.save();
    }

    if (user.isBlocked) {
      res.status(403).json({ success: false, message: 'Your account has been blocked by an administrator' });
      return;
    }

    const userRole = user.role || 'customer';
    const token = signUserJwt(user._id.toString(), user.email, userRole);

    res.json({
      success: true,
      message: 'Firebase authentication successful',
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image,
        role: userRole,
        isBlocked: user.isBlocked,
        businessName: user.businessName,
        subscriptionPlan: user.subscriptionPlan,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
      },
      token,
    });
  } catch (error: any) {
    console.error('Firebase auth error:', error);
    res.status(401).json({
      success: false,
      message: error.message || 'Invalid or expired Firebase token',
    });
  }
});

// GET /api/auth/me - Get current user info from JWT
router.get('/me', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (user.isBlocked) {
      res.status(403).json({ success: false, message: 'Your account has been blocked' });
      return;
    }

    res.json({
      success: true,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        isBlocked: user.isBlocked,
        businessName: user.businessName,
        subscriptionPlan: user.subscriptionPlan,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        createdAt: user.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Get user error:', error);
    res.status(500).json({ success: false, message: 'Failed to get user info' });
  }
});

// GET /api/auth/token - Refresh token for current user
router.get('/token', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const token = signUserJwt(user._id.toString(), user.email, user.role);
    res.json({ success: true, token });
  } catch (error: any) {
    console.error('Token generation error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate token' });
  }
});

export default router;
