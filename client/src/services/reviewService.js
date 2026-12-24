import api from './api';

const reviewsPath = (slug) => `/products/${encodeURIComponent(slug)}/reviews`;
const adminPath = `/${import.meta.env.VITE_ADMIN_ROUTE_PREFIX || 'admin'}/reviews`;

export const reviewImageUrl = ({ slug, reviewId, id, audience, thumbnail = false }) => {
  const base = audience === 'staff' ? `${adminPath}/${reviewId}`
    : `${reviewsPath(slug)}${audience === 'owner' ? '/mine' : ''}`;
  return `${api.defaults.baseURL.replace(/\/$/, '')}${base}/images/${id}${thumbnail ? '?size=thumbnail' : ''}`;
};

export const reviewService = {
  list: async (slug, params) => {
    const response = await api.get(`/products/${slug}/reviews`, { params });
    return response.data;
  },

  getMyReview: async (slug) => {
    const response = await api.get(`/products/${slug}/reviews/mine`);
    return response.data.data;
  },

  removeMine: async (slug, id, options) => {
    const response = await api.delete(`${reviewsPath(slug)}/mine/${encodeURIComponent(id)}`, options);
    return response.data.data;
  },

  create: async (slug, reviewData) => {
    const response = await api.post(`/products/${slug}/reviews`, reviewData);
    return response.data.data;
  },

  getEligibility: async (slug, options) => {
    const response = await api.get(`${reviewsPath(slug)}/eligibility`, options);
    return response.data.data;
  },

  listUploads: async (slug, options) => {
    const response = await api.get(`${reviewsPath(slug)}/uploads`, options);
    return response.data.data;
  },

  uploadImage: async (slug, id, file, options) => {
    const form = new FormData();
    form.append('file', file);
    const response = await api.put(`${reviewsPath(slug)}/uploads/${id}`, form, {
      timeout: file.type.startsWith('video/') ? 300_000 : 60_000,
      ...options,
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data.data;
  },

  discardImage: (slug, id, options) => api.delete(`${reviewsPath(slug)}/uploads/${id}`, options),

  moderateImage: async (reviewId, imageId, status) => {
    const response = await api.put(`${adminPath}/${reviewId}/images/${imageId}/moderate`, { status });
    return response.data.data;
  },

  moderate: async (id, status) => {
    const response = await api.put(`${adminPath}/${id}/moderate`, { status });
    return response.data.data;
  },

  remove: async (id) => {
    const response = await api.delete(`${adminPath}/${id}`);
    return response.data;
  }
};
