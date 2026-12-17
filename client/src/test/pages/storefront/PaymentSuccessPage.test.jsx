import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PaymentSuccessPage from '../../../pages/storefront/PaymentSuccessPage';

const mocks = vi.hoisted(() => ({
  getMyOrderById: vi.fn(),
  requestGuestDownloadLink: vi.fn(),
  fetchCart: vi.fn(),
}));
const { getMyOrderById, fetchCart } = mocks;

vi.mock('../../../services/orderService', () => ({
  orderService: {
    getMyOrderById: mocks.getMyOrderById,
    requestGuestDownloadLink: mocks.requestGuestDownloadLink,
  },
}));

vi.mock('../../../hooks/useCart', () => ({
  useCart: () => ({ fetchCart: mocks.fetchCart }),
}));

const renderPage = (initialEntry = '/payment/success') => render(
  <MemoryRouter initialEntries={[initialEntry]}>
    <PaymentSuccessPage />
  </MemoryRouter>
);

describe('PaymentSuccessPage', () => {
  beforeEach(() => {
    getMyOrderById.mockReset();
    fetchCart.mockReset();
    mocks.requestGuestDownloadLink.mockReset();
  });

  it('does not claim success without an order id', () => {
    renderPage();

    expect(screen.queryByText('Order Placed!')).not.toBeInTheDocument();
    expect(screen.getByText(/order reference is missing/i)).toBeInTheDocument();
    expect(getMyOrderById).not.toHaveBeenCalled();
  });

  it('shows an error when the order cannot be verified', async () => {
    getMyOrderById.mockRejectedValue(new Error('not found'));

    renderPage('/payment/success?orderId=order-1');

    await waitFor(() => expect(screen.getByText(/could not verify this order/i)).toBeInTheDocument());
    expect(screen.queryByText('Order Placed!')).not.toBeInTheDocument();
  });

  it('shows a pending state until an online payment is settled', async () => {
    getMyOrderById.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'ORD-1',
      status: 'pending_payment',
      paymentMethod: 'razorpay',
      Payment: { status: 'pending' },
    });

    renderPage('/payment/success?orderId=order-1');

    await waitFor(() => expect(screen.getByText(/payment is still being confirmed/i)).toBeInTheDocument());
    expect(screen.queryByText('Order Placed!')).not.toBeInTheDocument();
  });

  it('shows success only for the verified settled order', async () => {
    getMyOrderById.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'ORD-1',
      status: 'processing',
      paymentMethod: 'razorpay',
      Payment: { status: 'paid_online' },
    });

    renderPage('/payment/success?orderId=order-1');

    await waitFor(() => expect(screen.getByText('Order Placed!')).toBeInTheDocument());
    expect(screen.getByText(/payment successful/i)).toBeInTheDocument();
  });

  it('explains a captured payment on a cancelled order without calling it a successful order', async () => {
    getMyOrderById.mockResolvedValue({
      id: 'order-1', orderNumber: 'ORD-1', status: 'cancelled', paymentMethod: 'razorpay',
      Payment: { status: 'paid_online' },
    });

    renderPage('/payment/success?orderId=order-1');

    await waitFor(() => expect(screen.getByText(/payment received for a cancelled order/i)).toBeInTheDocument());
    expect(screen.getByText(/remains cancelled and will not be shipped/i)).toBeInTheDocument();
    expect(screen.queryByText('Order Placed!')).not.toBeInTheDocument();
  });

  const paidDownload = {
    orderNumber: 'ORD-1',
    status: 'closed',
    paymentMethod: 'razorpay',
    Payment: { status: 'paid_online' },
    shippingAddressSnapshot: { downloadOnly: true },
  };

  it('links signed-in buyers to their account downloads after payment', async () => {
    getMyOrderById.mockResolvedValue({ ...paidDownload, userId: 'buyer' });
    renderPage('/payment/success?orderId=order-1');
    expect(await screen.findByRole('link', { name: 'Open My Account Downloads' })).toHaveAttribute('href', '/account');
    expect(screen.queryByText('Preparing items')).not.toBeInTheDocument();
  });

  it('lets a paid guest request the link on the confirmation page', async () => {
    getMyOrderById.mockResolvedValue({ ...paidDownload, userId: null, guestEmail: 'guest@example.test' });
    mocks.requestGuestDownloadLink.mockResolvedValue({ message: 'Download link requested. Check your email.' });
    renderPage('/payment/success?orderId=order-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Request a download link' }));
    expect(await screen.findByText('Download link requested. Check your email.')).toBeInTheDocument();
    expect(mocks.requestGuestDownloadLink).toHaveBeenCalledWith('order-1');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('links to guest recovery when a confirmation request fails', async () => {
    getMyOrderById.mockResolvedValue({
      ...paidDownload, userId: null, guestEmail: 'guest@example.test',
    });
    mocks.requestGuestDownloadLink.mockRejectedValue(new Error('Session expired'));
    renderPage('/payment/success?orderId=order-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Request a download link' }));
    expect(await screen.findByRole('link', { name: 'Open Guest downloads' })).toHaveAttribute('href', '/downloads');
  });
});
