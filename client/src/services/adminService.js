import api from './api';
import { buildQueryString, withQueryString } from '../utils/query';

// Admin route prefix — driven by VITE_ADMIN_ROUTE_PREFIX in .env.
// Must match the ADMIN_ROUTE_PREFIX set on the server (without the leading /api/).
// Example: if server has ADMIN_ROUTE_PREFIX=/api/mgmt-xK9mP2, set VITE_ADMIN_ROUTE_PREFIX=mgmt-xK9mP2
const A = import.meta.env.VITE_ADMIN_ROUTE_PREFIX || 'admin';

// Dashboard
const getStats = () => api.get(`/${A}/dashboard/stats`);
const getSalesChart = ({ period = 'monthly', startDate, endDate } = {}) => {
  const query = buildQueryString({ period, startDate, endDate }, { omitEmpty: true });
  return api.get(`/${A}/dashboard/sales-chart?${query}`);
};
const getLowStock = (threshold) => api.get(`/${A}/dashboard/low-stock${threshold != null ? `?threshold=${threshold}` : ''}`);
const getInventoryAlerts = () => api.get(`/${A}/dashboard/inventory-alerts`);
const updateInventoryAlert = (id, data) => api.patch(`/${A}/dashboard/inventory-alerts/${id}`, data);
const getInventoryAlertConfig = () => api.get(`/${A}/inventory-alerts/config`);
const saveInventoryAlertConfig = (data) => api.put(`/${A}/inventory-alerts/config`, data);
const testInventoryAlertEmail = () => api.post(`/${A}/inventory-alerts/test`);
const getRecentOrders = () => api.get(`/${A}/dashboard/recent-orders`);
const getAccessRoles = () => api.get(`/${A}/access-control/roles`);
const getAccessPermissions = () => api.get(`/${A}/access-control/permissions`);
const getAccessUsers = (params = {}) =>
  api.get(withQueryString(`/${A}/access-control/users`, params, { omitEmpty: true }));
const createAccessRole = (data) => api.post(`/${A}/access-control/roles`, data);
const updateAccessRole = (id, data) => api.put(`/${A}/access-control/roles/${id}`, data);
const deleteAccessRole = (id, replacementRoleId = null) => api.delete(`/${A}/access-control/roles/${id}`, { data: { replacementRoleId } });
const updateAccessUserRole = (id, roleId) => api.put(`/${A}/access-control/users/${id}/role`, { roleId });
const updateAccessUserStatus = (id, status, reason) => api.put(`/${A}/access-control/users/${id}/status`, { status, reason });
const createAccessUser = (data) => api.post(`/${A}/access-control/users`, data);
const deleteAccessUser = (id) => api.delete(`/${A}/access-control/users/${id}`);

// Audit Logs
export const getAuditResources = () => api.get(`/${A}/audit-logs/resources`);
const getAuditLogs = (params = {}) =>
  api.get(withQueryString(`/${A}/audit-logs`, params, { omitEmpty: true }));

// Users (admin view)
const getUsers = (params = {}) => api.get(withQueryString('/users', params));
const getUserById = (id) => api.get(`/users/${id}`);
const updateUserStatus = (id, status) => api.put(`/users/${id}/status`, { status });

// Reviews (admin moderation)
const getAdminReviews = (params = {}) => api.get(withQueryString(`/${A}/reviews`, params));
// Route: PUT /{adminPrefix}/reviews/:id/moderate
const updateReviewStatus = (id, status) => api.put(`/${A}/reviews/${id}/moderate`, { status });
const deleteReview = (id) => api.delete(`/${A}/reviews/${id}`);

// Coupons
const getCoupons = (params = {}) => api.get(withQueryString('/coupons', params));
const createCoupon = (data) => api.post('/coupons', data);
const updateCoupon = (id, data) => api.put(`/coupons/${id}`, data);
const deleteCoupon = (id) => api.delete(`/coupons/${id}`);

// Orders (admin)
const getAllOrders = (params = {}) => api.get(withQueryString('/orders', params));
const getOrderById = (id) => api.get(`/orders/${id}`);
const getOrderTracking = (id) => api.get(`/orders/${id}/tracking`);
const updateOrderStatus = (id, status) => api.put(`/orders/${id}/status`, { status });
const updateOrderContactEmail = (id, email) => api.patch(`/orders/${id}/contact-email`, { email });
const updateOrderDetails = (id, data) => api.patch(`/orders/${id}`, data);
const createFulfillment = (orderId, data) => api.post(`/orders/${orderId}/fulfillments`, data);
const updateFulfillmentStatus = (orderId, fulfillmentId, status) => api.patch(`/orders/${orderId}/fulfillments/${fulfillmentId}/status`, { status });
const updateShipment = (orderId, shipmentId, data) => api.patch(`/orders/${orderId}/shipments/${shipmentId}`, data);
const createReturnRequest = (orderId, data) => api.post(`/orders/${orderId}/returns`, data);
const createReplacementRequest = (orderId, data) => api.post(`/orders/${orderId}/replacements`, data);
const updateReturnStatus = (orderId, returnId, status) => api.patch(`/orders/${orderId}/returns/${returnId}/status`, { status });
const processRefund = (orderId, data = {}) => api.post(`/orders/${orderId}/refund`, data);
const confirmCodPayment = (orderId, data = {}) => api.post(`/payments/cod/confirm/${orderId}`, data);
const addOrderNote = (orderId, note) => api.post(`/orders/${orderId}/history/notes`, { note });

// Shipping administration
const getShippingProviders = () => api.get(`/${A}/shipping/providers`);
const updateShippingProvider = (id, data) => api.patch(`/${A}/shipping/providers/${id}`, data);
const getShippingZones = () => api.get(`/${A}/shipping/zones`);
const createShippingZone = (data) => api.post(`/${A}/shipping/zones`, data);
const updateShippingZone = (id, data) => api.patch(`/${A}/shipping/zones/${id}`, data);
const deleteShippingZone = (id) => api.delete(`/${A}/shipping/zones/${id}`);
const getShippingRules = () => api.get(`/${A}/shipping/rules`);
const createShippingRule = (data) => api.post(`/${A}/shipping/rules`, data);
const updateShippingRule = (id, data) => api.patch(`/${A}/shipping/rules/${id}`, data);
const deleteShippingRule = (id) => api.delete(`/${A}/shipping/rules/${id}`);
const testShippingCalculation = (data) => api.post(`/${A}/shipping/test`, data);
const testShippingProviderConnection = (id) => api.post(`/${A}/shipping/providers/${id}/test-connection`);
const getShippingOperations = (params) => api.get(`/${A}/shipping/operations`, { params });
const getFailedShippingOperations = getShippingOperations;
const retryShippingOperation = (id) => api.post(`/${A}/shipping/operations/${id}/retry`);

// Settings bulk update
const updateSettings = (settings) => api.put('/settings/bulk', settings);

const getEmailTemplates = () => api.get('/notifications/templates');
const getEmailTemplate = (name) => api.get(`/notifications/templates/${name}`);
const updateEmailTemplate = (name, data) => api.put(`/notifications/templates/${name}`, data);
const previewEmailTemplate = (name, data) => api.post(`/notifications/templates/${name}/preview`, data);
const resetEmailTemplate = (name, channel = 'email') => api.post(`/notifications/templates/${name}/reset`, { channel });
const getEmailTemplateDefault = (name, channel = 'email') => api.get(`/notifications/templates/${name}/default`, { params: { channel } });
const sendTestEmail = (templateName, recipientEmail) => api.post('/notifications/templates/test', { templateName, recipientEmail });
const sendTestNotification = (templateName, recipient, channel) => api.post('/notifications/test', { templateName, recipient, channel });

// Coupon validation (storefront)
const validateCoupon = (codeOrPayload, subtotal) => {
  const payload = typeof codeOrPayload === 'object'
    ? codeOrPayload
    : { code: codeOrPayload, subtotal };
  return api.post('/coupons/validate', payload);
};
// Public coupon listing (storefront)
const getPublicCoupons = () => api.get('/coupons/public');
const getEligibleCoupons = (payload = {}) => api.post('/coupons/eligible', payload);

// Storefront addresses
const getAddresses = () => api.get('/users/me/addresses');
const createAddress = (data) => api.post('/users/me/addresses', data);
const updateAddress = (id, data) => api.put(`/users/me/addresses/${id}`, data);
const deleteAddress = (id) => api.delete(`/users/me/addresses/${id}`);
const setDefaultAddress = (id) => api.put(`/users/me/addresses/${id}/default`);

// Sale Labels
const getSaleLabels = () => api.get('/settings/sale-labels');
export const getSaleLabelUsage = (id) => api.get(`/settings/sale-labels/${encodeURIComponent(id)}/usage`);
const createSaleLabel = (data) => api.post('/settings/sale-labels', data);
const updateSaleLabel = (id, data) => api.patch(`/settings/sale-labels/${id}`, data);
const deleteSaleLabel = (id) => api.delete(`/settings/sale-labels/${id}`);
const reorderSaleLabels = (labels) => api.put('/settings/sale-labels', { labels });

// Analytics
const getCatalogOverview = (params = {}) => api.get(withQueryString(`/${A}/analytics/catalog-overview`, params, { omitEmpty: true }));
const getTopProducts = (params = {}) => api.get(withQueryString(`/${A}/analytics/top-products`, params, { omitEmpty: true }));
const getProductProfitability = (params = {}) => api.get(withQueryString(`/${A}/analytics/product-profitability`, params, { omitEmpty: true }));
const getVariantPerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/variant-performance`, params, { omitEmpty: true }));
const getInventoryPerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/inventory-performance`, params, { omitEmpty: true }));
const getStockoutHistory = (params = {}) => api.get(withQueryString(`/${A}/analytics/stockout-history`, params, { omitEmpty: true }));
const getAovTrend = (params = {}) => api.get(withQueryString(`/${A}/analytics/aov-trend`, params, { omitEmpty: true }));
const getAbandonedCarts = (params = {}) => api.get(withQueryString(`/${A}/analytics/abandoned-carts`, params, { omitEmpty: true }));
const getRevenueByCategory = (params = {}) => api.get(withQueryString(`/${A}/analytics/revenue-by-category`, params, { omitEmpty: true }));
const getTaxReport = (params = {}) => api.get(withQueryString(`/${A}/analytics/tax-report`, params, { omitEmpty: true }));
const getTaxByState = (params = {}) => api.get(withQueryString(`/${A}/analytics/tax-by-state`, params, { omitEmpty: true }));
const getReturnReasons = (params = {}) => api.get(withQueryString(`/${A}/analytics/return-reasons`, params, { omitEmpty: true }));
const getOrderStatusReport = (params = {}) => api.get(withQueryString(`/${A}/analytics/order-status`, params, { omitEmpty: true }));
const getCustomerTypeSales = (params = {}) => api.get(withQueryString(`/${A}/analytics/customer-type-sales`, params, { omitEmpty: true }));
const getProductReturnRates = (params = {}) => api.get(withQueryString(`/${A}/analytics/product-return-rates`, params, { omitEmpty: true }));
const getShippingPerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/shipping-performance`, params, { omitEmpty: true }));
const getSalesReconciliation = (params = {}) => api.get(withQueryString(`/${A}/analytics/sales-reconciliation`, params, { omitEmpty: true }));
const getRepeatCustomers = (params = {}) => api.get(withQueryString(`/${A}/analytics/repeat-customers`, params, { omitEmpty: true }));
const getRefundRate = (params = {}) => api.get(withQueryString(`/${A}/analytics/refund-rate`, params, { omitEmpty: true }));
const getGeographicSales = (params = {}) => api.get(withQueryString(`/${A}/analytics/geographic-sales`, params, { omitEmpty: true }));
const getRevenueByPaymentMethod = (params = {}) => api.get(withQueryString(`/${A}/analytics/revenue-by-payment`, params, { omitEmpty: true }));
const getCustomerLifetimeValue = (params = {}) => api.get(withQueryString(`/${A}/analytics/customer-lifetime-value`, params, { omitEmpty: true }));
export const getSessionAnalytics = (params) => api.get(withQueryString(`/${A}/analytics/sessions`, params, { omitEmpty: true }));
const getConversionRate = (params = {}) => api.get(withQueryString(`/${A}/analytics/conversion-rate`, params, { omitEmpty: true }));
const getTrafficSources = (params = {}) => api.get(withQueryString(`/${A}/analytics/traffic-sources`, params, { omitEmpty: true }));
const getLandingPagePerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/landing-pages`, params, { omitEmpty: true }));
const getDevicePerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/devices`, params, { omitEmpty: true }));
const getProductFunnel = (params = {}) => api.get(withQueryString(`/${A}/analytics/product-funnel`, params, { omitEmpty: true }));
const getCheckoutFunnel = (params = {}) => api.get(withQueryString(`/${A}/analytics/checkout-funnel`, params, { omitEmpty: true }));
const getUtmAttribution = (params = {}) => api.get(withQueryString(`/${A}/analytics/utm-attribution`, params, { omitEmpty: true }));
const saveCampaignSpend = (data) => api.post(`/${A}/analytics/campaign-spend`, data);
const getCouponPerformance = (params = {}) => api.get(withQueryString(`/${A}/analytics/coupon-performance`, params, { omitEmpty: true }));
const getCohortRetention = (params = {}) => api.get(withQueryString(`/${A}/analytics/cohort-retention`, params, { omitEmpty: true }));
const getRfmSegmentation = (params = {}) => api.get(withQueryString(`/${A}/analytics/rfm-segmentation`, params, { omitEmpty: true }));
const getOrderHeatmap = (params = {}) => api.get(withQueryString(`/${A}/analytics/order-heatmap`, params, { omitEmpty: true }));
const getRevenueForecast = (params = {}) => api.get(withQueryString(`/${A}/analytics/revenue-forecast`, params, { omitEmpty: true }));
const getDrillDown = (params = {}) => api.get(withQueryString(`/${A}/analytics/drill-down`, params, { omitEmpty: true }));
const sendTestReport = () => api.post(`/${A}/analytics/send-test-report`);
const exportAnalyticsCsv = (metric, params = {}) => {
  const query = buildQueryString(params, { omitEmpty: true });
  return api.get(`/${A}/analytics/export/${metric}?${query}`, { responseType: 'blob' }).then((res) => {
    if (!res.data.size) return false;
    const url = window.URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${metric}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    return true;
  });
};

export {
  getCatalogOverview,
  getStats, getSalesChart, getLowStock, getInventoryAlerts, updateInventoryAlert, getRecentOrders,
  getInventoryAlertConfig, saveInventoryAlertConfig, testInventoryAlertEmail,
  getAccessRoles, getAccessPermissions, getAccessUsers, createAccessRole, updateAccessRole, deleteAccessRole, updateAccessUserRole, updateAccessUserStatus, createAccessUser, deleteAccessUser,
  getAuditLogs,
  getUsers, getUserById, updateUserStatus,
  getAdminReviews, updateReviewStatus, deleteReview,
  getCoupons, createCoupon, updateCoupon, deleteCoupon,
  getAllOrders, getOrderById, getOrderTracking, updateOrderStatus, updateOrderContactEmail, updateOrderDetails, createFulfillment, updateFulfillmentStatus,
  updateShipment, createReturnRequest, createReplacementRequest, updateReturnStatus, processRefund, confirmCodPayment, addOrderNote,
  getShippingProviders, updateShippingProvider, getShippingZones, createShippingZone, updateShippingZone, deleteShippingZone,
  getShippingRules, createShippingRule, updateShippingRule, deleteShippingRule, testShippingCalculation,
  testShippingProviderConnection, getShippingOperations, getFailedShippingOperations, retryShippingOperation,
  updateSettings,
  getEmailTemplates, getEmailTemplate, updateEmailTemplate, previewEmailTemplate, resetEmailTemplate, getEmailTemplateDefault, sendTestEmail, sendTestNotification,
  validateCoupon, getPublicCoupons, getEligibleCoupons,
  getAddresses, createAddress, updateAddress, deleteAddress, setDefaultAddress,
  getSaleLabels, createSaleLabel, updateSaleLabel, deleteSaleLabel, reorderSaleLabels,
  getTopProducts, getProductProfitability, getVariantPerformance, getInventoryPerformance, getStockoutHistory, getAovTrend, getAbandonedCarts, getRevenueByCategory, getTaxReport, getTaxByState, getReturnReasons, getOrderStatusReport, getCustomerTypeSales, getProductReturnRates, getShippingPerformance, getSalesReconciliation, getRepeatCustomers, getRefundRate,
  getGeographicSales, getRevenueByPaymentMethod, getCustomerLifetimeValue, getConversionRate, getTrafficSources,
  getProductFunnel, getCheckoutFunnel, getLandingPagePerformance, getDevicePerformance, getUtmAttribution, saveCampaignSpend, getCouponPerformance, exportAnalyticsCsv,
  getCohortRetention, getRfmSegmentation, getOrderHeatmap, getRevenueForecast, getDrillDown, sendTestReport,
};
