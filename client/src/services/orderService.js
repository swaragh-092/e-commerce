import api from './api';

const confirmationFiles = (orderId, isGuest) =>
  `/digital-downloads/${isGuest ? 'guest' : 'buyer'}/orders/${orderId}/files`;

/**
 * Service for managing customer-facing order operations.
 */
export const orderService = {
  /**
   * Fetch paginated list of current user's orders.
   */
  getMyOrders: async (params = {}) => {
    const response = await api.get('/orders', { params });
    return response.data;
  },

  requestGuestOrderClaim: async () => {
    const response = await api.post('/orders/guest-orders/claim/request');
    return response.data;
  },

  getConfirmationDownloads: async (orderId, isGuest, signal) => {
    const response = await api.get(confirmationFiles(orderId, isGuest), { signal });
    return response.data.data;
  },

  downloadConfirmationFile: async (orderId, orderItemId, isGuest) => {
    const response = await api.post(`${confirmationFiles(orderId, isGuest)}/${orderItemId}`, undefined, { responseType: 'blob' });
    return response.data;
  },

  requestGuestDownloadLink: async (orderId) => {
    const response = await api.post(`/digital-downloads/guest/orders/${orderId}/request`);
    return response.data.data;
  },

  claimGuestOrders: async (token) => {
    const response = await api.post('/orders/guest-orders/claim', { token });
    return response.data;
  },

  /**
   * Fetch details for a specific order.
   */
  getMyOrderById: async (id) => {
    if (!id) throw new TypeError('orderService.getMyOrderById: Invalid id');
    const response = await api.get(`/orders/${id}`);
    return response.data.data;
  },

  /**
   * Fetch tracking information for an order.
   */
  getMyOrderTracking: async (id) => {
    if (!id) throw new TypeError('orderService.getMyOrderTracking: Invalid id');
    const response = await api.get(`/orders/${id}/tracking`);
    return response.data.data;
  },

  /**
   * Cancel an order.
   */
  cancelOrder: async (id, data) => {
    if (!id) throw new TypeError('orderService.cancelOrder: Invalid id');
    const response = await api.post(`/orders/${id}/cancel`, data);
    return response.data;
  },

  createReturnRequest: async (id, data) => {
    if (!id) throw new TypeError('orderService.createReturnRequest: Invalid id');
    const response = await api.post(`/orders/${id}/returns`, data);
    return response.data.data;
  },

  createReplacementRequest: async (id, data) => {
    if (!id) throw new TypeError('orderService.createReplacementRequest: Invalid id');
    const response = await api.post(`/orders/${id}/replacements`, data);
    return response.data.data;
  },

  /**
   * Create a new order (Checkout).
   */
  placeOrder: async (data) => {
    if (!data) throw new Error('orderService.placeOrder: missing order data');
    const response = await api.post('/orders', data, {
      headers: data.idempotencyKey || data.checkoutSessionId
        ? { 'Idempotency-Key': data.idempotencyKey || data.checkoutSessionId }
        : undefined,
    });
    return response.data.data;
  }
};
