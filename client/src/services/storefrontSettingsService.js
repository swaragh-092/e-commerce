import api from './api';

export const getPublicSettings = async () => {
  const response = await api.get('/settings/public');
  return response.data.data;
};

export const getPublicSettingsGroup = async (groupName) => {
  const response = await api.get(`/settings/public/${groupName}`);
  return response.data.data;
};

/**
 * Returns the fully resolved feature map for the current APP_MODE.
 * Mode-core features always override DB settings.
 * Response shape: { mode: 'ecommerce' | 'catalog', features: { pricing: bool, cart: bool, ... } }
 */
export const getFeatures = async () => {
  const response = await api.get('/settings/features');
  return response.data.data; // { mode, features }
};
