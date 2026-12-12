import { render, screen } from '@testing-library/react';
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

describe('product profile details', () => {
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

    render(
      <MemoryRouter initialEntries={['/products/muskmelon']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <HelmetProvider>
          <SettingsContext.Provider value={{ settings: { storefrontDesign: { document } } }}>
            <AuthContext.Provider value={{ isAuthenticated: false }}>
              <CartProvider>
                <Routes><Route path="/products/:slug" element={<ProductDetailPage />} /></Routes>
              </CartProvider>
            </AuthContext.Provider>
          </SettingsContext.Provider>
        </HelmetProvider>
      </MemoryRouter>,
    );

    const heading = await screen.findByRole('heading', { name: 'Characteristics' });
    expect(screen.queryByRole('heading', { name: 'At a glance' })).not.toBeInTheDocument();
    for (const [label, value] of characteristics) {
      expect(heading.closest('section')).toContainElement(screen.getByText(label));
      expect(heading.closest('section')).toContainElement(screen.getByText(value));
    }
    expect(screen.getByRole('heading', { name: 'Description' })).toBeVisible();
    expect(screen.getByText('Orange-fleshed muskmelon.')).toBeVisible();
  });
});
