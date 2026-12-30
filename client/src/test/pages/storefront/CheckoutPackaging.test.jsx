import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { CartContext } from '../../../context/CartContext';
import { SettingsContext } from '../../../context/ThemeContext';
import { NotificationProvider } from '../../../context/NotificationContext';
import CheckoutPage from '../../../pages/storefront/CheckoutPage';

vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../services/api', () => ({ default: { post: async () => ({ data: { data: {} } }), get: async () => ({ data: { data: {} } }) } }));
vi.mock('../../../hooks/useShippingQuote', () => ({
  useShippingQuote: () => ({ error: { response: { status: 400, data: { error: {
    code: 'MISSING_PRODUCT_MEASUREMENTS', message: 'Internal error', details: { cartItemIds: ['blocked', 'stale'] },
  } } } } }),
}));

it('names only blocked items still in the cart and offers a way back', async () => {
  const cart = { items: ['blocked', 'ok'].map(id => ({
    id, quantity: 1, product: { id, name: id + ' product', price: 100, requiresShipping: true },
  })) };
  const settings = {
    features: { checkout: true, guestCheckout: true, cart: true, payments: true, pricing: true },
    visibility: { storefront: { cart: true, checkout: true, payments: true, pricing: true } },
    settings: { general: { currency: 'INR' }, payments: {} },
  };
  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <SettingsContext.Provider value={settings}>
        <AuthContext.Provider value={{ user: null }}>
          <CartContext.Provider value={{ cart, fetchCart: vi.fn() }}>
            <NotificationProvider>
              <Routes>
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/cart" element={<div>Cart opened</div>} />
              </Routes>
            </NotificationProvider>
          </CartContext.Provider>
        </AuthContext.Provider>
      </SettingsContext.Provider>
    </MemoryRouter>
  );
  const warning = screen.getByText(/We can’t ship the following/);
  expect(warning.textContent).toContain('blocked product');
  expect(warning.textContent).not.toMatch(/ok product|stale|Internal error/);
  fireEvent.click(screen.getByRole('button', { name: 'Review cart' }));
  await screen.findByText('Cart opened');
});
