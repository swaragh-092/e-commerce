import { useEffect, useState } from 'react';
import api from '../../services/api';

export const adminSupport = `/${import.meta.env.VITE_ADMIN_ROUTE_PREFIX || 'admin'}/support`;
export const support = '/support';
export const supportGet = (path, params) => api.get(path, { params }).then(({ data }) => data.data);
export const supportWrite = (method, path, value) => api[method](path, value).then(({ data }) => data.data);
export const supportError = error => error.response?.data?.error?.message || 'Support is temporarily unavailable. Please try again.';
export const threadUrl = id => `/help/requests/${id}`;
export const statusLabels = { open: 'Open', waiting: 'Waiting on customer', resolved: 'Resolved' };

export function useSupportResource(load) {
  const [result, setResult] = useState({ data: null, error: '' });
  useEffect(() => {
    let current = true;
    if (!load) return undefined;
    setResult({ data: null, error: '' });
    load().then(data => {
      if (current) setResult({ data, error: '' });
    }, error => {
      if (current) setResult({ data: null, error: supportError(error) });
    });
    return () => { current = false; };
  }, [load]);
  return result;
}
