'use strict';

const { Op, fn, col, cast, literal, UniqueConstraintError } = require('sequelize');
const slugify = require('slugify');
const db = require('../index');
const { Order, User, Product, ProductVariant, Role, Permission, Review } = db;
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const AuditService = require('../audit/audit.service');
const { revokeUserSessions, revokeRoleSessions } = require('../auth/sessionRevocation');
const { ACTIONS, ENTITIES, ROLES } = require('../../config/constants');
const {
  PERMISSIONS,
  enrichUserAuthorization,
  RESERVED_SUPER_ADMIN_PERMISSIONS,
  getPermissionsForUser,
  getRolesForUser,
  getPermissionKeysFromRoleObject,
  isSuperAdminUser,
} = require('../../config/permissions');
const { getPagination } = require('../../utils/pagination');
const { buildInventorySummary, normalizeInventoryThreshold } = require('../inventory/inventoryHealth.service');

const roleInclude = [
  {
    model: Permission,
    as: 'permissions',
    through: { attributes: [] },
  },
];

const userRoleInclude = [
  {
    model: Role,
    as: 'roles',
    through: { attributes: [] },
    include: roleInclude,
  },
];

const serializeRole = (role, visiblePermissionKeys = null) => ({
  id: role.id,
  key: role.slug,
  slug: role.slug,
  name: role.name,
  description: role.description,
  baseRole: role.baseRole,
  isSystem: Boolean(role.isSystem),
  isActive: Boolean(role.isActive),
  permissions: (role.permissions || [])
    .filter((permission) => !visiblePermissionKeys || visiblePermissionKeys.has(permission.key))
    .map((permission) => ({
      id: permission.id,
      key: permission.key,
      name: permission.name,
      group: permission.group,
      description: permission.description,
    })),
});

const serializeAccessUser = (user, systemRoleMap = {}, actingUser = null) => {
  const enriched = enrichUserAuthorization(user);
  const visiblePermissionKeys = isSuperAdminUser(actingUser)
    ? null
    : new Set(getPermissionsForUser(actingUser));
  let assignedRole = Array.isArray(user.roles) && user.roles.length
    ? serializeRole(user.roles[0], visiblePermissionKeys)
    : null;

  if (!assignedRole && user.role && systemRoleMap[user.role]) {
    assignedRole = serializeRole(systemRoleMap[user.role], visiblePermissionKeys);
  }

  return {
    ...enriched,
    permissions: visiblePermissionKeys
      ? enriched.permissions.filter((permission) => visiblePermissionKeys.has(permission))
      : enriched.permissions,
    assignedRole,
    roleId: assignedRole?.id || null,
    roleName: assignedRole?.name || user.role,
  };
};

const canManageCustomRoles = (user) => getPermissionsForUser(user).includes(PERMISSIONS.ROLES_MANAGE);
const assertDelegableRole = (role, actingUser) => {
  if (isSuperAdminUser(actingUser)) return;
  if (role.baseRole === ROLES.SUPER_ADMIN || role.slug === ROLES.SUPER_ADMIN) {
    throw new AppError('FORBIDDEN', 403, 'Only super admins can assign super admin roles');
  }
  const actorPermissions = getPermissionsForUser(actingUser);
  const rolePermissionKeys = getPermissionKeysFromRoleObject(role);
  if (rolePermissionKeys.some((permKey) => !actorPermissions.includes(permKey))) {
    throw new AppError('FORBIDDEN', 403, 'You cannot assign a role with permissions you do not possess');
  }
};


const loadInventoryProducts = async () => Product.findAll({
  attributes: ['id', 'name', 'sku', 'type', 'quantity', 'reservedQty', 'status', 'isEnabled', 'downloadEnabled'],
  where: { status: 'published', isEnabled: true },
  include: [{
    model: ProductVariant,
    as: 'variants',
    attributes: ['id', 'sku', 'stockQty', 'reservedQty', 'isActive'],
    required: false,
  }],
});

const getInventorySummary = async (threshold) => {
  const products = await loadInventoryProducts();
  return buildInventorySummary(products, threshold);
};

/**
 * Overall dashboard stats:
 *  totalRevenue, orderCount, customerCount, productCount,
 *  pendingOrders, lowStockCount
 */
const getStats = async (actingUser = null) => {
  const SettingsService = require('../settings/settings.service');
  const { getResolvedFeature } = require('../../middleware/featureGate.middleware');
  const catalog = await SettingsService.getByGroup('catalog', { maskSensitive: false });
  const threshold = normalizeInventoryThreshold(catalog.lowStockThreshold);
  const actorPermissions = getPermissionsForUser(actingUser || {});
  const canReadOrders = actorPermissions.includes(PERMISSIONS.ORDERS_READ);
  const canReadCustomers = actorPermissions.includes(PERMISSIONS.CUSTOMERS_READ);
  const canReadProducts = actorPermissions.includes(PERMISSIONS.PRODUCTS_READ);
  const canReadReviews = actorPermissions.includes(PERMISSIONS.REVIEWS_READ);

  let ordersEnabled = false;
  try {
    ordersEnabled = await getResolvedFeature('orders');
  } catch (err) {
    logger.error('[admin.getStats] Error resolving orders feature; defaulting to disabled (fail closed):', err);
    ordersEnabled = false;
  }

  const canReadOrderStats = ordersEnabled && canReadOrders;
  const revenuePromise = canReadOrderStats
    ? Order.findOne({
        attributes: [[fn('COALESCE', fn('SUM', col('"Order".total')), 0), 'totalRevenue']],
        where: { status: { [Op.in]: ['confirmed', 'processing', 'ready_for_shipment', 'closed', 'on_hold'] } },
        raw: true,
      })
    : Promise.resolve({ totalRevenue: 0 });

  const orderCountPromise = canReadOrderStats ? Order.count() : Promise.resolve(0);
  const pendingOrdersPromise = canReadOrderStats
    ? Order.count({ where: { status: 'pending_payment' } })
    : Promise.resolve(0);
  const customerCountPromise = canReadCustomers
    ? User.count({
        where: {
          [Op.and]: [
            literal(`NOT EXISTS (
              SELECT 1 FROM user_roles ur
              JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = "User"."id"
              AND r.slug != 'customer'
            )`),
            {
              [Op.or]: [
                { role: 'customer' },
                literal(`EXISTS (
                  SELECT 1 FROM user_roles ur
                  JOIN roles r ON r.id = ur.role_id
                  WHERE ur.user_id = "User"."id"
                  AND (r.slug = 'customer' OR r.name ILIKE 'customer')
                )`),
              ],
            },
          ],
        },
      })
    : Promise.resolve(0);
  const productCountPromise = canReadProducts
    ? Product.count({ where: { status: 'published', isEnabled: true } })
    : Promise.resolve(0);
  const inventoryPromise = canReadProducts
    ? getInventorySummary(threshold)
    : Promise.resolve({ totalAtRisk: 0, atRiskProductCount: 0, lowStockCount: 0, outOfStockCount: 0, threshold, health: null });
  const pendingReviewsPromise = canReadReviews ? Review.count({ where: { status: 'pending' } }) : Promise.resolve(0);
  const totalReviewsPromise = canReadReviews ? Review.count() : Promise.resolve(0);

  const [
    revenueResult,
    orderCount,
    customerCount,
    productCount,
    pendingOrders,
    inventorySummary,
    pendingReviewsCount,
    totalReviewsCount,
  ] = await Promise.all([
    revenuePromise,
    orderCountPromise,
    customerCountPromise,
    productCountPromise,
    pendingOrdersPromise,
    inventoryPromise,
    pendingReviewsPromise,
    totalReviewsPromise,
  ]);

  return {
    totalRevenue: canReadOrders ? parseFloat(revenueResult?.totalRevenue || 0) : null,
    orderCount,
    customerCount,
    productCount,
    pendingOrders,
    lowStockCount: inventorySummary.atRiskProductCount,
    lowStockOnlyCount: inventorySummary.lowStockCount,
    outOfStockCount: inventorySummary.outOfStockCount,
    inventoryHealth: inventorySummary.health,
    inventory: {
      totalAtRisk: inventorySummary.totalAtRisk,
      lowStockCount: inventorySummary.lowStockCount,
      outOfStockCount: inventorySummary.outOfStockCount,
      threshold: inventorySummary.threshold,
      health: inventorySummary.health,
    },
    pendingReviewsCount,
    totalReviewsCount,
  };
};

/**
 * Sales chart data grouped by period.
 * @param {'daily'|'weekly'|'monthly'} period
 */
const getSalesChart = async ({ period = 'monthly', startDate, endDate }) => {
  let trunc = 'month';
  let dateFilter = {};
  let chartTimeZone;

  if (period === 'custom') {
    if (!startDate || !endDate) {
      const error = new Error('startDate and endDate are required for custom period');
      error.statusCode = 400;
      throw error;
    }
    const start = new Date(startDate);
    const end = new Date(endDate);
    const dateOnly = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    
    if (isNaN(start.getTime()) || isNaN(end.getTime())
      || (dateOnly(startDate) && start.toISOString().slice(0, 10) !== startDate)
      || (dateOnly(endDate) && end.toISOString().slice(0, 10) !== endDate)) {
      const error = new Error('Invalid date format for startDate or endDate');
      error.statusCode = 400;
      throw error;
    }
    
    if (start > end) {
      const error = new Error('startDate must be before endDate');
      error.statusCode = 400;
      throw error;
    }

    const daysDiff = (end - start) / (1000 * 60 * 60 * 24);
    trunc = daysDiff <= 31 ? 'day' : 'month';
    dateFilter = {
      [Op.gte]: start,
      [Op.lte]: end,
    };
    if (dateOnly(startDate) && dateOnly(endDate)) {
      const SettingsService = require('../settings/settings.service');
      const { timezone } = await SettingsService.getByGroup('general');
      chartTimeZone = 'UTC';
      if (timezone) {
        try {
          chartTimeZone = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone;
          if (chartTimeZone === 'Asia/Calcutta') chartTimeZone = 'Asia/Kolkata';
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
        }
      }
      const dayStart = (date) => fn('timezone', chartTimeZone, cast(`${date} 00:00:00`, 'timestamp'));
      end.setUTCDate(end.getUTCDate() + 1);
      dateFilter = { [Op.gte]: dayStart(startDate), [Op.lt]: dayStart(end.toISOString().slice(0, 10)) };
    }
  } else {
    // Presets
    const now = new Date();
    let startTimestamp;

    switch (period) {
      case 'daily':
        trunc = 'day';
        startTimestamp = now.getTime() - 90 * 864e5;
        break;
      case 'weekly':
        trunc = 'week';
        startTimestamp = now.getTime() - 364 * 864e5;
        break;
      case 'monthly':
      default:
        trunc = 'month';
        startTimestamp = now.getTime() - 365 * 864e5;
        break;
      case 'quarterly':
        trunc = 'quarter';
        startTimestamp = now.getTime() - 4 * 90 * 864e5; // roughly 4 quarters
        break;
      case 'yearly':
        trunc = 'year';
        startTimestamp = now.getTime() - 3 * 365 * 864e5; // 3 years
        break;
      case 'mtd':
        trunc = 'day';
        startTimestamp = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        break;
      case 'ytd':
        trunc = 'month';
        startTimestamp = new Date(now.getFullYear(), 0, 1).getTime();
        break;
    }

    dateFilter = {
      [Op.gte]: new Date(startTimestamp),
      [Op.lte]: now,
    };
  }

  const createdAt = col('"Order".created_at');
  const bucket = fn('DATE_TRUNC', trunc, chartTimeZone ? fn('timezone', chartTimeZone, createdAt) : createdAt);
  const rows = await Order.findAll({
    attributes: [
      [chartTimeZone ? fn('to_char', bucket, 'YYYY-MM-DD') : bucket, 'date'],
      [fn('COALESCE', fn('SUM', col('"Order".total')), 0), 'revenue'],
      [fn('COUNT', col('"Order".id')), 'orderCount'],
    ],
    where: {
      status: { [Op.in]: ['confirmed', 'processing', 'ready_for_shipment', 'closed', 'on_hold'] },
      createdAt: dateFilter,
    },
    group: [bucket],
    order: [[bucket, 'ASC']],
    raw: true,
  });

  return rows.map((r) => ({
    date: r.date,
    revenue: parseFloat(r.revenue),
    orderCount: parseInt(r.orderCount, 10),
  }));
};

/**
 * Low-stock products where available qty < threshold.
 * @param {number} threshold - overrides the configured setting
 */
const getLowStock = async (threshold) => {
  if (threshold === undefined || threshold === null) {
    const SettingsService = require('../settings/settings.service');
    const catalog = await SettingsService.getByGroup('catalog', { maskSensitive: false });
    threshold = normalizeInventoryThreshold(catalog.lowStockThreshold);
  }
  const summary = await getInventorySummary(threshold);
  return {
    rows: summary.rows.slice(0, 50),
    totalCount: summary.totalAtRisk,
    lowStockCount: summary.lowStockCount,
    outOfStockCount: summary.outOfStockCount,
    threshold: summary.threshold,
    health: summary.health,
  };
};

/**
 * Five most recent orders with customer name + status.
 */
const getRecentOrders = async () => {
  const orders = await Order.findAll({
    attributes: ['id', 'orderNumber', 'status', 'total', 'createdAt'],
    include: [
      {
        model: User,
        attributes: ['id', 'firstName', 'lastName', 'email'],
      },
    ],
    order: [['createdAt', 'DESC']],
    limit: 5,
  });

  return orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    total: parseFloat(o.total),
    createdAt: o.createdAt,
    customer: o.User
      ? { id: o.User.id, name: `${o.User.firstName} ${o.User.lastName}`, email: o.User.email }
      : null,
  }));
};

const getAccessRoles = async (actingUser = null) => {
  const roles = await Role.findAll({
    include: roleInclude,
    order: [['isSystem', 'DESC'], ['name', 'ASC']],
  });
  const assignedUserCounts = await db.sequelize.query(`
    SELECT assignments.role_id AS "roleId", COUNT(DISTINCT assignments.user_id)::int AS count
    FROM (
      SELECT ur.role_id, ur.user_id
      FROM user_roles ur
      INNER JOIN users u ON u.id = ur.user_id
      WHERE u.deleted_at IS NULL
      UNION
      SELECT r.id AS role_id, u.id AS user_id
      FROM roles r
      INNER JOIN users u ON u.role = r.slug
      WHERE u.deleted_at IS NULL
    ) assignments
    GROUP BY assignments.role_id
  `, { type: db.sequelize.QueryTypes.SELECT });
  const assignedCountByRoleId = new Map(assignedUserCounts.map((row) => [row.roleId, Number(row.count || 0)]));

  const visibleRoles = isSuperAdminUser(actingUser)
    ? roles
    : roles.filter((role) => role.slug !== ROLES.SUPER_ADMIN && role.baseRole !== ROLES.SUPER_ADMIN);

  const isSuperAdmin = isSuperAdminUser(actingUser);
  const actorPermissionKeys = new Set(getPermissionsForUser(actingUser));

  return visibleRoles.map((role) => ({
    ...serializeRole(role, isSuperAdmin ? null : actorPermissionKeys),
    assignedUserCount: assignedCountByRoleId.get(role.id) || 0,
    // Keep assignment choices accurate after permission details are redacted.
    // The server still enforces this independently in updateUserRole.
    isDelegable: isSuperAdmin || (
      role.slug !== ROLES.SUPER_ADMIN
      && role.baseRole !== ROLES.SUPER_ADMIN
      && getPermissionKeysFromRoleObject(role).every((key) => actorPermissionKeys.has(key))
    ),
  }));
};

const getAccessPermissions = async (actingUser = null) => {
  const permissions = await Permission.findAll({
    order: [['group', 'ASC'], ['name', 'ASC']],
  });
  const isSuperAdmin = isSuperAdminUser(actingUser);
  const actorPermissionKeys = new Set(getPermissionsForUser(actingUser));

  return permissions
    .filter((permission) => isSuperAdmin || (
      actorPermissionKeys.has(permission.key)
      && !RESERVED_SUPER_ADMIN_PERMISSIONS.includes(permission.key)
    ))
    .map((permission) => ({
      id: permission.id,
      key: permission.key,
      name: permission.name,
      group: permission.group,
      description: permission.description,
      reserved: RESERVED_SUPER_ADMIN_PERMISSIONS.includes(permission.key),
    }));
};

/**
 * Build a unique slug for a role name, scoped to the provided transaction
 * to eliminate the TOCTOU race between the uniqueness SELECT and the INSERT.
 * @param {string} name
 * @param {string|null} roleId - current role id when updating (exclude from dupe check)
 * @param {import('sequelize').Transaction} transaction
 */
const buildRoleSlug = async (name, roleId = null, transaction = null) => {
  const baseSlug = slugify(name, { lower: true, strict: true, trim: true }) || 'custom-role';
  let slug = baseSlug;
  let suffix = 1;

  while (true) {
    // Lock the candidate row during the check so concurrent transactions
    // cannot pass the same uniqueness gate simultaneously.
    const existingRole = await Role.findOne({
      where: { slug },
      lock: transaction ? transaction.LOCK.UPDATE : undefined,
      transaction,
    });
    if (!existingRole || existingRole.id === roleId) {
      return slug;
    }
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }
};

const createAccessRole = async ({ name, description, baseRole, permissionIds = [] }, actingUser) => {
  return db.sequelize.transaction(async (transaction) => {
    const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
    const isSuperAdmin = isSuperAdminUser(actingUser);

    const safePermissionIds = Array.isArray(permissionIds) ? permissionIds : [];
    const permissions = safePermissionIds.length
      ? await Permission.findAll({ where: { id: safePermissionIds }, transaction })
      : [];
    if (permissions.length !== safePermissionIds.length) {
      throw new AppError('VALIDATION_ERROR', 400, 'One or more permissions are invalid');
    }

    if (permissions.some((permission) => RESERVED_SUPER_ADMIN_PERMISSIONS.includes(permission.key))) {
      throw new AppError('FORBIDDEN', 403, 'Reserved super admin permissions cannot be assigned to custom roles');
    }

    if (!isSuperAdmin && actingUser) {
      if (baseRole === ROLES.SUPER_ADMIN) {
        throw new AppError('FORBIDDEN', 403, 'Only super admins can create roles with super admin base role');
      }
      const userPerms = getPermissionsForUser(actingUser);
      const unpossessed = permissions.filter((p) => !userPerms.includes(p.key));
      if (unpossessed.length > 0) {
        throw new AppError('FORBIDDEN', 403, 'You cannot grant permissions you do not possess');
      }
    }

    // Slug generation inside the transaction so the SELECT + INSERT are serialised
    const slug = await buildRoleSlug(name, null, transaction);

    let role;
    try {
      role = await Role.create({
        name: name.trim(),
        slug,
        description: description || null,
        baseRole,
        isSystem: false,
        isActive: true,
      }, { transaction });
    } catch (err) {
      // Last-resort guard: if a concurrent transaction sneaked the same slug past us,
      // surface a clear conflict error instead of a raw DB exception.
      if (err instanceof UniqueConstraintError && err.fields?.slug) {
        throw new AppError('CONFLICT', 409, 'A role with this name already exists. Please choose a different name.');
      }
      throw err;
    }

    await role.setPermissions(safePermissionIds, { transaction });
    const createdRole = await Role.findByPk(role.id, { include: roleInclude, transaction });

    try {
      await AuditService.log({
        userId: actingUserId,
        action: ACTIONS.CREATE,
        entity: 'Role',
        entityId: role.id,
        changes: {
          name: role.name,
          baseRole,
          permissionIds: safePermissionIds,
        },
      }, transaction);
    } catch (error) {}

    return serializeRole(createdRole);
  });
};

const updateAccessRole = async (roleId, payload, actingUser) => {
  return db.sequelize.transaction(async (transaction) => {
    const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
    const isSuperAdmin = isSuperAdminUser(actingUser);

    const role = await Role.findByPk(roleId, { include: roleInclude, transaction });
    if (!role) {
      throw new AppError('NOT_FOUND', 404, 'Role not found');
    }

    // The Super Admin role is the recovery authority for the entire access
    // control system. Keep it immutable so an administrator cannot change
    // their own effective permissions by editing this shared role.
    if (role.slug === ROLES.SUPER_ADMIN || role.baseRole === ROLES.SUPER_ADMIN) {
      throw new AppError('FORBIDDEN', 403, 'The Super Admin role is protected and cannot be modified');
    }

    // System-role identity is a Super Admin boundary. A delegated manager
    // must never be able to edit the Admin/Customer/Super Admin definitions.
    if (role.isSystem && !isSuperAdmin) {
      throw new AppError('FORBIDDEN', 403, 'Only super admins can edit system roles');
    }

    if (!role.isSystem && !isSuperAdmin && !canManageCustomRoles(actingUser)) {
      throw new AppError('FORBIDDEN', 403, 'You do not have permission to edit custom roles');
    }

    let permissions = [];
    let permissionIdsToSave;
    if (payload.permissionIds !== undefined) {
      const safePermissionIds = Array.isArray(payload.permissionIds) ? payload.permissionIds : [];
      permissionIdsToSave = safePermissionIds;
      permissions = safePermissionIds.length
        ? await Permission.findAll({ where: { id: safePermissionIds }, transaction })
        : [];
      if (permissions.length !== safePermissionIds.length) {
        throw new AppError('VALIDATION_ERROR', 400, 'One or more permissions are invalid');
      }
      const reservedKeys = permissions
        .map((permission) => permission.key)
        .filter((key) => RESERVED_SUPER_ADMIN_PERMISSIONS.includes(key));

      if (reservedKeys.length > 0 && role.slug !== ROLES.SUPER_ADMIN) {
        const message = role.isSystem
          ? 'Reserved super admin permissions cannot be assigned to this role'
          : 'Reserved super admin permissions cannot be assigned to custom roles';
        throw new AppError('FORBIDDEN', 403, message);
      }

      if (role.slug === ROLES.SUPER_ADMIN) {
        const missingReserved = RESERVED_SUPER_ADMIN_PERMISSIONS.filter((key) => !permissions.some((permission) => permission.key === key));
        if (missingReserved.length > 0) {
          throw new AppError('VALIDATION_ERROR', 400, 'Reserved super admin permissions cannot be removed from the Super Admin role');
        }
      }
    }

    if (!isSuperAdmin && actingUser) {
      if (payload.baseRole === ROLES.SUPER_ADMIN) {
        throw new AppError('FORBIDDEN', 403, 'Only super admins can set super admin base role');
      }
      if (payload.permissionIds !== undefined) {
        const userPerms = getPermissionsForUser(actingUser);
        const unpossessed = permissions.filter((p) => !userPerms.includes(p.key));
        if (unpossessed.length > 0) {
          throw new AppError('FORBIDDEN', 403, 'You cannot grant permissions you do not possess');
        }
        // Permission details outside the actor's grants are redacted from the
        // UI. Preserve those existing grants when a delegated manager edits a
        // role, so saving visible changes does not silently remove them.
        const hiddenExistingPermissionIds = (role.permissions || [])
          .filter((permission) => !userPerms.includes(permission.key))
          .map((permission) => permission.id);
        permissionIdsToSave = [...new Set([...permissionIdsToSave, ...hiddenExistingPermissionIds])];
      }
    }

    const currentPermissionIds = (role.permissions || []).map(permission => permission.id).sort();
    const permissionsChanged = payload.permissionIds !== undefined
      && JSON.stringify([...new Set(permissionIdsToSave)].sort()) !== JSON.stringify(currentPermissionIds);
    const baseRoleChanged = !role.isSystem && payload.baseRole && payload.baseRole !== role.baseRole;
    if (permissionsChanged || baseRoleChanged) {
      // Resolve affected members using the old role identity before a rename.
      await revokeRoleSessions(role, transaction);
    }
    if (payload.permissionIds !== undefined) {
      await role.setPermissions(permissionIdsToSave, { transaction });
    }

    const updates = {};
    if (!role.isSystem && payload.name && payload.name.trim() !== role.name) {
      updates.name = payload.name.trim();
      // Pass transaction so the uniqueness check is inside the same lock scope
      updates.slug = await buildRoleSlug(payload.name, role.id, transaction);
    } else if (role.isSystem && payload.name && payload.name.trim() !== role.name) {
      throw new AppError('VALIDATION_ERROR', 400, 'System role names cannot be changed');
    }
    if (payload.description !== undefined) {
      updates.description = payload.description || null;
    }
    if (!role.isSystem && payload.baseRole) {
      updates.baseRole = payload.baseRole;
    } else if (role.isSystem && payload.baseRole && payload.baseRole !== role.baseRole) {
      throw new AppError('VALIDATION_ERROR', 400, 'System role base role cannot be changed');
    }

    if (Object.keys(updates).length > 0) {
      await role.update(updates, { transaction });
    }

    const updatedRole = await Role.findByPk(role.id, { include: roleInclude, transaction });

    try {
      await AuditService.log({
        userId: actingUserId,
        action: ACTIONS.UPDATE,
        entity: 'Role',
        entityId: role.id,
        changes: payload,
      }, transaction);
    } catch (error) {}

    return serializeRole(updatedRole);
  });
};

const deleteAccessRole = async (roleId, actingUser, replacementRoleId = null) => {
  return db.sequelize.transaction(async (transaction) => {
    const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
    const role = await Role.findByPk(roleId, { transaction });
    if (!role) throw new AppError('NOT_FOUND', 404, 'Role not found');
    if (role.isSystem) throw new AppError('FORBIDDEN', 403, 'System roles cannot be deleted');
    if (!canManageCustomRoles(actingUser)) {
      throw new AppError('FORBIDDEN', 403, 'You do not have permission to delete custom roles');
    }

    const assignedUsers = await db.sequelize.query(`
      SELECT DISTINCT u.id
      FROM users u
      WHERE u.deleted_at IS NULL
        AND (
          u.role = :roleSlug
          OR EXISTS (
            SELECT 1 FROM user_roles ur
            WHERE ur.user_id = u.id AND ur.role_id = :roleId
          )
        )
    `, {
      replacements: { roleSlug: role.slug, roleId: role.id },
      type: db.sequelize.QueryTypes.SELECT,
      transaction,
    });
    const totalAssigned = assignedUsers.length;
    let replacementRole = null;

    if (totalAssigned > 0) {
      if (!replacementRoleId) {
        throw new AppError(
          'CONFLICT',
          409,
          `This role is assigned to ${totalAssigned} user${totalAssigned === 1 ? '' : 's'}. Choose a replacement role to reassign them before deleting it.`
        );
      }
      if (replacementRoleId === role.id) {
        throw new AppError('VALIDATION_ERROR', 400, 'Choose a different replacement role');
      }
      replacementRole = await Role.findByPk(replacementRoleId, { include: roleInclude, transaction });
      if (!replacementRole || !replacementRole.isActive) {
        throw new AppError('NOT_FOUND', 404, 'Replacement role not found or inactive');
      }
      assertDelegableRole(replacementRole, actingUser);

      const actorHasRole = assignedUsers.some((user) => user.id === actingUserId);
      const replacementPermissions = getPermissionKeysFromRoleObject(replacementRole);
      if (actorHasRole && !replacementPermissions.includes(PERMISSIONS.ROLES_MANAGE)) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Choose a replacement role that preserves your role-management access.'
        );
      }

      await db.sequelize.query(`
        INSERT INTO user_roles (id, user_id, role_id, created_at, updated_at)
        SELECT gen_random_uuid(), u.id, :replacementRoleId, NOW(), NOW()
        FROM users u
        WHERE u.deleted_at IS NULL
          AND (
            u.role = :roleSlug
            OR EXISTS (
              SELECT 1 FROM user_roles ur
              WHERE ur.user_id = u.id AND ur.role_id = :roleId
            )
          )
        ON CONFLICT (user_id, role_id) DO NOTHING
      `, {
        replacements: { replacementRoleId: replacementRole.id, roleSlug: role.slug, roleId: role.id },
        transaction,
      });
      await User.update(
        { role: replacementRole.baseRole },
        { where: { role: role.slug }, transaction }
      );
    } else if (replacementRoleId) {
      replacementRole = await Role.findByPk(replacementRoleId, { include: roleInclude, transaction });
      if (!replacementRole || !replacementRole.isActive || replacementRole.id === role.id) {
        throw new AppError('NOT_FOUND', 404, 'Replacement role not found or inactive');
      }
      assertDelegableRole(replacementRole, actingUser);
    }

    await revokeUserSessions(assignedUsers.map(user => user.id), transaction);
    if (replacementRole) {
      for (const user of assignedUsers) {
        await require('../notification/adminAlerts.service').capture('staff_access', {
          userId: user.id, change: 'role', before: role.slug, after: replacementRole.slug,
        }, transaction);
      }
    }
    await role.setPermissions([], { transaction });
    await role.destroy({ transaction });

    try {
      await AuditService.log({
        userId: actingUserId,
        action: ACTIONS.DELETE,
        entity: 'Role',
        entityId: role.id,
        changes: {
          name: role.name,
          slug: role.slug,
          baseRole: role.baseRole,
          reassignedUserCount: totalAssigned,
          replacementRole: replacementRole?.slug || null,
        },
      }, transaction);
    } catch (error) {}

    return true;
  });
};

const listAccessUsers = async ({ page, limit, search, roleId, status, includeCustomers = false }, actingUser = null) => {
  const { limit: pageSize, offset } = getPagination(page, limit);
  const where = {};
  const andClauses = [];
  const include = [...userRoleInclude];

  if (status) where.status = status;

  if (roleId) {
    const targetRole = await Role.findByPk(roleId);
    if (targetRole) {
      andClauses.push({
        [Op.or]: [
          literal(`EXISTS (
            SELECT 1 FROM user_roles ur
            WHERE ur.user_id = "User"."id"
            AND ur.role_id = ${db.sequelize.escape(roleId)}
          )`),
          {
            [Op.and]: [
              { role: targetRole.slug },
              literal(`NOT EXISTS (
                SELECT 1 FROM user_roles ur2
                WHERE ur2.user_id = "User"."id"
              )`),
            ],
          },
        ],
      });
    } else {
      include[0] = {
        ...include[0],
        where: { id: roleId },
      };
    }
  }

  if (search) {
    andClauses.push({
      [Op.or]: [
        { email: { [Op.iLike]: `%${search}%` } },
        { firstName: { [Op.iLike]: `%${search}%` } },
        { lastName: { [Op.iLike]: `%${search}%` } },
      ],
    });
  }

  // By default (when no specific roleId is selected and includeCustomers is false),
  // show only elevated-access users (staff, admins, custom roles, etc.), excluding regular customers.
  if (!includeCustomers && !roleId) {
    andClauses.push({
      [Op.or]: [
        {
          [Op.and]: [
            { role: { [Op.ne]: ROLES.CUSTOMER } },
            literal(`NOT EXISTS (
              SELECT 1 FROM user_roles ur
              JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = "User"."id"
              AND r.slug = 'customer'
            )`),
          ],
        },
        literal(`EXISTS (
          SELECT 1 FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = "User"."id"
          AND r.slug != 'customer'
        )`),
      ],
    });
  }

  if (andClauses.length > 0) {
    where[Op.and] = andClauses;
  }

  const result = await User.findAndCountAll({
    where,
    include,
    distinct: true,
    limit: pageSize,
    offset,
    order: [['createdAt', 'DESC']],
  });

  const systemRoles = await Role.findAll({ where: { isSystem: true }, include: roleInclude });
  const systemRoleMap = systemRoles.reduce((acc, r) => {
    acc[r.slug] = r;
    acc[r.baseRole] = r;
    return acc;
  }, {});

  return {
    count: result.count,
    rows: result.rows.map((user) => serializeAccessUser(user, systemRoleMap, actingUser)),
  };
};

const updateUserRole = async (userId, roleId, actingUser) => {
  return db.sequelize.transaction(async (transaction) => {
    const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
    const isSuperAdmin = isSuperAdminUser(actingUser);

    const user = await User.findByPk(userId, { include: userRoleInclude, transaction });
    if (!user) {
      throw new AppError('NOT_FOUND', 404, 'User not found');
    }

    if (user.id === actingUserId) {
      throw new AppError('VALIDATION_ERROR', 400, 'You cannot change your own role');
    }

    const role = await Role.findByPk(roleId, { include: roleInclude, transaction });
    if (!role || !role.isActive) {
      throw new AppError('NOT_FOUND', 404, 'Role not found');
    }

    if (!isSuperAdmin && actingUser) {
      assertDelegableRole(role, actingUser);
      if (user.role === ROLES.SUPER_ADMIN || (user.roles || []).some((assigned) => assigned.slug === ROLES.SUPER_ADMIN || assigned.baseRole === ROLES.SUPER_ADMIN)) {
        throw new AppError('FORBIDDEN', 403, 'Only super admins can change super admin accounts');
      }
    }

    const previousRole = user.role;
    const previousAssignedRole = Array.isArray(user.roles) && user.roles.length ? user.roles[0] : null;
    const wasSuperAdmin = previousRole === ROLES.SUPER_ADMIN
      || previousAssignedRole?.slug === ROLES.SUPER_ADMIN
      || previousAssignedRole?.baseRole === ROLES.SUPER_ADMIN;

    if (wasSuperAdmin && role.baseRole !== ROLES.SUPER_ADMIN) {
      const rows = await db.sequelize.query(
        `SELECT COUNT(DISTINCT u.id) AS "count" FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.status = 'active' AND u.deleted_at IS NULL
           AND (u.role = 'super_admin' OR r.slug = 'super_admin')`,
        { transaction, type: db.sequelize.QueryTypes.SELECT }
      );

      if (Number(rows?.[0]?.count || 0) <= 1) {
        throw new AppError('VALIDATION_ERROR', 400, 'You cannot demote the last active super admin');
      }
    }

    const assignmentChanged = user.role !== role.baseRole
      || user.roles?.length !== 1 || user.roles[0].id !== role.id;
    await user.update({ role: role.baseRole }, { transaction });
    await user.setRoles([role], { transaction });
    if (assignmentChanged) {
      await revokeUserSessions([user.id], transaction);
      await require('../notification/adminAlerts.service').capture('staff_access', {
        userId: user.id, change: 'role', before: previousAssignedRole?.slug || previousRole, after: role.slug,
      }, transaction);
    }

    const updatedUser = await User.findByPk(user.id, { include: userRoleInclude, transaction });

    try {
      await AuditService.log({
        userId: actingUserId,
        action: ACTIONS.UPDATE,
        entity: ENTITIES.USER,
        entityId: user.id,
        changes: {
          baseRole: { old: previousRole, new: role.baseRole },
          assignedRole: { old: previousAssignedRole?.slug || null, new: role.slug },
        },
      }, transaction);
    } catch (error) {}

    return serializeAccessUser(updatedUser, {}, actingUser);
  });
};

const updateStaffStatus = async (userId, status, reason, actingUser) => {
  const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
  const isSuperAdmin = isSuperAdminUser(actingUser);
  if (String(userId) === String(actingUserId)) {
    throw new AppError('VALIDATION_ERROR', 400, 'You cannot suspend or reactivate your own account');
  }

  return db.sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, {
      include: userRoleInclude,
      transaction,
      lock: { level: 'UPDATE', of: User },
    });
    if (!user) throw new AppError('NOT_FOUND', 404, 'Staff account not found');
    if (user.status === 'banned') {
      throw new AppError('VALIDATION_ERROR', 400, 'Banned accounts cannot be reactivated through staff suspension controls');
    }

    const assignedRoles = user.roles || [];
    const isCustomerOnly = user.role === ROLES.CUSTOMER
      && !assignedRoles.some((role) => role.slug !== ROLES.CUSTOMER);
    if (isCustomerOnly) {
      throw new AppError('VALIDATION_ERROR', 400, 'Customer accounts must be managed from the Customers page');
    }
    if (user.id === actingUserId) {
      throw new AppError('VALIDATION_ERROR', 400, 'You cannot suspend or reactivate your own account');
    }

    const isTargetSuperAdmin = user.role === ROLES.SUPER_ADMIN || assignedRoles.some(
      (role) => role.slug === ROLES.SUPER_ADMIN || role.baseRole === ROLES.SUPER_ADMIN
    );
    if (isTargetSuperAdmin && !isSuperAdmin) {
      throw new AppError('FORBIDDEN', 403, 'Only super admins can suspend or reactivate super admin accounts');
    }
    const isTargetAdmin = assignedRoles.some((role) => role.slug === ROLES.ADMIN)
      || (user.role === ROLES.ADMIN && assignedRoles.length === 0);
    if (isTargetAdmin && !isSuperAdmin) {
      throw new AppError('FORBIDDEN', 403, 'Only super admins can suspend or reactivate admin accounts');
    }

    if (isTargetSuperAdmin && user.status === 'active' && status !== 'active') {
      const activeSuperAdmins = await db.sequelize.query(
        `SELECT u.id FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.status = 'active' AND u.deleted_at IS NULL
           AND (u.role = 'super_admin' OR r.slug = 'super_admin')
         FOR UPDATE OF u`,
        { transaction, type: db.sequelize.QueryTypes.SELECT }
      );
      if (new Set(activeSuperAdmins.map((row) => row.id)).size <= 1) {
        throw new AppError('VALIDATION_ERROR', 400, 'Cannot suspend the last active super admin');
      }
    }

    if (user.status === status) return serializeAccessUser(user, {}, actingUser);

    const previousStatus = user.status;
    await user.update({ status }, { transaction });
    await require('../notification/adminAlerts.service').capture('staff_access', {
      userId, change: 'status', before: previousStatus, after: status,
    }, transaction);

    if (status !== 'active' && db.RefreshToken) {
      const activeSessions = await db.RefreshToken.findAll({
        where: { userId, revokedAt: null }, attributes: ['id'], transaction,
      });
      await db.RefreshToken.update(
        { revokedAt: new Date() },
        { where: { userId, revokedAt: null }, transaction }
      );
      try {
        const tokenBlocklist = require('../../utils/tokenBlocklist');
        activeSessions.forEach((session) => tokenBlocklist.revokeSession(session.id));
      } catch { /* database revocation remains authoritative */ }
    }

    await AuditService.log({
      userId: actingUserId,
      action: ACTIONS.STATUS_CHANGE,
      entity: ENTITIES.USER,
      entityId: user.id,
      changes: { status: { old: previousStatus, new: status }, reason: reason.trim() },
    }, transaction);

    const updatedUser = await User.findByPk(user.id, { include: userRoleInclude, transaction });
    return serializeAccessUser(updatedUser, {}, actingUser);
  });
};

/**
 * Create a new staff (admin or super_admin) user from the admin panel.
 * The User model's beforeSave hook hashes the password automatically.
 * Only super admins can create super_admin-based accounts.
 */
const queueStaffInvitation = async (user, transaction) => {
  const crypto = require('crypto');
  const token = crypto.randomBytes(32).toString('hex');
  await db.PasswordResetToken.destroy({ where: { userId: user.id }, transaction });
  const invitation = await db.PasswordResetToken.create({
    userId: user.id, token: crypto.createHash('sha256').update(token).digest('hex'),
    purpose: 'staff_invitation', expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  }, { transaction });
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '');
  const queued = await require('../notification/notification.service').send('staff_invitation', user.email, {
    name: user.firstName, setup_url: `${clientUrl}/reset-password?token=${token}`, invitation_token_id: invitation.id,
  }, user.id, null, 'email', transaction);
  if (!queued) throw new AppError('NOTIFICATION_UNAVAILABLE', 503, 'Enable the staff invitation template before inviting staff');
};

const createStaffUser = async ({ firstName, lastName, email, password, roleId, sendInvitation = false }, actingUser) => {
  const initialPassword = sendInvitation ? `${require('crypto').randomBytes(32).toString('hex')}Aa1!` : password;
  return db.sequelize.transaction(async (transaction) => {
    const role = await Role.findByPk(roleId, { include: roleInclude, transaction });
    if (!role || !role.isActive) {
      throw new AppError('NOT_FOUND', 404, 'Role not found or inactive');
    }

    if (role.baseRole === ROLES.CUSTOMER || role.slug === ROLES.CUSTOMER) {
      throw new AppError('VALIDATION_ERROR', 400, 'Select a staff role to create a staff account');
    }

    assertDelegableRole(role, actingUser);

    // Only super admins may create super_admin-level accounts
    if (role.baseRole === ROLES.SUPER_ADMIN && !isSuperAdminUser(actingUser)) {
      throw new AppError('FORBIDDEN', 403, 'Only super admins can create super admin accounts');
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Query with paranoid: false to catch soft-deleted records and handle recreation cleanly
    const existing = await User.findOne({
      where: { email: normalizedEmail },
      paranoid: false,
      transaction,
    });

    if (existing) {
      // If user is currently active (not soft-deleted)
      if (!existing.deletedAt) {
        if (existing.role === 'customer') {
          throw new AppError(
            'CONFLICT',
            409,
            'An active customer account with this email already exists. You can assign them a staff role directly from the Access Control table.'
          );
        }
        throw new AppError('CONFLICT', 409, 'A user with this email already exists');
      }

      // User was previously soft-deleted — handle account recreation & restoration
      // Guard: only super admins can recreate / restore a former super admin account
      if ((existing.role === ROLES.SUPER_ADMIN || (existing.roles || []).some(r => r.slug === ROLES.SUPER_ADMIN || r.baseRole === ROLES.SUPER_ADMIN)) && !isSuperAdminUser(actingUser)) {
        throw new AppError('FORBIDDEN', 403, 'Only super admins can recreate super admin accounts');
      }

      // Restore the user row (clears deleted_at)
      await existing.restore({ transaction });

      // Update credentials and reset security tokens
      existing.firstName = firstName.trim();
      existing.lastName = lastName.trim();
      existing.password = initialPassword; // triggers User model beforeUpdate hook to re-hash
      existing.role = role.baseRole;
      existing.status = 'active';
      existing.emailVerified = !sendInvitation;
      existing.scheduledDeletionAt = null;
      existing.twoFactorEnabled = false;
      existing.twoFactorSecret = null;
      existing.twoFactorBackupCodes = null;
      await existing.save({ transaction });

      await existing.setRoles([role], { transaction });
      if (sendInvitation) await queueStaffInvitation(existing, transaction);

      // Invalidate any old refresh tokens
      const { RefreshToken } = db;
      if (RefreshToken) {
        const stale = await RefreshToken.findAll({
          where: { userId: existing.id, revokedAt: null },
          attributes: ['id'],
          transaction,
        });
        await RefreshToken.update(
          { revokedAt: new Date() },
          { where: { userId: existing.id, revokedAt: null }, transaction }
        );
        try {
          const blocklist = require('../../utils/tokenBlocklist');
          stale.forEach((s) => blocklist.revokeSession(s.id));
        } catch { /* kill-switch best-effort */ }
      }

      const restoredUser = await User.findByPk(existing.id, { include: userRoleInclude, transaction });

      try {
        await AuditService.log({
          userId: actingUser.id,
          action: ACTIONS.CREATE,
          entity: ENTITIES.USER,
          entityId: existing.id,
          changes: {
            email: existing.email,
            baseRole: role.baseRole,
            assignedRole: role.slug,
            recreated: true,
            createdBy: actingUser.id,
          },
        }, transaction);
      } catch (_) {}

      return serializeAccessUser(restoredUser, {}, actingUser);
    }

    const newUser = await User.create({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: normalizedEmail,
      password: initialPassword, // auto-hashed by User model's beforeSave hook
      role: role.baseRole,
      status: 'active',
      emailVerified: !sendInvitation,
    }, { transaction });

    await newUser.setRoles([role], { transaction });
    if (sendInvitation) await queueStaffInvitation(newUser, transaction);

    const createdUser = await User.findByPk(newUser.id, { include: userRoleInclude, transaction });

    try {
      await AuditService.log({
        userId: actingUser.id,
        action: ACTIONS.CREATE,
        entity: ENTITIES.USER,
        entityId: newUser.id,
        changes: {
          email: newUser.email,
          baseRole: role.baseRole,
          assignedRole: role.slug,
          createdBy: actingUser.id,
        },
      }, transaction);
    } catch (_) {}

    return serializeAccessUser(createdUser, {}, actingUser);
  });
};

/**
 * Delete a staff user account.
 * Guards against:
 * 1. Self-deletion
 * 2. Deleting pure customer accounts (customers are protected; manage from Customers page)
 * 3. Non-super-admins deleting super admins
 * 4. Deleting the last active super admin
 * 5. Deleting accounts that have placed storefront orders
 * Revokes all refresh tokens, unassigns roles, and soft-deletes the user.
 */
const deleteStaffUser = async (userId, actingUser) => {
  return db.sequelize.transaction(async (transaction) => {
    const actingUserId = typeof actingUser === 'object' && actingUser ? actingUser.id : actingUser;
    const isSuperAdmin = isSuperAdminUser(actingUser);

    if (userId === actingUserId) {
      throw new AppError('VALIDATION_ERROR', 400, 'You cannot delete your own account');
    }

    const user = await User.findByPk(userId, { include: userRoleInclude, transaction });
    if (!user) {
      throw new AppError('NOT_FOUND', 404, 'User not found');
    }

    // Customer accounts must not be deleted from Access Control (preserve customer data & order integrity)
    const assignedRoles = user.roles || [];
    const hasStaffRole = assignedRoles.some((r) => r.slug !== 'customer');
    if (user.role === 'customer' && !hasStaffRole) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Customer accounts cannot be deleted. Customer data must be preserved. You can deactivate or suspend the account from the Customers page.'
      );
    }

    if (user.role === ROLES.SUPER_ADMIN || assignedRoles.some((r) => r.slug === ROLES.SUPER_ADMIN || r.baseRole === ROLES.SUPER_ADMIN)) {
      if (!isSuperAdmin) {
        throw new AppError('FORBIDDEN', 403, 'Only super admins can delete super admin accounts');
      }
      // Only enforce last-active guard when deleting an active super admin.
      // Count legacy-column AND join-assigned super admins (either suffices).
      // Row lock candidate active super admins with FOR UPDATE OF u to serialize concurrent deletions.
      if (user.status === 'active') {
        const rows = await db.sequelize.query(
          `SELECT u.id FROM users u
           LEFT JOIN user_roles ur ON ur.user_id = u.id
           LEFT JOIN roles r ON r.id = ur.role_id
           WHERE u.status = 'active' AND u.deleted_at IS NULL
             AND (u.role = 'super_admin' OR r.slug = 'super_admin')
           FOR UPDATE OF u`,
          { transaction, type: db.sequelize.QueryTypes.SELECT }
        );
        const count = rows?.[0]?.count !== undefined
          ? Number(rows[0].count)
          : new Set((rows || []).map((r) => r.id).filter(Boolean)).size;
        if (count <= 1) {
          throw new AppError('VALIDATION_ERROR', 400, 'Cannot delete the last active super admin');
        }
      }
    }

    const orderCount = await Order.count({
      where: { userId },
      transaction,
    });

    if (orderCount > 0) {
      throw new AppError(
        'CONFLICT',
        409,
        `Cannot delete this user because they have ${orderCount} associated order(s). Demote them to Customer or deactivate their account instead.`
      );
    }

    const { RefreshToken } = db;
    if (RefreshToken) {
      const active = await RefreshToken.findAll({
        where: { userId, revokedAt: null },
        attributes: ['id'],
        transaction,
      });
      await RefreshToken.update(
        { revokedAt: new Date() },
        { where: { userId, revokedAt: null }, transaction }
      );
      try {
        const blocklist = require('../../utils/tokenBlocklist');
        active.forEach((s) => blocklist.revokeSession(s.id));
      } catch { /* kill-switch best-effort */ }
    }

    await user.setRoles([], { transaction });
    await user.destroy({ transaction });

    try {
      await AuditService.log({
        userId: actingUserId,
        action: ACTIONS.DELETE,
        entity: ENTITIES.USER,
        entityId: user.id,
        changes: {
          email: user.email,
          role: user.role,
          deletedBy: actingUserId,
        },
      }, transaction);
    } catch (_) {}

    return { id: user.id, email: user.email };
  });
};

module.exports = {
  getStats,
  getSalesChart,
  getLowStock,
  buildInventorySummary,
  getRecentOrders,
  getAccessRoles,
  getAccessPermissions,
  createAccessRole,
  updateAccessRole,
  deleteAccessRole,
  listAccessUsers,
  updateUserRole,
  updateStaffStatus,
  createStaffUser,
  deleteStaffUser,
};
