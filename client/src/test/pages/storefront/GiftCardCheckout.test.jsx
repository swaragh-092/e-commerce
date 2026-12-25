import { webcrypto } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { CartContext } from '../../../context/CartContext';
import { SettingsContext } from '../../../context/ThemeContext';
import { NotificationProvider } from '../../../context/NotificationContext';
import CheckoutPage from '../../../pages/storefront/CheckoutPage';
import PaymentPage from '../../../pages/storefront/PaymentPage';
import StorefrontFooter from '../../../components/layout/StorefrontFooter';
import GiftCardBreakdown from '../../../components/gift-cards/GiftCardBreakdown';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../utils/loadPaymentScript', () => ({ default: async () => window.Razorpay }));
vi.mock('../../../services/userService', () => ({ userService: { getAddresses: async () => [] } }));

const code = 'ABCDE1234'.repeat(4);
const response = data => ({ data: { data } });
const context = {
  features: { checkout: true, guestCheckout: true, cart: true, payments: true, pricing: true, showPrice: true, giftCards: false },
  visibility: { storefront: { cart: true, checkout: true, payments: true, pricing: true } },
  settings: { general: { currency: 'INR' }, payments: { defaultMethod: 'stripe', stripeEnabled: true } },
};
let checkout;
const open = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Razorpay', class {
    constructor(options) { checkout = options; }
    open = open;
  });
});
afterEach(() => vi.unstubAllGlobals());

function renderCheckout({ guest = true, available = 50025, splitPaymentAvailable = true } = {}) {
  const user = guest ? null : { id: 'buyer', email: 'customer@example.org' };
  const cart = { items: [{ id: 'item', quantity: 1, product: { id: 'product', price: 800, name: 'Item', requiresShipping: false } }] };
  const order = {
    id: 'test-order', total: '800.00', giftCardAmountPaise: Math.min(80000, available),
    userId: user?.id || null, paymentMethod: 'razorpay', status: 'pending_payment',
  };
  api.get.mockImplementation(async url => response(url.startsWith('/orders/') ? order :
    { enabled: false, redeemable: true, splitPaymentAvailable }));
  api.post.mockImplementation(async url => {
    if (url === '/gift-cards/balance') return response({ available, suffix: '1234' });
    if (url === '/orders') return response({ order });
    if (url.includes('verify')) return response({ success: true });
    return response({ id: 'order_gateway', keyId: 'test', provider: 'razorpay', amount: 80000 - available, currency: 'INR' });
  });
  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <SettingsContext.Provider value={context}>
        <AuthContext.Provider value={{ user }}>
          <CartContext.Provider value={{ cart, fetchCart: vi.fn(), clearCart: vi.fn() }}>
            <NotificationProvider>
              <Routes>
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/payment/:orderId" element={<PaymentPage />} />
                <Route path="/payment/success" element={<div>Confirmation</div>} />
              </Routes>
            </NotificationProvider>
          </CartContext.Provider>
        </AuthContext.Provider>
      </SettingsContext.Provider>
    </MemoryRouter>
  );
  if (guest) fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'guest@example.org' } });
}

async function apply() {
  fireEvent.change(await screen.findByLabelText('Gift card code'), { target: { value: ' ' + code.toLowerCase() + ' ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply gift card' }));
  await screen.findByText('Gift card ending in 1234');
  expect(api.post).toHaveBeenCalledWith('/gift-cards/balance', { code });
  expect(document.body).not.toHaveTextContent(code);
}

it('applies a full balance with sales paused and no split gateway, without opening Razorpay', async () => {
  renderCheckout({ available: 90000, splitPaymentAvailable: false });
  await apply();
  expect(screen.getByText(/Card balance after purchase/)).toHaveTextContent('100.00');
  fireEvent.click(screen.getByRole('button', { name: 'Pay with gift card' }));
  expect(await screen.findByText('Confirmation')).toBeVisible();
  expect(api.post).toHaveBeenCalledWith('/orders', expect.objectContaining({
    guestEmail: 'guest@example.org', giftCardCode: code, paymentMethod: 'razorpay',
  }), expect.any(Object));
  expect(api.post.mock.calls.map(([url]) => url)).toEqual(['/analytics/events/checkout-started', '/gift-cards/balance', '/orders']);
  expect(open).not.toHaveBeenCalled();
  expect(JSON.stringify(sessionStorage)).not.toContain(code);
});

it('blocks an unavailable split payment and restores the previous method on removal', async () => {
  renderCheckout({ splitPaymentAvailable: false });
  await apply();
  expect(screen.getByText(/Razorpay is unavailable/)).toBeVisible();
  expect(screen.getByRole('button', { name: /Pay .*299.75/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove gift card' }));
  expect(screen.getByRole('radio', { name: /Stripe/ })).toBeChecked();
  expect(screen.getByLabelText('Gift card code')).toHaveValue('');
});

it.each([true, false])('reserves once and retries the exact online remainder for guest=%s', async guest => {
  renderCheckout({ guest });
  await apply();
  expect(screen.getByText('Remaining to pay')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Pay .*299.75/ }));
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  expect(checkout.amount).toBe(29975);
  expect(api.post).toHaveBeenCalledWith(guest ? '/gift-cards/guest-payment' : '/payments/create-order', { orderId: 'test-order' });
  expect(screen.getByText(/Gift card reserved/)).toHaveTextContent('500.25');
  await act(async () => checkout.modal.ondismiss());
  fireEvent.click(screen.getByRole('button', { name: 'Try payment again' }));
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
  const verification = { razorpay_order_id: 'order_gateway', razorpay_payment_id: 'pay_test', razorpay_signature: 'example' };
  await act(async () => checkout.handler(verification));
  expect(api.post).toHaveBeenCalledWith(guest ? '/gift-cards/guest-verify/test-order' : '/payments/verify/test-order', verification);
  expect(api.post.mock.calls.filter(([url]) => url === '/orders')).toHaveLength(1);
  expect(await screen.findByText('Confirmation')).toBeVisible();
});

it('shows an existing card link once, honors the configured label and hides it when checkout is hidden', async () => {
  api.get.mockResolvedValue(response({ enabled: false, redeemable: true }));
  const settings = { footer: { links: [{ label: 'My gifts', url: '/gift-cards' }, { label: 'Old gifts', url: '/gift-cards' }] } };
  const footer = value => <MemoryRouter><SettingsContext.Provider value={{ ...value, settings }}>
    <StorefrontFooter />
  </SettingsContext.Provider></MemoryRouter>;
  const { rerender } = render(footer(context));
  expect(await screen.findByRole('link', { name: 'My gifts' })).toHaveAttribute('href', '/gift-cards');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  rerender(footer({ ...context, visibility: { storefront: { checkout: false } } }));
  expect(screen.queryByRole('link')).toBeNull();
});

it('shows the released hold separately from a late gateway capture', () => {
  render(<GiftCardBreakdown order={{ status: 'cancelled', total: '800.00', giftCardAmountPaise: 50025,
    Payment: { status: 'paid_online', metadata: { lateSettlement: true } } }} />);
  expect(screen.getByText(/Gift card released/)).toHaveTextContent('500.25');
  expect(screen.getByText(/Razorpay/)).toHaveTextContent('299.75');
});
