'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const express = require('express');

if (process.env.NODE_ENV !== 'test' || !/^download_verify(?:_[a-z0-9]+)?$/.test(process.env.DB_NAME || '')) {
  throw new Error('Use a migrated disposable download_verify test database.');
}

const { Coupon, OrderItem, Payment, Product, ProductVariant, Setting, User, sequelize } = require('../../src/modules');
const payments = require('../../src/modules/payment/payment.service');
const { placeOrder } = require('../../src/modules/order/order.service');
const { getBuyerDownload, listSandboxProducts } = require('../../src/modules/digitalDownload/digitalDownload.service');
const { getProductBySlug } = require('../../src/modules/product/product.service');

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
    group: 'advanced', key: 'digitalDownloadPolicy', value: { buyerAccess: true, checkout: true },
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
  assert.deepEqual(await listSandboxProducts(id), [{
    id: product.id, name: product.name, type: 'variable', filename: null,
    variants: [{ id: variant.id, label: 'worksheet.txt', filename: 'worksheet.txt' }],
  }]);
  await checkGuestRequest(order);
  console.log('Verified public variant file details, ready sandbox choices, and guest-session authorization.');
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => sequelize.close());
