import api from './api';

export const validateCoupon = (codeOrPayload, subtotal) => {
  const payload = typeof codeOrPayload === 'object'
    ? codeOrPayload
    : { code: codeOrPayload, subtotal };
  return api.post('/coupons/validate', payload);
};
export const getPublicCoupons = () => api.get('/coupons/public');
export const getEligibleCoupons = (payload = {}) => api.post('/coupons/eligible', payload);
