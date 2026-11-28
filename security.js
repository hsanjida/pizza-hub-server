import { SignJWT, jwtVerify } from 'jose';
import { ObjectId } from 'mongodb';
import { fromNodeHeaders } from 'better-auth/node';
import { auth, users } from './db.js';

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export function id(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value)) fail(404, 'Record not found.');
  return new ObjectId(value);
}

function jwtKey() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) fail(503, 'JWT signing is not configured.');
  return new TextEncoder().encode(process.env.JWT_SECRET);
}

export async function sessionUser(req) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) fail(401, 'Please sign in.');
  const user = await users.findOne({ _id: id(session.user.id) });
  if (!user) fail(401, 'Session user is unavailable.');
  if (user.isBlocked) fail(403, 'This account has been blocked.');
  return { user, session };
}

export async function issueToken(req, res) {
  const { user, session } = await sessionUser(req);
  const token = await new SignJWT({ sid: session.session.id })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(String(user._id))
    .setIssuer('pizzahub').setAudience('pizzahub-api').setIssuedAt().setExpirationTime('10m')
    .sign(jwtKey());
  res.json({ token, user: publicUser(user) });
}

export function guard(...roles) {
  return async (req, res, next) => {
    const match = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
    if (!match) fail(401, 'A valid access token is required.');
    let payload;
    const key = jwtKey();
    try {
      ({ payload } = await jwtVerify(match[1], key, {
        issuer: 'pizzahub', audience: 'pizzahub-api', algorithms: ['HS256'], requiredClaims: ['exp', 'sub'],
      }));
    } catch {
      fail(401, 'This access token is invalid or expired.');
    }
    const { user, session } = await sessionUser(req);
    if (String(user._id) !== payload.sub || session.session.id !== payload.sid) fail(401, 'Session does not match.');
    if (roles.length && !roles.includes(user.role)) fail(403, 'Your role cannot use this feature.');
    req.user = user;
    next();
  };
}

export function publicUser(user) {
  const { _id, name, email, image, role, isBlocked, businessName, businessLocation, businessDescription,
    phone, subscriptionPlan, subscriptionExpiresAt, favorites, stripeCustomerId } = user;
  return {
    id: String(_id), name, email, image, role: role || 'customer', isBlocked: !!isBlocked,
    businessName, businessLocation, businessDescription, phone,
    subscriptionPlan: subscriptionPlan === 'premium' && subscriptionExpiresAt > new Date() ? 'premium' : 'free',
    subscriptionExpiresAt, favorites: favorites || [], billingConfigured: !!stripeCustomerId,
  };
}

