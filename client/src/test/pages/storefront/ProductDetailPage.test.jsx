import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { CartProvider } from '../../../context/CartContext';
import { SettingsContext } from '../../../context/ThemeContext';
import ProductDetailPage from '../../../pages/storefront/ProductDetailPage';
import { getProduct } from '../../../services/productService';

vi.mock('../../../services/productService', async (importOriginal) => ({
  ...await importOriginal(),
  getProduct: vi.fn(),
  trackProductView: vi.fn(),
}));

function renderProductPage(slug, settings = {}) {
  render(
    <MemoryRouter initialEntries={[`/products/${slug}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <HelmetProvider>
        <SettingsContext.Provider value={{ settings }}>
          <AuthContext.Provider value={{ isAuthenticated: false }}>
            <CartProvider>
              <Routes><Route path="/products/:slug" element={<ProductDetailPage />} /></Routes>
            </CartProvider>
          </AuthContext.Provider>
        </SettingsContext.Provider>
      </HelmetProvider>
    </MemoryRouter>,
  );
}

describe('product profile details', () => {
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

  it('displays each characteristic once, including those after the first six', async () => {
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

    const heading = await screen.findByRole('heading', { name: 'Characteristics' });
    expect(screen.queryByRole('heading', { name: 'At a glance' })).not.toBeInTheDocument();
    for (const [label, value] of characteristics) {
      expect(heading.closest('section')).toContainElement(screen.getByText(label));
      expect(heading.closest('section')).toContainElement(screen.getByText(value));
    }
    expect(screen.getByRole('heading', { name: 'Description' })).toBeVisible();
    expect(screen.getByText('Orange-fleshed muskmelon.')).toBeVisible();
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
      downloadEnabled: true, requiresShipping: false,
      variants: [variant('standard', 'Standard', 'PDF', 512), variant('deluxe', 'Deluxe', 'ZIP', 2048)],
    } } });
    renderProductPage('worksheet');

    fireEvent.click(await screen.findByRole('button', { name: /Standard/ }));
    expect(await screen.findAllByText('PDF file · 512 B')).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Deluxe/ }));
    expect(await screen.findAllByText('ZIP file · 2.0 KB')).not.toHaveLength(0);
    expect(screen.queryByText('PDF file · 512 B')).not.toBeInTheDocument();
  });
});
