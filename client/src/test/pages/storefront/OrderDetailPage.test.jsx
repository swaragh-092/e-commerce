import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import OrderDetailPage from '../../../pages/storefront/OrderDetailPage';
import { orderService } from '../../../services/orderService';
import { hasPermission } from '../../../utils/permissions';

vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../hooks/useSettings', () => ({
  useCurrency: () => ({ formatPrice: (amount) => String(amount) }),
  useFeatureVisible: () => true,
  useFeaturesResolved: () => true,
  useSettings: () => ({ settings: {} }),
}));
vi.mock('../../../services/orderService', () => ({
  orderService: {
    getMyOrderById: vi.fn(),
    getMyOrderTracking: vi.fn(),
    getConfirmationDownloads: vi.fn(),
    cancelOrder: vi.fn(),
  },
}));

const staff = { id: 'staff', role: 'admin' };
const customer = { id: 'customer', role: 'customer' };
const order = {
  id: 'order',
  orderNumber: 'ORD-TEST',
  userId: staff.id,
  status: 'confirmed',
  orderShippingStatus: 'not_shipped',
  paymentMethod: 'cod',
  Payment: { status: 'pending_cod' },
  items: [],
  total: 100,
};

const mount = (user, orderData = order) => {
  orderService.getMyOrderById.mockResolvedValue(orderData);
  render(
    <AuthContext.Provider value={{ user, hasPermission: (permission) => hasPermission(user, permission) }}>
      <MemoryRouter initialEntries={['/account/orders/order']}>
        <Routes>
          <Route path="/account/orders/:id" element={<OrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  orderService.getMyOrderTracking.mockResolvedValue(null);
});

describe('Purchased downloads', () => {
  const purchase = {
    ...order, userId: customer.id, status: 'closed', paymentMethod: 'razorpay',
    Payment: { status: 'paid_online' }, shippingAddressSnapshot: { digital: true, downloadOnly: true },
    items: [{ id: 'file', snapshotName: 'Workbook', unlimitedStock: true, quantity: 1, total: 100 }],
  };
  beforeEach(() => {
    orderService.getConfirmationDownloads.mockResolvedValue([{ orderItemId: 'file', filename: 'workbook.pdf' }]);
  });

  it('opens paid files without shipment panels or returns', async () => {
    mount(customer, purchase);
    expect(await screen.findByRole('button', { name: 'Download workbook.pdf' })).toBeEnabled();
    expect(screen.getByText('Workbook')).toBeInTheDocument();
    expect(screen.queryByText(/shipping address|product tracking|return or replacement|delivery summary/i)).not.toBeInTheDocument();
  });

  it('keeps tracking for the physical part of a mixed order', async () => {
    mount(customer, {
      ...purchase, status: 'processing', shippingAddressSnapshot: { fullName: 'Buyer' },
      items: [...purchase.items, { id: 'paper', snapshotName: 'Printed copy', quantity: 2, total: 150 }],
    });
    expect(await screen.findByRole('button', { name: 'Download workbook.pdf' })).toBeEnabled();
    expect(screen.getByText('0 of 1 delivered')).toBeInTheDocument();
    expect(screen.getByText('Shipping address')).toBeInTheDocument();
    expect(screen.getAllByText('Workbook')).toHaveLength(1);
  });

  it('does not request access after a full refund', async () => {
    mount(customer, { ...purchase, Payment: { status: 'refunded' } });
    expect(await screen.findByText('Downloads are unavailable for this order.')).toBeInTheDocument();
    expect(orderService.getConfirmationDownloads).not.toHaveBeenCalled();
  });
});

describe('Storefront order cancellation', () => {
  it('lets a staff member cancel their own eligible order', async () => {
    orderService.cancelOrder.mockResolvedValue({ data: {
      status: 'cancelled',
      statusHistory: [{ statusGroup: 'order', toStatus: 'cancelled', metadata: { cancellationReason: 'I changed my mind' } }],
    } });
    mount(staff);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Cancellation reason' }));
    fireEvent.click(await screen.findByRole('option', { name: 'I changed my mind' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));

    expect(orderService.cancelOrder).toHaveBeenCalledWith(order.id, { reason: 'changed_mind', reasonDetails: '' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.getByText('I changed my mind')).toBeInTheDocument();
  });

  it('shows the saved cancellation reason when the customer opens a cancelled order', async () => {
    const cancellationReason = 'The item is no longer available.';
    mount(customer, {
      ...order,
      userId: customer.id,
      status: 'cancelled',
      statusHistory: [
        { statusGroup: 'shipment', toStatus: 'cancelled', metadata: { cancellationReason: 'Carrier cancelled the shipment.' } },
        { statusGroup: 'order', toStatus: 'cancelled', metadata: { cancellationReason } },
      ],
    });

    const reason = await screen.findByText(cancellationReason);
    expect(reason.closest('[role="alert"]')).toHaveTextContent('Cancellation reason');
    expect(screen.queryByText('Carrier cancelled the shipment.')).not.toBeInTheDocument();
  });

  it('opens older cancelled orders without a saved reason', async () => {
    mount(customer, { ...order, userId: customer.id, status: 'cancelled' });
    expect(await screen.findAllByText('Cancelled')).not.toHaveLength(0);
    expect(screen.queryByText('Cancellation reason')).not.toBeInTheDocument();
  });

  it('shows cancellation for a customer viewing their own eligible order', async () => {
    mount(customer, { ...order, userId: customer.id, status: 'processing' });
    expect(await screen.findByRole('button', { name: 'Cancel order' })).toBeEnabled();
  });

  it('hides cancellation when staff view someone else’s order', async () => {
    mount(staff, { ...order, userId: customer.id });
    await screen.findByRole('button', { name: 'Invoice' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('hides cancellation when the owner’s order is ready for shipment', async () => {
    mount(staff, { ...order, status: 'ready_for_shipment' });
    await screen.findByRole('button', { name: 'Invoice' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });
});
