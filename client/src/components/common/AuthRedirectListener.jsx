import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

/**
 * Listens for the global `auth:unauthorized` event (fired by the Axios
 * interceptor when refresh fails) and redirects to /login, preserving
 * the page the user was on so they land back there after re-authenticating.
 *
 * Must be rendered inside <BrowserRouter>.
 */
const AuthRedirectListener = () => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const handleUnauthorized = (event) => {
      // Don't redirect if already on login/register/auth pages
      const authPaths = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/verify-email-change', '/admin/login', '/admin/forgot-password', '/admin/reset-password'];
      if (authPaths.some((p) => location.pathname.startsWith(p))) return;
      const admin = location.pathname.startsWith('/admin');
      // The initial profile request also returns 401 for a regular guest.
      if (!admin && event.detail?.hadSession === false) return;

      navigate(admin ? '/admin/login' : '/login', {
        state: { from: location, message: 'Your session has expired. Please log in again.', sessionExpired: true },
        replace: true,
      });
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [navigate, location]);

  return null;
};

export default AuthRedirectListener;
