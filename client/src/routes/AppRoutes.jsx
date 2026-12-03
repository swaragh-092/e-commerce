import { Suspense } from 'react';
import { Routes } from 'react-router-dom';
import { storefrontRoutes } from '../storefront/StorefrontRoutes';
import { adminRoutes } from './AdminRoutes';
import { LoadingFallback } from './RouteGuards';

export default function AppRoutes() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <Routes>
        {storefrontRoutes}
        {adminRoutes}
      </Routes>
    </Suspense>
  );
}
