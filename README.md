# DirectSource Demo

A prototype of a pay-first ingredient ordering system. A buyer pays, the payment is held (not captured), and the money is released only after the order is marked delivered and verified. If the product is wrong or never arrives, the hold is cancelled and the buyer is never charged.

Built for a direct-from-manufacturer ingredient model aimed at small supplement makers. Runs in Stripe test mode only. No real money moves, and the prices are placeholders.

## How to run it
1. Install Node.js
2. Run `npm install`
3. Create a `.env` file containing `STRIPE_SECRET_KEY=` followed by your Stripe test key (starts with `sk_test_`)
4. Run `node server.js`
5. Open http://localhost:3000 (customer page) and http://localhost:3000/admin.html (admin page)

## Order flow
held -> delivered -> verified -> paid, or refunded (hold cancelled) at any point before payment.

## Limitations
- Card holds typically expire after about 7 days, so slow shipments would need a different setup such as escrow or invoicing.
- No login on the admin page (demo only).
- Orders are stored in a local JSON file.

## Credit
Replicated from Stripe's official documentation, "Place a hold on a payment method" (https://docs.stripe.com/payments/capture-later), and Stripe's sample project "placing-a-hold" (https://github.com/stripe-samples/placing-a-hold).
