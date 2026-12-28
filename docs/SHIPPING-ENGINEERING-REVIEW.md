# Shipping engineering review

## Implementation update · 28 December 2026

The numbered review below records the original behavior. The working tree now includes the following changes. They have not been deployed.

| Findings | Changes | Remaining operational decision |
| --- | --- | --- |
| 1, 8 | The planner places rigid items in nonoverlapping rectangular spaces, rotates units, verifies downsizing, groups compatible lines and retains one best plan. Separate units skip the shared-box search. | Compare with warehouse packing. Conservative splits can cost more. Allow for padding in inner dimensions. |
| 2, 3, 6 | Three workers per scheduled booking batch. Processing claims older than ten minutes enter reconciliation. Only the current attempt can finalize a booking. An inconclusive recovery fails for review. | Check the original carrier reference before manually retrying an uncertain booking. |
| 4 | Production blocks Ekart simulation at selection, enqueue and adapter resolution. | Move existing Ekart defaults and rules to a working provider before deployment. |
| 5, 11 | Polling reserves due Shiprocket rows with PostgreSQL row locks and SKIP LOCKED. Both update paths lock the order before the shipment and share order synchronization. A failed aggregate update rolls back. | Check rate limits and overdue warnings. Staff manage manual shipment status. |
| 7 | Quote construction reuses settings and the default provider. Carrier checks have a 15-second total budget, three concurrent parcels per quote and a ceiling of 12 distinct cold serviceability lookups per process. | Saturation returns a retryable error. Check peak traffic before raising limits. |
| 9 | Database triggers change a policy revision on rule, zone or provider writes. The quote key includes this revision, relevant general and tax fields, shipping settings and planner version. | Open checkouts may need to refresh. Existing orders retain their recorded price. |
| 10 | The admin test panel accepts individual parcel weights or measured item lines and runs the same box planner and fee rules. | It estimates store pricing. Live carrier availability and actual packed measurements still require verification. |
| 12 | Checkout binds results to the current inputs, aborts superseded requests and disables submission while a matching quote is pending. | Check guest and signed-in checkout against staging. |
| 13 | Exact pickup and delivery pincode overrides take priority. Identical pincodes otherwise count as same city. | Populate contracted routes in Shipping. Other routes retain prefix estimates. |

### Deployment

1. Review pending migrations and enabled providers in the target environment. Back up the database and coordinate the rollout of web and worker processes. The migration adds a due-time column, indexes and a trigger function. Schedule it with allowance for PostgreSQL table locks.
2. Run the migration **before** starting the updated server. The migrate command applies all pending migrations. Do not run it blindly against an unspecified database.
3. Deploy server, worker and client together. Recheck existing stale operations before any manual retry. Monitor booking and polling backlog warnings over five minutes and carrier quote warnings over three seconds.
4. Use the test panel to compare two 12,000 g parcels with one 24,000 g parcel. Check blocked deliveries, COD and mixed carts. For custom tariff lanes enter one line per route, for example `110001 400001 national`. Accepted values are `same_city`, `same_state`, `remote` and `national`.
5. For rollback, stop updated workers and restore the previous compatible app before removing schema changes. The down migration leaves the harmless last policy revision in settings. It removes scheduling data and the new triggers.

~~~sh
(cd server && npx sequelize-cli db:migrate:status)
(cd server && npm run migrate)
~~~

The tracking scheduler checks up to 20 due rows every minute using three concurrent calls. Rows become due again after 10 minutes for out-for-delivery, 30 minutes normally and 60 minutes on polling error. The theoretical ceiling is 1,200 polling slots per hour per scheduler when batches finish within a minute. This is not a measured throughput guarantee.

### PR verification on develop

The isolated branch based on 067b8777 preserves the newer checkout phone checks, coupon handling, carrier address validation and rule audit history. On this branch, 339 server tests passed and 5 opt-in PostgreSQL refund integration tests were skipped. All 20 selected client tests passed. The production build passed with a bundle size warning. The results below describe the earlier working tree.

### Verification on the original working tree

- The original cube experiment now returns [[1],[1]]. A local one-profile trial with 400 separately packed units returned 400 parcels in a median 1.84 ms across 25 runs. This isolates the planner and excludes database and carrier time.
- The server shipping, order and checkout selection passed 306 tests across 21 files. The client shipping selection passed 8 tests across 3 files, including rapid input changes, late responses and cancellation. Production client compilation succeeded.
- On an isolated PostgreSQL 18 instance, the migration applied, rolled back and reapplied on a minimal schema. All three revision triggers and simultaneous row claims passed. Two real Sequelize tracking workers with synthetic carrier and order services processed separate sibling shipments once each. The test aggregate reached two deliveries.
- No real carrier calls, production data changes, tariff verification or deployment took place. A real warehouse and carrier acceptance test is still needed.

~~~sh
(cd server && npm test -- --run shipping shipmentCancellation order checkout)
(cd client && npm test -- shipping shipment checkout)
(cd client && npm run build -- --outDir "$(mktemp -d)")
~~~

### Broader regression runs

The full server unit run had 1,450 passes, 10 failures and 2 skipped tests. The two suites that needed local HTTP listeners subsequently passed all nine tests outside the restricted sandbox. Four failures remain outside shipping. Two product creation tests select the tag permission middleware by stack index instead of the validator. One tag test expects only the slug route, while the router also exposes a list route. The variable-product cart fixture omits published status and fails the availability check first.

The broader client run passed 829 tests and failed two assertions for review cards in OperationsSummaryWidget. It began before the two new shipping hook tests were added. Those passed in the separate targeted run. These unrelated files were left unchanged.

~~~sh
(cd server && npm test -- --run tests/unit --maxWorkers=3)
(cd client && npm test)
~~~

### Files changed for the fixes

~~~text
client/src/hooks/useShippingQuote.js
client/src/pages/admin/ShippingPage.jsx
client/src/pages/storefront/CheckoutPage.jsx
client/src/services/shippingService.js
client/src/test/hooks/useShippingQuote.test.jsx
docs/SHIPPING-ENGINEERING-REVIEW.md
server/migrations/20261228100000-shipping-polling-and-policy.js
server/src/jobs/trackingReconciliation.job.js
server/src/modules/shipping/providers/index.js
server/src/modules/shipping/providers/shiprocket.provider.js
server/src/modules/shipping/shipment.model.js
server/src/modules/shipping/shipping.packages.js
server/src/modules/shipping/shipping.pool.js
server/src/modules/shipping/shipping.service.js
server/src/modules/shipping/shipping.settings.js
server/src/modules/shipping/shipping.validation.js
server/src/modules/shipping/shipping.webhook.service.js
server/src/modules/shipping/shippingOperation.service.js
server/tests/unit/shipping.edgeCases.test.js
server/tests/unit/shipping.pricingFlow.test.js
server/tests/unit/shipping.recovery.test.js
~~~

---

## Original review before changes

Keep the existing pricing and fulfillment architecture. Fix packing and booking recovery before relying on unattended dispatch. Keep Ekart disabled. Establish the required tracking freshness before increasing polling capacity. The strongest reproducible defect is a packing plan that cannot be executed as specified.

Reviewed the local working tree based on 5d9609ec, including uncommitted work. This report describes that snapshot, which differs from HEAD. Evidence comes from source, ADR 0003, targeted tests and a direct planner experiment. No production configuration, traffic, database records, carrier invoices, live bookings or warehouse measurements were used. Severity reflects possible impact, not observed incident frequency. Paths below are relative to server/src/modules/shipping unless otherwise indicated.

## What works

- Checkout rebuilds cart and address context, checks expiry, coverage, settings, coupon and payment method before accepting saved quotes (shipping.service.js 1716–1789). Preserve these checks.
- ADR 0003 explicitly distinguishes order-level charges, parcel freight and courier limits. Keep that distinction in tests and admin tools. An order with two parcels should not automatically pay a flat fee twice.
- Shiprocket caches results and shares identical in-flight requests within a process, including account, origin, destination, weight, dimensions, COD, value and courier in the key (providers/shiprocket.provider.js 270–289).
- Booking persists a work record and performs carrier I/O outside the claim transaction. Retries attempt reconciliation when supported. Cancellation checks in-flight booking. Tracking uses event deduplication and fresh shipment locks, with notifications after commit (shippingOperation.service.js 19–155, shipping.webhook.service.js 94–233 and 280–307).
- Delivery makes COD eligible for collection. It does not itself prove receipt of money (../order/order.service.js 301–320).

## Findings and recommended changes

### 1. High · Confirmed packing error

shipping.packages.js 91–110, 137–140, 167–197, 253–269 and 360–389. shipping.service.js 679 uses this planner when package profiles apply.

Individual side checks and combined volume, weight and item limits do not establish that several rigid goods fit together. The experiment below returned one parcel containing both units. Each cube occupies 216 cm³. Their combined 432 cm³ is below 1,000 cm³, but two axis-aligned cubes need 12 cm along at least one side. All three box sides are 10 cm. The same issue can affect mixed products or a final box downsizing step.

Warehouse staff may need a second parcel or larger box after checkout. Customer cost changes depend on the pricing rule. Even flat-rate orders can incur extra merchant freight.

Require a feasible placement before merging or shrinking. Start with a conservative grid for identical units and explicit free-space placement for mixed goods. Preserve rotation, usable inner dimensions, mix groups, tare and weight checks. If placement cannot be verified, split or flag for review. Conservative splitting can increase quotes, so compare against real packed orders. Test 6 cm cubes, exact-fit 5 cm cubes, rotated items, mixed groups and downsizing.

### 2. High · Confirmed recovery gap after a worker crash

shippingOperation.service.js 15, 38–63, 186–205 and 248–297. ../order/order.service.js 3046 and 3543–3547. ../../jobs/shippingOperation.job.js 7–25.

A claim commits processing before carrier I/O. After process death the scheduler only selects queued rows. The ten-minute stale-lock check is inside claim, so it cannot help a row never selected. Cancellation rejects processing. Admin retry can recover stale work, but the scheduled path cannot. A crash after carrier acceptance is particularly ambiguous.

Include expired processing leases in bounded recovery. Reconcile by stable carrier reference before creating again. Route uncertain results to review. Keep the same request identity across attempts. Test termination immediately after claim and after remote acceptance. Require eventual resolution and one carrier booking.

### 3. High · Conditional late-worker overwrite

shippingOperation.service.js 120–174 and 266–296. A stale manual retry can requeue work while the original worker is still alive. The original success and failure paths update by ID without checking ownership of the current attempt. A shipment lock serializes writes but cannot distinguish an obsolete result. A delayed failure could overwrite newer success. This race was identified by inspection, not reproduced against a database.

Assign a lease token per claim. In the final transaction lock shipment then operation consistently with cancellation, verify token and state before changing either, and reconcile late successes. Test two workers completing in reverse order. Implement this together with finding 2 before automatic takeover.

### 4. High if enabled · Ekart is a simulator

providers/index.js 22–27, providers/ekart.provider.js 58–65 and 138–165, shipping.service.js 1501–1544, shippingOperation.service.js 124–152. The seed server/migrations/20260429100200-seed-ekart-shipping-provider.js 20–22 disables it by default. Deployed state is unknown.

Six digits pass the adapter's coverage check. AWBs are timestamp-derived, labels are mock URLs, cancellation returns success locally and tracking returns a fixed in-transit result. The booking success path persists provider results as completed. Do not interpret that state as proof of carrier acceptance. Block simulator selection and execution in production, including previously saved configuration and queued jobs. Require real create, lookup, cancellation, label and tracking contract tests before enabling.

### 5. High at volume · Tracking fallback has a fixed capacity

../../jobs/trackingReconciliation.job.js 13–28 and shipping.webhook.service.js 251–275, 374–395. Each scheduler selects up to 20 oldest updated eligible rows every 30 minutes and awaits each carrier in sequence. That is at most 40 selection slots per hour per scheduler. With 400 stable eligible shipments, one ideal rotation takes 20 runs or roughly 10 hours. This is a scenario, not measured delivery delay. Webhooks can update much sooner. Multiple processes may select overlapping rows.

Use nextPollAt, short exclusive claims, bounded per-carrier concurrency and backoff. Prioritize overdue or out-for-delivery shipments. Avoid using general updatedAt as the poll schedule. Track oldest overdue poll, webhook lag and successful checks per hour. For a required rotation of H hours across N eligible shipments, budget at least N/H successful checks per hour plus retry headroom, subject to carrier limits.

### 6. Medium · Booking backlog drains serially

../../jobs/shippingOperation.job.js 7–25, shippingOperation.service.js 186–205, ../order/order.service.js 3035–3046. The scheduled path starts at most 20 rows per normal minute per process, excluding startup. Direct processing also exists, so this is not a system-wide order limit. At five seconds per operation a full batch takes 100 seconds and skips the next minute tick. The logged count increments even if a claim did no work.

Measure due queue age, successful claims, skips, attempt duration and terminal failures separately. After recovery is safe, use a bounded pool with provider limits and refill as slots free up. Test slow calls and multiple workers before raising concurrency.

### 7. Medium · Quote latency grows with parcel count

shipping.service.js 1126–1204, 1260–1280 and 1365–1369. A saved quote hit still requires checkout context, packaging, settings and origin work. Shiprocket checks up to three parcels concurrently per quote. Ten distinct cold checks of equal duration require four waves. Cache hits and shared requests reduce actual network calls. A thrown carrier error can make the whole quote unavailable. This avoids promising unverified delivery but makes checkout depend on carrier uptime.

Measure context, planning, database and carrier timings separately by parcel count and cache outcome. Add an overall time budget and provider-wide concurrency control if saturation is observed. Keep customer errors simple and record the internal failure category. Never silently assume serviceability.

### 8. Medium · Synchronous planner can consume increasing CPU

shipping.packages.js 202–230, 253–269 and 360–389. Separate units expand into individual lines. Each can scan all preceding parcels even though its unique mix group prevents reuse. This creates quadratic comparisons in that case, repeated across two base trials and one per active profile. Candidate plans remain in memory until scoring. The score favors parcel count and volume, not actual courier price. Fewer boxes need not mean lower freight.

Directly allocate separate units, index other open boxes by compatible group and retain only the best feasible plan. Benchmark realistic cart quantities and profile counts with event-loop delay and memory. Do not infer production saturation from a synthetic case.

### 9. Medium · Quote changes have inconsistent invalidation boundaries

shipping.service.js 28, 1170–1204, 1646–1713 and 1732–1789. The key hashes settings and cart/packing inputs but lacks a revision for separate rule, zone and provider records. Reuse occurs before rule evaluation. Saved quote validation checks settings and context without rerunning all rules. Conversely, hashing whole general and tax groups can invalidate quotes for unrelated edits. Default lifetime is ten minutes with a further minute of validation grace.

ADR 0003 preserves historical prices. Decide explicitly which changes should honor the saved price and which must immediately stop dispatch. Version delivery-critical configuration separately. Test rule edits, disabling a provider, blocking a pincode, irrelevant general changes and expiry boundaries. No incorrect production charge was established.

### 10. Medium · Admin simulation differs from checkout

shipping.service.js 1584–1640 versus 1150–1280. client/src/pages/admin/ShippingPage.jsx 975–1004. The test panel models one parcel and a single weight. It cannot establish live carrier availability or reproduce split limits. It discloses live pricing, but the backend overweight message still says splitting is unavailable. For example, two 12 kg parcels may individually pass a 20 kg cap while one simulated 24 kg parcel fails.

Label the result as a single-parcel estimate and correct the message. Support a read-only cart simulation using the same packing and decision functions. Show total rule weight, each parcel limit, COD fee and whether carrier availability was checked.

### 11. Medium · Tracking paths can disagree under concurrent delivery

shipping.webhook.service.js 94–108, 194–217 and 280–356. ../order/order.service.js 227–272. Webhook and polling paths duplicate fulfillment and order updates. They lock individual shipment rows and derive an order aggregate by reading sibling shipments. If two final parcels transition in separate transactions before either commits, each may see an undelivered sibling. A stale aggregate or delayed COD eligibility is possible under that interleaving. This requires a database concurrency test.

Use one transition function and a consistent locking order across booking, cancellation, polling and webhooks. Serialize aggregate recomputation per order or run an idempotent post-commit reconciliation. Test simultaneous final deliveries, duplicate events, cancellations and out-of-order tracking. Verify order closure and a single COD eligibility event.

### 12. Medium · Checkout briefly retains a previous quote

client/src/pages/storefront/CheckoutPage.jsx 523–600, 889–901, 943 and 1699. On a valid input change the old quote remains while loading starts only after a 350 ms debounce. If the final step remains active, submit can still see the old ID. Server validation mitigates stale charges, but a shopper may see an obsolete total or a rejected submission. Cleanup ignores late results without cancelling an already-started request.

Bind the quote to a current input signature and immediately disable submission on mismatch. Cancel obsolete requests where supported. Test rapid payment and address changes, expiry after tab sleep, and responses arriving in reverse order.

### 13. Policy check · Zone classification is approximate

shipping.service.js 405–418, 1168 and 1596. Remote prefixes take precedence over matching origin and destination. Identical pincodes beginning with 78 classify as remote. Four matching digits otherwise mean same city and two mean same state. This is a heuristic. Business correctness depends on the merchant's tariff and whether the selected rule uses this zone. Compare actual lanes with contracted classifications before changing precedence. Use an explicit lane table where needed.

## Verification and reproduction

Run from the project root.

~~~sh
(cd server && npm test -- --run shipping shipmentCancellation)
(cd client && npm test -- shipping shipment checkout)
~~~

Server passed 234 tests in 10 files. Client passed 6 tests in 2 files, shipmentTimeline and shippingAnnouncement. The client filter selected no CheckoutPage interaction suite. These runs do not establish live integration, cross-process correctness or load capacity.

~~~sh
node <<'JS'
const { planParcels } = require('./server/src/modules/shipping/shipping.packages')
const box = {id:'b', name:'Box', lengthCm:10, breadthCm:10, heightCm:10,
  emptyWeightGrams:10, maxItems:10, maxContentsWeightGrams:5000}
const item = {productId:'a', lengthCm:6, breadthCm:6, heightCm:6,
  weightGrams:100, quantity:2}
console.log(planParcels([item],[box]).map(p => p.items.map(i => i.quantity)))
JS
~~~

Observed [[2]]. Expected [[1],[1]] for rigid axis-aligned packing with this sole box type.

## Rollout and evidence still needed

1. Verify enabled adapters, inspect aged processing rows and reconcile carrier references before manual rebooking. Sample quoted versus physically packed parcels. Prioritize findings 1–4.
2. Add crash, concurrent delivery and checkout interaction tests. Track quote-to-booking differences in parcel count, weight and freight. Compare customer fee, merchant subsidy and invoiced carrier cost separately.
3. Record peak and typical active shipments, queue ages, quote p50/p95/p99, provider timeouts, webhook lag, and skipped polls. Compare with dispatch and tracking targets before tuning worker counts.
4. Validate prepaid and COD, mixed digital and physical carts, multi-parcel partial cancellation, failed delivery, return to origin and recovery after carrier acceptance in staging. Verify carrier records, application state and inventory together.

No production loss, duplicate booking count, actual latency percentile or carrier tariff accuracy can be inferred from this review. It does not certify returns, refunds, tax compliance or live carrier behavior.
