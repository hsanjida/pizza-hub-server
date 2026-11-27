import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// Extend Express Request to include user
declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        email: string;
        role: string;
      };
    }
  }
}

export const verifyToken = (req: Request, res: Response, next: NextFunction): void => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
      return;
    }

    const token = authHeader.split(' ')[1];
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      res.status(500).json({ success: false, message: 'JWT secret not configured' });
      return;
    }

    const decoded = jwt.verify(token, jwtSecret) as {
      userId: string;
      email: string;
      role: string;
    };

    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
};

export const verifyRole = (...roles: string[]) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user || !roles.includes(req.user.role)) {
        res.status(403).json({ success: false, message: 'Forbidden: insufficient permissions' });
        return;
      }

      // Check if user is blocked by querying the user collection
      const db = mongoose.connection.db;
      if (db) {
        const user = await db.collection('user').findOne({
          _id: new mongoose.Types.ObjectId(req.user.userId),
        });
        if (user && user.isBlocked) {
          res.status(403).json({ success: false, message: 'Your account has been blocked' });
          return;
        }
      }

      next();
    } catch (error) {
      res.status(500).json({ success: false, message: 'Error verifying permissions' });
    }
  };
};
