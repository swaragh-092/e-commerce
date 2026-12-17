import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AnalyticsPage from '../../../pages/admin/AnalyticsPage';
import { getAovTrend, getOrderStatusReport, getCatalogOverview, getTopProducts, getProductFunnel } from '../../../services/adminService';

const actor = vi.hoisted(() => ({ mode: 'catalog', orders: false, id: 'staff-1', orderPermission: true, analytics: true }));
vi.mock('../../../hooks/useSettings', () => ({
  useSettings: () => ({ mode: actor.mode, features: { analytics: actor.analytics, orders: actor.orders, coupons: true } }),
  useCurrency: () => ({ formatPrice: (value) => `$${value}` }),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: actor.id }, hasPermission: (permission) => permission !== 'orders.read' || actor.orderPermission }) }));
vi.mock('../../../services/adminService', async (original) => {
  const service = await original();
  return Object.fromEntries(Object.keys(service).map((key) => [key, vi.fn().mockResolvedValue({ data: { data: [] } })]));
});

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  Object.assign(actor, { mode: 'catalog', orders: false, id: 'staff-1', orderPermission: true, analytics: true });
  getCatalogOverview.mockResolvedValue({ data: { data: { visits: 12, sessions: 4, productViews: 8, trackingAvailable: true,
    topViews: [{ id: 'p1', name: 'Apples', views: 8 }], trafficSources: [], campaigns: [], trend: [] } } });
});

describe('Analytics in Catalog mode', () => {
  it('loads traffic reports without calling sales APIs', async () => {
    render(<AnalyticsPage />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Apples')).toBeInTheDocument();
    expect(getCatalogOverview).toHaveBeenCalledWith({ period: '30d' });
    expect(getTopProducts).not.toHaveBeenCalled();
    expect(screen.queryByText('Top Selling Products')).not.toBeInTheDocument();
  });

  it('saves hidden cards and columns, restores them, and isolates staff preferences', async () => {
    const view = render(<AnalyticsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Apples');
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sessions', exact: true }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Most viewed products: Views' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Sessions', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Views', exact: true })).not.toBeInTheDocument();
    view.unmount();
    const restored = render(<AnalyticsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Apples');
    expect(screen.queryByText('Sessions', { exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Sessions', { exact: true })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Views', exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Sessions', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    restored.unmount();
    actor.id = 'staff-2'; render(<AnalyticsPage />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Sessions', { exact: true })).toBeInTheDocument();
  });

  it('uses traffic-only reports for staff without order permission in Ecommerce too', async () => {
    Object.assign(actor, { mode: 'ecommerce', orders: true, orderPermission: false });
    render(<AnalyticsPage />, { wrapper: MemoryRouter });
    await screen.findByText('Apples');
    expect(getTopProducts).not.toHaveBeenCalled();
  });

  it('does not fetch when Analytics is disabled', () => {
    actor.analytics = false; render(<AnalyticsPage />, { wrapper: MemoryRouter });
    expect(screen.getByText('Analytics is disabled in Platform Features.')).toBeInTheDocument();
    expect(getCatalogOverview).not.toHaveBeenCalled();
  });

  it('shows a retry action when the report fails to load', async () => {
    getCatalogOverview.mockRejectedValueOnce(new Error('Network error'));
    render(<AnalyticsPage />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load analytics.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Apples')).toBeInTheDocument();
  });

  it('customizes conversion columns without fetching reports from other tabs', async () => {
    Object.assign(actor, { mode: 'ecommerce', orders: true });
    getProductFunnel.mockResolvedValue({ data: { data: [{ productId: 'p1', name: 'Apples', views: 8, addToCart: 2, purchased: 1 }] } });
    render(<MemoryRouter initialEntries={['/?report=conversion']}><AnalyticsPage /></MemoryRouter>);
    await screen.findByText('Apples');
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Product funnel: Views' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Top Selling Products' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Views', exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Compare to previous period/ }));
    await waitFor(() => expect(getProductFunnel).toHaveBeenCalledWith(expect.objectContaining({ compare: true })));
    expect(getTopProducts).not.toHaveBeenCalled();
    expect(getCatalogOverview).not.toHaveBeenCalled();
  });

  it('requests the AOV trend for the selected report dates and shows readable statuses', async () => {
    Object.assign(actor, { mode: 'ecommerce', orders: true });
    getOrderStatusReport.mockResolvedValue({ data: { data: [{ orderStatus: 'ready_for_shipment', paymentStatus: 'pending_cod', orders: 1, orderValue: 100 }] } });
    render(<AnalyticsPage />, { wrapper: ({ children }) => <MemoryRouter initialEntries={['?report=sales&period=7d']}>{children}</MemoryRouter> });
    expect(await screen.findByText('Ready For Shipment')).toBeInTheDocument();
    expect(screen.getByText('Pending cash on delivery')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Trend interval' }));
    fireEvent.click(screen.getByRole('option', { name: 'Daily' }));
    await waitFor(() => expect(getAovTrend).toHaveBeenLastCalledWith({ period: '7d', interval: 'daily' }));
  });
});
