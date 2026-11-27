import { Router, Request, Response } from 'express';
import { auth } from '../config/auth';
import { isFirebaseConfigured, verifyFirebaseToken } from '../config/firebase';
import { toNodeHandler } from 'better-auth/node';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { verifyToken } from '../middleware/auth';

const router = Router();

// Mount Better Auth handler for all /api/auth/* routes
router.all('/*', (req, res, next) => {
  const customPaths = ['/register', '/login', '/firebase', '/me', '/token'];
  const path = req.path;
  if (customPaths.some((p) => path === p)) {
    return next();
  }

  const handler = toNodeHandler(auth);
  return handler(req, res);
});

const signUserJwt = (userId: string, email: string, role: string) => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT secret not configured');
  }
  return jwt.sign({ userId, email, role }, jwtSecret, { expiresIn: '7d' });
};

// POST /api/auth/register - Custom registration that sets role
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

    const result = await auth.api.signUpEmail({
      body: {
        name,
        email,
        password,
        image: image || undefined,
        role: userRole,
        businessName: userRole === 'vendor' ? businessName : undefined,
      },
    });

    if (!result) {
      res.status(400).json({ success: false, message: 'Registration failed' });
      return;
    }

    const token = signUserJwt(result.user.id, result.user.email, userRole);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        image: result.user.image,
        role: userRole,
        isBlocked: false,
        businessName: userRole === 'vendor' ? businessName : undefined,
        subscriptionPlan: 'free',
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

// POST /api/auth/login - Email & password login returning JWT + user
router.post('/login', async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({ success: false, message: 'Email and password are required' });
      return;
    }

    const result = await auth.api.signInEmail({
      body: { email, password },
    });

    if (!result || !result.user) {
      res.status(401).json({ success: false, message: 'Invalid email or password' });
      return;
    }

    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const dbUser = await db.collection('user').findOne({ email: result.user.email });
    if (!dbUser) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (dbUser.isBlocked) {
      res.status(403).json({ success: false, message: 'Your account has been blocked by an administrator' });
      return;
    }

    const role = dbUser.role || 'customer';
    const token = signUserJwt(dbUser._id.toString(), dbUser.email, role);

    res.json({
      success: true,
      message: 'Login successful',
      user: {
        id: dbUser._id.toString(),
        name: dbUser.name,
        email: dbUser.email,
        image: dbUser.image,
        role,
        isBlocked: dbUser.isBlocked || false,
        businessName: dbUser.businessName,
        subscriptionPlan: dbUser.subscriptionPlan || 'free',
        subscriptionExpiresAt: dbUser.subscriptionExpiresAt,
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

// POST /api/auth/firebase - Authenticate with Firebase ID Token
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

    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    let dbUser = await db.collection('user').findOne({ email });

    if (!dbUser) {
      // Only allow customer or vendor during public registration
      const userRole = role === 'vendor' ? 'vendor' : 'customer';
      const newUser = {
        name: name || email.split('@')[0],
        email,
        emailVerified: true,
        image: picture || undefined,
        firebaseUid: uid,
        role: userRole,
        isBlocked: false,
        businessName: userRole === 'vendor' ? (businessName || `${name || 'My'} Pizza Shop`) : undefined,
        subscriptionPlan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const insertRes = await db.collection('user').insertOne(newUser);
      dbUser = { _id: insertRes.insertedId, ...newUser };
    }

    if (dbUser.isBlocked) {
      res.status(403).json({ success: false, message: 'Your account has been blocked by an administrator' });
      return;
    }

    const userRole = dbUser.role || 'customer';
    const token = signUserJwt(dbUser._id.toString(), dbUser.email, userRole);

    res.json({
      success: true,
      message: 'Firebase authentication successful',
      user: {
        id: dbUser._id.toString(),
        name: dbUser.name,
        email: dbUser.email,
        image: dbUser.image,
        role: userRole,
        isBlocked: dbUser.isBlocked || false,
        businessName: dbUser.businessName,
        subscriptionPlan: dbUser.subscriptionPlan || 'free',
        subscriptionExpiresAt: dbUser.subscriptionExpiresAt,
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

// GET /api/auth/me - Get current user info
router.get('/me', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }

    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const user = await db.collection('user').findOne({
      _id: new mongoose.Types.ObjectId(req.user.userId),
    });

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
        role: user.role || 'customer',
        isBlocked: user.isBlocked || false,
        businessName: user.businessName,
        subscriptionPlan: user.subscriptionPlan || 'free',
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        createdAt: user.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Get user error:', error);
    res.status(500).json({ success: false, message: 'Failed to get user info' });
  }
});

// GET /api/auth/token - Generate JWT token for authenticated user
router.get('/token', verifyToken, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }

    const db = mongoose.connection.db;
    if (!db) {
      res.status(500).json({ success: false, message: 'Database not connected' });
      return;
    }

    const user = await db.collection('user').findOne({
      _id: new mongoose.Types.ObjectId(req.user.userId),
    });

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const token = signUserJwt(user._id.toString(), user.email, user.role || 'customer');
    res.json({ success: true, token });
  } catch (error: any) {
    console.error('Token generation error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate token' });
  }
});

export default router;
