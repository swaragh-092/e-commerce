import api from './api';

/** Creates a provider payment order/session. */
export const createPaymentOrder = (orderId) =>
  api.post('/payments/create-order', { orderId });

/** Verifies provider payment status/signature. */
export const verifyPayment = (orderId, paymentData = {}) =>
  api.post(`/payments/verify/${orderId}`, paymentData);

/** Reports an aborted/failed payment so the order leaves limbo. */
export const markPaymentFailed = (orderId, data = {}) =>
  api.post(`/payments/fail/${orderId}`, data);

/** Admin: fetch configured payment gateways. */
export const getPaymentGateways = () => api.get('/payments/gateways');

export const verifySavedRazorpay = () => api.post('/payments/gateways/razorpay/verify');

/** Admin: configure provider credentials. */
export const configurePaymentGateway = (gatewayId, payload) =>
  api.post(`/payments/gateways/${gatewayId}/configure`, payload);

export const getBankOffers = (gatewayId) => api.get(`/payments/gateways/${gatewayId}/bank-offers`);

export const saveBankOffer = (gatewayId, offer) => api.put(`/payments/gateways/${gatewayId}/bank-offers`, offer);

export const confirmBankOfferReviewRefund = (orderId) => api.post(`/payments/bank-offer-review/${orderId}/confirm-refund`);

const paymentService = {
  createOrder: createPaymentOrder,
  createGuestGiftPayment: (orderId) => api.post('/gift-cards/guest-payment', { orderId }),
  verifyGuestGiftPayment: (orderId, data) => api.post(`/gift-cards/guest-verify/${orderId}`, data),
  verifyPayment,
  markFailed: markPaymentFailed,
  getGateways: getPaymentGateways,
  configureGateway: configurePaymentGateway,
};

const guestDownloadPayments = {
  createOrder: (id) => api.post(`/digital-downloads/guest/orders/${id}/payment`),
  verifyPayment: (id, data) => api.post(`/digital-downloads/guest/orders/${id}/verify`, data),
};

export const checkoutPayments = ({ guest, giftCard, hasDownloads }) => {
  if (!guest) return paymentService;
  if (giftCard) return {
    createOrder: paymentService.createGuestGiftPayment,
    verifyPayment: paymentService.verifyGuestGiftPayment,
  };
  return hasDownloads ? guestDownloadPayments : paymentService;
};

export default paymentService;
