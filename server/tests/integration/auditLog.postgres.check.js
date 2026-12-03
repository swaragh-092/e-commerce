'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');

if (process.env.DB_NAME !== 'audit_integrity_test' || process.env.NODE_ENV !== 'development') {
  throw new Error('Use a migrated, disposable audit_integrity_test database in development mode.');
}

process.env.JWT_ACCESS_SECRET = randomUUID();
process.env.JWT_REFRESH_SECRET = randomUUID();
process.env.REQUIRE_ADMIN_MFA = 'false';

const express = require('express');
const { sequelize, User, Role, RefreshToken, Product, Enquiry, ShippingRule, AuditLog } = require('../../src/modules');
const { generateTokens, hashToken } = require('../../src/modules/auth/tokenUtils');
const audit = require('../../src/modules/audit/audit.service');
sequelize.options.logging = false;

async function run() {
  const suffix = randomUUID();
  const staff = await User.create({
    email: suffix + '@example.test', password: randomUUID(), firstName: 'Audit', lastName: 'Operator',
    role: 'super_admin', status: 'active', emailVerified: true,
  });
  const role = await Role.findOne({ where: { slug: 'super_admin' } });
  await staff.addRole(role);
  const sessionId = randomUUID();
  const tokens = generateTokens(staff, sessionId);
  await RefreshToken.create({
    id: sessionId, userId: staff.id, token: hashToken(tokens.refreshToken),
    expiresAt: new Date(Date.now() + 3600000),
  });
  const product = await Product.create({ name: 'Audit product', slug: 'audit-' + suffix, price: 25 });
  const enquiry = await Enquiry.create({ name: 'Audit fixture', email: 'enquiry@example.test', message: 'Test enquiry' });
  const rule = await ShippingRule.create({ name: 'Audit shipping rule', priority: 12, enabled: false });

  const app = express();
  app.use(express.json());
  app.use('/products', require('../../src/modules/product/product.routes'));
  app.use('/admin/enquiries', require('../../src/modules/enquiry/enquiry.admin.routes'));
  app.use('/admin', require('../../src/modules/shipping/shipping.admin.routes'));
  app.use('/admin/audit-logs', require('../../src/modules/audit/audit.routes'));
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const userAgent = 'audit-integrity-check';
    const call = async (method, path, body, expectedStatus = 200) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens.accessToken, 'User-Agent': userAgent },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      assert.equal(response.status, expectedStatus, JSON.stringify(result));
      return result;
    };

    const verify = async (entity, entityId, action, verifyChanges) => {
      const list = await call('GET', '/admin/audit-logs?' + new URLSearchParams({ entity, entityId, userId: staff.id, search: 'Audit Operator' }));
      assert.equal(list.meta.total, 1, entity + ' must have exactly one event');
      assert.equal(list.data.length, 1);
      const [event] = list.data;
      assert.equal(event.userId, staff.id);
      assert.equal(event.entity, entity);
      assert.equal(event.entityId, entityId);
      assert.equal(event.action, action);
      assert.equal(event.User.firstName, 'Audit');
      assert.equal(event.User.lastName, 'Operator');
      assert.equal(event.ipAddress, '127.0.0.1');
      assert.equal(event.userAgent, userAgent);
      assert.ok(event.id && event.createdAt);
      verifyChanges(event.changes);
      console.log('PASS ' + entity + ' wrote exactly one event with correct metadata and changes');
    };

    await call('PUT', '/products/' + product.id, { shortDescription: 'Audit product edited' });
    await verify('Product', product.id, 'UPDATE', (changes) => assert.equal(changes.shortDescription, 'Audit product edited'));

    await call('PATCH', '/admin/enquiries/' + enquiry.id + '/status', { status: 'responded' });
    await call('PATCH', '/admin/enquiries/' + enquiry.id + '/status', { status: 'responded' });
    await verify('Enquiry', enquiry.id, 'STATUS_CHANGE', (changes) => assert.deepEqual(changes, { status: { before: 'pending', after: 'responded' } }));

    await call('PATCH', '/admin/shipping/rules/' + rule.id, { priority: 21 });
    await verify('ShippingRule', rule.id, 'UPDATE', (changes) => {
      assert.equal(changes.before.priority, 12);
      assert.equal(changes.after.priority, 21);
    });

    const originalCreate = AuditLog.create;
    try {
      AuditLog.create = async () => { throw new Error('Fixture simulates audit storage failure'); };
      await call('PUT', '/products/' + product.id, { shortDescription: 'Must roll back' }, 500);
      await call('PATCH', '/admin/enquiries/' + enquiry.id + '/status', { status: 'pending' }, 500);
      await call('PATCH', '/admin/shipping/rules/' + rule.id, { priority: 30 }, 500);
    } finally {
      AuditLog.create = originalCreate;
    }
    assert.equal((await product.reload()).shortDescription, 'Audit product edited');
    assert.equal((await enquiry.reload()).status, 'responded');
    assert.equal((await rule.reload()).priority, 21);
    assert.equal(await AuditLog.count({ where: { userId: staff.id } }), 3);
    console.log('PASS all three mutations roll back on an audit write failure');

    await audit.log({ userId: staff.id, action: 'REFRESH', entity: 'User', entityId: staff.id });
    const url = '/admin/audit-logs?userId=' + staff.id;
    assert.equal((await call('GET', url + '&includeRefresh=false')).meta.total, 3);
    assert.equal((await call('GET', url + '&includeRefresh=false&action=REFRESH')).meta.total, 1);
    const [filtered] = (await call('GET', url + '&from=2000-01-01&before=2100-01-01T00%3A00%3A00.000Z')).data;
    assert.equal(filtered.userId, staff.id);
    await call('GET', url + '&from=2026-12-01T15%3A00%3A00Z&to=2026-12-01');
    await call('GET', url + '&from=2026-02-30', undefined, 400);
    await call('GET', url + '&from=2026-12-02&before=2026-12-01', undefined, 400);
    assert.ok((await call('GET', '/admin/audit-logs/resources')).data.includes('ShippingRule'));

    const setting = { userId: staff.id, action: 'UPDATE', entity: 'Setting', entityId: suffix };
    const changes = { before: { key: 'providerKey', group: 'gateway_credentials', value: 'fixture secret' },
      nested: { webhookSecret: 'fixture secret' } };
    await audit.log({ ...setting, changes }, null, { required: true });
    await AuditLog.create({ ...setting, changes });
    const records = await AuditLog.findAll({ where: { entity: 'Setting', entityId: suffix } });
    assert.equal(records.filter(row => row.changes.before.value === '[redacted]').length, 1);
    const redacted = await call('GET', url + '&entity=Setting&entityId=' + suffix);
    assert.equal(redacted.meta.total, 2);
    assert.ok(redacted.data.every(row => row.changes.before.value === '[redacted]' && row.changes.nested.webhookSecret === '[redacted]'));
    console.log('PASS audit filters, date validation, and new and legacy redaction');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => sequelize.close());
