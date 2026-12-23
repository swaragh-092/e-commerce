import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { SettingsContext } from '../../../context/ThemeContext';
import SupportLink from '../../../components/support/SupportLink';
import { HelpPage } from '../../../pages/storefront/SupportPage';
import { SupportSettings } from '../../../pages/admin/SupportAdminPage';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));

const config = {
  enabled: true, orders: true, enquiry: false, downloads: true, giftCards: true,
  policies: [{ title: 'Store terms', slug: 'terms' }], title: 'Contact our team', intro: '', guest: true, footer: true, account: true, order: true,
  faqs: [{ question: 'Shipping?', answer: 'See your account.' }],
  topics: [{ id: 'other', label: 'General help', enabled: true }],
};
const response = data => ({ data: { data } });

function view(path = '/help', user = null) {
  return render(<MemoryRouter initialEntries={[path]}>
    <AuthContext.Provider value={{ user }}><HelpPage /></AuthContext.Provider>
  </MemoryRouter>);
}

beforeEach(() => vi.resetAllMocks());

describe('Customer support', () => {
  it('renders the footer Help link with the default CSS variable color', async () => {
    api.get.mockResolvedValue(response(config));
    render(<MemoryRouter>
      <SettingsContext.Provider value={{ settings: {}, features: { customerSupport: true } }}>
        <SupportLink placement="footer" sx={{ color: 'var(--store-color-text-muted, #7a7e81)' }} />
      </SettingsContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Help', exact: true })).toHaveAttribute('href', '/help');
  });

  it('uses Ecommerce self-service and preselects an order from order details', async () => {
    api.get.mockResolvedValue(response(config));
    view('/help?order=order-from-details', { id: 'customer' });
    expect(await screen.findByRole('heading', { name: 'Get help with this order' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Track an order/ })).toHaveAttribute('href', '/account/orders/order-from-details');
    expect(screen.getByRole('link', { name: 'Gift card help' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Find and link a guest purchase' })).toHaveAttribute('href', '/orders');
    expect(screen.getByRole('link', { name: 'Store terms' })).toHaveAttribute('href', '/p/terms');
    expect(screen.getByRole('region', { name: 'FAQ answers' })).toHaveAttribute('tabindex', '0');
  });

  it('keeps general guest intake available in Catalog and hides Ecommerce options', async () => {
    api.get.mockResolvedValue(response({ ...config, orders: false, enquiry: true }));
    view();
    expect(await screen.findByRole('heading', { name: 'Send a support request' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Email address' })).toBeVisible();
    expect(screen.getByRole('link', { name: /make an enquiry/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Track an order/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Gift card help' })).toBeNull();
  });

  it('moves focus to the request form from the mobile shortcut', async () => {
    api.get.mockResolvedValue(response(config));
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Start a request' }));
    expect(screen.getByRole('region', { name: 'Contact support' })).toHaveFocus();
  });

  it('offers existing requests when intake is paused', async () => {
    api.get.mockResolvedValue(response({ ...config, enabled: false }));
    view();
    expect(await screen.findByRole('heading', { name: 'Contact our team' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open an existing support request' })).toHaveAttribute('href', '/help/access');
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
  });

  it('removes a topic on save and preserves the Active switch on other topics', async () => {
    const topics = [
      ...config.topics,
      { id: 'orders', label: 'Order help', enabled: true },
      { id: 'temporary', label: 'Temporary help', enabled: true },
    ];
    api.get.mockResolvedValue(response({ ...config, topics }));
    api.put.mockImplementation((_path, value) => Promise.resolve(response(value)));
    render(<SupportSettings />);
    await screen.findByRole('button', { name: 'Remove topic 3' });
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Active' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove topic 3' }));
    expect(screen.queryByDisplayValue('Temporary help')).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save support settings' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringMatching(/settings$/),
      expect.objectContaining({ topics: [topics[0], { ...topics[1], enabled: false }] })));
  });

  it('saves Help copy and placement controls through Support Settings', async () => {
    const { title, intro, guest, footer, account, order, faqs, topics } = config;
    const settings = { title, intro, guest, footer, account, order, faqs, topics };
    api.get.mockResolvedValue(response(settings));
    api.put.mockImplementation((_path, value) => Promise.resolve(response(value)));
    render(<SupportSettings />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Help title' }), { target: { value: 'Need help?' } });
    fireEvent.click(screen.getByLabelText('Show Help in the footer'));
    fireEvent.click(screen.getByRole('button', { name: 'Save support settings' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringMatching(/\/support\/settings$/),
      { ...settings, title: 'Need help?', footer: false }));
    expect(await screen.findByText('Support settings saved.')).toBeVisible();
  });
});
