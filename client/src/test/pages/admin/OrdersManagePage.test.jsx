import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import OrdersManagePage from '../../../pages/admin/OrdersManagePage';
import { getAllOrders, updateOrderStatus } from '../../../services/adminService';

vi.mock('../../../services/adminService', () => ({
  confirmCodPayment: vi.fn(),
  getAllOrders: vi.fn(),
  updateOrderStatus: vi.fn(),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../../../hooks/useSettings', () => ({ useCurrency: () => ({ formatPrice: String }) }));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../../components/admin/ResponsiveDataGrid', () => ({
  default: ({ rows, columns }) => rows.map((row) => (
    <div key={row.id}>{columns.find((column) => column.field === 'status').renderCell({ row })}</div>
  )),
}));

it('requires a reason when cancelling from the orders list', async () => {
  const order = { id: 'order', orderNumber: 'ORD-TEST', status: 'confirmed', total: 100 };
  getAllOrders.mockResolvedValue({ data: { data: { rows: [order] } } });
  updateOrderStatus.mockResolvedValue({});
  render(<ThemeProvider theme={createTheme()}><MemoryRouter><OrdersManagePage /></MemoryRouter></ThemeProvider>);

  fireEvent.mouseDown(await screen.findByRole('combobox', { name: `Status for order ${order.orderNumber}` }));
  fireEvent.click(await screen.findByRole('option', { name: 'Cancelled' }));
  const dialog = await screen.findByRole('dialog', { name: `Cancel order ${order.orderNumber}` });
  const confirm = within(dialog).getByRole('button', { name: 'Cancel order' });
  expect(confirm).toBeDisabled();
  expect(updateOrderStatus).not.toHaveBeenCalled();

  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Cancellation reason' }), {
    target: { value: '  The item is unavailable.  ' },
  });
  fireEvent.click(confirm);
  expect(updateOrderStatus).toHaveBeenCalledExactlyOnceWith(order.id, 'cancelled', 'The item is unavailable.');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
