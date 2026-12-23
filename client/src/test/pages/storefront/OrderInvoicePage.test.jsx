import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { SettingsContext } from '../../../context/ThemeContext';
import AdminOrderInvoicePage from '../../../pages/admin/OrderInvoicePage';
import StorefrontOrderInvoicePage from '../../../pages/storefront/OrderInvoicePage';
import { getOrderById } from '../../../services/adminService';
import { orderService } from '../../../services/orderService';

vi.mock('../../../services/adminService', () => ({ getOrderById: vi.fn() }));
vi.mock('../../../services/orderService', () => ({ orderService: { getMyOrderById: vi.fn() } }));

const packSize = (value) => ({
  attribute: { id: 'size', name: 'Pack size', unit: 'g' },
  value: { id: `size-${value}`, value },
});
const rawVariant = { mediaId: null, heightCm: null, reservedQty: 0, weightGrams: null };
const order = {
  id: 'order', status: 'confirmed', subtotal: 300, total: 300,
  items: [
    { id: 'file', snapshotName: 'E-book', quantity: 1, unlimitedStock: true, snapshotPrice: 0, total: 0, variantInfo: { unit: 'pc' } },
    { id: 'snapshot', snapshotName: 'Seeds', snapshotSku: 'SEEDS-25', quantity: 1, snapshotPrice: 100, total: 100,
      variantInfo: { ...rawVariant, options: [packSize('25')] }, variantOptions: [packSize('50')] },
    { id: 'legacy', snapshotName: 'Legacy seeds', snapshotSku: 'SEEDS-100', quantity: 1, snapshotPrice: 100, total: 100,
      variantInfo: rawVariant, variantOptions: [packSize('100')] },
    { id: 'missing', snapshotName: 'Archived seeds', snapshotSku: 'SEEDS-OLD', quantity: 1, snapshotPrice: 100, total: 100,
      variantInfo: rawVariant },
  ],
};

it.each([
  { route: '/account/orders', Invoice: StorefrontOrderInvoicePage, payment: 'Cash on Delivery' },
  { route: '/admin/orders', Invoice: AdminOrderInvoicePage, payment: 'Stripe' },
])('prints the payment method and readable item details on $route invoices', async ({ route, Invoice, payment }) => {
  orderService.getMyOrderById.mockResolvedValue({ ...order, paymentMethod: 'cod' });
  getOrderById.mockResolvedValue({ data: { data: { ...order, Payment: { provider: 'stripe' } } } });
  const { container } = render(
    <SettingsContext.Provider value={{ settings: {}, features: { orders: true }, visibility: { storefront: { orders: true } } }}>
      <MemoryRouter initialEntries={[`${route}/order/invoice`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes><Route path={`${route}/:id/invoice`} element={<Invoice />} /></Routes>
      </MemoryRouter>
    </SettingsContext.Provider>,
  );

  await screen.findByText('Payment method');
  const invoice = within(container.querySelector('#printable-invoice'));
  expect(invoice.getByText(payment)).toBeVisible();
  expect(invoice.getByText('Digital download')).toBeVisible();
  expect(invoice.getByText('Shipped To')).toBeVisible();
  expect(invoice.queryByText(/1 pc|\/ pc/)).not.toBeInTheDocument();
  expect(invoice.getByText('Pack size: 25g')).toBeVisible();
  expect(invoice.getByText('Pack size: 100g')).toBeVisible();
  expect(invoice.getByText('SKU: SEEDS-OLD')).toBeVisible();
  expect(invoice.queryByText(/Pack size: 50g|mediaId|heightCm|reservedQty|weightGrams|\[object Object\]/)).not.toBeInTheDocument();
});
