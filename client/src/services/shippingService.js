import api from './api';

const calculateShipping = (data, signal) => api.post('/shipping/calculate', data, { signal });
const checkServiceability = (data) => api.post('/shipping/check-serviceability', data);

export {
  calculateShipping,
  checkServiceability,
};
