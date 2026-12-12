'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');

if (process.env.NODE_ENV !== 'test' || !/^support_verify(?:_[a-z0-9]+)?$/.test(process.env.DB_NAME || '')) {
  throw new Error('Use a migrated disposable support_verify test database.');
}
process.env.JWT_ACCESS_SECRET = randomUUID();
process.env.ADMIN_ROUTE_PREFIX = '/api/admin';
const { sequelize, NotificationQueue, Page, RefreshToken } = require('../../src/modules');
const app = require('../../src/app');

const token = (id, sid) => jwt.sign({ id, sid, mfa: true }, process.env.JWT_ACCESS_SECRET, {
  issuer: process.env.JWT_ISSUER || 'ecommerce-pro',
  audience: process.env.JWT_AUDIENCE || 'ecommerce-pro-client',
});

async function run() {
  const owner = randomUUID();
  const other = randomUUID();
  const staff = randomUUID();
  const viewer = randomUUID();
  const sessions = new Map();
  const order = randomUUID();
  const api = app.listen(0, '127.0.0.1');
  try {
    await once(api, 'listening');
    const base = `http://127.0.0.1:${api.address().port}/api`;
    const query = (sql, replacements) => sequelize.query(sql, { replacements });
    for (const [id, type] of [[owner, 'customer'], [other, 'customer'], [staff, 'super_admin'], [viewer, 'admin']]) {
      await query(`INSERT INTO users (id,email,password,role,status,two_factor_enabled)
        VALUES(:id,:address,'unused',:type,'active',true)`, { id, address: `${id}@example.org`, type });
    }
    const [[{ id: role }]] = await query("SELECT id FROM roles WHERE slug='super_admin'");
    await query(`INSERT INTO user_roles(id,user_id,role_id,created_at,updated_at)
      VALUES(gen_random_uuid(),:staff,:role,now(),now())`, { staff, role });
    const viewerRole = randomUUID();
    await query(`INSERT INTO roles(id,slug,name,base_role,created_at,updated_at)
      VALUES(:id,:slug,'Support reading test','admin',now(),now())`, { id: viewerRole, slug: `support-reader-${viewerRole}` });
    await query(`INSERT INTO role_permissions(id,role_id,permission_id,created_at,updated_at)
      SELECT gen_random_uuid(),:id,id,now(),now() FROM permissions WHERE key='support.read'`, { id: viewerRole });
    await query(`INSERT INTO user_roles(id,user_id,role_id,created_at,updated_at)
      VALUES(gen_random_uuid(),:viewer,:viewerRole,now(),now())`, { viewer, viewerRole });
    for (const actor of [staff, viewer]) {
      const session = await RefreshToken.create({
        userId: actor, token: randomUUID(), expiresAt: new Date(Date.now() + 900_000),
      });
      sessions.set(actor, session.id);
    }
    await query(`INSERT INTO orders(id,user_id,order_number,subtotal,total,payment_method)
      VALUES(:order,:owner,:order,100,100,'razorpay')`, { order, owner });
    const set = (group, key, value) => query(`INSERT INTO settings(id,"group",key,value,created_at,updated_at)
      VALUES(gen_random_uuid(),:group,:key,CAST(:value AS jsonb),now(),now())
      ON CONFLICT (key,"group") DO UPDATE SET value=EXCLUDED.value`,
    { group, key, value: JSON.stringify(value) });

    const csrfResponse = await fetch(base + '/csrf-token');
    const { token: csrf } = await csrfResponse.json();
    const csrfCookie = csrfResponse.headers.get('set-cookie').split(';')[0];

    async function call(path, { method = 'GET', body, actor, cookie, status = 200 } = {}) {
      const response = await fetch(base + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { ...(body !== undefined && { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }),
          Origin: base.slice(0, -4), Cookie: [csrfCookie, cookie].filter(Boolean).join('; '),
          ...(actor && { Authorization: `Bearer ${token(actor, sessions.get(actor))}` }) } });
      const result = await response.json();
      assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
      return { data: result.data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }

    const customer = '/support/requests';
    const admin = '/admin/support/requests';
    const config = '/support/config';
    await query("DELETE FROM rate_limit_windows WHERE limiter_key LIKE 'support-%:%'");
    await set('general', 'mode', 'ecommerce');
    await set('features', 'customerSupport', false);
    assert.equal((await call(config)).data.enabled, false);
    await call('/settings/bulk', { method: 'PUT', actor: staff,
      body: [{ group: 'features', key: 'customerSupport', value: true }], status: 200 });
    await set('features', 'pages', true);
    const policy = await Page.create({ title: 'Published policy', slug: `policy-${randomUUID()}`,
      status: 'published', isSystem: true, content: 'Policy' });
    const draftPolicy = await Page.create({ title: 'Draft policy', slug: `policy-${randomUUID()}`,
      status: 'draft', isSystem: true, content: 'Draft' });
    const original = (await call('/admin/support/settings', { actor: staff })).data;
    await call('/admin/support/settings', { method: 'PUT', actor: staff, body: {
      ...original, title: 'Contact our team', footer: false, faqs: [{ question: 'Shipping?', answer: 'Check your order.' }],
    } });
    const ecommerce = (await call(config)).data;
    assert.equal(ecommerce.enabled, true);
    assert.equal(ecommerce.orders, true);
    assert.equal(ecommerce.title, 'Contact our team');
    assert.equal(ecommerce.footer, false);
    assert.ok(ecommerce.policies.some(item => item.slug === policy.slug));
    assert.ok(!ecommerce.policies.some(item => item.slug === draftPolicy.slug));
    assert.ok(ecommerce.topics.some(item => item.id === 'delivery'));

    const request = { id: randomUUID(), topic: 'delivery', order, body: 'Where is this order?' };
    await call(customer, { actor: other, method: 'POST', body: request, status: 404 });
    await Promise.all([1, 2].map(() => call(customer, { actor: owner, method: 'POST', body: request })));
    const thread = `${customer}/${request.id}`;
    const staffThread = `${admin}/${request.id}`;
    await call(thread, { actor: other, status: 404 });
    await call(staffThread, { actor: other, status: 403 });
    assert.equal((await call(thread, { actor: owner })).data.messages.length, 1);
    const detail = (await call(staffThread, { actor: staff })).data;
    assert.equal(detail.order.id, order);
    assert.equal((await call(staffThread, { actor: viewer })).data.order, null);
    await call(staffThread, { actor: viewer, method: 'PATCH', body: { expected: 0, status: 'resolved' }, status: 403 });
    await call(staffThread + '/replies', { actor: viewer, method: 'POST', body: { id: randomUUID(), body: 'Read only' }, status: 403 });
    const assignees = (await call('/admin/support/assignees', { actor: staff })).data;
    assert.ok(assignees.some(member => member.id === staff));
    assert.ok(!assignees.some(member => member.id === owner));
    const assignment = { expected: detail.revision, assignee: staff };
    const assignments = await Promise.allSettled([1, 2].map(() => call(staffThread, {
      actor: staff, method: 'PATCH', body: assignment,
    })));
    assert.equal(assignments.filter(result => result.status === 'fulfilled').length, 1,
      assignments.filter(result => result.status === 'rejected').map(result => result.reason.message).join('\n'));
    assert.match(assignments.find(result => result.status === 'rejected').reason.message, /This request changed/);
    const reply = { id: randomUUID(), body: 'We are checking with the carrier.' };
    await Promise.all([1, 2].map(() => call(staffThread + '/replies', { actor: staff, method: 'POST', body: reply })));
    assert.equal((await call(thread, { actor: owner })).data.status, 'waiting');
    assert.equal((await call(thread, { actor: owner })).data.messages.length, 2);
    const updated = (await call(staffThread, { actor: staff })).data;
    await call(staffThread, { actor: staff, method: 'PATCH', body: { expected: updated.revision, status: 'resolved' } });

    await set('general', 'mode', 'catalog');
    const catalog = (await call(config)).data;
    assert.equal(catalog.orders, false);
    assert.ok(catalog.enquiry);
    assert.ok(!catalog.topics.some(item => item.id === 'delivery'));
    await call(customer, { actor: owner, method: 'POST', body: { ...request, id: randomUUID(), topic: 'other' }, status: 403 });
    const guest = { id: randomUUID(), topic: 'other', email: `${randomUUID()}@example.org`, body: 'Can you help?' };
    await Promise.all([1, 2].map(() => call(customer, { method: 'POST', body: guest })));
    assert.equal(await NotificationQueue.count({ where: { recipientEmail: guest.email, templateName: 'support_verify' } }), 1);
    await call(`${customer}/${guest.id}`, { status: 404 });
    const queued = await NotificationQueue.findOne({ where: { recipientEmail: guest.email, templateName: 'support_verify' } });
    const verify = { token: new URL(queued.variables.thread_url).hash.slice(1) };
    const { cookie } = await call('/support/verify', { method: 'POST', body: verify });
    await call('/support/verify', { method: 'POST', body: verify, status: 400 });
    assert.equal((await call(`${customer}/${guest.id}`, { cookie })).data.topic, 'Something else');
    const unrelatedGuestTicket = randomUUID();
    await query("INSERT INTO support_tickets(id,email,topic) VALUES(:id,'other@example.org','Other')", { id: unrelatedGuestTicket });
    await call(`${customer}/${unrelatedGuestTicket}`, { cookie, status: 404 });
    await call('/support/links', { method: 'POST', body: { id: guest.id, address: guest.email } });
    const link = await NotificationQueue.findOne({ where: { recipientEmail: guest.email, templateName: 'support_access' } });
    await query("UPDATE support_access SET expires_at=now()-interval '1 second' WHERE ticket_id=:id AND purpose='link'", { id: guest.id });
    await call('/support/verify', { method: 'POST', body: { token: new URL(link.variables.thread_url).hash.slice(1) }, status: 400 });
    await NotificationQueue.update({ status: 'failed' }, { where: { dedupeKey: `support:${request.id}:reply:${reply.id}` } });
    const withFailure = (await call(staffThread, { actor: staff })).data;
    assert.ok(withFailure.deliveries.some(item => item.status === 'failed'));

    await set('features', 'customerSupport', false);
    await call(customer, { method: 'POST', body: { ...guest, id: randomUUID() }, status: 403 });
    await call(thread + '/replies', { actor: owner, method: 'POST', body: { id: randomUUID(), body: 'Any update?' } });
    assert.equal((await call(thread, { actor: owner })).data.status, 'open');
    const queue = (await call(admin + '?scope=mine', { actor: staff })).data;
    assert.ok(queue.some(item => item.id === request.id));
    assert.ok((await call('/admin/support/metrics', { actor: staff })).data.reopened >= 1);
    console.log('Support passed in Ecommerce and Catalog, including paused intake and concurrent writes.');
  } finally {
    api.close();
    await sequelize.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
