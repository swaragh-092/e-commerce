import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { HelmetProvider } from 'react-helmet-async';
import { Routes } from 'react-router-dom';
import AppProviders from '../src/AppProviders';
import { LoadingFallback } from '../src/routes/RouteGuards';
import { storefrontRoutes } from '../src/storefront/StorefrontRoutes';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HelmetProvider>
      <AppProviders>
        <Suspense fallback={<LoadingFallback />}>
          <Routes>{storefrontRoutes}</Routes>
        </Suspense>
      </AppProviders>
    </HelmetProvider>
  </StrictMode>,
);
