import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { SettingsProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { WishlistProvider } from './context/WishlistContext';
import { CategoryProvider } from './context/CategoryContext';
import { BrandProvider } from './context/BrandContext';
import { NotificationProvider } from './context/NotificationContext';
import AppErrorBoundary from './components/common/AppErrorBoundary';
import AuthRedirectListener from './components/common/AuthRedirectListener';

export default function AppProviders({ children, admin }) {
  return (
    <AppErrorBoundary>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SettingsProvider admin={admin}>
          <NotificationProvider>
            <AuthProvider>
              <CartProvider>
                <CategoryProvider>
                  <BrandProvider>
                    <WishlistProvider>
                      <AuthRedirectListener />
                      {children}
                    </WishlistProvider>
                  </BrandProvider>
                </CategoryProvider>
              </CartProvider>
            </AuthProvider>
          </NotificationProvider>
        </SettingsProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  );
}
