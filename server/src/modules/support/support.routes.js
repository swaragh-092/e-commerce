'use strict';

const { Router } = require('express');
const { createHash, randomBytes } = require('node:crypto');
const Joi = require('joi');
const { QueryTypes } = require('sequelize');
const db = require('..');
const AppError = require('../../utils/AppError');
const { success } = require('../../utils/response');
const { getCookieOptions } = require('../auth/authCookies');
const { authenticate, optionalAuth } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { createLimiter } = require('../../middleware/rateLimiter.middleware');
const { PERMISSIONS, getPermissionsForUser } = require('../../config/permissions');
const { buildFeatures, getMode } = require('../../config/modes');
const { getPolicy: downloadPolicy } = require('../digitalDownload/downloadSettings');
const { getPolicy: giftCardPolicy } = require('../giftCard/giftCard.service');
const { defaults, schema, availableTopics } = require('./support.config');

const customer = Router();
const admin = Router();
const uuid = Joi.string().guid({ version: 'uuidv4' }).lowercase();
const orderId = Joi.string().guid().lowercase();
const email = Joi.string().email({ tlds: false }).trim().lowercase().max(254);
const message = Joi.string().trim().min(1).max(5000);
const secret = Joi.string().hex().length(64).required();
const states = ['open', 'waiting', 'resolved'];
const read = authorizePermissions(PERMISSIONS.SUPPORT_READ);
const manage = authorizePermissions(PERMISSIONS.SUPPORT_MANAGE);
const settingsManage = authorizePermissions(PERMISSIONS.SETTINGS_MANAGE);
const intakeLimit = createLimiter(15, 12, 'Please wait before making another support request.', { prefix: 'support-intake' });
const linkLimit = createLimiter(15, 12, 'Please wait before requesting another support link.', { prefix: 'support-link' });
const verifyLimit = createLimiter(15, 25, 'Please wait before trying another support link.', { prefix: 'support-verify' });
const replyLimit = createLimiter(15, 60, 'Please wait before sending another reply.', { prefix: 'support-reply' });
const hash = token => createHash('sha256').update(token).digest('hex');
const sql = (query, replacements = {}, transaction) =>
  db.sequelize.query(query, { replacements, transaction, type: QueryTypes.SELECT });
const one = async (...args) => (await sql(...args))[0];
const fail = (code, status, text) => { throw new AppError(code, status, text); };
const missing = () => fail('NOT_FOUND', 404, 'Support request not found.');
const parse = (validator, data) => {
  const { value, error } = validator.validate(data);
  if (error) fail('VALIDATION_ERROR', 400, error.message);
  return value;
};
const handle = fn => async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'GET' && !req.is('application/json')) {
      fail('UNSUPPORTED_MEDIA_TYPE', 415, 'Send support updates as JSON.');
    }
    return success(res, await fn(req, res));
  } catch (error) {
    return next(error);
  }
};
const page = req => parse(Joi.number().integer().min(0).max(100000).default(0), req.query.page);
const url = path => `${(process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '')}${path}`;
const threadPath = id => `/help/requests/${id}`;

async function config(transaction) {
  const rows = await sql(`SELECT key,value FROM settings WHERE
    ("group"='features' AND key IN ('customerSupport','enquiry','pages'))
    OR ("group"='general' AND key='mode') OR ("group"='support' AND key='configuration')`, {}, transaction);
  const saved = Object.fromEntries(rows.map(row => [row.key, row.value]));
  const mode = getMode(saved.mode);
  const flags = Object.fromEntries(['customerSupport', 'enquiry', 'pages']
    .filter(key => key in saved).map(key => [key, saved[key] === true || saved[key] === 'true']));
  const features = buildFeatures(flags, mode);
  return { mode, features, settings: saved.configuration || defaults };
}

async function notification(name, recipientEmail, key, threadUrl, transaction) {
  await db.NotificationQueue.findOrCreate({
    where: { dedupeKey: `support:${key}` },
    defaults: { templateName: name, recipientEmail, channel: 'email', variables: { thread_url: threadUrl },
      status: 'queued', nextAttemptAt: new Date() },
    transaction,
  });
}

async function access(id, purpose, minutes, transaction, draft = null) {
  const token = randomBytes(32).toString('hex');
  await sql('DELETE FROM support_access WHERE expires_at <= now() RETURNING token_hash', {}, transaction);
  await one(`INSERT INTO support_access(token_hash,ticket_id,purpose,draft,expires_at)
    VALUES(:token,:id,:purpose,CAST(:draft AS jsonb),now() + :minutes * interval '1 minute') RETURNING token_hash`,
  { token: hash(token), id, purpose, draft: JSON.stringify(draft), minutes }, transaction);
  return token;
}

function allowIntake(cfg, guest, selectedOrder) {
  if (!cfg.features.customerSupport || (guest && !cfg.settings.guest) || (selectedOrder && !cfg.features.orders)) {
    fail('FEATURE_DISABLED', 403, 'This type of support request is currently unavailable.');
  }
}

async function createTicket({ id, userId, address, order, topic, body }, transaction) {
  const created = await one(`INSERT INTO support_tickets(id,user_id,email,order_id,topic)
    VALUES(:id,:userId,:address,:order,:topic) ON CONFLICT (id) DO NOTHING RETURNING id`,
  { id, userId, address, order, topic }, transaction);
  if (!created) {
    const existing = await one('SELECT user_id,email FROM support_tickets WHERE id=:id', { id }, transaction);
    if (!existing || existing.user_id !== userId || (!userId && existing.email !== address)) missing();
    return { id };
  }
  await one(`INSERT INTO support_messages(ticket_id,id,actor,body)
    VALUES(:id,:id,'customer',:body) RETURNING id`, { id, body }, transaction);
  await notification('support_received', address, `${id}:received`, url(threadPath(id)), transaction);
  return { id };
}

customer.get('/config', handle(async () => {
  const cfg = await config();
  const [downloads, giftCards, policies] = await Promise.all([
    cfg.features.orders ? downloadPolicy() : null,
    cfg.features.orders ? giftCardPolicy() : null,
    cfg.features.pages ? db.Page.findAll({
      attributes: ['title', 'slug'], where: { isSystem: true, status: 'published' }, order: [['sortOrder', 'ASC']],
    }) : [],
  ]);
  return {
    ...cfg.settings, downloads: downloads?.buyerAccess === true, giftCards: Boolean(giftCards?.enabled || giftCards?.redeemable),
    policies: policies.filter(policy => cfg.features.orders || policy.slug !== 'return-policy'),
    topics: availableTopics(cfg.settings, cfg.mode), enabled: cfg.features.customerSupport,
    orders: cfg.features.orders, enquiry: cfg.features.enquiry,
  };
}));

customer.post('/requests', intakeLimit, optionalAuth, handle(req => db.sequelize.transaction(async transaction => {
  const data = parse(Joi.object({ id: uuid.required(), topic: Joi.string().max(64).required(),
    body: message.required(), order: orderId, email }), req.body);
  const { id, body, order = null } = data;
  const userId = req.user?.id || null;
  const address = userId ? req.user.email.toLowerCase() : parse(email.required(), data.email);
  const existing = await one('SELECT user_id,email FROM support_tickets WHERE id=:id', { id }, transaction);
  if (existing && userId && existing.user_id === userId) return { id };
  const cfg = await config(transaction);
  allowIntake(cfg, !userId, order);
  const topic = availableTopics(cfg.settings, cfg.mode).find(item => item.id === data.topic);
  if (!topic) fail('VALIDATION_ERROR', 400, 'Choose an available support topic.');
  if (order && (!userId || !await db.Order.findOne({
    where: { id: order, userId }, attributes: ['id'], lock: transaction.LOCK.SHARE, transaction,
  }))) missing();
  const draft = { id, userId, address, order, topic: topic.label, body };
  if (userId) return createTicket(draft, transaction);
  await one('SELECT pg_advisory_xact_lock(hashtextextended(:id, 0))', { id }, transaction);
  const pending = await one(`SELECT ticket_id FROM support_access WHERE ticket_id=:id
    AND purpose='draft' AND expires_at>now() AND draft->>'address'=:address`,
  { id, address }, transaction);
  if (pending) return { pending: true };
  const token = await access(id, 'draft', 60, transaction, draft);
  await notification('support_verify', address, `${id}:verify:${hash(token)}`, url(`/help#${token}`), transaction);
  return { pending: true };
})));

customer.post('/links', linkLimit, handle(req => db.sequelize.transaction(async transaction => {
  const { id, address } = parse(Joi.object({ id: uuid.required(), address: email.required() }), req.body);
  const ticket = await one('SELECT id FROM support_tickets WHERE id=:id AND user_id IS NULL AND email=:address',
    { id, address }, transaction);
  if (ticket) {
    const token = await access(id, 'link', 60, transaction);
    await notification('support_access', address, `${id}:link:${hash(token)}`, url(`/help#${token}`), transaction);
  }
  return { pending: true };
})));

customer.post('/verify', verifyLimit, handle(async (req, res) => {
  const token = parse(secret, req.body?.token);
  const result = await db.sequelize.transaction(async transaction => {
    const row = await one(`DELETE FROM support_access WHERE token_hash=:token AND expires_at>now()
      AND purpose IN ('draft','link') RETURNING ticket_id,purpose,draft`, { token: hash(token) }, transaction);
    if (!row) fail('INVALID_LINK', 400, 'This link expired or was already used. Request a fresh link.');
    if (row.purpose === 'draft') {
      const existing = await one('SELECT id FROM support_tickets WHERE id=:id AND user_id IS NULL AND email=:address',
        { id: row.ticket_id, address: row.draft.address }, transaction);
      if (!existing) {
        allowIntake(await config(transaction), true, null);
        await createTicket(row.draft, transaction);
      }
    }
    return { id: row.ticket_id, session: await access(row.ticket_id, 'session', 1440, transaction) };
  });
  const { sameSite, secure, httpOnly } = getCookieOptions();
  res.cookie(`support_${result.id}`, result.session, {
    httpOnly, sameSite, secure, maxAge: 86400000, path: `/api/support/requests/${result.id}`,
  });
  return { id: result.id };
}));

async function owned(req, id, transaction) {
  const args = { id, userId: req.user?.id || null, token: hash(req.cookies?.[`support_${id}`] || '') };
  const ticket = await one(`SELECT id,status,topic,email,user_id,assignee_id,created_at,updated_at FROM support_tickets
    WHERE id=:id AND (user_id=:userId OR (user_id IS NULL AND EXISTS
      (SELECT 1 FROM support_access WHERE ticket_id=:id AND token_hash=:token AND purpose='session' AND expires_at>now())))
    ${transaction ? 'FOR UPDATE' : ''}`, args, transaction);
  if (!ticket) missing();
  return ticket;
}

async function messages(id, offset) {
  return sql(`SELECT id,actor,body,created_at FROM support_messages WHERE ticket_id=:id
    ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET :offset`, { id, offset: offset * 50 });
}

customer.get('/requests', authenticate, handle(req => sql(`SELECT id,topic,status,updated_at FROM support_tickets
  WHERE user_id=:userId ORDER BY updated_at DESC,id DESC LIMIT 51 OFFSET :offset`,
{ userId: req.user.id, offset: page(req) * 50 })));

customer.get('/requests/:id', optionalAuth, handle(async req => {
  const id = parse(uuid.required(), req.params.id);
  const { email: ignoredEmail, user_id: ignoredUser, assignee_id: ignoredAssignee, ...ticket } = await owned(req, id);
  return { ...ticket, messages: await messages(id, page(req)) };
}));

async function reply(req, actor) {
  const id = parse(uuid.required(), req.params.id);
  const data = parse(Joi.object({ id: uuid.required(), body: message.required() }), req.body);
  return db.sequelize.transaction(async transaction => {
    const ticket = actor === 'staff'
      ? await one('SELECT * FROM support_tickets WHERE id=:id FOR UPDATE', { id }, transaction)
      : await owned(req, id, transaction);
    if (!ticket) missing();
    const inserted = await one(`INSERT INTO support_messages(ticket_id,id,actor,body)
      VALUES(:id,:messageId,:actor,:body) ON CONFLICT DO NOTHING RETURNING id`,
    { id, messageId: data.id, actor, body: data.body }, transaction);
    if (!inserted) return { id };
    const nextStatus = actor === 'customer' ? 'open' : ticket.status === 'resolved' ? 'resolved' : 'waiting';
    await one(`UPDATE support_tickets SET status=:status,updated_at=now(),revision=revision+1,
      first_reply_at=CASE WHEN :actor = 'staff' THEN COALESCE(first_reply_at,now()) ELSE first_reply_at END,
      reopen_count=reopen_count+CASE WHEN status='resolved' AND :status = 'open' THEN 1 ELSE 0 END
      WHERE id=:id RETURNING id`, { id, status: nextStatus, actor }, transaction);
    await audit(ticket, nextStatus, ticket.assignee_id, req.user?.id, transaction);
    if (actor === 'staff') {
      await notification('support_reply', ticket.email, `${id}:reply:${data.id}`, url(threadPath(id)), transaction);
    }
    return { id };
  });
}

customer.post('/requests/:id/replies', replyLimit, optionalAuth, handle(req => reply(req, 'customer')));
admin.use(authenticate);
admin.get('/settings', settingsManage, handle(async () => (await config()).settings));
admin.put('/settings', settingsManage, handle(async req => {
  const value = parse(schema, req.body);
  await one(`INSERT INTO settings(id,key,"group",value,updated_by,created_at,updated_at)
    VALUES(gen_random_uuid(),'configuration','support',CAST(:value AS jsonb),:actor,now(),now())
    ON CONFLICT (key,"group") DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()
    RETURNING id`, { value: JSON.stringify(value), actor: req.user.id });
  return value;
}));

admin.get('/requests', read, handle(req => {
  const status = parse(Joi.string().valid(...states).default(''), req.query.status);
  const scope = parse(Joi.string().valid('all', 'mine', 'unassigned').default('all'), req.query.scope);
  return sql(`SELECT id,topic,status,assignee_id,updated_at,created_at FROM support_tickets
    WHERE (:status = '' OR status=:status)
    AND (:scope = 'all' OR (:scope = 'mine' AND assignee_id=:actor) OR (:scope = 'unassigned' AND assignee_id IS NULL))
    ORDER BY updated_at DESC,id DESC LIMIT 51 OFFSET :offset`, { status, scope, actor: req.user.id, offset: page(req) * 50 });
}));

admin.get('/metrics', read, handle(() => one(`SELECT
  (SELECT jsonb_object_agg(topic,total) FROM
    (SELECT topic,count(*)::int AS total FROM support_tickets GROUP BY topic) topics) AS topics,
  avg(extract(epoch FROM first_reply_at-created_at)) FILTER (WHERE first_reply_at IS NOT NULL) AS reply_seconds,
  min(created_at) FILTER (WHERE assignee_id IS NULL AND status='open') AS oldest_unassigned,
  count(*) FILTER (WHERE reopen_count>0)::int AS reopened, count(*)::int AS total,
  (SELECT count(*)::int FROM notification_queue WHERE dedupe_key LIKE 'support:%' AND status IN ('failed','skipped')) AS failed
  FROM support_tickets`)));

const assignees = (id = null, transaction) => sql(`
  SELECT DISTINCT u.id,u.email FROM permissions p
  JOIN role_permissions rp ON rp.permission_id=p.id
  JOIN user_roles ur ON ur.role_id=rp.role_id
  JOIN users u ON u.id=ur.user_id
  WHERE p.key=:permission AND u.status='active' AND u.deleted_at IS NULL AND (:id IS NULL OR u.id=:id)
  ORDER BY u.email`, { permission: PERMISSIONS.SUPPORT_MANAGE, id }, transaction);

admin.get('/assignees', manage, handle(() => assignees()));

admin.get('/requests/:id', read, handle(async req => {
  const id = parse(uuid.required(), req.params.id);
  const ticket = await one('SELECT * FROM support_tickets WHERE id=:id', { id });
  if (!ticket) missing();
  const order = ticket.order_id && getPermissionsForUser(req.user).includes(PERMISSIONS.ORDERS_READ)
    ? await db.Order.findByPk(ticket.order_id, { attributes: ['id', 'orderNumber', 'status'],
      include: [{ model: db.Payment, attributes: ['status'] }] }) : null;
  const deliveries = await sql(`SELECT status,template_name FROM notification_queue
    WHERE dedupe_key LIKE :prefix ORDER BY created_at DESC LIMIT 50`, { prefix: `support:${id}:%` });
  const { order_id: ignoredOrder, ...visible } = ticket;
  return { ...visible, order, deliveries, messages: await messages(id, page(req)) };
}));

async function audit(ticket, status, assignee, actor, transaction) {
  const changes = {};
  if (status !== ticket.status) changes.status = { old: ticket.status, new: status };
  if (assignee !== ticket.assignee_id) changes.assigneeId = { old: ticket.assignee_id, new: assignee };
  if (Object.keys(changes).length) await db.AuditLog.create({
    userId: actor || null, action: 'UPDATE', entity: 'SupportTicket', entityId: ticket.id, changes,
  }, { transaction });
}

admin.patch('/requests/:id', manage, handle(req => db.sequelize.transaction(async transaction => {
  const id = parse(uuid.required(), req.params.id);
  const data = parse(Joi.object({ status: Joi.string().valid(...states), assignee: orderId.allow(null),
    expected: Joi.number().integer().min(0).required() }).or('status', 'assignee'), req.body);
  const ticket = await one('SELECT * FROM support_tickets WHERE id=:id FOR UPDATE', { id }, transaction);
  if (!ticket) missing();
  if (data.expected !== ticket.revision) fail('CONFLICT', 409, 'This request changed. Refresh and try again.');
  const status = data.status ?? ticket.status;
  const assignee = data.assignee === undefined ? ticket.assignee_id : data.assignee;
  if (data.assignee && data.assignee !== ticket.assignee_id) {
    const [staff] = await assignees(assignee, transaction);
    if (!staff) fail('VALIDATION_ERROR', 400, 'Choose an active staff member with support permissions.');
  }
  await one(`UPDATE support_tickets SET status=:status,assignee_id=:assignee,updated_at=now(),revision=revision+1,
    reopen_count=reopen_count+CASE WHEN status='resolved' AND :status = 'open' THEN 1 ELSE 0 END
    WHERE id=:id RETURNING id`, { id, status, assignee }, transaction);
  await audit(ticket, status, assignee, req.user.id, transaction);
  return { id };
})));
admin.post('/requests/:id/replies', manage, handle(req => reply(req, 'staff')));

module.exports = { customer, admin };
