# Shipping readiness rollout

## Before enabling the changes

The last staging inspection found 130 enabled published physical products without a positive base weight and 132 without valid dimensions, out of 166. The groups overlap. Recheck the current catalog and variant overrides. This is a warning about the scale of the cleanup, not a count of blocked variants.

1. Gather measured unit values before deploying the purchase checks. Use one sale unit, in grams and centimetres, without the outer shipping box. Use the box's empty weight separately. Never assign a guessed weight or mark a physical item digital to unblock checkout.
2. Verify the enabled outer and usable inner dimensions, empty weights, item counts and capacities in **Shipping → Packaging**. An empty enabled box list stops physical purchases.
3. Deploy to staging first. Settings managers with product read access can open **Shipping → Shipping health**. Filter for missing measurements and boxes that do not fit. Open individual products for variant corrections. Staff also need product update permission to apply changes and order read permission to view the event history.
4. Create a reusable profile for identical measured units. Select up to 100 verified products and review the selected SKUs. By default the update fills missing or invalid fields and keeps the original packing mode. Review the resulting dimensions carefully when existing valid fields differ. Replace all measurements only when the profile describes the complete unit. Changing or removing a profile later leaves previously copied values intact.
5. Variants inherit missing weight and a wholly absent dimension set from their product. A partial variant dimension set must be corrected or cleared. Check the variant warnings again after bulk edits. Drafts can remain incomplete.
6. Confirm with warehouse staff before changing separate packing. Eight apparel units in the reported cart required eight individual parcels. Standard packing lets the planner combine compatible units when they fit. It is a conservative packing estimate, not an optimality guarantee.
7. The optional carrier fallback is disabled by default. A numeric amount, including zero, applies per missing parcel rate only after positive serviceability. Unconfirmed delivery, unsupported destinations, invalid rates and timeouts never authorize checkout via the fallback. Verify the fee, taxes and margin before opting in.

## Acceptance checks

- Verify MADHUR-02 with real measurements. Check the ten-unit cart, a separate order of that product, a guest cart and a signed-in cart. Confirm blocked products cannot be added or bought directly. Verify a saved item is restored only after revalidation. Saving is scoped to the current account or guest session.
- Confirm changing the cart recomputes discounts, taxes and the quote before payment. Verify COD eligibility for each parcel, the prepaid alternative and the customer total. An unavailable carrier must not cause a free order.
- Compare planned and measured weight and dimensions after warehouse packing. Verify courier reselection, pickup, AWB, labels, split delivery, partial returns and cancellation with a controlled carrier account. Check that uncertain bookings reconcile before a retry and stock is restored once.
- The shipping health history shows recent checkout blocks and booking checks. Compare known checkout and booking estimates for matching parcels. Repacked or reconciled shipments can lack a comparable rate. Compare final carrier invoices separately. These records do not change customer charges.
- No schema migration is required for the new saved cart status. On rollback, keep saved carts separate from active carts. Previous clients cannot display saved items. Product edits persist independently of the application version. Use the audited before values for any deliberate reversals.

## Reproduce verification

Run from the isolated branch with dependencies installed. The PostgreSQL check writes fixtures. Use only a new disposable local cluster with the indicated database name and a private Unix socket.

```bash
(cd server && node_modules/.bin/vitest run tests/unit)
(cd server && NODE_ENV=test node tests/scenarios/packing-scenario-probe.cjs && NODE_ENV=test node tests/scenarios/shipping-scenario-probe.cjs)
(cd client && node_modules/.bin/vitest run ShippingHealth CartPage.recovery useProductPurchase CheckoutPackaging useShippingQuote GiftCardCheckout shippingAnnouncement ProductDetailPage ProductCard ProductEditPage)
(cd client && node_modules/.bin/vite build)
```

For PostgreSQL, point DB_HOST, DB_PORT and DB_USER at the disposable cluster before running the commands below.

```bash
cd server
export NODE_ENV=test DB_NAME=ecommerce_shipping_verify
createdb -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" ecommerce_shipping_verify_test
node_modules/.bin/sequelize-cli db:migrate --env test
node tests/integration/shippingReadiness.postgres.check.js
```
