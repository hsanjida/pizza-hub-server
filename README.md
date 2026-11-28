# PizzaHub API

PizzaHub connects customers in Dhaka with neighborhood pizzerias. This Express API manages Better Auth sessions, JWT-protected roles, restaurant profiles, menu moderation, delivery orders and vendor billing.

| Submission link | Value |
| --- | --- |
| Live site | Add the production client URL after deployment |
| Client GitHub repository | [pizza-hub-client](https://github.com/hsanjida/pizza-hub-client) |
| Server GitHub repository | [pizza-hub-server](https://github.com/hsanjida/pizza-hub-server) |

## Features and stack

- Better Auth with email/password, Google OAuth and MongoDB persistence. Zod validates the platform's request inputs. The API issues 10-minute JOSE JWTs tied to live Better Auth sessions.
- Express 5 and the MongoDB driver power catalog search, profiles, menu moderation, order ownership checks, duplicate-order prevention, timeline, reviews, favorites and account blocking.
- Multer receives menu photos and the server uploads them to ImgBB. Stripe Checkout and the customer portal handle recurring vendor subscriptions. Resend sends emails on vendor order decisions.
- The four business collections are `users`, `menuItems`, `orders` and `transactions`. Reviews and favorites use embedded data. Better Auth manages its related session, account and verification collections.

## Run locally

1. Install Node.js 22 and npm. In this folder run `npm ci`.
2. Copy `.env.example` to `.env`. Fill the values using the instructions below. For local testing, keep `CLIENT_URL` and `BETTER_AUTH_URL` at `http://localhost:3000`.
3. Run `npm run seed`. It creates the admin account and six featured records across three demo restaurants. Demo items use the bundled client photos. Items uploaded by vendors use ImgBB. Keep the admin password private and share it only through the assignment submission form.
4. Run `npm run dev`. Open `http://localhost:4000/api/health` and expect `{"service":"PizzaHub","ok":true}`.
5. In the client folder, run `npm ci`, copy `.env.example` to `.env.local` and run `npm run dev`. Open `http://localhost:3000`.

The app needs Atlas or another MongoDB replica set. Menu moderation and billing updates use MongoDB transactions.

## Get the API keys and secrets

### 1. MongoDB Atlas

1. Create a project and cluster in [MongoDB Atlas](https://cloud.mongodb.com/).
2. In **Database Access**, add a database user with read/write access to the PizzaHub database. Choose a unique password.
3. In **Network Access**, add your local IP for development and the server's egress configuration for deployment. If your Vercel plan uses dynamic egress, configure the allowlist accordingly. For a demo using Atlas's allow-from-anywhere option, use a dedicated, least-privilege database user and a strong password.
4. Open the cluster's **Connect → Drivers**, choose Node.js, and copy the URI into `MONGODB_URI`. Replace the database username/password placeholders. URL-encode any special characters in the password. Set `MONGODB_DB=pizzahub`. [Atlas connection guide](https://www.mongodb.com/docs/atlas/connect-your-application/)

### 2. Better Auth, JWT and admin credentials

1. Run the following command twice. Paste the first output into `BETTER_AUTH_SECRET` and the second into `JWT_SECRET`.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. Set `ADMIN_EMAIL` to an address you control and `ADMIN_PASSWORD` to a unique password with uppercase and lowercase letters. Run `npm run seed` against the intended database. Use these credentials to sign in after deployment.
3. Set `CLIENT_URL` and `BETTER_AUTH_URL` to the public client origin for production. Use a stable client domain so OAuth and cookies keep working. Place `ADMIN_EMAIL` and `ADMIN_PASSWORD` only in the local environment used to seed the target database.

### 3. Google OAuth

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a Cloud project, then open **Google Auth Platform**.
2. Complete **Branding** and **Audience**. For external testing, add the Google accounts that will test sign-in.
3. Under **Clients**, create an OAuth client of type **Web application**. Add `http://localhost:3000/api/auth/callback/google` and `https://YOUR-CLIENT.vercel.app/api/auth/callback/google` as authorized redirect URIs. Use your actual domain. Add those client origins under authorized JavaScript origins if requested.
4. Copy the generated Client ID and Client secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)

### 4. ImgBB

1. Sign in to [ImgBB API](https://api.imgbb.com/).
2. Use **Get API key** and copy the string to `IMGBB_API_KEY`.
3. Verify by signing in as a vendor and uploading a JPEG or PNG from **Add menu item**. You can add up to five images.

### 5. Stripe Checkout and webhook

1. Open a test sandbox in [Stripe Dashboard](https://dashboard.stripe.com/). Under **Developers → API keys**, copy the secret key to `STRIPE_SECRET_KEY`. This integration uses Stripe-hosted Checkout, so it needs no publishable key in the client.
2. Add a **PizzaHub Premium** product with a recurring price in **Product catalogue**. Choose a currency and monthly amount. Copy the `price_` value to `STRIPE_PRICE_ID`.
3. In **Billing → Customer portal**, activate the portal and enable subscription cancellations. Use Stripe's settings to choose immediate cancellation or cancellation at period end.
4. For local testing, run `stripe login` and then:

   ```sh
   stripe listen --events invoice.paid,invoice.payment_failed,customer.subscription.updated,customer.subscription.deleted --forward-to localhost:4000/api/stripe/webhook
   ```

   Add the CLI's `whsec_` value as `STRIPE_WEBHOOK_SECRET` in server `.env`, restart the API and keep the listener running.
5. For Vercel, create an event destination in **Workbench → Webhooks** pointing to `https://YOUR-SERVER.vercel.app/api/stripe/webhook`. Select the same four events. Reveal the destination's signing secret and set it as `STRIPE_WEBHOOK_SECRET` on the server project. Redeploy the server. The CLI and deployed endpoint have separate signing secrets.
6. Test the vendor upgrade with card `4242 4242 4242 4242`, any future expiry and any three-digit CVC. Check the vendor badge and Admin → Transactions after the signed event arrives. [Stripe billing webhooks](https://docs.stripe.com/billing/subscriptions/webhooks) · [Stripe test cards](https://docs.stripe.com/testing)

### 6. Resend order emails

1. In [Resend](https://resend.com/), add a sending domain under **Domains** and publish its required DNS records. Wait for verification.
2. Create a sending API key and set `RESEND_API_KEY`. Set `EMAIL_FROM` to a verified sender such as `PizzaHub <orders@your-domain.example>`.
3. Place an order using a real customer email, then accept or reject it from the vendor dashboard. The decision is saved even when a mail provider rejects the email, and the UI reports that result. [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction)

## Vercel deployment

1. Create two repositories and publish these existing local Git histories. From each corresponding folder, run `git remote add origin YOUR_REPOSITORY_URL`, then `git push -u origin main`.
2. Import the server repository into Vercel as an **Express** project and choose Node.js 22. Set the production server environment using the names in `.env.example`. `PORT` is for local development. Make the stable production API available to the client and Stripe.
3. Import the client repository as a **Next.js** project. Set `API_ORIGIN` to the server's HTTPS origin without `/api`. Deploy the client. Update `CLIENT_URL`, `BETTER_AUTH_URL` and the OAuth redirect URI with the actual client domain, then redeploy the server. Register your Stripe webhook and add its signing secret.
4. Run the seed against the production MongoDB database from your local terminal or a trusted environment. Sign in as admin, reload a dashboard URL, test menu moderation and ordering, and run a Stripe test purchase before submission.
5. Fill in the three submission links in both GitHub READMEs and submit the admin credentials through the course form. Vercel environment changes take effect on a new deployment. [Express on Vercel](https://vercel.com/docs/frameworks/backend/express)

## Challenge implementation

- **Advanced search and sorting** uses `GET /api/menu?q=pepperoni&category=Classic%20Pizzas&location=Dhaka&sort=price-asc`. Search matches item names and descriptions case-insensitively with escaped input. Category matches one allowed value and location supports a substring. `price-desc` reverses price ordering. Default ordering prioritizes Premium vendors.
- **JWT and authorization** begins with the same-origin, HTTP-only Better Auth cookie. `GET /api/session/token` maps the session to a short-lived JWT. Express verifies signature, issuer, audience, expiry and session binding, then reloads the account's role and blocked state from MongoDB. Private writes scope records by the authenticated account ID. The JWT stays in client memory.
- **Visual design** uses an original Dhaka pizzeria storefront, responsive menu cards and role dashboards. The client uses Tailwind CSS, ShadCN-style primitives, Motion, local fonts and a persistent theme toggle.

## API integration test

Set `TEST_MONGODB_URI` to a MongoDB replica set where the database user may create and drop a temporary test database, then run `node --test integration.test.js`. The test writes to a uniquely named database and cleans it up. It checks signup, login, live roles, expired and invalid JWTs, moderation limits, sorting, ownership, duplicate orders, timeline, reviews, favorites and blocking.

