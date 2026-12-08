'use strict';

const AuditService = require('./audit.service');
const methodActions = { POST: 'CREATE', PUT: 'UPDATE', PATCH: 'UPDATE', DELETE: 'DELETE' };

/**
 * Express middleware factory that auto-logs admin mutations to audit_logs.
 * Records the audit event after the controller succeeds and before sending its JSON response.
 *
 * Usage:
 *   router.post('/', authenticate, authorize('admin'), auditLog('Product'), controller.create);
 *
 * @param {string} entity  - The entity name (e.g. 'Product', 'Order', 'Settings')
 */
const auditLog = (entity, options = {}) => (req, res, next) => {
  const originalJson = res.json.bind(res);

  res.json = async (data) => {
    const result = data?.data;
    const successful = res.statusCode >= 200 && res.statusCode < 300 && data?.success !== false;
    if (successful && req.user && !req._auditLogged && (options.shouldLog?.(req, result) ?? true)) {
      const action = req._auditAction || options.action || methodActions[req.method] || 'UPDATE';
      const entityId = options.entityId?.(req, result) ?? req.params.id ?? result?.id ?? result?.order?.id ?? '';
      req._auditLogged = true;
      await AuditService.log({
        userId: req.user.id,
        action,
        entity,
        entityId: String(entityId),
        changes: req._auditChanges || options.changes?.(req, result) || null,
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || null,
      });
    }

    return originalJson(data);
  };

  next();
};

module.exports = { auditLog };
