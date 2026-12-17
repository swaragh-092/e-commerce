'use strict';
const { auditLog } = require('../audit/audit.middleware');

const router = require('express').Router();
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizeAnyPermission, authorizePermissions } = require('../../middleware/role.middleware');
const adminController = require('./admin.controller');
const { PERMISSIONS } = require('../../config/permissions');
const { validate } = require('../../middleware/validate.middleware');
const { updateUserRoleSchema, updateStaffStatusSchema, accessUsersQuerySchema, createRoleSchema, updateRoleSchema, deleteRoleSchema, salesChartQuerySchema, lowStockQuerySchema, createStaffUserSchema, analyticsQuerySchema, analyticsTrendSchema, aovTrendQuerySchema, catalogAnalyticsQuerySchema, campaignSpendSchema } = require('./admin.validation');
const { idParamSchema } = require('../../utils/common.validation');
const { inventoryAlertConfigSchema, updateInventoryAlertSchema } = require('../inventory/inventoryAlert.validation');



const { inventoryAlertLimiter, inventoryAlertTestLimiter, adminDashboardLimiter } = require('../../middleware/rateLimiter.middleware');
const { featureGate } = require('../../middleware/featureGate.middleware');

const adminOnly = [authenticate, authorizePermissions(PERMISSIONS.DASHBOARD_VIEW)];
const analyticsOnly = [authenticate, authorizePermissions(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.ORDERS_READ)];
const customerAnalyticsOnly = [authenticate, authorizePermissions(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.ORDERS_READ, PERMISSIONS.CUSTOMERS_READ)];
const ordersFeature = featureGate('orders');
const accessReadOnly = [
	authenticate,
	authorizeAnyPermission(
		PERMISSIONS.ROLES_READ,
		PERMISSIONS.ROLES_MANAGE,
		PERMISSIONS.SYSTEM_ROLES_MANAGE,
		PERMISSIONS.USERS_ASSIGN_ROLES
	),
];
const roleManageOnly = [authenticate, authorizePermissions(PERMISSIONS.ROLES_MANAGE)];
const roleEditOnly = [authenticate, authorizeAnyPermission(PERMISSIONS.ROLES_MANAGE, PERMISSIONS.SYSTEM_ROLES_MANAGE)];
const accessManageOnly = [authenticate, authorizePermissions(PERMISSIONS.USERS_ASSIGN_ROLES)];

router.get('/dashboard/stats', ...adminOnly, adminController.getStats);
router.get(
	'/dashboard/sales-chart',
	...adminOnly,
	authorizePermissions(PERMISSIONS.ORDERS_READ),
	ordersFeature,
	validate(salesChartQuerySchema, 'query'),
	adminController.getSalesChart
);
router.get(
	'/dashboard/inventory-alerts',
	inventoryAlertLimiter,
	authenticate,
	authorizePermissions(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.PRODUCTS_READ),
	adminController.getInventoryAlerts
);
router.patch(
	'/dashboard/inventory-alerts/:id',
	inventoryAlertLimiter,
	authenticate,
	authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
	validate(idParamSchema, 'params'),
	validate(updateInventoryAlertSchema),
	adminController.updateInventoryAlert
);
router.get(
	'/inventory-alerts/config',
	inventoryAlertLimiter,
	authenticate,
	authorizePermissions(PERMISSIONS.SETTINGS_READ),
	adminController.getInventoryAlertConfig
);
router.put(
	'/inventory-alerts/config',
	inventoryAlertLimiter,
	authenticate,
	authorizePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE),
	validate(inventoryAlertConfigSchema),
	adminController.saveInventoryAlertConfig
);
router.post(
	'/inventory-alerts/test',
	inventoryAlertTestLimiter,
	authenticate,
	authorizePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE),
	adminController.testInventoryAlertEmail
);
router.get('/dashboard/low-stock', adminDashboardLimiter, authenticate, authorizePermissions(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.PRODUCTS_READ), validate(lowStockQuerySchema, 'query'), adminController.getLowStock);
router.get('/dashboard/recent-orders', adminDashboardLimiter, authenticate, authorizePermissions(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.ORDERS_READ), ordersFeature, adminController.getRecentOrders);
router.get('/access-control/roles', ...accessReadOnly, adminController.getAccessRoles);
router.get('/access-control/permissions', ...accessReadOnly, adminController.getAccessPermissions);
router.post('/access-control/roles', ...roleManageOnly, validate(createRoleSchema), adminController.createAccessRole);
router.put('/access-control/roles/:id', ...roleEditOnly, validate(idParamSchema, 'params'), validate(updateRoleSchema), adminController.updateAccessRole);
router.delete('/access-control/roles/:id', ...roleManageOnly, validate(idParamSchema, 'params'), validate(deleteRoleSchema), adminController.deleteAccessRole);

router.get('/access-control/users', ...accessManageOnly, validate(accessUsersQuerySchema, 'query'), adminController.getAccessUsers);

router.post('/access-control/users', ...accessManageOnly, validate(createStaffUserSchema), adminController.createStaffUser);
router.put('/access-control/users/:id/role', ...accessManageOnly, validate(idParamSchema, 'params'), validate(updateUserRoleSchema), adminController.updateUserRole);
router.put('/access-control/users/:id/status', ...accessManageOnly, validate(idParamSchema, 'params'), validate(updateStaffStatusSchema), adminController.updateStaffStatus);
router.delete('/access-control/users/:id', ...accessManageOnly, validate(idParamSchema, 'params'), adminController.deleteStaffUser);

// Analytics
router.use('/analytics', featureGate('analytics'));
router.get('/analytics/catalog-overview', ...adminOnly, validate(catalogAnalyticsQuerySchema, 'query'), adminController.getCatalogOverview);
router.get('/analytics/top-products', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getTopProducts);
router.get('/analytics/product-profitability', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getProductProfitability);
router.get('/analytics/variant-performance', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getVariantPerformance);
router.get('/analytics/inventory-performance', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getInventoryPerformance);
router.get('/analytics/stockout-history', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getStockoutHistory);
router.get('/analytics/aov-trend', ...analyticsOnly, ordersFeature, validate(aovTrendQuerySchema, 'query'), adminController.getAovTrend);
router.get('/analytics/abandoned-carts', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getAbandonedCarts);
router.get('/analytics/revenue-by-category', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getRevenueByCategory);
router.get('/analytics/tax-report', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getTaxReport);
router.get('/analytics/tax-by-state', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getTaxByState);
router.get('/analytics/return-reasons', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getReturnReasons);
router.get('/analytics/order-status', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getOrderStatusReport);
router.get('/analytics/customer-type-sales', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getCustomerTypeSales);
router.get('/analytics/product-return-rates', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getProductReturnRates);
router.get('/analytics/shipping-performance', ...analyticsOnly, ordersFeature, featureGate('shipping'), validate(analyticsQuerySchema, 'query'), adminController.getShippingPerformance);
router.get('/analytics/sales-reconciliation', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getSalesReconciliation);
router.get('/analytics/repeat-customers', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getRepeatCustomers);
router.get('/analytics/refund-rate', ...analyticsOnly, ordersFeature, validate(analyticsTrendSchema, 'query'), adminController.getRefundRate);
router.get('/analytics/geographic-sales', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getGeographicSales);
router.get('/analytics/revenue-by-payment', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getRevenueByPaymentMethod);
router.get('/analytics/customer-lifetime-value', ...customerAnalyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getCustomerLifetimeValue);
router.get('/analytics/sessions', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getSessionAnalytics);
router.get('/analytics/conversion-rate', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getConversionRate);
router.get('/analytics/traffic-sources', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getTrafficSources);
router.get('/analytics/landing-pages', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getLandingPagePerformance);
router.get('/analytics/devices', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getDevicePerformance);
router.get('/analytics/product-funnel', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getProductFunnel);
router.get('/analytics/checkout-funnel', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getCheckoutFunnel);
router.get('/analytics/utm-attribution', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getUtmAttribution);
router.post('/analytics/campaign-spend', ...analyticsOnly, ordersFeature, validate(campaignSpendSchema), auditLog('CampaignSpend', { action: 'UPDATE' }), adminController.saveCampaignSpend);
router.get('/analytics/coupon-performance', ...analyticsOnly, ordersFeature, featureGate('coupons'), validate(analyticsQuerySchema, 'query'), adminController.getCouponPerformance);
router.get('/analytics/cohort-retention', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getCohortRetention);
router.get('/analytics/rfm-segmentation', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getRfmSegmentation);
router.get('/analytics/order-heatmap', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getOrderHeatmap);
router.get('/analytics/revenue-forecast', ...analyticsOnly, ordersFeature, validate(analyticsQuerySchema, 'query'), adminController.getRevenueForecast);
router.get('/analytics/drill-down', ...customerAnalyticsOnly, ordersFeature, adminController.getDrillDown);
router.post('/analytics/send-test-report', ...customerAnalyticsOnly, ordersFeature, adminController.sendTestReport);
const exportMetricFeatureGate = (req, res, next) => {
	if (req.params.metric === 'shipping-performance') return featureGate('shipping')(req, res, next);
	if (req.params.metric === 'coupon-performance') {
		return featureGate('coupons')(req, res, next);
	}
	next();
};

router.get('/analytics/export/:metric', ...analyticsOnly, ordersFeature, (req, res, next) => {
  if (req.params.metric === 'customer-lifetime-value') return authorizePermissions(PERMISSIONS.CUSTOMERS_READ)(req, res, next);
  if (req.params.metric === 'sessions') return validate(analyticsQuerySchema, 'query')(req, res, next);
  return next();
}, exportMetricFeatureGate, adminController.exportAnalyticsCsv);


module.exports = router;
