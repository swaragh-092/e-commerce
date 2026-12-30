'use strict';

// Use only a freshly migrated, disposable local PostgreSQL test database.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
if (process.env.NODE_ENV !== 'test' || process.env.DB_NAME !== 'ecommerce_shipping_verify' ||
    !process.env.DB_HOST?.startsWith('/')) throw new Error('Use the shipping test database on a private local socket.');
const { sequelize, Setting, User, Product, CartItem, AuditLog } = require('../../src/modules');
const cart = require('../../src/modules/cart/cart.service');
const { health, apply } = require('../../src/modules/shipping/shippingHealth');

async function run() {
    assert.equal(sequelize.getDatabaseName(), 'ecommerce_shipping_verify_test');
    const user = await User.create({ email: randomUUID() + '@example.org', password: randomUUID() });
    const measured = { weightGrams: 50, lengthCm: 10, breadthCm: 5, heightCm: 3 };
    const profile = { id: randomUUID(), name: 'Measured sample', ...measured };
    const box = { id: 'test', name: 'Box', lengthCm: 15, breadthCm: 10, heightCm: 8, emptyWeightGrams: 10, maxContentsWeightGrams: 500, maxItems: 10 };
    for (const [key, value] of [['packageProfiles', [box]], ['itemProfiles', [profile]]]) {
        const [setting] = await Setting.findOrCreate({ where: { group: 'shipping', key }, defaults: { value } });
        await setting.update({ value });
    }
    const create = extra => Product.create({
        name: 'Sample', slug: randomUUID(), sku: randomUUID(), price: 47, status: 'published', requiresShipping: true,
        quantity: 10, ...extra,
    });
    const products = require('../../src/modules/product/product.service');
    const oversize = await create({ ...measured, status: 'draft', lengthCm: 99 });
    const fitting = await create({ ...measured, status: 'draft' });
    await assert.rejects(() => products.bulkUpdateProducts([fitting.id, oversize.id], { status: 'published' }, user.id),
        { code: 'SHIPPING_READINESS_ERROR' });
    assert.equal((await fitting.reload()).status, 'draft');
    await products.bulkUpdateProducts([fitting.id], { status: 'published' }, user.id);
    assert.equal((await fitting.reload()).status, 'published');
    for (const owner of [[user.id, null], [null, randomUUID()]]) {
        const good = await create(measured);
        const bad = await create({});
        await assert.rejects(() => cart.addItem(...owner, { productId: bad.id }), { code: 'ITEM_UNAVAILABLE' });
        const active = await cart.addItem(...owner, { productId: good.id });
        const legacy = await CartItem.create({ cartId: active.id, productId: bad.id, quantity: 2 });
        const mixed = await cart.getCart(...owner);
        assert.deepEqual(mixed.items.filter(i => i.deliveryBlocked).map(i => i.id), [legacy.id]);
        const save = () => cart.moveItems(...owner, { action: 'save', ids: [legacy.id] });
        const results = await Promise.allSettled([save(), save()]);
        assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
        assert.deepEqual((await cart.getCart(...owner)).items.map(i => i.productId), [good.id]);
        const restore = () => cart.moveItems(...owner, { action: 'restore', ids: [legacy.id] });
        await assert.rejects(restore, { code: 'ITEM_UNAVAILABLE' });
        assert.equal((await cart.getSaved(...owner))[0].quantity, 2);
        const res = { status() { return this; }, json({ data }) { return data; } };
        const fail = err => { throw err; };
        const report = await health({ query: { offset: 0 } }, res, fail);
        const row = report.rows.find(r => r.id === bad.id);
        assert.equal(row.issues.length, 4);
        const request = { user, validated: { profileId: profile.id, expectedProfile: measured,
            targets: [{ id: bad.id, updatedAt: row.updatedAt.toISOString() }], replace: false, packMode: 'keep', verified: true } };
        assert.equal((await apply(request, res, fail)).count, 1);
        await assert.rejects(() => apply(request, res, fail), { code: 'CONFLICT' });
        assert.equal(await AuditLog.count({ where: { entityId: bad.id } }), 1);
        const restored = await restore();
        assert.equal(restored.items.find(i => i.productId === bad.id).quantity, 2);
        assert.equal((await cart.getSaved(...owner)).length, 0);
        await assert.rejects(restore, { code: 'CONFLICT' });
    }
    console.log('Signed-in and guest shipping readiness, concurrent save, audit and restore passed');
}
run().catch(error => { console.error(error.message, error.stack); process.exitCode = 1; }).finally(() => sequelize.close());
