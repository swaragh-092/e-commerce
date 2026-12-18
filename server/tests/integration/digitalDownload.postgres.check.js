'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, delimiter } = require('node:path');
const express = require('express');

if (process.env.NODE_ENV !== 'test' || !/^download_verify(?:_[a-z0-9]+)?$/.test(process.env.DB_NAME || '')) {
  throw new Error('Use a migrated disposable download_verify test database.');
}

const { Coupon, OrderItem, Payment, Product, ProductVariant, Setting, User, sequelize } = require('../../src/modules');
const payments = require('../../src/modules/payment/payment.service');
const { placeOrder } = require('../../src/modules/order/order.service');
const { getBuyerDownload, listSandboxProducts, validateDownloadProduct } = require('../../src/modules/digitalDownload/digitalDownload.service');
const { getProductBySlug } = require('../../src/modules/product/product.service');

// A generated 16 × 16 pixel JPEG.
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYxLjMuMTAwAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAGBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsAUX9//9k=',
  'base64',
);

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
    status: 'draft', isEnabled: true, requiresShipping: false, downloadEnabled: true,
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

    const { order } = await placeOrder(buyer.id, {
      buyNowItem: { productId: product.id, quantity: 1 }, billingState: 'Maharashtra', paymentMethod: 'razorpay',
    });
    const item = await OrderItem.findOne({ where: { orderId: order.id } });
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
    const { order: guestOrder } = await placeOrder(null, {
      sessionId: guestSessionId, guestEmail: 'checkout@example.com', billingState: 'Maharashtra',
      buyNowItem: { productId: product.id, quantity: 1 }, paymentMethod: 'razorpay',
    });
    const guestItem = await OrderItem.findOne({ where: { orderId: guestOrder.id } });
    const guestFiles = `${base}/guest/orders/${guestOrder.id}/files`;
    const guestHeaders = { 'X-Session-Id': guestSessionId };
    const getGuestFile = (itemId, headers = guestHeaders) => fetch(`${guestFiles}/${itemId}`, { method: 'POST', headers });
    assert.equal((await fetch(guestFiles, { headers: guestHeaders })).status, 404);
    assert.equal((await getGuestFile(guestItem.id)).status, 404);
    const guestPayment = await Payment.create({ orderId: guestOrder.id, provider: 'razorpay', amount: guestOrder.total, status: 'payment_pending' });
    await payments.markOrderPaid({ orderId: guestOrder.id, provider: 'razorpay', transactionId: `guest-test-${id}` });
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
  payments.getGatewayStatuses = async () => [{ id: 'razorpay', connected: true }];
  await Setting.upsert({ group: 'general', key: 'mode', value: 'ecommerce' });
  await Setting.upsert({ group: 'payments', key: 'razorpayEnabled', value: true });
  await Setting.upsert({ group: 'payments', key: 'codEnabled', value: true });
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
