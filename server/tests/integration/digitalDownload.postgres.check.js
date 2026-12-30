'use strict';

const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, delimiter } = require('node:path');
const express = require('express');

if (process.env.NODE_ENV !== 'test' || !/^download_verify(?:_[a-z0-9]+)?$/.test(process.env.DB_NAME || '')) {
  throw new Error('Use a migrated disposable download_verify test database.');
}

const { Address, CartItem, Coupon, OrderItem, Payment, Product, ProductVariant, Setting, User, sequelize } = require('../../src/modules');
const payments = require('../../src/modules/payment/payment.service');
const { placeOrder } = require('../../src/modules/order/order.service');
const { getBuyerDownload, listSandboxProducts, validateDownloadProduct } = require('../../src/modules/digitalDownload/digitalDownload.service');
const { getProductBySlug } = require('../../src/modules/product/product.service');
const cart = require('../../src/modules/cart/cart.service');
const wishlist = require('../../src/modules/wishlist/wishlist.service');
const PostgresRateLimitStore = require('../../src/utils/postgresRateLimitStore');

// A generated 16 × 16 pixel JPEG.
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYxLjMuMTAwAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAGBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsAUX9//9k=',
  'base64',
);

// Only the provider SDK is simulated. The HTTP endpoints, ownership checks,
// signature, capture validation, and settlement run through the app.
async function checkGuestPayment(base, order, sessionId, signedInOrderId) {
  const url = `${base}/guest/orders/${order.id}`;
  const post = (endpoint, session, data = {}) => fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(session && { 'X-Session-Id': session }) },
    body: JSON.stringify(data),
  });
  const providerOrder = `order_${randomUUID()}`;
  const paymentId = `pay_${randomUUID()}`;
  const amount = Math.round(Number(order.total) * 100);
  const secret = randomUUID();
  process.env.RAZORPAY_KEY_ID = 'rzp_test_download';
  process.env.RAZORPAY_KEY_SECRET = secret;
  const sdk = require.resolve('razorpay');
  const previous = require(sdk);
  require.cache[sdk].exports = class TestGateway {
    orders = { create: async (options) => ({ ...options, id: providerOrder }) };
    payments = { fetch: async () => ({ id: paymentId, order_id: providerOrder, status: 'captured', amount, currency: 'INR' }) };
  };
  try {
    assert.equal((await post(`${url}/payment`)).status, 404);
    assert.equal((await post(`${url}/payment`, randomUUID())).status, 404);
    assert.equal((await post(`${base}/guest/orders/${signedInOrderId}/payment`, sessionId)).status, 404);
    const response = await post(`${url}/payment`, sessionId);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.id, providerOrder);
    assert.equal(data.amount, amount);
    const capture = {
      razorpay_order_id: providerOrder, razorpay_payment_id: paymentId,
      razorpay_signature: createHmac('sha256', secret).update(`${providerOrder}|${paymentId}`).digest('hex'),
    };
    assert.equal((await post(`${url}/verify`, randomUUID(), capture)).status, 404);
    assert.equal((await post(`${url}/verify`, sessionId, { ...capture, razorpay_signature: 'invalid' })).status, 400);
    assert.equal((await fetch(`${url}/files`, { headers: { 'X-Session-Id': sessionId } })).status, 404);
    const paid = await post(`${url}/verify`, sessionId, capture);
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).data.success, true);
    console.log('Guest checkout created a provider order and verified the captured payment only for the owning session.');
  } finally {
    require.cache[sdk].exports = previous;
  }
}

async function checkMixedOrder(download, id) {
  const buyer = await User.create({ email: `mixed-${id}@example.com`, password: randomUUID() });
  const print = await Product.create({
    name: 'Printed copy', slug: `print-${id}`, type: 'simple', price: 120, quantity: 5,
    status: 'published', isEnabled: true, requiresShipping: true,
    weightGrams: 150, lengthCm: 12, breadthCm: 9, heightCm: 2,
  });
  // Physical lines must fit an enabled box when they enter the cart.
  await Setting.upsert({ group: 'shipping', key: 'packageProfiles', value: [{
    id: 'test-box', name: 'Test box', enabled: true, lengthCm: 20, breadthCm: 15, heightCm: 8,
    emptyWeightGrams: 80, maxItems: 2, maxContentsWeightGrams: 300,
  }] });
  await cart.addItem(buyer.id, null, { productId: download.id, quantity: 1 });
  const mixed = await cart.addItem(buyer.id, null, { productId: print.id, quantity: 2 });
  assert.equal(mixed.items.find((item) => item.productId === print.id).quantity, 2);
  assert.equal(mixed.items.find((item) => item.productId === download.id).quantity, 1);
  const checkout = { billingState: 'Maharashtra', paymentMethod: 'razorpay' };
  await assert.rejects(placeOrder(buyer.id, checkout), { code: 'VALIDATION_ERROR', message: /Shipping address/ });
  const address = await Address.create({
    userId: buyer.id, fullName: 'Test Buyer', phone: '9876543210', addressLine1: 'Test Street',
    city: 'Bengaluru', state: 'Karnataka', postalCode: '560001', country: 'India',
  });
  checkout.shippingAddressId = address.id;
  await assert.rejects(placeOrder(buyer.id, { ...checkout, paymentMethod: 'cod' }), { code: 'COD_UNAVAILABLE' });
  await Setting.upsert({ group: 'shipping', key: 'pricingMode', value: 'standard' });
  await Setting.upsert({ group: 'shipping', key: 'method', value: 'flat_rate' });
  await Setting.upsert({ group: 'shipping', key: 'flatRate', value: 30 });
  const { order } = await placeOrder(buyer.id, checkout);
  assert.equal(order.shippingAddressSnapshot.state, address.state);
  assert.equal(order.billingLocationSnapshot.state, checkout.billingState);
  assert.equal(Number(order.shippingCost), 30);
  assert.equal((await print.reload()).reservedQty, 2);
  assert.equal((await download.reload()).reservedQty, 0);
  const item = await OrderItem.findOne({ where: { orderId: order.id, productId: download.id } });
  await Payment.create({ orderId: order.id, provider: 'razorpay', amount: order.total, status: 'payment_pending' });
  await payments.markOrderPaid({ orderId: order.id, provider: 'razorpay', transactionId: `mixed-${id}` });
  assert.deepEqual((await getBuyerDownload(buyer.id, item.id, true)).content, jpeg);
  assert.notEqual((await order.reload()).status, 'closed');
  console.log('Mixed orders reserve only printed copies and unlock the file before shipment.');
}

async function checkJpgDelivery(buyer, id) {
  // Keep this repeatable on CI without installing antivirus definitions.
  // The app still invokes the scanner and waits for its exit before saving.
  const scanner = await mkdtemp(join(tmpdir(), 'download-test-scanner-'));
  const oldPath = process.env.PATH;
  await writeFile(join(scanner, 'rejected'), 'fixture-scan-failure');
  await writeFile(join(scanner, 'clamscan'), '#!/bin/sh\nif cmp -s "$3" "$(dirname "$0")/rejected"; then exit 1; fi\n[ -s "$3" ]\n', { mode: 0o700 });
  process.env.PATH = scanner + delimiter + oldPath;
  process.env.CREDENTIAL_ENCRYPTION_KEY ||= randomUUID();

  const staff = await User.create({ email: `staff-${id}@example.com`, password: randomUUID() });
  const stranger = await User.create({ email: `other-${id}@example.com`, password: randomUUID() });
  const product = await Product.create({
    name: 'Digital image', slug: `digital-image-${id}`, type: 'simple', price: 149,
    status: 'draft', isEnabled: true, requiresShipping: false, downloadEnabled: true, unit: 'pc',
  });

  const app = express();
  app.use(express.json());
  const auth = require('../../src/middleware/auth.middleware');
  const authenticate = auth.authenticate;
  // Substitute only session authentication for the fixture accounts.
  // The real router still applies its policies, permissions and file parsing.
  auth.authenticate = (req, res, next) => {
    req.user = req.get('X-Test-Account') === 'staff'
      ? { id: staff.id, role: 'admin' }
      : { id: req.get('X-Test-Account') === 'stranger' ? stranger.id : buyer.id, role: 'customer' };
    next();
  };
  try {
    app.use('/digital-downloads', require('../../src/modules/digitalDownload/digitalDownload.routes'));
  } finally {
    auth.authenticate = authenticate;
  }
  app.use('/orders', require('../../src/modules/order/order.routes'));
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ code: error.code, message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/digital-downloads`;
    const upload = (body) => fetch(`${base}/products/${product.id}/assets`, {
      method: 'POST', headers: { 'X-Test-Account': 'staff' }, body,
    });
    const checkPublish = () => validateDownloadProduct({ status: 'published' }, product, true);
    await assert.rejects(checkPublish(), { code: 'DIGITAL_FILE_REQUIRED' });
    const wrongEncoding = await upload('buyer-image.jpg');
    assert.equal(wrongEncoding.status, 415);
    assert.equal((await wrongEncoding.json()).code, 'DIGITAL_FILE_MULTIPART_REQUIRED');
    const missing = await upload(new FormData());
    assert.equal((await missing.json()).code, 'DIGITAL_FILE_MISSING');
    const empty = new FormData();
    empty.append('file', new Blob([]), 'empty.jpg');
    assert.equal((await (await upload(empty)).json()).code, 'DIGITAL_FILE_EMPTY');
    const rejected = new FormData();
    rejected.append('file', new Blob(['fixture-scan-failure']), 'rejected.jpg');
    assert.equal((await (await upload(rejected)).json()).code, 'DIGITAL_FILE_REJECTED');
    await assert.rejects(checkPublish(), { code: 'DIGITAL_FILE_REQUIRED' });
    const form = new FormData();
    form.append('file', new Blob([jpeg], { type: 'image/jpeg' }), 'buyer-image.jpg');
    const uploaded = await upload(form);
    const result = await uploaded.json();
    assert.equal(uploaded.status, 200, JSON.stringify(result));
    assert.equal(result.data.filename, 'buyer-image.jpg');
    assert.equal(result.data.sizeBytes, jpeg.length);
    await checkPublish();
    await product.update({ status: 'published' });

    const line = { productId: product.id, quantity: 1 };
    const session = randomUUID();
    const guestCart = await cart.addItem(null, session, line);
    assert.equal(guestCart.items[0].product.downloadFile.format, 'JPG');
    await cart.addItem(buyer.id, null, line);
    const repeated = await cart.addItem(buyer.id, null, line);
    assert.equal(repeated.items[0].quantity, 1);
    await CartItem.update({ quantity: 3 }, { where: { id: repeated.items[0].id } });
    assert.equal((await cart.getCart(buyer.id, null)).items[0].quantity, 1);
    assert.equal((await CartItem.findByPk(repeated.items[0].id)).quantity, 1);
    await assert.rejects(cart.addItem(buyer.id, null, { ...line, quantity: 2 }), { code: 'DIGITAL_QUANTITY_INVALID' });
    await assert.rejects(cart.updateItem(buyer.id, null, repeated.items[0].id, 2), { code: 'DIGITAL_QUANTITY_INVALID' });
    const merged = await cart.mergeGuestCart(session, buyer.id);
    assert.deepEqual(merged.items.map(i => i.quantity), [1]);
    await wishlist.addItem(buyer.id, null, product.id);
    assert.equal((await wishlist.getWishlist(buyer.id, null)).items[0].availability.inStock, true);
    await wishlist.moveToCart(buyer.id, null, product.id);
    assert.deepEqual((await cart.getCart(buyer.id, null)).items.map(i => i.quantity), [1]);
    console.log('Repeated adds, guest merge and wishlist keep one copy without physical stock.');
    await checkMixedOrder(product, id);
    const { order } = await placeOrder(buyer.id, {
      billingState: 'Maharashtra', paymentMethod: 'razorpay',
    });
    assert.equal(order.shippingAddressSnapshot.downloadOnly, true);
    assert.equal(Number(order.shippingCost), 0);
    const item = await OrderItem.findOne({ where: { orderId: order.id } });
    assert.equal(item.variantInfo.unit, undefined);
    const url = `${base}/me/${item.id}`;
    const ticket = () => fetch(`${url}/ticket`, { method: 'POST' });
    assert.equal((await ticket()).status, 404, 'Unpaid order must not receive a download ticket');
    assert.equal((await fetch(`${base}/buyer/orders/${order.id}/files/${item.id}`, { method: 'POST' })).status, 404);
    await Payment.create({ orderId: order.id, provider: 'razorpay', amount: order.total, status: 'payment_pending' });
    await payments.markOrderPaid({ orderId: order.id, provider: 'razorpay', transactionId: `test-${id}` });
    const buyerFiles = `${base}/buyer/orders/${order.id}/files`;
    const signedIn = await fetch(buyerFiles);
    assert.equal(signedIn.status, 200);
    assert.equal((await signedIn.json()).data[0].orderItemId, item.id);
    const otherAccount = { 'X-Test-Account': 'stranger' };
    assert.equal((await fetch(buyerFiles, { headers: otherAccount })).status, 404);
    assert.equal((await fetch(`${buyerFiles}/${item.id}`, { method: 'POST', headers: otherAccount })).status, 404);
    const buyerFile = await fetch(`${buyerFiles}/${item.id}`, { method: 'POST' });
    assert.equal(buyerFile.status, 200);
    assert.equal(buyerFile.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await buyerFile.arrayBuffer()), jpeg);

    const guestSessionId = randomUUID();
    const guestHeaders = { 'X-Session-Id': guestSessionId };
    const ordersUrl = new URL('/orders', base);
    const placed = await fetch(ordersUrl, {
      method: 'POST', headers: { ...guestHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: guestSessionId, guestEmail: 'checkout@example.com', billingState: 'Maharashtra',
        buyNowItem: { productId: product.id, quantity: 1 }, paymentMethod: 'razorpay',
      }),
    });
    assert.equal(placed.status, 201);
    const { order: guestOrder } = (await placed.json()).data;
    const guestItem = await OrderItem.findOne({ where: { orderId: guestOrder.id } });
    const guestFiles = `${base}/guest/orders/${guestOrder.id}/files`;
    const getGuestFile = (itemId, headers = guestHeaders) => fetch(`${guestFiles}/${itemId}`, { method: 'POST', headers });
    assert.equal((await fetch(guestFiles, { headers: guestHeaders })).status, 404);
    assert.equal((await getGuestFile(guestItem.id)).status, 404);
    await checkGuestPayment(base, guestOrder, guestSessionId, order.id);
    const guestPayment = await Payment.findOne({ where: { orderId: guestOrder.id } });
    assert.equal(guestPayment.status, 'paid_online');
    const confirmation = await fetch(`${ordersUrl}/${guestOrder.id}`, { headers: guestHeaders });
    assert.equal(confirmation.status, 200);
    const confirmed = (await confirmation.json()).data;
    assert.equal(confirmed.guestEmail, 'checkout@example.com');
    assert.equal(confirmed.Payment.status, 'paid_online');
    assert.equal(confirmed.shippingAddressSnapshot.downloadOnly, true);
    const listedGuest = await fetch(guestFiles, { headers: guestHeaders });
    assert.equal(listedGuest.status, 200);
    assert.equal((await listedGuest.json()).data[0].orderItemId, guestItem.id);
    assert.equal((await fetch(guestFiles, { headers: { 'X-Session-Id': randomUUID() } })).status, 404);
    assert.equal((await getGuestFile(guestItem.id, {})).status, 404);
    assert.equal((await getGuestFile(guestItem.id, { 'X-Session-Id': randomUUID() })).status, 404);
    assert.equal((await getGuestFile(item.id)).status, 404);
    const guestFile = await getGuestFile(guestItem.id);
    assert.equal(guestFile.status, 200);
    assert.deepEqual(Buffer.from(await guestFile.arrayBuffer()), jpeg);
    await guestPayment.update({ status: 'refunded' });
    assert.equal((await getGuestFile(guestItem.id)).status, 404);
    console.log('Confirmation serves the exact JPG only to the paid owner or guest session, and rejects refunded downloads.');

    const authorized = await ticket();
    const ticketBody = await authorized.json();
    assert.equal(authorized.status, 200, JSON.stringify(ticketBody));
    const response = await fetch(`${url}/download`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ticketBody.data),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /buyer-image\.jpg/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg);
    console.log('JPG uploaded over HTTP and the paid buyer downloaded the identical bytes.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    process.env.PATH = oldPath;
    await rm(scanner, { recursive: true, force: true });
  }
}

async function checkGuestRequest(order) {
  const guestSessionId = randomUUID();
  await order.update({ userId: null, guestSessionId, guestEmail: 'guest@example.com' });
  const app = express();
  app.use('/digital-downloads', require('../../src/modules/digitalDownload/digitalDownload.routes'));
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ code: error.code }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/digital-downloads/guest/orders/${order.id}/request`;
    const request = (session) => fetch(url, { method: 'POST', headers: { 'X-Session-Id': session } });
    assert.equal((await request(randomUUID())).status, 404);
    const [before] = await sequelize.query('SELECT kind FROM digital_download_deliveries WHERE order_id = $orderId', {
      bind: { orderId: order.id },
    });
    assert.deepEqual(before, []);
    assert.equal((await request(guestSessionId)).status, 202);
    const [after] = await sequelize.query('SELECT kind FROM digital_download_deliveries WHERE order_id = $orderId', {
      bind: { orderId: order.id },
    });
    assert.deepEqual(after, [{ kind: 'guest_link' }]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function check() {
  // The disposable database retains loopback request counts between test runs.
  for (const prefix of ['digital-download-buyer', 'digital-download-upload', 'digital-download-guest-request', 'digital-download-payment']) {
    await new PostgresRateLimitStore(prefix).resetKey('127.0.0.1');
  }
  payments.getGatewayStatuses = async () => [{ id: 'razorpay', connected: true }];
  await Setting.upsert({ group: 'general', key: 'mode', value: 'ecommerce' });
  await Setting.upsert({ group: 'payments', key: 'razorpayEnabled', value: true });
  await Setting.upsert({ group: 'payments', key: 'codEnabled', value: true });
  await Setting.upsert({ group: 'features', key: 'wishlist', value: true });
  await Setting.upsert({ group: 'features', key: 'guestCheckout', value: true });
  await Setting.upsert({
    group: 'advanced', key: 'digitalDownloadPolicy', value: { assetSetup: true, buyerAccess: true, checkout: true },
  });

  const id = randomUUID();
  const buyer = await User.create({ email: `${id}@example.com`, password: randomUUID() });
  const product = await Product.create({
    name: `Worksheet ${id}`, slug: `worksheet-${id}`, type: 'variable', price: 149, status: 'published',
    isEnabled: true, requiresShipping: false, downloadEnabled: true,
  });
  const variant = await ProductVariant.create({ productId: product.id, price: 149 });
  const contents = Buffer.from('Checkout fixture');
  await sequelize.query(`
    INSERT INTO digital_download_assets (id, product_id, variant_id, filename, content)
    VALUES ($assetId, $productId, $variantId, 'worksheet.txt', $contents)
  `, { bind: { assetId: randomUUID(), productId: product.id, variantId: variant.id, contents } });
  const coupon = await Coupon.create({
    name: 'Test checkout voucher', code: `FREE${id.slice(0, 8)}`.toUpperCase(), type: 'percentage', value: 100,
    startDate: new Date(Date.now() - 60000), endDate: new Date(Date.now() + 3600000),
  });

  const checkout = {
    buyNowItem: { productId: product.id, variantId: variant.id, quantity: 1 }, billingState: 'Maharashtra',
    paymentMethod: 'razorpay', couponCode: coupon.code,
  };
  await assert.rejects(placeOrder(buyer.id, { ...checkout, paymentMethod: 'cod' }), { code: 'COD_UNAVAILABLE' });
  await assert.rejects(placeOrder(buyer.id, { ...checkout, billingState: '' }), { code: 'BILLING_STATE_REQUIRED' });
  await assert.rejects(placeOrder(buyer.id, { ...checkout, buyNowItem: { ...checkout.buyNowItem, quantity: 2 } }), { code: 'DIGITAL_QUANTITY_INVALID' });

  const { order } = await placeOrder(buyer.id, checkout);
  assert.equal(order.shippingAddressSnapshot.downloadOnly, true);
  const payment = await Payment.findOne({ where: { orderId: order.id } });
  assert.equal(Number(payment.amount), 0);
  assert.equal(payment.provider, 'razorpay');
  assert.equal(payment.status, 'paid_online');
  assert.equal(payment.metadata.freeOrder, true);
  const item = await OrderItem.findOne({ where: { orderId: order.id } });
  assert.equal(item.variantId, variant.id);
  assert.deepEqual((await getBuyerDownload(buyer.id, item.id, true)).content, contents);
  console.log('Fully discounted checkout recorded a settled payment and delivered the selected variant’s file.');

  const listing = await getProductBySlug(product.slug);
  assert.deepEqual(listing.variants[0].downloadFile, { format: 'TXT', sizeBytes: contents.length });
  assert.deepEqual(await listSandboxProducts(id), []);
  await product.update({ status: 'draft' });
  await ProductVariant.create({ productId: product.id, price: 149 });
  await assert.rejects(validateDownloadProduct({ status: 'published' }, product, true), { code: 'DIGITAL_FILE_REQUIRED' });
  assert.deepEqual(await listSandboxProducts(id), [{
    id: product.id, name: product.name, type: 'variable', filename: null,
    variants: [{ id: variant.id, label: 'worksheet.txt', filename: 'worksheet.txt' }],
  }]);
  await checkJpgDelivery(buyer, id);
  await checkGuestRequest(order);
  console.log('Verified public variant file details, ready sandbox choices, and guest-session authorization.');
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => sequelize.close());
