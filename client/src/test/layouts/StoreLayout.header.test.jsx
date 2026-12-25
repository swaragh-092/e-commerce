import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MenuService from '../../services/menuService';
import api from '../../services/api';
import orbi from '../../../../server/src/modules/theme/builtin/orbi-seeds.theme.json';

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
  categories: [],
  authenticated: false,
  customerSupport: false,
}));

vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: state.settings, features: { pages: true, customerSupport: state.customerSupport } }),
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
  default: {
    getPublicMenu: vi.fn(async () => ({ data: { items: [{ id: 'external-home', label: 'External home', url: '/' }] } })),
    getPublicMenuBySlug: vi.fn(),
  },
}));
vi.mock('../../services/pageService', () => ({ default: { getPublicPages: async () => ({ data: [] }) } }));
vi.mock('../../components/layout/CategoryNav', () => ({ default: () => null }));
vi.mock('../../components/search/SearchWidget', () => ({ default: () => null }));
vi.mock('../../components/common/SEO', () => ({ default: ({ children }) => children }));
vi.mock('../../components/common/StorefrontAnalytics', () => ({ default: () => null }));

import StoreLayout from '../../layouts/StoreLayout';

const renderStoreLayout = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes>
      <Route path="/" element={<StoreLayout />}>
        <Route index element={<div>Store page</div>} />
        <Route path="products" element={<div>Products</div>} />
      </Route>
    </Routes>
  </MemoryRouter>,
);

describe('StoreLayout footer support', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    state.customerSupport = false;
    delete state.settings.storefrontDesign;
  });

  it.each([
    ['default', {}, '.MuiStack-root'],
    ['The Spray Theory', { reactTheme: 'the-spray-theory' }, '.footer-links'],
    ['Aster Vale', { reactTheme: 'aster-vale' }, '.av-footer-brand'],
    ['Orbi Seeds', { document: orbi.storefrontDesign }, '.editorial-layout--footer-links'],
  ])('renders Support once inside the footer for %s', async (_, storefrontDesign, group) => {
    state.customerSupport = true;
    state.settings.storefrontDesign = storefrontDesign;
    vi.spyOn(api, 'get').mockImplementation(async path => ({
      data: { data: path === '/support/config' ? { enabled: true, footer: true } : [] },
    }));
    const { container } = render(<MemoryRouter initialEntries={['/forgot-password']}><StoreLayout /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: 'Support' });
    expect(link).toHaveAttribute('href', '/help');
    expect(screen.getByRole('contentinfo').querySelector(group)).toContainElement(link);
    expect(container.querySelectorAll('a[href="/help"]')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Help' })).toBeNull();
  });
});

describe('StoreLayout responsive header settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.settings.nav = {
      logoUrl: '/designer-logo.svg',
      logoText: 'Designer Store',
      logoMaxWidth: '220px',
      showStoreName: true,
      showMenu: true,
    };
    delete state.settings.storefrontDesign;
    delete state.settings.footer;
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
    expect(container.querySelector('header img[src="/global-logo.svg"]')).not.toBeInTheDocument();
    expect(screen.getByText('Designer Store')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open navigation menu' })).toBeInTheDocument();
    expect(container.querySelector('nav[aria-label="Main navigation"]')).toBeInTheDocument();
  });

  it('renders header and footer links configured in Store Designer', async () => {
    state.settings.nav.headerLinks = [{ label: 'Seasonal menu', url: '/category/seasonal' }];
    state.settings.footer = { links: [{ label: 'Support', url: '/support' }] };
    renderStoreLayout();
    expect(await screen.findByRole('link', { name: 'Seasonal menu' })).toHaveAttribute('href', '/category/seasonal');
    expect(screen.getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
    expect(screen.queryByRole('link', { name: 'Shop' })).not.toBeInTheDocument();
    expect(MenuService.getPublicMenu).not.toHaveBeenCalled();
  });

  it('uses the live category tree in the Spray Theory template alongside designer links', async () => {
    state.settings.storefrontDesign = { reactTheme: 'the-spray-theory' };
    state.settings.nav.headerLinks = [{ label: 'Support', url: '/support' }];
    state.categories = [{ id: 'fruit', slug: 'fruit', name: 'Fruit', children: [
      { id: 'melons', slug: 'melons', name: 'Melons' },
    ] }];
    renderStoreLayout();
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    expect(navigation.getByRole('link', { name: 'Category' })).toHaveAttribute('href', '/products?view=families');
    expect(navigation.getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
    fireEvent.click(navigation.getByRole('button', { name: 'Category menu' }));
    expect(navigation.getByRole('link', { name: 'Melons' })).toHaveAttribute('href', '/products?category=melons');
    fireEvent.keyDown(navigation.getByRole('link', { name: 'Melons' }), { key: 'Escape' });
    expect(navigation.queryByRole('link', { name: 'Melons' })).not.toBeInTheDocument();
    expect(MenuService.getPublicMenu).not.toHaveBeenCalled();
  });

  it('limits the Spray Theory mega menu and links to the full category and subcategory lists', () => {
    state.settings.storefrontDesign = { reactTheme: 'the-spray-theory' };
    state.categories = [
      { id: 'fruit', slug: 'fruit', name: 'Fruit', children: Array.from({ length: 8 }, (_, index) => ({
        id: `fruit-${index}`, slug: `fruit-${index}`, name: `Fruit ${index + 1}`,
      })) },
      { id: 'flowers', slug: 'flowers', name: 'Flowers', children: [{ id: 'roses', slug: 'roses', name: 'Roses' }] },
      ...Array.from({ length: 6 }, (_, index) => ({ id: `group-${index}`, slug: `group-${index}`, name: `Group ${index + 1}` })),
    ];
    renderStoreLayout();
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    fireEvent.click(navigation.getByRole('button', { name: 'Category menu' }));

    expect(navigation.getByRole('link', { name: 'Fruit 3' })).toBeVisible();
    expect(navigation.queryByRole('link', { name: 'Fruit 4' })).not.toBeInTheDocument();
    expect(navigation.getByRole('tab', { name: 'Group 4' })).toBeVisible();
    expect(navigation.queryByRole('tab', { name: 'Group 5' })).not.toBeInTheDocument();
    const fruit = navigation.getByRole('tab', { name: 'Fruit', selected: true });
    const flowers = navigation.getByRole('tab', { name: 'Flowers' });
    fireEvent.keyDown(fruit, { key: 'ArrowDown' });
    expect(flowers).toHaveFocus();
    expect(flowers).toHaveAttribute('aria-selected', 'true');
    expect(navigation.getByRole('link', { name: 'Roses' })).toBeVisible();
    expect(navigation.queryByRole('link', { name: 'Fruit 3' })).not.toBeInTheDocument();
    expect(navigation.queryByRole('link', { name: 'View more in Flowers' })).not.toBeInTheDocument();

    fireEvent.click(navigation.getByRole('tab', { name: 'Group 1' }));
    const preview = within(navigation.getByRole('tabpanel', { name: 'Group 1' }));
    expect(preview.queryByRole('list')).not.toBeInTheDocument();
    expect(preview.getByRole('link', { name: 'Shop Group 1' })).toHaveAttribute('href', '/products?category=group-0');

    fireEvent.click(fruit);
    const more = navigation.getByRole('link', { name: 'View more in Fruit' });
    expect(more).toHaveAttribute('href', '/products?view=families&parent=fruit');
    expect(navigation.getByRole('link', { name: 'View all categories' })).toHaveAttribute('href', '/products?view=families');
    fireEvent.click(more);
    const directory = within(screen.getByRole('main'));
    expect(directory.getByRole('heading', { name: 'Fruit', level: 1 })).toBeVisible();
    expect(directory.getByRole('link', { name: 'Fruit 8' })).toHaveAttribute('href', '/products?category=fruit-7');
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

  function setOrbiHeader() {
    const header = structuredClone(orbi.storefrontDesign.parts['seed-header']);
    state.settings.storefrontDesign = { document: { schemaVersion: 1, shell: { header: 'nav' }, parts: { nav: header } } };
    return header.blocks.find(block => block.type === 'native-header').children.find(link => link.id === 'products');
  }

  it('keeps the five Orbi groups in order and links to the full category after six subcategories', () => {
    setOrbiHeader();
    state.categories = ['Electronic Devices', 'Flowers', 'Test', 'Fruit', 'Vegetables'].map((name, i) => ({
      name, slug: name.toLowerCase().replace(' ', '-'),
      children: Array.from({ length: i === 4 ? 21 : 2 }, (_, j) => ({ name: `${name} ${j + 1}`, slug: `child-${i}-${j}` })),
    }));
    renderStoreLayout();
    const toggle = screen.getByRole('button', { name: 'Open Our Products menu' });
    fireEvent.keyDown(toggle, { key: 'ArrowDown' });
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    expect(panel.style.getPropertyValue('--catalogue-menu-columns')).toBe('5');
    expect([...panel.querySelectorAll('.catalogue-mega-heading')].map(el => el.textContent))
      .toEqual(state.categories.map(category => category.name));
    expect(within(panel).getByRole('link', { name: 'Electronic Devices' })).toHaveFocus();
    expect(within(panel).getByRole('link', { name: 'Vegetables 6' })).toHaveAttribute('href', '/products?category=child-4-5');
    expect(within(panel).queryByText('Vegetables 7')).toBeNull();
    expect(within(panel).getByRole('link', { name: 'View all Vegetables' })).toHaveAttribute('href', '/products?category=vegetables');
    panel.scrollTop = 150;
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(toggle).toHaveFocus();
    expect(panel).not.toBeVisible();
    fireEvent.click(toggle);
    expect(panel.scrollTop).toBe(0);
  });

  it.each([
    [{}, '4', 6],
    [{ menuColumns: '3', menuItemLimit: '4' }, '3', 4],
    [{ menuColumns: '2', menuItemLimit: 'all' }, '2', 9],
  ])('balances seven categories and applies desktop menu settings %j', (options, columns, limit) => {
    const products = setOrbiHeader();
    products.props = { label: 'Our Products', url: '/products', menuSource: 'catalogue-categories', ...options };
    state.categories = Array.from({ length: 7 }, (_, i) => ({ name: `Group ${i}`, slug: `group-${i}` }));
    state.categories[0].children = Array.from({ length: 9 }, (_, i) => ({ name: `Item ${i}`, slug: `item-${i}` }));
    renderStoreLayout();
    const toggle = screen.getByRole('button', { name: 'Open Our Products menu' });
    fireEvent.click(toggle);
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    expect(panel.style.getPropertyValue('--catalogue-menu-columns')).toBe(columns);
    expect(within(panel).getAllByRole('link', { name: /^Item / })).toHaveLength(limit);
    expect(Boolean(within(panel).queryByRole('link', { name: 'View all Group 0' }))).toBe(limit < 9);
    expect(within(panel).getByRole('link', { name: 'Group 6' })).toBeVisible();
  });

  it('preserves hand-picked menu links even when the catalogue preview is limited', () => {
    const custom = { id: 'manual', type: 'menu-link', props: { label: 'Guides', url: '/guides' },
      children: Array.from({ length: 5 }, (_, i) => ({
        id: `guide-${i}`, type: 'menu-link', props: { label: `Guide ${i}`, url: `/guide-${i}` },
      })) };
    const products = setOrbiHeader();
    products.props.menuItemLimit = '4';
    products.children = [custom];
    renderStoreLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Open Our Products menu' }));
    expect(screen.getByRole('link', { name: 'Guide 4' })).toHaveAttribute('href', '/guide-4');
    expect(screen.queryByRole('link', { name: 'View all Guides' })).toBeNull();
  });

  it('keeps category navigation and submenu drill-down separate in the editorial drawer', async () => {
    state.settings.storefrontDesign = { document: {
      schemaVersion: 1,
      shell: { header: 'editorial-header' },
      parts: { 'editorial-header': { region: 'header', blocks: [{ id: 'header', type: 'native-header',
        props: { headerLayout: 'editorial', mobileMenu: 'drawer', menuSlug: 'external-menu' }, children: [{ id: 'products', type: 'menu-link',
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
    expect(MenuService.getPublicMenuBySlug).not.toHaveBeenCalled();
    expect(MenuService.getPublicMenu).not.toHaveBeenCalled();
  });
});
