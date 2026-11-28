require('dotenv').config();
const express = require('express');
const fs = require('fs');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();
app.use(express.json());
app.use(express.static('public'));

// Our margin: 17.5% (inside your 15-20% range)
const MARGIN = 0.175;

// Placeholder prices for the demo. Real quotes come later.
const INGREDIENTS = [
  { id: 'vitc', name: 'Vitamin C (Ascorbic Acid)',   costPerKg: 9,  minKg: 25, distributorPerKg: 14 },
  { id: 'mag',  name: 'Magnesium Citrate',           costPerKg: 7,  minKg: 25, distributorPerKg: 11 },
  { id: 'zinc', name: 'Zinc Gluconate',              costPerKg: 12, minKg: 10, distributorPerKg: 18 },
  { id: 'curc', name: 'Turmeric Extract (Curcumin)', costPerKg: 35, minKg: 5,  distributorPerKg: 52 }
];

const ORDERS_FILE = 'orders.json';

function loadOrders() {
  try { return JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8')); }
  catch (e) { return []; }
}
function saveOrders(orders) {
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
}
function ourPrice(item) {
  return Math.round(item.costPerKg * (1 + MARGIN) * 100) / 100;
}

// Catches errors so the server doesn't crash
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('ERROR:', err.message);
    res.status(500).json({ error: err.message });
  });

// 1. Send the ingredient list (with our price) to the website
app.get('/api/ingredients', (req, res) => {
  res.json(INGREDIENTS.map((i) => ({ ...i, ourPricePerKg: ourPrice(i) })));
});

// 2. Create a Stripe checkout where the money is HELD
app.post('/create-checkout', wrap(async (req, res) => {
  const { id, kg } = req.body;
  const item = INGREDIENTS.find((i) => i.id === id);
  const qty = Number(kg);

  if (!item || !Number.isInteger(qty) || qty < item.minKg) {
    return res.status(400).json({ error: 'Invalid ingredient or quantity below the minimum.' });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{
      quantity: qty,
      price_data: {
        currency: 'cad',
        unit_amount: Math.round(ourPrice(item) * 100), // cents
        product_data: { name: item.name + ' (per kg)' }
      }
    }],
    // THIS LINE IS THE WHOLE IDEA: hold the money, do not take it yet
    payment_intent_data: { capture_method: 'manual' },
    metadata: { ingredient: item.name, kg: String(qty) },
    success_url: 'http://localhost:3000/success?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: 'http://localhost:3000/'
  });

  res.json({ url: session.url });
}));

// 3. After payment, save the order as "held"
app.get('/success', wrap(async (req, res) => {
  const session = await stripe.checkout.sessions.retrieve(req.query.session_id);
  const orders = loadOrders();
  if (!orders.find((o) => o.paymentIntent === session.payment_intent)) {
    orders.push({
      paymentIntent: session.payment_intent,
      ingredient: session.metadata.ingredient,
      kg: session.metadata.kg,
      amount: session.amount_total / 100,
      status: 'held',
      created: new Date().toISOString()
    });
    saveOrders(orders);
  }
  res.redirect('/success.html');
}));

// 4. Admin: list orders
app.get('/api/orders', (req, res) => {
  res.json(loadOrders().reverse());
});

// 5. Admin: move forward held -> delivered -> verified
app.post('/api/orders/:pi/status', (req, res) => {
  const next = { held: 'delivered', delivered: 'verified' };
  const orders = loadOrders();
  const order = orders.find((o) => o.paymentIntent === req.params.pi);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (next[order.status] !== req.body.status) {
    return res.status(400).json({ error: 'Not allowed: order is "' + order.status + '"' });
  }
  order.status = req.body.status;
  saveOrders(orders);
  res.json(order);
});

// 6. Admin: RELEASE the money (only after verified)
app.post('/api/orders/:pi/capture', wrap(async (req, res) => {
  const orders = loadOrders();
  const order = orders.find((o) => o.paymentIntent === req.params.pi);
  if (!order || order.status !== 'verified') {
    return res.status(400).json({ error: 'Order must be verified before releasing payment.' });
  }
  await stripe.paymentIntents.capture(order.paymentIntent);
  order.status = 'paid';
  saveOrders(orders);
  res.json(order);
}));

// 7. Admin: REFUND (cancel the hold). Not allowed after money is released.
app.post('/api/orders/:pi/refund', wrap(async (req, res) => {
  const orders = loadOrders();
  const order = orders.find((o) => o.paymentIntent === req.params.pi);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'paid' || order.status === 'refunded') {
    return res.status(400).json({ error: 'Order is already ' + order.status + '.' });
  }
  await stripe.paymentIntents.cancel(order.paymentIntent);
  order.status = 'refunded';
  saveOrders(orders);
  res.json(order);
}));

app.listen(3000, () => console.log('Running at http://localhost:3000'));
