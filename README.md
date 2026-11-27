# PizzaHub — Server

Backend REST API for **PizzaHub**, a role-based pizza ordering and delivery platform built with **Express.js**, **TypeScript**, and **MongoDB**.

- **Server Repository**: [https://github.com/hsanjida/pizza-hub-server](https://github.com/hsanjida/pizza-hub-server)
- **Client Repository**: [https://github.com/hsanjida/pizza-hub-client](https://github.com/hsanjida/pizza-hub-client)

---

## 🌟 Key Architecture & Capabilities

### Role-Based Access Control & Security
- **Authentication**: Token verification supporting Firebase ID tokens and server-issued JWTs.
- **Middleware Security**:
  - `verifyToken`: Extracts and validates Bearer token against `JWT_SECRET`. Rejects invalid or expired tokens with `401 Unauthorized`.
  - `verifyRole(...roles)`: Verifies user role (`admin`, `vendor`, `customer`) and asserts that the user is not blocked (`isBlocked: false`), returning `403 Forbidden` if unauthorized.
  - Enforces resource ownership on updates and deletions.

### Business Rules & Payment
- **Menu Quota Enforcement**: Free vendors are restricted to a maximum of 3 active items. Premium vendors enjoy unlimited items.
- **Stripe Checkout & Webhooks**:
  - Creates verified Stripe Checkout sessions for vendor subscriptions.
  - Listens to verified Stripe webhook events (`checkout.session.completed`) before activating premium status and logging the transaction.
- **Email Notifications**: Automated transactional emails using Nodemailer when vendor accepts or rejects an order.

---

## 🛠️ Tech Stack & Packages

- **Runtime**: Node.js, Express.js
- **Language**: TypeScript
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: Firebase Admin SDK (`firebase-admin`), Better Auth, JSON Web Token (`jsonwebtoken`), BcryptJS
- **Payments**: Stripe SDK (`stripe`)
- **File Handling**: Multer
- **Email**: Nodemailer
- **CORS & Logging**: Cors, Morgan

---

## 🔑 Environment Variables (`.env`)

```env
PORT=5000
MONGODB_URI=mongodb+srv://...
JWT_SECRET=your_jwt_secret
FIREBASE_PROJECT_ID=pizza-hub-7442d
FIREBASE_SERVICE_ACCOUNT={"type":"service_account",...}
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
IMGBB_API_KEY=your_imgbb_key
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_app_password
CLIENT_URL=http://localhost:3000
```

---

## 🚀 Getting Started Locally

```bash
# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Run TypeScript build or development server
npm run dev
```

Server runs on [http://localhost:5000](http://localhost:5000).
