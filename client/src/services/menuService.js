import api from './api';

const MenuService = {
  getPublicMenu: async (location, params) => {
    const response = await api.get(`/menus/public/${location}`, { params });
    return response.data;
  },

  getPublicMenuBySlug: async (slug, params) => {
    const response = await api.get(`/menus/slug/public/${encodeURIComponent(slug)}`, { params });
    return response.data;
  },

  getPublicMenuChildren: async (menuId, itemId, params) => {
    const response = await api.get(`/menus/public/${encodeURIComponent(menuId)}/items/${encodeURIComponent(itemId)}/children`, { params });
    return response.data;
  },

  adminGetMenus: async (params) => {
    const response = await api.get('/menus', { params });
    return response.data;
  },

  adminGetMenuById: async (id) => {
    const response = await api.get(`/menus/${id}`);
    return response.data;
  },

  adminCreateMenu: async (data) => {
    const response = await api.post('/menus', data);
    return response.data;
  },

  adminUpdateMenu: async (id, data) => {
    const response = await api.put(`/menus/${id}`, data);
    return response.data;
  },

  adminDeleteMenu: async (id) => {
    const response = await api.delete(`/menus/${id}`);
    return response.data;
  },

  adminCreateMenuItem: async (menuId, data) => {
    const response = await api.post(`/menus/${menuId}/items`, data);
    return response.data;
  },

  adminUpdateMenuItem: async (menuId, itemId, data) => {
    const response = await api.put(`/menus/${menuId}/items/${itemId}`, data);
    return response.data;
  },

  adminDeleteMenuItem: async (menuId, itemId) => {
    const response = await api.delete(`/menus/${menuId}/items/${itemId}`);
    return response.data;
  },
 
  adminBulkDeleteMenuItems: async (menuId, itemIds) => {
    const response = await api.delete(`/menus/${menuId}/items`, { data: { itemIds } });
    return response.data;
  },


  adminReorderMenuItems: async (menuId, items) => {
    const response = await api.put(`/menus/${menuId}/items/reorder`, { items });
    return response.data;
  },
  adminReorderMenus: async (menus) => {
    const response = await api.put('/menus/reorder', { menus });
    return response.data;
  },
  adminMoveMenuItems: async (itemIds, targetMenuId) => {
    const response = await api.put('/menus/move', { itemIds, targetMenuId });
    return response.data;
  },
  adminRestoreMenu: async (id) => {
    const response = await api.post(`/menus/${id}/restore`);
    return response.data;
  },
  adminRestoreMenuItem: async (menuId, itemId) => {
    const response = await api.post(`/menus/${menuId}/items/${itemId}/restore`);
    return response.data;
  },
};




export default MenuService;
