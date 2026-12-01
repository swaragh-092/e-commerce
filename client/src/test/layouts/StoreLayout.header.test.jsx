import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  settings: {
    nav: {
      logoUrl: '/designer-logo.svg',
      logoText: 'Designer Store',
      logoMaxWidth: '220px',
      showStoreName: true,
      showMenu: true,
    },
    logo: { main: '/global-logo.svg' },
    theme: {},
    announcement: { enabled: false },
  },
  menuItems: [{ id: 'shop', label: 'Shop', url: '/products', targetType: 'page', placement: 'center' }],
  categories: [],
  authenticated: false,
}));

vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: state.settings, features: { pages: true } }),
  useFeature: () => true,
  useFeatureVisible: () => true,
  useCurrency: () => ({ formatPrice: () => '$0' }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({
  isAuthenticated: state.authenticated,
  logout: vi.fn(),
  hasAnyPermission: (permissions) => state.authenticated && permissions.includes('account.self'),
  user: state.authenticated ? { firstName: 'Shopper' } : null,
}) }));
vi.mock('../../hooks/useCart', () => ({ useCart: () => ({ cartCount: 0 }) }));
vi.mock('../../context/WishlistContext', () => ({ useWishlist: () => ({ wishlistCount: 0 }) }));
vi.mock('../../context/CategoryContext', () => ({ useCategories: () => ({ error: null, categories: state.categories }) }));
vi.mock('../../services/menuService', () => ({
  default: { getPublicMenu: async () => ({ data: { items: state.menuItems } }) },
}));
vi.mock('../../services/pageService', () => ({ default: { getPublicPages: async () => ({ data: [] }) } }));
vi.mock('../../components/layout/CategoryNav', () => ({ default: () => null }));
vi.mock('../../components/layout/StorefrontFooter', () => ({ default: () => null }));
vi.mock('../../components/search/SearchWidget', () => ({ default: () => null }));
vi.mock('../../components/common/SEO', () => ({ default: () => null }));
vi.mock('../../components/common/StorefrontAnalytics', () => ({ default: () => null }));

import StoreLayout from '../../layouts/StoreLayout';

const renderStoreLayout = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes>
      <Route path="/" element={<StoreLayout />}><Route index element={<div>Store page</div>} /></Route>
    </Routes>
  </MemoryRouter>,
);

describe('StoreLayout responsive header settings', () => {
  beforeEach(() => {
    state.settings.nav = {
      logoUrl: '/designer-logo.svg',
      logoText: 'Designer Store',
      logoMaxWidth: '220px',
      showStoreName: true,
      showMenu: true,
    };
    delete state.settings.storefrontDesign;
    state.categories = [];
    state.authenticated = false;
  });

  it.each([null, 'aster-vale'])('offers My Enquiries in the signed-in account menu for theme %s', async (reactTheme) => {
    state.authenticated = true;
    if (reactTheme) state.settings.storefrontDesign = { reactTheme };
    renderStoreLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByRole('menuitem', { name: 'My Enquiries' })).toHaveAttribute('href', '/account/enquiries');
  });

  it('uses Designer logo settings and renders both desktop and mobile menu controls', async () => {
    const { container } = renderStoreLayout();
    await waitFor(() => expect(container.querySelector('nav[aria-label="Main navigation"]')).toBeInTheDocument());

    expect(container.querySelector('img[src="/designer-logo.svg"]')).toBeInTheDocument();
    expect(container.querySelector('img[src="/global-logo.svg"]')).not.toBeInTheDocument();
    expect(screen.getByText('Designer Store')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open navigation menu' })).toBeInTheDocument();
    expect(container.querySelector('nav[aria-label="Main navigation"]')).toBeInTheDocument();
  });

  it('renders theme-specific header links in place of the shared menu', async () => {
    state.settings.nav.headerLinks = [{ label: 'Seasonal menu', url: '/category/seasonal' }];
    renderStoreLayout();
    expect(await screen.findByRole('link', { name: 'Seasonal menu' })).toHaveAttribute('href', '/category/seasonal');
    expect(screen.queryByRole('link', { name: 'Shop' })).not.toBeInTheDocument();
  });

  it('allows the mobile logo and image to shrink around the header actions', async () => {
    state.settings.nav.logoText = 'A very long designer store name';
    const { container } = renderStoreLayout();
    const menu = await screen.findByRole('button', { name: 'Open navigation menu' });
    const logo = screen.getByRole('link', { name: state.settings.nav.logoText });
    const image = container.querySelector('img[src="/designer-logo.svg"]');

    expect(menu).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register' })).toBeInTheDocument();
    expect(logo).toHaveStyle('flex-shrink: 1; min-width: 0');
    expect(image).toHaveStyle('flex-shrink: 1; min-width: 0');
  });

  it('hides desktop links and the mobile menu trigger when the Designer hides the menu', async () => {
    state.settings.nav.showMenu = false;
    const { container } = renderStoreLayout();
    await waitFor(() => expect(screen.getByText('Store page')).toBeInTheDocument());

    expect(container.querySelector('nav[aria-label="Main navigation"]')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open navigation menu' })).not.toBeInTheDocument();
  });

  it('keeps category navigation and submenu drill-down separate in the editorial drawer', async () => {
    state.settings.storefrontDesign = { document: {
      schemaVersion: 1,
      shell: { header: 'editorial-header' },
      parts: { 'editorial-header': { region: 'header', blocks: [{ id: 'header', type: 'native-header',
        props: { headerLayout: 'editorial', mobileMenu: 'drawer' }, children: [{ id: 'products', type: 'menu-link',
          props: { label: 'Our Products', url: '/products', menuSource: 'catalogue-categories' } }],
      }] } },
    } };
    state.categories = [{ id: 'vegetables', slug: 'vegetables', name: 'Vegetables',
      children: Array.from({ length: 21 }, (_, index) => ({ id: `crop-${index}`, slug: `crop-${index}`, name: `Crop ${index}` })),
    }];
    renderStoreLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const menu = within(await screen.findByRole('navigation', { name: 'Mobile navigation' }));
    expect(menu.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(menu.getByRole('link', { name: 'Our Products' })).toHaveAttribute('href', '/products');
    fireEvent.click(menu.getByRole('button', { name: 'Open Our Products submenu' }));
    expect(menu.queryByRole('link', { name: 'Home' })).toBeNull();
    const vegetables = menu.getByRole('button', { name: 'Open Vegetables submenu' });
    fireEvent.click(vegetables);
    expect(menu.queryByRole('link', { name: 'Crop 20' })).toBeNull();
    fireEvent.click(menu.getByRole('button', { name: 'Show more' }));
    expect(menu.getByRole('link', { name: 'Crop 20' })).toHaveAttribute('href', '/products?category=crop-20');
    expect(menu.getByRole('link', { name: 'Crop 20' })).toHaveFocus();
    fireEvent.click(menu.getByRole('button', { name: 'Back to previous menu' }));
    expect(menu.getByRole('button', { name: 'Open Vegetables submenu' })).toHaveFocus();
  });
});
