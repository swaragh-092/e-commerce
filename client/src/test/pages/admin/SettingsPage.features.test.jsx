import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from '../../../pages/admin/SettingsPage';
import { SettingsContext } from '../../../context/ThemeContext';
import { updateSettings } from '../../../services/adminService';
import { getAllSettings } from '../../../services/settingsService';
import { PERMISSIONS } from '../../../utils/permissions';

const state = vi.hoisted(() => ({ features: {}, mode: 'catalog', denied: [], superAdmin: true }));
vi.mock('../../../components/admin/settings/MfaSecurityPanel', () => ({ default: () => <div>Dedicated security policy editor</div> }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: permission => !state.denied.includes(permission) }),
  useIsSuperAdmin: () => state.superAdmin,
}));
vi.mock('../../../hooks/useSettings', () => ({
  useMode: () => state.mode,
  useFeature: key => state.features[key] === true,
  useFeatureVisible: key => state.features[key] === true,
  useSettings: () => ({ features: state.features, settings: {}, visibility: { admin: { cart: true } } }),
}));
vi.mock('../../../services/settingsService', () => ({
  getAllSettings: vi.fn(async () => ({ general: { storeName: 'Test Shop', mode: 'catalog' }, sku: { prefix: 'CAT' }, features: { themes: false }, visibility: { adminCart: true } })),
  default: {},
}));
vi.mock('../../../services/adminService', () => ({
  updateSettings: vi.fn(async () => ({})), getEmailTemplates: vi.fn(async () => ({ data: { data: [] } })),
  updateEmailTemplate: vi.fn(), sendTestEmail: vi.fn(), sendTestNotification: vi.fn(),
}));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));
vi.mock('../../../components/common/MediaPicker', () => ({ default: () => null }));
vi.mock('../../../components/admin/settings/LiveStorefrontPreview', () => ({ default: () => null }));
vi.mock('../../../components/admin/settings/SettingsPreviewPanel', () => ({ default: () => null }));
vi.mock('../../../components/admin/settings/InventoryAlertSettingsPanel', () => ({ default: () => <div>Inventory alert configuration</div> }));
vi.mock('../../../components/admin/settings/CssVarsPanel', () => ({ default: () => null }));
vi.mock('../../../components/admin/settings/DigitalDownloadsSettings', () => ({ default: () => <div>Download policy controls</div> }));

const view = () => <MemoryRouter><SettingsContext.Provider value={{ features: state.features, refreshSettings: vi.fn() }}><SettingsPage /></SettingsContext.Provider></MemoryRouter>;
const openTab = name => fireEvent.click(screen.getByRole('tab', { name, exact: true }));
const designerLinks = () => Array.from(document.querySelectorAll('a[href^="/admin/store-designer"]'));

beforeEach(() => {
  vi.clearAllMocks();
  state.features = { themes: false, brands: false, blogs: false, newsletter: false, seo: false, productAssistant: false, apiBuilder: false, enquiry: true };
  state.mode = 'catalog'; state.denied = []; state.superAdmin = true;
});

describe('Settings follow platform features and permissions', () => {
  it('places Digital Downloads in Catalog settings', async () => {
    render(view());
    await screen.findByDisplayValue('Test Shop');
    expect(screen.queryByText('Digital Downloads', { exact: true })).not.toBeInTheDocument();

    openTab('Catalog');
    expect(screen.getByText('Digital Downloads', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Download policy controls')).toBeInTheDocument();
  });

  it('identifies the homepage count as published rather than draft sections', async () => {
    state.features = { ...state.features, themes: true };
    getAllSettings.mockResolvedValueOnce({ general: { storeName: 'Test Shop' }, homepage: { sections: Array.from({ length: 6 }, (_, id) => ({ id })) } });
    render(view());
    await screen.findByDisplayValue('Test Shop');
    openTab('Homepage');
    expect(screen.getByText('Published sections: 6')).toBeInTheDocument();
    expect(screen.getByText(/Store Designer may include unpublished draft changes/)).toBeInTheDocument();
  });

  it('excludes Store Designer layouts from Save All', async () => {
    getAllSettings.mockResolvedValueOnce({
      general: { storeName: 'Test Shop' },
      storefrontDesign: { home: { sections: [] } },
    });

    render(view());
    const name = await screen.findByDisplayValue('Test Shop');
    fireEvent.change(name, { target: { value: 'Updated Shop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save All' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    const [payload] = updateSettings.mock.calls[0];
    expect(payload).toContainEqual({ group: 'general', key: 'storeName', value: 'Updated Shop' });
    expect(payload).not.toContainEqual(expect.objectContaining({ group: 'storefrontDesign' }));
  });

  it('opens the independent security editor and excludes its policy from Save All', async () => {
    getAllSettings.mockResolvedValueOnce({ general: { storeName: 'Test Shop' }, auth: { mfaPolicy: {
      requireAdministrators: false, staffMode: 'optional', requiredRoleIds: [],
    } } });
    render(view());
    const name = await screen.findByDisplayValue('Test Shop');
    fireEvent.change(name, { target: { value: 'Updated Shop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save All' }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    expect(updateSettings.mock.calls[0][0]).not.toContainEqual(expect.objectContaining({ group: 'auth', key: 'mfaPolicy' }));
    openTab('Security');
    expect(screen.getByText('Dedicated security policy editor')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save All' })).not.toBeInTheDocument();
  });
  it('hides unavailable designer tabs and links while preserving catalogue settings', async () => {
    render(view());
    await screen.findByDisplayValue('Test Shop');
    for (const name of ['Branding', 'Homepage', 'Layout', 'SEO']) expect(screen.queryByRole('tab', { name, exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Newsletter signup on account forms')).not.toBeInTheDocument();
    expect(screen.queryByText('Live Storefront Preview')).not.toBeInTheDocument();
    expect(screen.queryByText('Mock Storefront Preview')).not.toBeInTheDocument();
    expect(designerLinks()).toHaveLength(0);
    openTab('Catalog');
    expect(screen.getByDisplayValue('CAT')).toBeInTheDocument();
    expect(screen.queryByText('Brands Page', { exact: true })).not.toBeInTheDocument();
    expect(designerLinks()).toHaveLength(0);
    openTab('Advanced');
    for (const title of ['AI Product Assistant', 'API Builder', 'SEO & Discovery']) expect(screen.queryByText(title, { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open CSS editor' })).not.toBeInTheDocument();
  });

  it('restores enabled links, filters optional page editors, and falls back when the active tab disappears', async () => {
    state.features = { ...state.features, themes: true };
    const { rerender } = render(view());
    await screen.findByDisplayValue('Test Shop');
    openTab('Branding');
    expect(screen.getByRole('link', { name: 'Edit global design' })).toBeInTheDocument();
    openTab('Layout');
    expect(screen.getByRole('link', { name: 'Edit header layout' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage published menu links' })).not.toBeInTheDocument();
    openTab('Catalog');
    expect(screen.getByRole('link', { name: 'Edit product page' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit brands page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit blog pages' })).not.toBeInTheDocument();
    state.features = { ...state.features, brands: true, blogs: true };
    rerender(view());
    expect(screen.getByRole('link', { name: 'Edit brands page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit blog pages' })).toBeInTheDocument();
    openTab('Branding');
    state.features = { ...state.features, themes: false };
    rerender(view());
    expect(screen.getByRole('tab', { name: 'Store', exact: true })).toHaveAttribute('aria-selected', 'true');
    expect(designerLinks()).toHaveLength(0);
  });

  it('does not advertise edit tools or platform controls without the required permissions', async () => {
    state.features = { ...state.features, themes: true, seo: true, apiBuilder: true };
    state.denied = [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.MENUS_READ]; state.superAdmin = false;
    render(view());
    await screen.findByDisplayValue('Test Shop');
    for (const name of ['Branding', 'Homepage', 'Layout']) expect(screen.queryByRole('tab', { name, exact: true })).not.toBeInTheDocument();
    openTab('SEO');
    expect(screen.queryByRole('link', { name: 'Platform Features' })).not.toBeInTheDocument();
    openTab('Advanced');
    expect(screen.queryByRole('link', { name: 'Platform Features' })).not.toBeInTheDocument();
    expect(designerLinks()).toHaveLength(0);
    openTab('Catalog');
    expect(screen.queryByText('Digital Downloads', { exact: true })).not.toBeInTheDocument();
  });

  it('removes checkout destinations when their capabilities are disabled', async () => {
    state.mode = 'ecommerce';
    state.features = { ...state.features, themes: true, cart: true, checkout: true, shipping: true, payments: true, orders: true };
    const { rerender } = render(view());
    await screen.findByDisplayValue('Test Shop');
    openTab('Checkout');
    expect(screen.getByRole('link', { name: 'Edit cart page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage shipping' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Gateway Manager/ })).toBeInTheDocument();
    state.features = { ...state.features, cart: false, shipping: false, payments: false };
    rerender(view());
    expect(screen.queryByRole('link', { name: 'Edit cart page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage shipping' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open Gateway Manager/ })).not.toBeInTheDocument();
  });

  it('keeps channel setup while removing recipient, acknowledgement and event sections from General Settings', async () => {
    getAllSettings.mockResolvedValueOnce({
      general: { storeName: 'Test Shop', mode: 'catalog' }, sku: { prefix: 'CAT' },
      features: { themes: false }, visibility: { adminCart: true },
      messaging: { emailEnabled: true, enquiryCustomerAcknowledgementEnabled: false,
        eventRecipientUserIds: { enquiries: [] }, notificationRules_enquiry_received: { version: 1, rules: [] } },
    });
    render(view());
    await screen.findByDisplayValue('Test Shop');
    openTab('Notifications');
    expect(screen.getByRole('textbox', { name: 'SMTP Host' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Enable Email Notifications' })).toBeChecked();
    expect(screen.queryByRole('link', { name: /Manage notifications/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Admin and staff email recipients')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Use default admin recipients' })).not.toBeInTheDocument();
    expect(screen.queryByText('Customer enquiry acknowledgement')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Email acknowledgement to customer' })).not.toBeInTheDocument();
    expect(screen.queryByText('Event notifications', { exact: true })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'SMTP Host' }), { target: { value: 'smtp.example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'SMS (Twilio)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable SMS Notifications' }));
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp (Twilio)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable WhatsApp Notifications' }));
    expect(screen.queryByText('Welcome', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('New Enquiry — Staff', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Order Placed', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Inventory alert configuration')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save All' }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    const payload = updateSettings.mock.calls[0][0];
    expect(payload).not.toContainEqual({ group: 'sku', key: 'prefix', value: 'CAT' });
    expect(payload).not.toContainEqual({ group: 'messaging', key: 'emailEnabled', value: true });
    expect(payload).toContainEqual({ group: 'messaging_credentials', key: 'smtp_host', value: 'smtp.example.test' });
    expect(payload).toContainEqual({ group: 'messaging', key: 'smsEnabled', value: true });
    expect(payload).toContainEqual({ group: 'messaging', key: 'whatsappEnabled', value: true });
    expect(payload.some(({ group, key }) => group === 'messaging' && (['eventRecipientUserIds', 'enquiryCustomerAcknowledgementEnabled'].includes(key) || key.startsWith('notificationRules_')))).toBe(false);
    expect(payload.some(({ group, key }) => ['features', 'visibility'].includes(group) || (group === 'general' && key === 'mode'))).toBe(false);
  });

  it('keeps inventory delivery controls available when inventory is enabled', async () => {
    state.features = { ...state.features, cart: true };
    render(view());
    await screen.findByDisplayValue('Test Shop');
    openTab('Notifications');
    expect(screen.getByText('Inventory alert configuration')).toBeInTheDocument();
  });
});
