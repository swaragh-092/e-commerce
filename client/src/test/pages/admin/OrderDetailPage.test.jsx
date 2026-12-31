import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OrderDetailPage from '../../../pages/admin/OrderDetailPage';
import { getOrderById, processRefund, updateOrderStatus } from '../../../services/adminService';
vi.mock('../../../services/adminService', () => ({ getOrderById: vi.fn(), processRefund: vi.fn(), updateOrderStatus: vi.fn(), getShippingProviders: vi.fn().mockResolvedValue({ data: { data: [] } }) }));
vi.mock('../../../services/settingsService', () => ({ getSettingsGroup: vi.fn().mockResolvedValue({}) }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../../../hooks/useSettings', () => ({ useFeature: () => false, useCurrency: () => ({ formatPrice: value => `₹${value}` }) }));
const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify, confirm: vi.fn() }) }));
vi.mock('../../../components/admin/StaffAssignment', () => ({ default: () => null }));
const base = {
  id: 'order', orderNumber: 'ORD-TEST', status: 'cancelled', orderShippingStatus: 'delivered',
  total: 100, paymentMethod: 'stripe', Payment: { status: 'payment_expired' },
  shippingAddressSnapshot: { fullName: 'Customer', addressLine1: 'Main Street' },
  items: [{ id: 'item', quantity: 1, unitPrice: 100, total: 100, productName: 'Product' }],
  fulfillments: [], shipments: [], returns: [], history: [],
};
const mount = () => render(<MemoryRouter initialEntries={['/admin/orders/order']}><Routes><Route path="/admin/orders/:id" element={<OrderDetailPage />} /></Routes></MemoryRouter>);
beforeEach(() => { vi.clearAllMocks(); getOrderById.mockResolvedValue({ data: { data: base } }); });
describe('admin order status and editing', () => {
  it('distinguishes variants sharing a SKU and requires a fresh confirmation after quantity changes', async () => {
    getOrderById.mockResolvedValue({ data: { data: {
      ...base, status: 'ready_for_shipment', orderShippingStatus: 'not_shipped',
      Payment: { status: 'paid_online' },
      items: ['Red S', 'Black L'].map(optionLabel => ({
        ...base.items[0], id: optionLabel, snapshotName: 'Polo', snapshotSku: 'shared', variantInfo: { optionLabel },
      })),
    } } });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Create Shipment' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Create Shipment' }));
    const row = dialog.getByRole('row', { name: /Red S/ });
    expect(dialog.getByRole('row', { name: /Black L/ })).toBeInTheDocument();
    const confirmation = dialog.getByRole('checkbox', { name: /Packed weight verified/ });
    fireEvent.click(confirmation);
    expect(confirmation).toBeChecked();
    fireEvent.change(within(row).getByRole('spinbutton'), { target: { value: '0' } });
    expect(confirmation).not.toBeChecked();
    expect(dialog.getByRole('button', { name: /^(Book Courier|Create Shipment)$/ })).toBeDisabled();
  });
  it('keeps cancelled orders locked and clearly labels conflicting lifecycle and shipping records', async () => {
    mount();
    expect(await screen.findByRole('button', { name: 'Edit Order' })).toBeDisabled();
    expect(screen.getByText('Order: Cancelled')).toBeInTheDocument();
    expect(screen.getByText('Delivery: Delivered')).toBeInTheDocument();
    expect(screen.getByText(/item-level fulfillment records do not confirm/)).toBeInTheDocument();
    expect(screen.getByText('Main Street')).toBeInTheDocument();
    expect(screen.queryByText('Out for delivery')).not.toBeInTheDocument();
  });
  it('explains why an item held by a failed booking is unavailable for a new shipment', async () => {
    getOrderById.mockResolvedValue({ data: { data: {
      ...base,
      status: 'ready_for_shipment',
      Payment: { status: 'paid_online' },
      orderShippingStatus: 'not_shipped',
      items: [{
        ...base.items[0], snapshotName: 'Test shirt',
        shipmentItems: [{ quantity: 1, shipment: { status: 'created', providerState: 'failed' } }],
      }],
    } } });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Create Shipment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create Shipment' });
    const row = within(dialog).getByRole('row', { name: /Test shirt/ });
    expect(row).toHaveTextContent('Held by a failed carrier booking');
    expect(within(row).getByRole('cell', { name: '0' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^(Book Courier|Create Shipment)$/ })).toBeDisabled();
  });
  it('allows editing an eligible order without changing its payment or total', async () => {
    getOrderById.mockResolvedValue({ data: { data: { ...base, status: 'confirmed', orderShippingStatus: 'not_shipped' } } });
    mount();
    const edit = await screen.findByRole('button', { name: 'Edit Order' });
    expect(edit).toBeEnabled();
    fireEvent.click(edit);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Edit Order ORD-TEST');
  });
  it('requires a customer-facing reason before an admin can cancel an order', async () => {
    const cancellationReason = 'The item is no longer available.';
    getOrderById.mockResolvedValue({ data: { data: { ...base, status: 'confirmed', orderShippingStatus: 'not_shipped' } } });
    updateOrderStatus.mockResolvedValue({
      data: { data: { ...base, statusHistory: [{ statusGroup: 'order', toStatus: 'cancelled', metadata: { cancellationReason } }] } },
    });

    mount();
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Cancelled' }));
    const save = screen.getByRole('button', { name: 'Save Status' });
    const field = screen.getByRole('textbox', { name: 'Cancellation reason' });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: '   ' } });
    expect(save).toBeDisabled();
    expect(updateOrderStatus).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: `  ${cancellationReason}  ` } });
    fireEvent.click(save);
    expect(updateOrderStatus).toHaveBeenCalledWith('order', 'cancelled', cancellationReason);
    expect(await screen.findByText(cancellationReason, { selector: 'p' })).toBeInTheDocument();
  });
  it('refreshes and blocks another submission after an ambiguous refund error', async () => {
    const returnedItem = { id: 'returned-item', quantity: 1, orderItem: { ...base.items[0], snapshotName: 'Product' } };
    const order = {
      ...base,
      status: 'processing',
      Payment: { status: 'paid_online', amount: 100 },
      returns: [
        { id: 'return-1', type: 'return', status: 'pickup_completed', reason: 'First return', items: [returnedItem] },
        { id: 'return-2', type: 'return', status: 'pickup_completed', reason: 'Other return', items: [returnedItem] },
      ],
    };
    getOrderById.mockResolvedValueOnce({ data: { data: order } }).mockResolvedValueOnce({
      data: { data: { ...order, refunds: [{ id: 'pending-local-reference', returnId: 'return-1', amount: 25, status: 'refund_processing' }] } },
    });
    processRefund.mockRejectedValueOnce(new Error('Gateway did not respond.'));

    mount();
    const [firstRefund] = await screen.findAllByRole('button', { name: 'Issue refund' });
    fireEvent.click(firstRefund);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue refund' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(processRefund).toHaveBeenCalledTimes(1);
    expect(processRefund).toHaveBeenCalledWith('order', { returnId: 'return-1', amount: 100, reason: 'First return' });
    expect(getOrderById).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Refund processing' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Issue refund' })).toBeDisabled();
    expect(screen.getByText(/pending-local-reference/)).toBeInTheDocument();
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/Gateway did not respond.*Check the order’s refund status before trying again/), 'error');
  });
});
