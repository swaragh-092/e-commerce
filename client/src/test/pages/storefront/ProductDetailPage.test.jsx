import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { CartContext } from '../../../context/CartContext';
import { SettingsContext } from '../../../context/ThemeContext';
import ProductDetailPage from '../../../pages/storefront/ProductDetailPage';
import { getProduct } from '../../../services/productService';
import api from '../../../services/api';

vi.mock('../../../services/productService', async (importOriginal) => ({
  ...await importOriginal(),
  getProduct: vi.fn(),
  getRelatedProducts: vi.fn().mockResolvedValue({ data: [] }),
  trackProductView: vi.fn(),
}));

vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));
beforeEach(() => {
  api.get.mockReset().mockResolvedValue({ data: { data: [] } });
});

function renderProductPage(slug, settings = {}, features = {}) {
  render(
    <MemoryRouter initialEntries={[`/products/${slug}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <HelmetProvider>
        <SettingsContext.Provider value={{ settings, features, visibility: { storefront: features } }}>
          <AuthContext.Provider value={{ isAuthenticated: false }}>
            <CartContext.Provider value={{ addItem: vi.fn() }}>
              <Routes><Route path="/products/:slug" element={<ProductDetailPage />} /></Routes>
            </CartContext.Provider>
          </AuthContext.Provider>
        </SettingsContext.Provider>
      </HelmetProvider>
    </MemoryRouter>,
  );
}

describe('product trust cards', () => {
  beforeEach(() => {
    getProduct.mockResolvedValue({ data: { id: 'item-id', slug: 'shirt', name: 'Shirt', type: 'simple', quantity: 2 } });
    api.get.mockResolvedValue({ data: { data: [{ id: 'support', title: 'Customer support', details: 'Call us.' }] } });
  });

  it.each([
    ['catalogue', {}],
    ['composed', { storefrontDesign: { document: {
      schemaVersion: 1, routes: { product: 'profile' }, templates: { profile: { route: 'product', blocks: [
        { id: 'summary', type: 'product-summary' }, { id: 'purchase', type: 'product-purchase' },
      ] } },
    } } }],
    ['React theme', { storefrontDesign: { reactTheme: 'aster-vale' } }],
  ])('renders one set of assigned policies without cart or COD in the %s layout', async (_, settings) => {
    renderProductPage('shirt', settings, { enquiry: true });
    const card = await screen.findByRole('button', { name: 'Customer support' });
    expect(api.get).toHaveBeenCalledWith('/trust-cards/product/item-id', expect.any(Object));
    expect(screen.getByRole('button', { name: 'Enquire Now' }).compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('Check COD availability')).toBeNull();
  });

  it('shows the actual cards in read-only Store Designer preview without a COD action', async () => {
    renderProductPage('shirt?previewMode=1', {}, { cart: true, shipping: true });
    const policies = await screen.findByRole('region', { name: 'Product policies' });
    expect(policies).toHaveAttribute('data-store-section', 'prod-trust');
    expect(policies).toHaveTextContent('Customer support');
    expect(screen.queryByText('Check COD availability')).toBeNull();
  });

  it.each([
    { showTrustBadges: false },
    { sections: [{ type: 'value-props', enabled: false }] },
    { sections: [{ type: 'trust-badges', hideOnMobile: true }] },
  ])('does not request cards when hidden by %j', async (productPage) => {
    renderProductPage('shirt', { productPage }, { cart: true, shipping: true });
    expect(await screen.findByRole('heading', { name: 'Shirt' })).toBeVisible();
    expect(api.get).not.toHaveBeenCalledWith('/trust-cards/product/item-id', expect.anything());
    expect(screen.queryByRole('region', { name: 'Product policies' })).toBeNull();
  });
});

describe('product profile details', () => {
  it('shows the price before the editorial options and updates the summary when a size changes', async () => {
    const variants = ['S', 'XL'].map((size, index) => ({
      id: size, stockQty: 2, price: 500 + 50 * index,
      options: [{ attribute: { id: 'size', name: 'Size' }, value: { id: size, value: size } }],
    }));
    getProduct.mockResolvedValue({ data: { product: {
      id: 'shirt', slug: 'shirt', name: 'T-Shirt', type: 'variable', variants,
    } } });
    renderProductPage('shirt', { storefrontDesign: { document: {
      schemaVersion: 1, routes: { product: 'profile' },
      templates: { profile: { route: 'product', blocks: [
        { id: 'summary', type: 'product-summary' },
        { id: 'purchase', type: 'product-purchase', props: { purchaseStyle: 'editorial' } },
      ] } },
    } } }, { pricing: true, showPrice: true, enquiry: true });

    const options = await screen.findByRole('region', { name: 'Select your options' });
    expect(screen.getByText('$500.00').compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Size, XL' }));
    expect(screen.getByRole('status')).toHaveTextContent('Selected: Size: XL');
    expect(screen.getByText('$550.00')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enquire Now' })).toBeVisible();
  });

  it('wraps the selected options and arranges editorial variant groups in a responsive grid', async () => {
    const options = ['Colour', 'RAM', 'Storage'].map(name => ({
      attribute: { id: name, name, displayType: 'button' },
      value: { id: name, value: `Selected ${name}` },
    }));
    getProduct.mockResolvedValue({ data: { product: {
      id: 'phone', slug: 'phone', name: 'Mobile phone', type: 'variable',
      variants: [{ id: 'model', stockQty: 1, price: 24999, options }],
    } } });
    renderProductPage('phone', { storefrontDesign: { document: {
      schemaVersion: 1, routes: { product: 'profile' },
      templates: { profile: { route: 'product', blocks: [
        { id: 'summary', type: 'product-summary' },
        { id: 'purchase', type: 'product-purchase', props: { purchaseStyle: 'editorial' } },
      ] } },
    } } });
    const label = await screen.findByText(/^Selected: Colour:/);
    expect(getComputedStyle(label).overflowWrap).toBe('anywhere');
    expect(label.closest('.MuiChip-root')).toHaveStyle({ height: 'auto' });
    const groups = screen.getAllByRole('radiogroup');
    expect(groups).toHaveLength(3);
    expect(groups[0].parentElement.parentElement).toHaveStyle({ display: 'grid' });
    expect(screen.getByRole('button', { name: /Storage, Selected Storage/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('displays each specification once, including those after the first six', async () => {
    const characteristics = [
      ['Plant Habit', 'Vigorous'],
      ['Fruit Shape', 'Round'],
      ['Avg Fruit Weight', '0.8-1.2 kg'],
      ['Flesh Firmness', 'Crispy'],
      ['Brix', '13-15 %'],
      ['Flesh color', 'Orange'],
      ['Special Features', 'Harper with small cavity'],
    ];
    getProduct.mockResolvedValue({ data: { product: {
      id: 'muskmelon', slug: 'muskmelon', name: 'Harper Orange Muskmelon', type: 'simple',
      description: '<p>Orange-fleshed muskmelon.</p>',
      attributes: characteristics.map(([customName, customValue]) => ({ id: customName, customName, customValue })),
    } } });

    const document = {
      schemaVersion: 1,
      routes: { product: 'seed-product' },
      templates: { 'seed-product': { route: 'product', blocks: [
        { id: 'purchase', type: 'product-purchase', props: { purchaseStyle: 'editorial' } },
        { id: 'details', type: 'product-details', props: { detailStyle: 'profile' } },
      ] } },
    };

    renderProductPage('muskmelon', { storefrontDesign: { document } });

    const heading = await screen.findByRole('heading', { name: 'Specifications' });
    expect(screen.queryByRole('heading', { name: 'At a glance' })).not.toBeInTheDocument();
    for (const [label, value] of characteristics) {
      expect(heading.closest('section')).toContainElement(screen.getByText(label));
      expect(heading.closest('section')).toContainElement(screen.getByText(value));
    }
    expect(screen.getByRole('heading', { name: 'Description' })).toBeVisible();
    expect(screen.getByText('Orange-fleshed muskmelon.')).toBeVisible();
  });

  it.each([
    ['default', {}],
    ['React theme', { storefrontDesign: { reactTheme: 'aster-vale' } }],
    ['editorial', { storefrontDesign: { document: {
      schemaVersion: 1, routes: { product: 'profile' },
      templates: { profile: { route: 'product', blocks: [
        { id: 'summary', type: 'product-summary' },
        { id: 'purchase', type: 'product-purchase', props: { purchaseStyle: 'editorial' } },
        { id: 'details', type: 'product-details', props: { detailStyle: 'profile' } },
      ] } },
    } } }],
  ])('separates the brand byline, specifications and related tags in the %s layout', async (_, settings) => {
    getProduct.mockResolvedValue({ data: { product: {
      id: 'laptop', slug: 'laptop', name: 'OmniBook', type: 'simple',
      attributes: [{ id: 'ram', customName: 'RAM', customValue: '8GB' }],
      brand: { name: 'HP', slug: 'hp' },
      tags: [{ name: 'HP Inc', slug: 'hp-inc' }, { name: 'Work & study', slug: 'work-study' }],
      description: '<p>Lightweight laptop.</p>',
    } } });
    renderProductPage('laptop', settings, { brands: true, tags: true });

    const title = await screen.findByRole('heading', { name: 'OmniBook' });
    const brand = screen.getByRole('link', { name: 'Browse products by HP' });
    expect(brand).toHaveAttribute('href', '/brands/hp');
    expect(title.parentElement).toContainElement(brand);
    const specs = screen.getByRole('heading', { name: 'Specifications' }).nextElementSibling;
    expect(specs).toHaveTextContent('RAM');
    expect(specs).toHaveTextContent('8GB');
    expect(specs.querySelectorAll('dt')).toHaveLength(1);
    expect(specs.querySelector('a')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Characteristics' })).toBeNull();
    const tags = screen.getByRole('navigation', { name: 'Related tags' });
    expect(tags).not.toContainElement(brand);
    const tag = screen.getByRole('link', { name: 'Browse products tagged HP Inc' });
    expect(tag).toHaveAttribute('href', '/tags/hp-inc');
    expect(tags).toContainElement(tag);
    expect(screen.getByRole('link', { name: 'Browse products tagged Work & study' })).toHaveAttribute('href', '/tags/work-study');
    expect(screen.getAllByText('HP Inc')).toHaveLength(1);
  });

  it('shows the format and size for the selected download variant', async () => {
    const variant = (id, name, format, sizeBytes) => ({
      id, unlimitedStock: true, price: 100, downloadFile: { format, sizeBytes },
      options: [{
        attribute: { id: 'edition', name: 'Edition', displayType: 'button' },
        value: { id, value: name },
      }],
    });
    getProduct.mockResolvedValue({ data: { product: {
      id: 'worksheet', slug: 'worksheet', name: 'Worksheet', type: 'variable',
      downloadEnabled: true, requiresShipping: false, unit: 'pc',
      variants: [variant('standard', 'Standard', 'PDF', 512), variant('deluxe', 'Deluxe', 'ZIP', 2048)],
    } } });
    renderProductPage('worksheet', {}, { cart: true, checkout: true, pricing: true, showPrice: true });

    fireEvent.click(await screen.findByRole('button', { name: /Standard/ }));
    expect(await screen.findAllByText('PDF file · 512 B')).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Deluxe/ }));
    expect(await screen.findAllByText('ZIP file · 2.0 KB')).not.toHaveLength(0);
    expect(screen.queryByText('PDF file · 512 B')).not.toBeInTheDocument();
    expect(screen.getByText('Digital Product')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Increase quantity' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Price per pc|Unit: pc/i)).not.toBeInTheDocument();
  });
});

describe('product layout settings', () => {
  const item = {
    id: 'sample', slug: 'sample', name: 'Sample', sku: 'SAMPLE', type: 'simple',
    quantity: 2, price: 40, salePrice: 30, effectivePrice: 30, saleStatus: 'active',
    saleLabel: 'Special price', isSaleActive: true,
  };
  const features = { pricing: true, showPrice: true, cart: true, checkout: true };
  afterEach(() => vi.unstubAllGlobals());

  it('shows a tag after the description without creating an empty specifications panel', async () => {
    getProduct.mockResolvedValue({ data: {
      ...item, description: 'Sample description', brand: { name: 'Hidden brand', slug: 'hidden' },
      tags: [{ name: 'HP Inc', slug: 'hp-inc' }],
    } });
    renderProductPage('sample', {}, { brands: false, tags: true });
    const tag = await screen.findByRole('link', { name: 'Browse products tagged HP Inc' });
    expect(screen.getByRole('navigation', { name: 'Related tags' })).toContainElement(tag);
    expect(screen.getByText('Sample description').compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Specifications|Product information/ })).toBeNull();
    expect(screen.queryByText('Hidden brand')).toBeNull();
  });

  it('keeps the brand near the title when there are no attributes or tags', async () => {
    getProduct.mockResolvedValue({ data: { ...item, brand: { name: 'OnePlus', slug: 'oneplus' } } });
    renderProductPage('sample', {}, { brands: true });
    const brand = await screen.findByRole('link', { name: 'Browse products by OnePlus' });
    expect(brand).toHaveAttribute('href', '/brands/oneplus');
    expect(screen.queryByRole('navigation', { name: 'Related tags' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Specifications|Product information/ })).toBeNull();
  });

  it('omits the whole specifications block when there are no usable details or links', async () => {
    getProduct.mockResolvedValue({ data: {
      ...item, brand: { name: 'Retired', slug: 'retired', isActive: false },
      tags: [{ name: 'No link' }, { name: ' ', slug: 'empty' }],
    } });
    renderProductPage('sample', {}, { brands: true, tags: true });
    expect(await screen.findByRole('heading', { name: item.name })).toBeVisible();
    expect(screen.queryByRole('heading', { name: /Specifications|Product information/ })).toBeNull();
    expect(screen.queryByText(/Related tags|Retired|No link/)).toBeNull();
  });

  it.each([true, false])('uses file readiness even with leftover stock and hidden badges (ready = %s)', async (ready) => {
    getProduct.mockResolvedValue({ data: { product: {
      ...item, unit: 'pc', downloadEnabled: true, requiresShipping: false, unlimitedStock: ready,
      downloadFile: ready ? { format: 'PDF', sizeBytes: 8090 } : undefined,
    } } });
    renderProductPage('sample', { productPage: { showTrustBadges: false, showStockBadge: false } }, features);
    expect(await screen.findByText('Digital Product')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Increase quantity' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Price per pc|Unit: pc|Out of Stock|Fast dispatch/i)).not.toBeInTheDocument();
    if (ready) {
      expect(screen.getByText('PDF file · 7.9 KB')).toBeVisible();
      expect(screen.getByText('Download after payment')).toBeVisible();
      expect(screen.getByText('No physical item will be shipped.')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Add to Cart' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Buy Now' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Buy Now' })).toBeEnabled();
    } else {
      expect(screen.getByText('This download is currently unavailable.')).toBeVisible();
      expect(screen.queryByText('Format')).toBeNull();
      expect(screen.getByRole('button', { name: 'Download unavailable' })).toBeDisabled();
      expect(screen.queryByText(/after payment/i)).not.toBeInTheDocument();
    }
  });

  it('identifies digital products beside the editorial title even when prices and actions are hidden', async () => {
    getProduct.mockResolvedValue({ data: { ...item, downloadEnabled: true, requiresShipping: false,
      unlimitedStock: true, downloadFile: { format: 'PDF', sizeBytes: 8090 } } });
    renderProductPage('sample', {
      productPage: { showSKU: false, showStockBadge: false, showTrustBadges: false },
      storefrontDesign: { document: {
        schemaVersion: 1, routes: { product: 'book' }, templates: { book: {
          route: 'product', layout: 'media-left-details-right', blocks: [
            { id: 'gallery', type: 'product-media' }, { id: 'summary', type: 'product-summary' },
            { id: 'purchase', type: 'product-purchase', props: { purchaseStyle: 'editorial' } },
          ],
        } },
      } },
    });
    const title = await screen.findByRole('heading', { name: item.name });
    expect(title.closest('.product-overview__summary')).toContainElement(screen.getByText('Digital Product'));
    expect(screen.getByText('PDF file · 7.9 KB').closest('dl')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('button', { name: 'Add to Cart' })).toBeNull();
  });

  it.each([
    ['media-left-details-right', true, true], ['sticky-purchase-panel', true, true],
    ['sticky-purchase-panel', false, false], ['gallery-top-details-below', true, false],
    ['editorial', true, false], ['luxury-editorial', true, false],
    ['trust-heavy', true, true], ['specs-first', true, true],
  ])('shows a single set of controls for %s with sticky enabled = %s', async (templateLayout, sticky, inPanel) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addListener() {}, removeListener() {} }));
    getProduct.mockResolvedValue({ data: item });
    renderProductPage('sample', { productPage: {
      templateLayout, showStickyAddToCart: sticky, addToCartLabel: 'Add to basket', buyNowLabel: 'Buy instantly',
    } }, features);
    const button = await screen.findByRole('button', { name: 'Add to basket' });
    expect(Boolean(button.closest('aside'))).toBe(inPanel);
    expect(screen.getByRole('button', { name: 'Buy instantly' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeVisible();
    expect(screen.queryByText('Digital Product')).toBeNull();
    expect(screen.queryByText(/Download after payment/)).toBeNull();
    expect(screen.getByText('$30.00')).toBeVisible();
    expect(screen.getByText('25% OFF')).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Product breadcrumbs' })).toBeVisible();
  });

  it('hides sale amounts, metadata, trust badges and Buy Now when switched off', async () => {
    getProduct.mockResolvedValue({ data: item });
    renderProductPage('sample', { productPage: {
      showStockBadge: false, showSKU: false, showTrustBadges: false, showBreadcrumbs: false, showBuyNowButton: false,
    } }, { ...features, showPrice: false });
    expect(await screen.findByRole('button', { name: 'Add to Cart' })).toBeVisible();
    expect(screen.queryByText(/Special price|You save|% OFF|\$|SKU:|In Stock|Secure transaction/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy Now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Product breadcrumbs' })).not.toBeInTheDocument();
  });

  it('respects checkout visibility and shows the selected variant discount without a parent sale', async () => {
    getProduct.mockResolvedValue({ data: {
      id: 'sample', name: 'Sample', type: 'variable', price: 40, isSaleActive: false,
      variants: [{ id: 'red', stockQty: 1, regularPrice: 40, unitPrice: 30 }],
    } });
    renderProductPage('sample', {}, { ...features, checkout: false });
    expect(await screen.findByText('25% OFF')).toBeVisible();
    expect(screen.getByText('$30.00')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Buy Now' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
  });
});
