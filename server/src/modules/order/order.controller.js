  'use strict';
const OrderService = require('./order.service');
const { success, paginated } = require('../../utils/response');
const { PERMISSIONS, getPermissionsForUser } = require('../../config/permissions');
const AppError = require('../../utils/AppError');
const checkoutPackagingError = require('../shipping/checkoutPackagingError');
const logger = require('../../utils/logger');
const { isGuestSessionId } = require('../../utils/guestSession');

const hasOrderAdminAccess = (user) => getPermissionsForUser(user).includes(PERMISSIONS.ORDERS_READ);

const placeOrder = async (req, res, next) => {
  try {
    const idempotencyHeader = req.get('Idempotency-Key');
    if (idempotencyHeader && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyHeader)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Idempotency-Key must be a UUID.');
    }
    if (idempotencyHeader && req.validated.idempotencyKey && idempotencyHeader.toLowerCase() !== req.validated.idempotencyKey.toLowerCase()) {
      throw new AppError('VALIDATION_ERROR', 400, 'The Idempotency-Key header and request body must match.');
    }
    const result = await OrderService.placeOrder(req.user?.id || null, {
      ...req.validated,
      idempotencyKey: req.validated.idempotencyKey || idempotencyHeader || req.validated.checkoutSessionId || null,
      sessionId: req.validated.sessionId || req.headers['x-session-id'] || null,
    });
    return success(res, result, 'Order placed successfully', 201);
  } catch (err) {
    next(checkoutPackagingError(err, req.id));
  }
};

const getOrders = async (req, res, next) => {
  try {
    const { page, limit, status, orderShippingStatus, search, productId } = req.query;
    const isAdminSession = hasOrderAdminAccess(req.user);
    logger.debug('OrderController.getOrders: request', {
      requestId: req.id,
      userId: req.user?.id,
      isAdminSession,
      page,
      limit,
      hasSearch: Boolean(search && String(search).trim()),
      status: status || null,
      orderShippingStatus: orderShippingStatus || null,
      hasProductId: Boolean(productId),
    });
    const result = await OrderService.getOrders(req.user.id, isAdminSession, page, limit, { status, orderShippingStatus, search, productId });
    return paginated(res, result.rows, result.count, page, limit, 'Success', { counts: result.counts || {} });
  } catch (err) {
    logger.error('OrderController.getOrders: failed', {
      requestId: req.id,
      userId: req.user?.id,
      message: err.message,
      name: err.name,
      code: err.code,
      statusCode: err.statusCode,
    });
    next(err);
  }
};

const requestGuestOrderClaim = async (req, res, next) => {
  try {
    const result = await OrderService.requestGuestOrderClaim(req.user.id);
    return success(res, result, result.message);
  } catch (err) {
    next(err);
  }
};

const claimGuestOrders = async (req, res, next) => {
  try {
    const result = await OrderService.claimGuestOrders(req.user.id, req.validated.token);
    return success(res, result, `${result.linkedCount} guest order${result.linkedCount === 1 ? '' : 's'} linked to your account.`);
  } catch (err) {
    next(err);
  }
};

const getOrderById = async (req, res, next) => {
  try {
    const isAdminSession = hasOrderAdminAccess(req.user);
    const guestSessionId = req.headers['x-session-id'] || req.cookies?.sessionId || null;
    if (!req.user && !isAdminSession && !isGuestSessionId(guestSessionId)) {
      throw new AppError('UNAUTHORIZED', 401, 'A valid guest checkout session is required to view this order');
    }
    const order = await OrderService.getOrderById(req.params.id, req.user?.id || null, isAdminSession, guestSessionId);
    return success(res, order);
  } catch (err) {
    next(err);
  }
};

const updateContactEmail = async (req, res, next) => {
  try {
    const order = await OrderService.updateContactEmail(req.params.id, req.validated.email);
    return success(res, order, 'Guest email updated');
  } catch (err) {
    next(err);
  }
};

const updateDetails = async (req, res, next) => {
  try {
    const order = await OrderService.updateOrderDetails(req.params.id, req.validated, req.user.id);
    return success(res, order, 'Order updated');
  } catch (err) {
    next(err);
  }
};

const getFulfillmentTracking = async (req, res, next) => {
  try {
    const isAdminSession = hasOrderAdminAccess(req.user);
    const tracking = await OrderService.getFulfillmentTracking(req.params.id, req.user.id, isAdminSession);
    return success(res, tracking);
  } catch (err) {
    next(err);
  }
};

const updateStatus = async (req, res, next) => {
  try {
    if (!hasOrderAdminAccess(req.user)) {
      throw new AppError('FORBIDDEN', 403, 'You do not have permission to update order status');
    }
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const { status, cancellationReason } = req.validated;
    const order = await OrderService.updateStatus(req.params.id, status, req.user.id, auditContext, cancellationReason);
    return success(res, order, 'Order status updated');
  } catch (err) {
    next(err);
  }
};

const cancelOrder = async (req, res, next) => {
  try {
    const guestSessionId = req.headers['x-session-id'] || req.cookies?.sessionId || null;
    if (!req.user && !isGuestSessionId(guestSessionId)) {
      throw new AppError('UNAUTHORIZED', 401, 'A valid guest checkout session is required to cancel this order');
    }
    const order = await OrderService.cancelOrder(req.params.id, req.user?.id || null, req.validated, guestSessionId);
    return success(res, order, 'Order cancelled');
  } catch (err) {
    next(err);
  }
};

const refundOrder = async (req, res, next) => {
  try {
    const isAdmin = hasOrderAdminAccess(req.user);
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const order = await OrderService.refundOrder(req.params.id, req.user.id, isAdmin, auditContext);
    req._auditAction = 'STATUS_CHANGE';
    req._auditChanges = { status: 'refunded' };
    return success(res, order, 'Order refunded successfully');
  } catch (err) {
    next(err);
  }
};

const createFulfillment = async (req, res, next) => {
  try {
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const fulfillment = await OrderService.createFulfillment(req.params.id, req.validated, req.user.id, auditContext);
    const shipments = fulfillment?.fulfillment?.shipments || fulfillment?.shipments || [];
    const states = shipments.map((shipment) => shipment.providerState).filter(Boolean);
    const message = states.includes('failed')
      ? 'Shipment saved, but carrier booking failed. Review the shipment error and retry if appropriate.'
      : states.some((state) => ['pending', 'retrying'].includes(state))
        ? 'Shipment saved. Carrier booking is still pending; check the shipment status before taking action.'
        : 'Shipment created and carrier booking completed.';
    return success(res, fulfillment, message, 201);
  } catch (err) {
    next(err);
  }
};

const updateFulfillmentStatus = async (req, res, next) => {
  try {
    const result = await OrderService.updateFulfillmentStatus(
      req.params.id,
      req.params.fulfillmentId,
      req.validated.status,
      req.user.id,
      { ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl }
    );
    return success(res, result, 'Shipment status updated successfully');
  } catch (err) {
    next(err);
  }
};

const updateShipmentStatus = async (req, res, next) => {
  try {
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const result = await OrderService.updateShipmentStatus(
      req.params.id,
      req.params.shipmentId,
      req.validated,
      req.user.id,
      auditContext
    );
    return success(res, result, 'Shipment updated successfully');
  } catch (err) {
    next(err);
  }
};

const createReturnRequest = async (req, res, next) => {
  try {
    const isAdmin = hasOrderAdminAccess(req.user);
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const result = await OrderService.createReturnRequest(req.params.id, req.validated, req.user.id, isAdmin, auditContext);
    return success(res, result, 'Return request created', 201);
  } catch (err) {
    next(err);
  }
};

const createReplacementRequest = async (req, res, next) => {
  try {
    const isAdmin = hasOrderAdminAccess(req.user);
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const result = await OrderService.createReplacementRequest(req.params.id, req.validated, req.user.id, isAdmin, auditContext);
    return success(res, result, 'Replacement request created', 201);
  } catch (err) {
    next(err);
  }
};

const updatePutBackStatus = async (req, res, next) => {
  try {
    const isAdmin = hasOrderAdminAccess(req.user);
    if (!isAdmin) {
      throw new AppError('FORBIDDEN', 403, 'You do not have permission to update return/replacement status');
    }
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const result = await OrderService.updatePutBackStatus(
      req.params.id,
      req.params.returnId,
      req.validated.status,
      req.user.id,
      isAdmin,
      auditContext
    );
    return success(res, result, 'Return/replacement status updated');
  } catch (err) {
    next(err);
  }
};

const processRefund = async (req, res, next) => {
  try {
    const isAdmin = hasOrderAdminAccess(req.user);
    const auditContext = { userId: req.user?.id, ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const result = await OrderService.processRefund(req.params.id, req.validated, req.user.id, isAdmin, auditContext);
    req._auditAction = 'STATUS_CHANGE';
    req._auditChanges = { status: result.status, amount: result.amount, providerRefundId: result.providerRefundId || null };
    const message = result.status === 'refund_processing'
      ? 'Refund request accepted by the provider and is still processing.'
      : result.metadata?.refundMethod === 'offline'
        ? 'Offline refund recorded with the submitted transfer reference.'
        : 'Refund confirmed by the provider.';
    return success(res, result, message, 201);
  } catch (err) {
    next(err);
  }
};

const addNote = async (req, res, next) => {
  try {
    if (!hasOrderAdminAccess(req.user)) {
      throw new AppError('FORBIDDEN', 403, 'You do not have permission to add notes to orders');
    }
    const auditContext = { ip: req.ip, userAgent: req.get('User-Agent'), method: req.method, path: req.originalUrl };
    const event = await OrderService.addNote(req.params.id, req.validated.note, req.user.id, auditContext);
    return success(res, event, 'Note added to order history', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  placeOrder,
  requestGuestOrderClaim,
  claimGuestOrders,
  getOrders,
  getOrderById,
  updateContactEmail,
  updateDetails,
  getFulfillmentTracking,
  updateStatus,
  cancelOrder,
  refundOrder,
  createFulfillment,
  updateFulfillmentStatus,
  updateShipmentStatus,
  createReturnRequest,
  createReplacementRequest,
  updatePutBackStatus,
  processRefund,
  addNote,
};
