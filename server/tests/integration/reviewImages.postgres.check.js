'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');

if (process.env.NODE_ENV !== 'test' || !/^review_flow(?:_[a-z0-9]+)?$/.test(process.env.DB_NAME || '')
    || !['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST)) {
  throw new Error('Use a migrated, disposable local review_flow test database.');
}
process.env.JWT_ACCESS_SECRET = randomUUID();
process.env.ADMIN_ROUTE_PREFIX = '/api/admin';

const { sequelize, Product, Role, Permission, RefreshToken, ReviewImage } = require('../../src/modules');
const { purgeExpired } = require('../../src/modules/review/reviewImage.service');
const { DAY, MB } = require('../../src/modules/review/reviewImage.policy');
const app = require('../../src/app');

async function actor(slug, keys, baseRole = 'admin') {
  const [role] = await Role.findOrCreate({ where: { slug }, defaults: { name: slug, baseRole } });
  for (const key of keys) {
    const [permission] = await Permission.findOrCreate({ where: { key }, defaults: { name: key, group: key.split('.')[0] } });
    await role.addPermission(permission);
  }
  const id = randomUUID();
  await sequelize.query(`INSERT INTO users (id,email,password,role,status,two_factor_enabled)
    VALUES (:id,:email,'unused',:role,'active',true)`, {
    replacements: { id, email: `${id}@example.org`, role: baseRole },
  });
  await role.addUser(id);
  const sid = randomUUID();
  await RefreshToken.create({
    id: sid, userId: id, token: randomUUID(), expiresAt: new Date(Date.now() + DAY),
    absoluteExpiresAt: new Date(Date.now() + DAY), lastActiveAt: new Date(),
  });
  return jwt.sign({ id, sid, mfa: true }, process.env.JWT_ACCESS_SECRET, {
    issuer: process.env.JWT_ISSUER || 'ecommerce-pro',
    audience: process.env.JWT_AUDIENCE || 'ecommerce-pro-client',
  });
}

async function run() {
  const api = app.listen(0, '127.0.0.1');
  try {
    await once(api, 'listening');
    const base = `http://127.0.0.1:${api.address().port}/api`;
    const call = async (path, { actor: token, method = 'GET', body, form, status = 200 } = {}) => {
      const response = await fetch(base + path, {
        method,
        body: form || (body === undefined ? undefined : JSON.stringify(body)),
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
      });
      const type = response.headers.get('content-type') || '';
      const result = type.includes('json') ? await response.json() : await response.arrayBuffer();
      assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
      return { data: result.data, result, headers: response.headers };
    };
    const owner = await actor('review-test-customer', ['reviews.create'], 'customer');
    const other = await actor('review-test-customer', ['reviews.create'], 'customer');
    const reader = await actor('review-test-reader', ['reviews.read']);
    const moderator = await actor('review-test-moderator', ['reviews.moderate', 'reviews.delete']);
    const nonReviewer = await actor('review-test-no-create', [], 'customer');
    const designer = await actor('review-test-designer', ['settings.manage']);
    const superAdmin = await actor('super_admin', ['settings.manage'], 'super_admin');
    const product = await Product.create({ name: 'Reviewed product', slug: `review-${randomUUID()}`, status: 'published', isEnabled: true });
    const draft = await Product.create({ name: 'Draft product', slug: `draft-${randomUUID()}`, status: 'draft', isEnabled: true });
    const path = `/products/${product.slug}/reviews`;
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: 'red' } }).png().toBuffer();
    const upload = (id, actor, status = 201, bytes = png) => {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'image/png' }), 'customer-photo.png');
      return call(`${path}/uploads/${id}`, { actor, form, method: 'PUT', status });
    };
    const setPolicy = (actor, key, value, status = 200) => call('/settings/bulk', {
      actor, method: 'PUT', body: [{ group: 'reviewMedia', key, value }], status,
    });

    await setPolicy(designer, 'maxImages', 1, 403);
    await setPolicy(superAdmin, 'maxImages', 6, 400);
    await setPolicy(superAdmin, 'maxImages', 1);
    assert.equal((await call('/settings/public/reviewMedia')).data.maxImages, 1);
    const setFeature = (key, value) => call('/settings/bulk', {
      actor: superAdmin, method: 'PUT', body: [{ group: 'features', key, value }],
    });
    await setFeature('reviews', true);
    await call(`/products/${draft.slug}/reviews`, { status: 404 });
    await setFeature('requirePurchaseForReview', true);
    assert.equal((await call(`${path}/eligibility`, { actor: owner })).data.canSubmit, false);
    await upload(randomUUID(), owner, 403);
    await call(path, { actor: owner, method: 'POST', body: { title: 'For buyers', rating: 5 }, status: 403 });
    const [purchase] = await sequelize.query(`INSERT INTO orders (user_id,order_number,subtotal,total,payment_method,status)
      VALUES (:user,:number,20,20,'razorpay','closed') RETURNING id`, {
      replacements: { user: jwt.decode(owner).id, number: randomUUID() },
    });
    await sequelize.query(`INSERT INTO order_items (order_id,product_id,snapshot_name,snapshot_price,quantity,total)
      VALUES (:order,:product,'Review fixture',20,1,20)`, {
      replacements: { order: purchase[0].id, product: product.id },
    });
    assert.deepEqual((await call(`${path}/eligibility`, { actor: owner })).data, {
      isVerifiedPurchase: true, canSubmit: true,
    });
    await setFeature('requirePurchaseForReview', false);
    await upload(randomUUID(), owner, 400, Buffer.from('invalid image'));
    await upload(randomUUID(), owner, 413, Buffer.alloc(10 * MB + 1));
    const id = randomUUID();
    await upload(id, undefined, 401);
    await upload(id, reader, 403);
    await Promise.all([upload(id, owner), upload(id, owner)]);
    await upload(randomUUID(), owner, 400);
    assert.ok((await ReviewImage.findByPk(id)).expiresAt.getTime() > Date.now() + DAY - 60_000);
    assert.equal((await call(`${path}/uploads`, { actor: other })).data.length, 0);
    const ownerImage = `${path}/mine/images/${id}`;
    const publicImage = `${path}/images/${id}`;
    await call(ownerImage, { actor: other, status: 404 });
    await call(ownerImage, { actor: nonReviewer, status: 403 });
    await call(publicImage, { status: 404 });
    const staged = await call(`${ownerImage}?size=thumbnail`, { actor: owner });
    assert.match(staged.headers.get('cache-control'), /no-store/);
    assert.equal((await sharp(Buffer.from(staged.result)).metadata()).width, 320);

    const submission = { method: 'POST', body: { title: 'Great product', rating: 5, imageIds: [id] } };
    await call(path, { ...submission, actor: other, status: 400 });
    const { data: review } = await call(path, { ...submission, actor: owner, status: 201 });
    await call(ownerImage, { actor: owner });
    assert.equal(review.isVerifiedPurchase, true);
    assert.equal((await call(path)).data.rows.length, 0);
    const admin = `/admin/reviews/${review.id}`;
    const staffImage = `${admin}/images/${id}`;
    const imageStatus = (status, actor = moderator, expected = 200) => call(`${staffImage}/moderate`, {
      method: 'PUT', actor, status: expected, body: { status },
    });
    const reviewStatus = (status) => call(`${admin}/moderate`, { method: 'PUT', actor: moderator, body: { status } });

    await call(staffImage, { actor: reader });
    assert.ok((await call('/admin/reviews?pendingImages=true', { actor: reader })).data.rows.some((row) => row.id === review.id));
    await call(staffImage, { actor: other, status: 403 });
    await imageStatus('approved', reader, 403);
    await imageStatus('approved');
    assert.ok(!(await call('/admin/reviews?pendingImages=true', { actor: reader })).data.rows.some((row) => row.id === review.id));
    await call(publicImage, { status: 404 });
    await reviewStatus('approved');
    await product.reload();
    assert.equal(product.reviewCount, 1);
    assert.equal(Number(product.avgRating), 5);
    const published = await call(publicImage);
    assert.equal(published.headers.get('content-type'), 'image/webp');
    const [publicReview] = (await call(path)).data.rows;
    assert.deepEqual(publicReview.images, [{ id, status: 'approved' }]);
    assert.equal(publicReview.orderId, undefined);
    assert.equal(publicReview.userId, undefined);
    await setFeature('reviews', false);
    await call(publicImage, { status: 403 });
    await call(staffImage, { actor: reader });
    await setFeature('reviews', true);

    await setPolicy(superAdmin, 'enabled', false);
    await call(publicImage, { status: 404 });
    await call(staffImage, { actor: reader });
    await setPolicy(superAdmin, 'enabled', true);
    await reviewStatus('rejected');
    await product.reload();
    assert.equal(product.reviewCount, 0);
    await call(publicImage, { status: 404 });
    await call(ownerImage, { actor: owner, status: 404 });
    await call(staffImage, { actor: reader });
    await reviewStatus('approved');
    await call(publicImage);
    await imageStatus('rejected');
    await call(publicImage, { status: 404 });
    const rejected = await ReviewImage.findByPk(id);
    assert.ok(rejected.expiresAt.getTime() > Date.now() + 30 * DAY - 60_000);
    await rejected.update({ expiresAt: new Date(Date.now() - 1000) });
    await call(staffImage, { actor: reader, status: 404 });
    const draftImage = randomUUID();
    await upload(draftImage, other);
    await ReviewImage.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: draftImage } });
    await call(`${path}/mine/images/${draftImage}`, { actor: other, status: 404 });
    await purgeExpired();
    assert.equal(await ReviewImage.findByPk(id), null);
    assert.equal(await ReviewImage.findByPk(draftImage), null);

    const replacement = randomUUID();
    await reviewStatus('rejected');
    await upload(replacement, owner);
    const { data: newReview } = await call(path, {
      ...submission, actor: owner, status: 201, body: { ...submission.body, imageIds: [replacement] },
    });
    assert.notEqual(newReview.id, review.id);
    const replacementAdmin = `/admin/reviews/${newReview.id}`;
    await call(replacementAdmin, { actor: reader, method: 'DELETE', status: 403 });
    await call(replacementAdmin, { actor: moderator, method: 'DELETE' });
    assert.equal(await ReviewImage.findByPk(replacement), null);

    const design = { group: 'productPage', key: 'sections', value: [{
      id: `reviews-${randomUUID()}`, type: 'product-reviews', enabled: true, reviewPlacement: 'below', reviewGalleryLayout: 'large', reviewShowImages: false,
    }] };
    await call('/settings/design-draft', { method: 'POST', actor: reader, body: { settings: [design] }, status: 403 });
    const { data: stagedDesign } = await call('/settings/design-draft', {
      method: 'POST', actor: designer, body: { settings: [design, { group: 'theme', key: 'mode', value: 'dark' }] },
    });
    assert.notDeepEqual((await call('/settings/public/productPage')).data.sections, design.value);
    await call('/settings/design-draft/publish', { method: 'POST', actor: designer, body: { expectedRevision: stagedDesign.revision } });
    assert.deepEqual((await call('/settings/public/productPage')).data.sections, design.value);
    assert.equal((await call('/settings/public/theme')).data.mode, 'dark');
    console.log('PASS: review image upload, ownership, moderation, retention, policy, and Designer publish.');
  } finally {
    await new Promise((resolve) => api.close(resolve));
    await sequelize.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
