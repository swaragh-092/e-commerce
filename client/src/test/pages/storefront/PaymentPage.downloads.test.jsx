import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import PaymentPage from '../../../pages/storefront/PaymentPage';
import api from '../../../services/api';
import { checkoutPayments } from '../../../services/paymentService';

const fetchCart = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/useCart', () => ({ useCart: () => ({ fetchCart }) }));
vi.mock('../../../hooks/useSettings', () => ({ useSettings: () => ({ settings: {} }) }));
vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const download = {
  id: 'order-1', userId: null, guestEmail: 'buyer@example.com',
  status: 'pending_payment', Payment: { status: 'payment_pending' },
  shippingAddressSnapshot: { digital: true, downloadOnly: true },
};

function openReturn(order, query) {
  api.get.mockResolvedValue({ data: { data: order } });
  render(
    <MemoryRouter initialEntries={[`/payment/order-1?${query}`]}>
      <Routes>
        <Route path="/payment/:orderId" element={<PaymentPage />} />
        <Route path="/payment/success" element={<div>Confirmation</div>} />
        <Route path="/payment/failure" element={<div>Payment failed</div>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ data: { data: { success: true } } });
});

it('starts a guest file payment without asking for an account or a gift card', async () => {
  const payments = checkoutPayments({ guest: true, hasDownloads: true });
  await payments.createOrder(download.id);
  expect(api.post).toHaveBeenCalledWith('/digital-downloads/guest/orders/order-1/payment');
});

it('keeps guest gift-card payments on their own route', async () => {
  const payments = checkoutPayments({ guest: true, hasDownloads: true, giftCard: true });
  await payments.createOrder(download.id);
  expect(api.post).toHaveBeenCalledWith('/gift-cards/guest-payment', { orderId: download.id });
});

it.each([
  [null, '/digital-downloads/guest/orders/order-1/verify'],
  ['customer', '/payments/verify/order-1'],
])('verifies the Stripe return using the order owner (%s)', async (userId, endpoint) => {
  openReturn({ ...download, userId, paymentMethod: 'stripe' }, 'provider=stripe&session_id=cs_test');
  expect(await screen.findByText('Confirmation')).toBeVisible();
  expect(api.post).toHaveBeenCalledExactlyOnceWith(endpoint, { provider: 'stripe', session_id: 'cs_test' });
});

it('verifies a mixed guest cart and keeps a failed payment out of confirmation', async () => {
  api.post.mockResolvedValueOnce({ data: { data: { success: false, status: 'failed' } } });
  openReturn({
    ...download, paymentMethod: 'cashfree', shippingAddressSnapshot: {},
    items: [{ unlimitedStock: true }, { unlimitedStock: false }],
  }, 'provider=cashfree');
  expect(await screen.findByText('Payment failed')).toBeVisible();
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/digital-downloads/guest/orders/order-1/verify', { provider: 'cashfree' });
});
