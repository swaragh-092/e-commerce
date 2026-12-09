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
  orderService.cancelOrder.mockResolvedValue({});
});

describe('Storefront order cancellation', () => {
  it('lets a staff member cancel their own eligible order', async () => {
    mount(staff);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Cancellation reason' }));
    fireEvent.click(await screen.findByRole('option', { name: 'I changed my mind' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));

    expect(orderService.cancelOrder).toHaveBeenCalledWith(order.id, { reason: 'changed_mind', reasonDetails: '' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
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
