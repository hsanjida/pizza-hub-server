import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { SignJWT } from 'jose';
import Stripe from 'stripe';
import 'dotenv/config';

test('PizzaHub role checks, publication, orders, reviews and blocking', { skip: !process.env.TEST_MONGODB_URI }, async () => {
  process.env.VERCEL = '1';
  process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
  process.env.MONGODB_DB = 'pizzahub_test_' + randomUUID().replaceAll('-', '');
  process.env.JWT_SECRET = randomUUID() + randomUUID();
  process.env.BETTER_AUTH_SECRET = randomUUID() + randomUUID();
  process.env.CLIENT_URL = 'http://localhost:3000';
  process.env.BETTER_AUTH_URL = process.env.CLIENT_URL;
  process.env.STRIPE_SECRET_KEY = 'sk_test_local_verification';
  process.env.STRIPE_WEBHOOK_SECRET = randomUUID() + randomUUID();
  const { default: app } = await import('./index.js');
  const { db, mongo, users } = await import('./db.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const password = 'TestPassword';
  async function call(path, status, { method = 'GET', body, actor } = {}) {
    const response = await fetch(base + path, {
      method, headers: { Origin: process.env.CLIENT_URL, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(actor?.cookie ? { Cookie: actor.cookie } : {}), ...(actor?.token ? { Authorization: 'Bearer ' + actor.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data));
    return { data, cookies: response.headers.getSetCookie() };
  }
  async function register(name, role) {
    const email = name.toLowerCase().replaceAll(' ', '-') + '@example.com';
    const created = await call('/register', 200, { method: 'POST', body: { name, role, email, password } });
    const actor = { cookie: created.cookies[0].split(';')[0] };
    const signed = await call('/session/token', 200, { actor });
    assert.equal(signed.data.user.role, role);
    return { ...actor, ...signed.data, email };
  }
  try {
    const webhookBody = JSON.stringify({ type: 'test.event', data: { object: {} } });
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const validSignature = stripe.webhooks.generateTestHeaderString({ payload: webhookBody, secret: process.env.STRIPE_WEBHOOK_SECRET });
    for (const [signature, status] of [['invalid', 400], [validSignature, 200]]) {
      const response = await fetch(base + '/stripe/webhook', { method: 'POST', body: webhookBody,
        headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature } });
      assert.equal(response.status, status);
    }

    const customer = await register('Customer', 'customer');
    const vendor = await register('Vendor', 'vendor');
    const other = await register('Other Vendor', 'vendor');
    const admin = await register('Admin', 'customer');
    await users.updateOne({ email: admin.email.toLowerCase() }, { $set: { role: 'admin' } });

    const login = await call('/auth/sign-in/email', 200, { method: 'POST', body: { email: customer.email, password } });
    assert.ok(login.cookies.length);
    await call('/register', 400, { method: 'POST', body: { name: 'Fake Admin', role: 'admin', email: 'fake@example.com', password } });
    await call('/profile', 401);
    await call('/profile', 401, { actor: { ...customer, token: 'invalid' } });
    const expired = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
      .setIssuer('pizzahub').setAudience('pizzahub-api').setSubject(customer.user.id).setExpirationTime('0s')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    await call('/profile', 401, { actor: { ...customer, token: expired } });
    await call('/profile', 401, { actor: { ...customer, cookie: other.cookie } });
    await call('/admin/users', 403, { actor: customer });

    const recipe = (name, price) => ({ itemName: name, price, category: 'Classic Pizzas', location: 'Dhaka',
      description: 'A classic pizza with a slow-fermented crust.', images: ['https://i.ibb.co/example/pizza.jpg'] });
    const menuIds = [];
    for (const [i, price] of [900, 650, 850, 790].entries()) {
      const { data } = await call('/vendor/menu', 201, { actor: vendor, method: 'POST', body: recipe('Pizza ' + i, price) });
      menuIds.push(data.id);
    }
    assert.deepEqual((await call('/menu', 200)).data, []);
    await call('/vendor/menu/' + menuIds[0], 404, { actor: other, method: 'DELETE' });
    const review = (menuId, status = 200) => call('/admin/menu/' + menuId, status, {
      actor: admin, method: 'PATCH', body: { status: 'approved' },
    });
    for (const menuId of menuIds.slice(0, 3)) await review(menuId);
    await review(menuIds[3], 409);
    const menu = await call('/menu?q=crust&location=Dhaka&sort=price-asc', 200);
    assert.deepEqual(menu.data.map(item => item.price), [650, 850, 900]);

    const menuId = menuIds[0];
    const orderPath = '/orders/' + menuId;
    const body = { deliveryDate: '2099-01-01', deliveryAddress: '123 Dhaka Road', message: 'Ring the bell' };
    await call(orderPath, 403, { actor: vendor, method: 'POST', body });
    const order = await call(orderPath, 201, { actor: customer, method: 'POST', body });
    await call(orderPath, 409, { actor: customer, method: 'POST', body });
    const statusPath = '/orders/' + order.data.id;
    await call(statusPath, 409, { actor: other, method: 'PATCH', body: { status: 'accepted' } });
    await call(statusPath, 200, { actor: vendor, method: 'PATCH', body: { status: 'accepted' } });
    await call(statusPath, 409, { actor: customer, method: 'PATCH', body: { status: 'cancelled' } });
    const detail = await call('/orders/detail/' + order.data.id, 200, { actor: customer });
    assert.deepEqual(detail.data.timeline.map(entry => entry.status), ['pending', 'accepted']);
    await call('/reviews/item/' + menuId, 200, { actor: customer, method: 'POST', body: { rating: 5, comment: 'Excellent crust' } });
    await call('/reviews/restaurant/' + vendor.user.id, 200, { actor: customer, method: 'POST', body: { rating: 4, comment: 'Lovely kitchen' } });
    await call('/favorites/' + menuId, 200, { actor: customer, method: 'PUT', body: { saved: true } });
    assert.equal((await call('/favorites', 200, { actor: customer })).data.length, 1);

    await call('/admin/users/' + customer.user.id, 200, { actor: admin, method: 'PATCH', body: { isBlocked: true } });
    await call('/orders', 403, { actor: customer });
    await call('/admin/users/' + customer.user.id, 200, { actor: admin, method: 'PATCH', body: { isBlocked: false } });
    await call('/orders', 200, { actor: customer });
  } finally {
    server.close();
    try { await db.dropDatabase(); } finally { await mongo.close(); }
  }
});


