import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Alert, AlertTitle, Box, CircularProgress } from '@mui/material';
import { useFeatureVisible, useFeaturesResolved } from '../hooks/useSettings';

export const LoadingFallback = () => (
  <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
    <CircularProgress />
  </Box>
);

/**
 * Redirects to /products if a feature is disabled in the current mode.
 * Use this to guard storefront routes that don't apply in catalog mode.
 * Waits for the resolved feature map before redirecting so a deep link is not
 * bounced while server state is still loading.
 */
export const FeatureRoute = ({ feature, surface = 'storefront', redirectTo = '/products' }) => {
  const { search } = useLocation();
  const featuresResolved = useFeaturesResolved();
  const enabled = useFeatureVisible(feature, surface);
  if (!featuresResolved) return <LoadingFallback />;
  if (enabled) return <Outlet />;
  if (surface === 'storefront' && window.parent !== window && new URLSearchParams(search).get('previewMode') === '1') {
    const label = feature === 'cart' ? 'Cart' : feature.charAt(0).toUpperCase() + feature.slice(1);
    return <Box sx={{ p: { xs: 2, sm: 4 } }}>
      <Alert severity="info" variant="outlined" sx={{ maxWidth: 480, mx: 'auto' }}>
        <AlertTitle>{label} preview unavailable</AlertTitle>
        {label} is disabled on this storefront. You can still edit its design settings.
      </Alert>
    </Box>;
  }
  return <Navigate to={redirectTo} replace />;
};
