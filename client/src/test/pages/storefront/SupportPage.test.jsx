import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { SettingsContext } from '../../../context/ThemeContext';
import StorefrontFooter from '../../../components/layout/StorefrontFooter';
import { FooterStyleEditor } from '../../../components/admin/settings/CardStyleEditors';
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
  it('lets Store Designer customize and reset Support without changing the other footer links', async () => {
    api.get.mockResolvedValue(response(config));
    const onChange = vi.fn();
    const footer = { links: [{ label: 'Shop', url: '/products' }] };
    render(<SettingsContext.Provider value={{ settings: {}, features: { customerSupport: true } }}>
      <FooterStyleEditor value={footer} onChange={onChange} />
    </SettingsContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Support' }));
    expect(screen.getByDisplayValue('/help')).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue('Support'), { target: { value: 'Support team' } });
    expect(onChange).toHaveBeenLastCalledWith({ links: [...footer.links, { label: 'Support team', url: '/help' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Support link' }));
    expect(onChange).toHaveBeenLastCalledWith(footer);
    expect(screen.getByDisplayValue('Support')).toBeInTheDocument();
  });

  it('keeps a customized support link in its configured Quick Links position', async () => {
    api.get.mockResolvedValue(response(config));
    const footer = { links: [
      { label: 'Contact support', url: '/help' },
      { label: 'Shop', url: '/products' },
      { label: 'Help', url: '/help' },
    ] };
    render(<MemoryRouter>
      <SettingsContext.Provider value={{ settings: { footer }, features: { customerSupport: true } }}>
        <StorefrontFooter />
      </SettingsContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/help');
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual(['Contact support', 'Shop']);
  });

  it.each([
    ['the feature is off', false, {}, config],
    ['the footer is off', true, { enabled: false }, config],
    ['Quick Links are hidden', true, { showLinks: false }, config],
    ['support intake is off', true, {}, { ...config, enabled: false }],
    ['the footer placement is off', true, {}, { ...config, footer: false }],
  ])('hides even a configured support link when %s', async (_, customerSupport, options, supportConfig) => {
    api.get.mockResolvedValue(response(supportConfig));
    const footer = { ...options, links: [{ label: 'Support', url: '/help' }] };
    await act(async () => {
      render(<MemoryRouter>
        <SettingsContext.Provider value={{ settings: { footer }, features: { customerSupport } }}>
          <StorefrontFooter />
        </SettingsContext.Provider>
      </MemoryRouter>);
    });
    expect(screen.queryByRole('link', { name: 'Support' })).toBeNull();
    if (!customerSupport || options.enabled === false || options.showLinks === false) expect(api.get).not.toHaveBeenCalled();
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
    fireEvent.click(screen.getByLabelText('Show Support in the footer'));
    fireEvent.click(screen.getByRole('button', { name: 'Save support settings' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.stringMatching(/\/support\/settings$/),
      { ...settings, title: 'Need help?', footer: false }));
    expect(await screen.findByText('Support settings saved.')).toBeVisible();
  });
});
