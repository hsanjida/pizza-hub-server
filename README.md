# PizzaHub API

I built the PizzaHub API to connect customers in Dhaka with neighborhood pizza vendors. It handles authentication, restaurant profiles, menu moderation, scheduled delivery orders, and Premium vendor billing.

## Live project

- [PizzaHub website](https://pizza-hub-client-mu.vercel.app/)
- [Live API](https://pizza-hub-server-ten.vercel.app/)

## GitHub repositories

- [PizzaHub client](https://github.com/hsanjida/pizza-hub-client)
- [PizzaHub server](https://github.com/hsanjida/pizza-hub-server)

## Features

- Better Auth with email and password, Google OAuth, and MongoDB session storage
- JWT-protected customer, vendor, and admin APIs with account blocking and ownership checks
- Public menu search, category and location filters, price sorting, and Premium placement
- ImgBB menu photo uploads, menu approval, and a three-active-item limit on the Free vendor plan
- Scheduled orders, duplicate-order prevention, order timelines, favorites, and item and restaurant reviews
- Stripe Checkout and customer portal for recurring vendor plans, verified webhooks, and admin payment history
- Optional Resend emails when vendors accept or reject orders

## Stack

I used Node.js 22, Express 5, MongoDB, Better Auth, JOSE, Zod, Multer, Stripe, and dotenv. The business collections are `users`, `menuItems`, `orders`, and `transactions`. Better Auth manages its session, account, and verification records.

## Local development

The API uses a MongoDB replica set, such as Atlas, for operations that require transactions. I use `.env.example` as the template for my local `.env`.

```sh
npm ci
npm run seed
npm run dev
```

The seed provisions an admin and six approved sample menu items. The local health endpoint is `http://localhost:4000/api/health`. The separate client runs at `http://localhost:3000`.

## Environment

| Service | Variables | Configuration |
| --- | --- | --- |
| MongoDB Atlas | `MONGODB_URI`, `MONGODB_DB` | Connection URI from Atlas and the database name. For networks that block SRV lookups, the standard Atlas connection format also works. |
| App and authentication | `PORT`, `CLIENT_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `JWT_SECRET` | `PORT` defaults to 4000 locally. Both URLs use the public client origin, `http://localhost:3000` in development. The two signing secrets use separate random values. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Credentials for a Web application client. The authorized callback is `/api/auth/callback/google` on the client origin. |
| ImgBB | `IMGBB_API_KEY` | Server-side key for vendor menu uploads. |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` | Stripe server key, recurring Premium price ID, and the signing secret for the configured webhook endpoint. |
| Resend | `RESEND_API_KEY`, `EMAIL_FROM` | Optional sending key and sender address. Order decisions still save when email is unavailable. |
| Seed admin | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Credentials supplied in the environment used to seed the database. |

I keep live credentials in the local server environment or Vercel environment settings. Git tracks the example environment file with empty secret fields.

## Implementation notes

| Public endpoint | Purpose |
| --- | --- |
| [`GET /api/health`](https://pizza-hub-server-ten.vercel.app/api/health) | Confirms the API is running. |
| [`GET /api/menu`](https://pizza-hub-server-ten.vercel.app/api/menu) | Reads approved and available menu items from MongoDB. |
| [`GET /api/categories`](https://pizza-hub-server-ten.vercel.app/api/categories) | Lists the six menu categories. |

The public catalog accepts `q`, `category`, `location`, and `sort` on `GET /api/menu`. Search matches names and descriptions case-insensitively, location matches a substring, and price sorting accepts `price-asc` or `price-desc`. The default sort prioritizes Premium vendors.

The API issues a 10-minute JWT from the Better Auth session. Protected routes verify its signature, expiry, issuer, audience, and session binding. They then reload role and block status from MongoDB. Private records are scoped to the authenticated account.

Stripe Checkout handles vendor upgrades. The server grants Premium after a signed `invoice.paid` event and processes failed payments and subscription changes. The webhook is `POST /api/stripe/webhook` on the server origin and listens for `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, and `customer.subscription.deleted`. In Stripe test mode, the checkout test card is `4242 4242 4242 4242`.

## Deployment and testing

I deploy the Express API and Next.js client as separate Vercel projects. The client uses `https://pizza-hub-server-ten.vercel.app` as `API_ORIGIN`. The server uses `https://pizza-hub-client-mu.vercel.app` for both `CLIENT_URL` and `BETTER_AUTH_URL`. Google returns through the client, while Stripe sends events directly to the API.

The integration suite uses a uniquely named temporary MongoDB database and checks authentication, role restrictions, webhook signatures, menu approval, order ownership, duplicate orders, reviews, favorites, and blocking.

```sh
node --test integration.test.js
```

The suite requires `TEST_MONGODB_URI` with permission to create and drop a temporary test database.

