'use strict';

const { AuditLog } = require('../index');
const logger = require('../../utils/logger');

const sensitiveField = /password|passphrase|token|secret|credential|authorization|cookie|api[_-]?key|private[_-]?key|merchant[_-]?key|access[_-]?key|signing[_-]?key|signature|card[_-]?number|cvv|(^|[_-])otp($|[_-])/i;

const redactChanges = (value) => {
  if (Array.isArray(value)) return value.map(redactChanges);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const settingRecord = typeof value.key === 'string' && typeof value.group === 'string';
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key, sensitiveField.test(key) || (settingRecord && key === 'value') ? '[redacted]' : redactChanges(entry),
  ]));
};

/**
 * Log an admin action to the audit_logs table.
 * Critical writes opt into failure propagation and share the mutation transaction.
 *
 * @param {object} payload
 * @param {string} payload.userId      - UUID of the acting user
 * @param {string} payload.action      - CREATE | UPDATE | DELETE | STATUS_CHANGE
 * @param {string} payload.entity      - Product | Order | User | Coupon | Settings | Review
 * @param {string} payload.entityId    - VARCHAR(255) — NOT uuid-typed (supports any ID form)
 * @param {object|null} payload.changes        - { field: { old, new } } diff or null
 * @param {string|null} payload.ipAddress
 * @param {string|null} payload.userAgent
 * @param {import('sequelize').Transaction|null} [transaction]
 */
const log = async (
  { userId, action, entity, entityId, changes = null, ipAddress = null, userAgent = null },
  transaction = null,
  { required = false } = {},
) => {
  try {
    await AuditLog.create(
      { 
        userId, 
        action, 
        entity, 
        entityId: String(entityId ?? ''), 
        changes: redactChanges(changes),
        ipAddress, 
        userAgent 
      },
      transaction ? { transaction } : {},
    );
  } catch (err) {
    logger.error('Audit log write failed', {
      userId,
      action,
      entity,
      entityId: String(entityId ?? ''),
      errorCode: err.original?.code || err.name,
    });
    if (required) throw err;
  }
};

const isCalendarDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const endDateBoundary = (value) => {
  const date = new Date(value);
  if (isCalendarDay(value)) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

/**
 * List audit logs with optional filters and pagination.
 */
const list = async ({ entity, entityId, action, userId, from, to, before, search, includeRefresh = true, page = 1, limit = 20 }) => {
  const { Op, where: sqlWhere, fn, col } = require('sequelize');
  const { User } = require('../index');
  const offset = (page - 1) * limit;
  const where = {};

  if (entity) where.entity = entity;
  if (entityId) where.entityId = entityId;
  if (action) where.action = action;
  else if (!includeRefresh) where.action = { [Op.ne]: 'REFRESH' };
  if (userId) where.userId = userId;
  if (from || to || before) {
    where.createdAt = {};
    if (from) where.createdAt[Op.gte] = new Date(from);
    if (before) where.createdAt[Op.lt] = new Date(before);
    else if (to) {
      // Date inputs are calendar days; use an exclusive next-day boundary so
      // events later on the selected end date are included as well.
      where.createdAt[isCalendarDay(to) ? Op.lt : Op.lte] = endDateBoundary(to);
    }
  }

  if (search) {
    // Escape LIKE wildcards: \ % _
    const escapedSearch = search
      .replace(/\\/g, '\\\\')
      .replace(/%/g, '\\%')
      .replace(/_/g, '\\_');

    const searchPattern = `%${escapedSearch}%`;
    where[Op.or] = [
      { entity: { [Op.iLike]: searchPattern } },
      { entityId: { [Op.iLike]: searchPattern } },
      sqlWhere(col('User.first_name'), { [Op.iLike]: searchPattern }),
      sqlWhere(col('User.last_name'), { [Op.iLike]: searchPattern }),
      { '$User.email$': { [Op.iLike]: searchPattern } },
      sqlWhere(fn('concat_ws', ' ', col('User.first_name'), col('User.last_name')), { [Op.iLike]: searchPattern }),
    ];
  }

  const { count, rows } = await AuditLog.findAndCountAll({
    where,
    include: [
      {
        model: User,
        attributes: ['id', 'firstName', 'lastName', 'email'],
        required: false,
      },
    ],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: parseInt(limit, 10),
    offset,
    subQuery: false, // Set to false to allow joins in WHERE clause for searching
  });

  return { rows: rows.map((row) => {
    const event = row.toJSON();
    return { ...event, changes: redactChanges(event.changes) };
  }), count };
};

const listResources = async () => {
  const rows = await AuditLog.findAll({ attributes: ['entity'], group: ['entity'], order: [['entity', 'ASC']], raw: true });
  return rows.map(({ entity }) => entity);
};

module.exports = { log, list, listResources, isCalendarDay, endDateBoundary };
