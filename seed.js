import { auth, categories, ensureIndexes, items, mongo, users, vendorSignup } from './db.js';

async function createUser(email, password, name, role, fields = {}) {
  const normalized = email.toLowerCase();
  const current = await users.findOne({ email: normalized });
  if (current) {
    if (current.role !== role) throw new Error('An account with a different role already uses ' + normalized);
    return current;
  }
  await vendorSignup.run(role === 'vendor', () => auth.api.signUpEmail({ body: { email: normalized, password, name } }));
  return users.findOneAndUpdate({ email: normalized }, { $set: { role, ...fields } }, { returnDocument: 'after' });
}

try {
  await ensureIndexes();
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in the server environment.');
  await createUser(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, 'PizzaHub Admin', 'admin');
  const demoPassword = 'DemoKitchen-' + crypto.randomUUID();
  const vendors = [];
  for (const [name, slug, location] of [['The Brick Oven', 'brick', 'Dhanmondi'], ['Basil & Dough', 'basil', 'Banani'], ['Corner Slice', 'corner', 'Gulshan']]) {
    vendors.push(await createUser(slug + '@seed.pizzahub.invalid', demoPassword, name, 'vendor', {
      businessName: name, businessLocation: location, businessDescription: 'Neighborhood favorites, made fresh in Dhaka.',
    }));
  }
  const recipes = [
    ['Margherita Classica', 0, 590, 0, 'margherita', 'San Marzano tomato, melting mozzarella and torn fresh basil on a blistered crust.'],
    ['Double Pepperoni', 2, 790, 0, 'pepperoni', 'Crisp pepperoni cups, mozzarella and a spoonful of our slow-cooked tomato sauce.'],
    ['Garden Verde', 1, 690, 1, 'garden', 'Roasted garden vegetables, creamy mozzarella and a bright herby finish.'],
    ['Wild Mushroom Truffle', 3, 890, 1, 'mushroom', 'Earthy mushrooms, fresh thyme and a drizzle of fragrant truffle oil.'],
    ['Garlic Bread Bites', 4, 260, 2, 'garlic', 'Golden toasted bread with fragrant garlic, herbs and a generous brushing of butter.'],
    ['House Citrus Cooler', 5, 190, 2, 'lemonade', 'Fresh citrus, chilled soda and a crisp finish. A refreshing match for any slice.'],
  ];
  for (const [position, [itemName, category, price, index, photo, description]] of recipes.entries()) {
    const vendor = vendors[index];
    await items.updateOne({ vendorId: vendor._id, itemName }, { $setOnInsert: {
      vendorId: vendor._id, itemName, category: categories[category], price, location: vendor.businessLocation,
      description, images: ['/food/' + photo + '.jpg', ...(category < 4 ? ['/food/' + photo + '-detail.jpg'] : [])],
      status: 'approved', createdAt: new Date(Date.now() - position * 1000),
    } }, { upsert: true });
  }
  console.log('Admin and six featured items provisioned.');
} finally {
  await mongo.close();
}


