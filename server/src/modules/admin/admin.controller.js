'use strict';

const AdminService = require('./admin.service');
const AnalyticsService = require('./analytics.service');
const CatalogAnalyticsService = require('./catalogAnalytics.service');
const AnalyticsReportService = require('./analyticsReport.service');
const InventoryAlertService = require('../inventory/inventoryAlert.service');
const { aovTrendQuerySchema } = require('./admin.validation');
const AppError = require('../../utils/AppError');
const { success, paginated } = require('../../utils/response');

const getStats = async (req, res, next) => {
  try {
    const data = await AdminService.getStats(req.user);
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const getSalesChart = async (req, res, next) => {
  try {
    const { period = 'monthly', startDate, endDate } = req.query;
    const data = await AdminService.getSalesChart({ period, startDate, endDate });
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const getLowStock = async (req, res, next) => {
  try {
    const threshold = req.query.threshold ? parseInt(req.query.threshold, 10) : undefined;
    const data = await AdminService.getLowStock(threshold);
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const getInventoryAlerts = async (req, res, next) => {
  try { return success(res, await InventoryAlertService.getDashboardAlertData()); } catch (err) { next(err); }
};

const getInventoryAlertConfig = async (req, res, next) => {
  try { return success(res, await InventoryAlertService.getRecipientConfig()); } catch (err) { next(err); }
};

const saveInventoryAlertConfig = async (req, res, next) => {
  try { return success(res, await InventoryAlertService.saveRecipientConfig(req.validated, req.user)); } catch (err) { next(err); }
};

const testInventoryAlertEmail = async (req, res, next) => {
  try { const delivered = await InventoryAlertService.testRecipientDelivery(req.user); return success(res, { delivered }, delivered ? 'Test inventory email sent.' : 'Email delivery failed; check SMTP settings.'); } catch (err) { next(err); }
};

const updateInventoryAlert = async (req, res, next) => {
  try { return success(res, await InventoryAlertService.updateAlertOwnership(req.params.id, req.validated, req.user)); } catch (err) { next(err); }
};
const getRecentOrders = async (req, res, next) => {
  try {
    const data = await AdminService.getRecentOrders();
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const getAccessRoles = async (req, res, next) => {
  try {
    const roles = await AdminService.getAccessRoles(req.user);
    return success(res, roles);
  } catch (err) {
    next(err);
  }
};

const getAccessPermissions = async (req, res, next) => {
  try {
    const permissions = await AdminService.getAccessPermissions(req.user);
    return success(res, permissions);
  } catch (err) {
    next(err);
  }
};

const createAccessRole = async (req, res, next) => {
  try {
    const role = await AdminService.createAccessRole(req.validated, req.user);
    return success(res, role, 'Role created successfully', 201);
  } catch (err) {
    next(err);
  }
};

const updateAccessRole = async (req, res, next) => {
  try {
    const role = await AdminService.updateAccessRole(req.params.id, req.validated, req.user);
    return success(res, role, 'Role updated successfully');
  } catch (err) {
    next(err);
  }
};

const deleteAccessRole = async (req, res, next) => {
  try {
    await AdminService.deleteAccessRole(req.params.id, req.user, req.validated?.replacementRoleId);
    return success(res, null, 'Role deleted successfully');
  } catch (err) {
    next(err);
  }
};

const getAccessUsers = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, search, roleId, status, includeCustomers } = req.query;
    const result = await AdminService.listAccessUsers({
      page,
      limit,
      search,
      roleId,
      status,
      includeCustomers: includeCustomers === true || includeCustomers === 'true',
    }, req.user);
    return paginated(res, result.rows, result.count, page, limit);
  } catch (err) {
    next(err);
  }
};

const updateUserRole = async (req, res, next) => {
  try {
    const user = await AdminService.updateUserRole(req.params.id, req.validated.roleId, req.user);
    return success(res, user, 'User role updated successfully');
  } catch (err) {
    next(err);
  }
};

const updateStaffStatus = async (req, res, next) => {
  try {
    const { status, reason } = req.validated;
    const user = await AdminService.updateStaffStatus(req.params.id, status, reason, req.user);
    return success(res, user, status === 'active' ? 'Staff account reactivated successfully' : 'Staff account suspended successfully');
  } catch (err) {
    next(err);
  }
};

const createStaffUser = async (req, res, next) => {
  try {
    const user = await AdminService.createStaffUser(req.validated, req.user);
    return success(res, user, 'Staff user created successfully', 201);
  } catch (err) {
    next(err);
  }
};

const deleteStaffUser = async (req, res, next) => {
  try {
    await AdminService.deleteStaffUser(req.params.id, req.user);
    return success(res, null, 'User deleted successfully');
  } catch (err) {
    next(err);
  }
};

// Analytics — helper to support comparison mode
const analyticsWithCompare = async (methodName, query) => {
  if (query.compare) {
    return AnalyticsService.withComparison(AnalyticsService[methodName], query);
  }
  return AnalyticsService[methodName](query);
};

const getCatalogOverview = async (req, res, next) => {
  try { return success(res, await CatalogAnalyticsService.getCatalogOverview(req.query)); }
  catch (err) { next(err); }
};

const getTopProducts = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getTopProducts', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getProductProfitability = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getProductProfitability', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getVariantPerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getVariantPerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getInventoryPerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getInventoryPerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getStockoutHistory = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getStockoutHistory', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getAovTrend = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getAovTrend', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getAbandonedCarts = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getAbandonedCarts', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRevenueByCategory = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getRevenueByCategory', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getTaxReport = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getTaxReport', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getTaxByState = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getTaxByState', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getReturnReasons = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getReturnReasons', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getOrderStatusReport = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getOrderStatusReport', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getCustomerTypeSales = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getCustomerTypeSales', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getProductReturnRates = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getProductReturnRates', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getShippingPerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getShippingPerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getSalesReconciliation = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getSalesReconciliation', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRepeatCustomers = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getRepeatCustomers', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRefundRate = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getRefundRate', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getGeographicSales = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getGeographicSales', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRevenueByPaymentMethod = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getRevenueByPaymentMethod', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getCustomerLifetimeValue = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getCustomerLifetimeValue', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getSessionAnalytics = async (req, res, next) => {
  try { return success(res, await AnalyticsService.getSessionAnalytics(req.query)); }
  catch (error) { return next(error); }
};

const getConversionRate = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getConversionRate', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getTrafficSources = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getTrafficSources', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getLandingPagePerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getLandingPagePerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getDevicePerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getDevicePerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getProductFunnel = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getProductFunnel', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getCheckoutFunnel = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getCheckoutFunnel', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getUtmAttribution = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getUtmAttribution', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const saveCampaignSpend = async (req, res, next) => {
  try {
    const data = await AnalyticsService.saveCampaignSpend(req.validated);
    return success(res, data, 'Campaign spend saved.');
  } catch (err) { next(err); }
};

const getCouponPerformance = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getCouponPerformance', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const exportAnalyticsCsv = async (req, res, next) => {
  try {
    const { metric } = req.params;
    const methodMap = {
      'top-products': 'getTopProducts',
      'product-profitability': 'getProductProfitability',
      'variant-performance': 'getVariantPerformance',
      'inventory-performance': 'getInventoryPerformance',
      'stockout-history': 'getStockoutHistory',
      'aov-trend': 'getAovTrend',
      'abandoned-carts': 'getAbandonedCarts',
      'revenue-by-category': 'getRevenueByCategory',
      'tax-report': 'getTaxReport',
      'tax-by-state': 'getTaxByState',
      'return-reasons': 'getReturnReasons',
      'order-status': 'getOrderStatusReport',
      'customer-type-sales': 'getCustomerTypeSales',
      'product-return-rates': 'getProductReturnRates',
      'shipping-performance': 'getShippingPerformance',
      'sales-reconciliation': 'getSalesReconciliation',
      'repeat-customers': 'getRepeatCustomers',
      'refund-rate': 'getRefundRate',
      'geographic-sales': 'getGeographicSales',
      'revenue-by-payment': 'getRevenueByPaymentMethod',
      'customer-lifetime-value': 'getCustomerLifetimeValue',
      sessions: 'getSessionAnalytics',
      'conversion-rate': 'getConversionRate',
      'traffic-sources': 'getTrafficSources',
      'landing-pages': 'getLandingPagePerformance',
      devices: 'getDevicePerformance',
      'product-funnel': 'getProductFunnel',
      'checkout-funnel': 'getCheckoutFunnel',
      'utm-attribution': 'getUtmAttribution',
      'coupon-performance': 'getCouponPerformance',
      'cohort-retention': 'getCohortRetention',
      'rfm-segmentation': 'getRfmSegmentation',
      'order-heatmap': 'getOrderHeatmap',
      'revenue-forecast': 'getRevenueForecast',
    };
    const method = methodMap[metric];
    if (!method) throw new AppError('INVALID_METRIC', 400, 'Invalid metric');

    if (metric === 'coupon-performance') {
      const { getResolvedFeature } = require('../../middleware/featureGate.middleware');
      let couponsEnabled = false;
      try {
        couponsEnabled = await getResolvedFeature('coupons');
      } catch (_) {
        couponsEnabled = false;
      }
      if (!couponsEnabled) {
        throw new AppError('FEATURE_DISABLED', 403, "The feature 'coupons' is not available in the current mode");
      }
    }

    let query = req.query;
    if (metric === 'aov-trend') {
      const { value, error } = aovTrendQuerySchema.validate(query, { stripUnknown: true });
      if (error) throw new AppError('VALIDATION_ERROR', 400, error.message);
      query = value;
    }
    const data = await AnalyticsService[method](query);
    const rows = Array.isArray(data) ? data : (data.actual || [data]);
    if (rows.length === 0) return res.status(200).send('');

    const headers = Object.keys(rows[0]);
    const encodeCell = (value) => {
      if (typeof value === 'number') return String(value);
      const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
      const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const csv = [
      headers.join(','),
      ...rows.map(r => headers.map(h => encodeCell(r[h])).join(','))
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${metric}-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(csv);
  } catch (err) { next(err); }
};

const getCohortRetention = async (req, res, next) => {
  try {
    const data = await AnalyticsService.getCohortRetention(req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRfmSegmentation = async (req, res, next) => {
  try {
    const data = await AnalyticsService.getRfmSegmentation(req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getOrderHeatmap = async (req, res, next) => {
  try {
    const data = await analyticsWithCompare('getOrderHeatmap', req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getRevenueForecast = async (req, res, next) => {
  try {
    const data = await AnalyticsService.getRevenueForecast(req.query);
    return success(res, data);
  } catch (err) { next(err); }
};

const getDrillDown = async (req, res, next) => {
  try {
    const { metric, filterKey, filterValue, period, startDate, endDate, page, limit } = req.query;
    const data = await AnalyticsService.getDrillDown({ metric, filterKey, filterValue, period, startDate, endDate, page, limit });
    return success(res, data);
  } catch (err) { next(err); }
};

const sendTestReport = async (req, res, next) => {
  try {
    const result = await AnalyticsReportService.sendReport();
    if (!result.sent) {
      const messages = {
        'feature-disabled': 'Enable Analytics and Orders before sending a report.',
        disabled: 'Enable scheduled reports before sending a test report.',
        'no-recipients': 'Add at least one recipient before sending a test report.',
        'invalid-recipients': 'Check recipient addresses; one or more email addresses are invalid.',
      };
      return success(res, result, messages[result.reason] || 'No report was sent.');
    }
    return success(res, result, `Report sent to ${result.sent} recipient(s).`);
  } catch (err) { next(err); }
};

module.exports = {
  getCatalogOverview,
  getStats,
  getSalesChart,
  getLowStock,
  getInventoryAlerts,
  getInventoryAlertConfig,
  saveInventoryAlertConfig,
  testInventoryAlertEmail,
  updateInventoryAlert,
  getRecentOrders,
  getAccessRoles,
  getAccessPermissions,
  createAccessRole,
  updateAccessRole,
  deleteAccessRole,
  getAccessUsers,
  updateUserRole,
  updateStaffStatus,
  createStaffUser,
  deleteStaffUser,
  getTopProducts,
  getProductProfitability,
  getVariantPerformance,
  getInventoryPerformance,
  getStockoutHistory,
  getAovTrend,
  getAbandonedCarts,
  getRevenueByCategory,
  getTaxReport,
  getTaxByState,
  getReturnReasons,
  getOrderStatusReport,
  getCustomerTypeSales,
  getProductReturnRates,
  getShippingPerformance,
  getSalesReconciliation,
  getRepeatCustomers,
  getRefundRate,
  getGeographicSales,
  getRevenueByPaymentMethod,
  getCustomerLifetimeValue,
  getConversionRate,
  getSessionAnalytics,
  getTrafficSources,
  getLandingPagePerformance,
  getDevicePerformance,
  getProductFunnel,
  getCheckoutFunnel,
  getUtmAttribution,
  saveCampaignSpend,
  getCouponPerformance,
  exportAnalyticsCsv,
  getCohortRetention,
  getRfmSegmentation,
  getOrderHeatmap,
  getRevenueForecast,
  getDrillDown,
  sendTestReport,
};
