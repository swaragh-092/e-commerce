import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsContext } from '../../context/ThemeContext';
import SEO from '../../components/common/SEO';
import PageSEO from '../../components/common/PageSEO';
import { StorefrontTemplate } from '../../components/storefront/TemplateBlocks';
import { seoService } from '../../services/seoService';

vi.mock('../../services/seoService', () => ({ seoService: { getMetadata: vi.fn() } }));
vi.mock('../../services/blogService', () => ({ default: {
  getPublicPosts: async () => ({ data: [] }),
  getPublicCategories: async () => ({ data: [] }),
} }));

const product = { '@type': 'Product', name: 'Product from server' };
const resolvedProduct = {
  title: 'Saved SEO title', description: 'Saved description', keywords: 'internal term',
  type: 'product', canonicalUrl: 'https://shop.test/products/one', productData: { price: 0, currency: 'INR' },
  schemaGraph: { '@context': 'https://schema.org', '@graph': [product] },
};
const reviewSchema = { ...product, name: 'Product from page', description: '</script>', review: [{ '@type': 'Review' }] };
const canonical = () => document.querySelector('link[rel="canonical"]');
const robots = () => document.querySelector('meta[name="robots"]')?.content;
const schema = () => document.querySelector('script[type="application/ld+json"]');

function Page() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <PageSEO title={location.pathname.endsWith('one') ? 'Fallback one' : 'Fallback two'} type="product"
      structuredData={reviewSchema} enhancedProductSchema={reviewSchema} />
    <button onClick={() => navigate('/products/two')}>Next product</button>
  </>;
}

function renderSeo(path, children, { enabled = true, theme, document } = {}) {
  const settings = {
    general: { storeName: 'Shop' }, seo: { canonicalBaseUrl: 'https://shop.test' },
    storefrontDesign: { reactTheme: theme, document },
  };
  return render(<HelmetProvider><SettingsContext.Provider value={{ settings, features: { seo: enabled } }}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SEO>{children}</SEO>
    </MemoryRouter>
  </SettingsContext.Provider></HelmetProvider>);
}

beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => {
  document.head.querySelectorAll('[data-rh]').forEach((node) => node.remove());
  document.title = '';
});

describe('resolved SEO metadata across storefront navigation', () => {
  it('updates the catalogue head when the category changes on the same path', async () => {
    function Catalogue() {
      const navigate = useNavigate();
      return <>
        <PageSEO title="Products" />
        <button onClick={() => navigate('/products?category=vegetables&sort=newest')}>Sort</button>
        <button onClick={() => navigate('/products?category=fruit')}>Fruit</button>
        <button onClick={() => navigate('/products')}>All products</button>
      </>;
    }
    seoService.getMetadata.mockImplementation(async (path) => ({
      '/products?category=vegetables': {
        title: 'Vegetable Seeds', description: 'Explore vegetable seeds', canonicalUrl: 'https://shop.test/category/vegetables',
      },
      '/products?category=fruit': { title: 'Fruit Seeds', canonicalUrl: 'https://shop.test/category/fruit' },
      '/products': { title: 'Products', canonicalUrl: 'https://shop.test/products' },
    })[path]);
    renderSeo('/products?utm_source=nav&category=vegetables', <Catalogue />);
    await waitFor(() => expect(document.title).toBe('Vegetable Seeds | Shop'));
    expect(canonical().href).toBe('https://shop.test/category/vegetables');
    expect(document.querySelector('meta[name="description"]').content).toBe('Explore vegetable seeds');

    fireEvent.click(screen.getByText('Sort'));
    expect(seoService.getMetadata).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Fruit'));
    await waitFor(() => expect(document.title).toBe('Fruit Seeds | Shop'));
    expect(canonical().href).toBe('https://shop.test/category/fruit');
    fireEvent.click(screen.getByText('All products'));
    await waitFor(() => expect(canonical()?.href).toBe('https://shop.test/products'));
    expect(document.title).toBe('Products | Shop');
  });

  it('honors noindex without retaining a fallback canonical or structured data', async () => {
    let resolveNext;
    seoService.getMetadata.mockResolvedValueOnce({ ...resolvedProduct, noIndex: true })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    renderSeo('/products/one', <Page />);
    await waitFor(() => expect(document.title).toBe('Saved SEO title | Shop'));
    expect(robots()).toBe('noindex, nofollow');
    expect(canonical()).toBeNull();
    expect(schema()).toBeNull();
    expect(document.querySelector('meta[property="product:price:amount"]')).toBeNull();

    fireEvent.click(screen.getByText('Next product'));
    await waitFor(() => expect(document.title).toBe('Fallback two | Shop'));
    await act(async () => resolveNext({ ...resolvedProduct, title: 'Second title', canonicalUrl: 'https://shop.test/products/two' }));
    await waitFor(() => expect(document.title).toBe('Second title | Shop'));
    expect(robots()).toBe('index, follow');
    expect(canonical().href).toBe('https://shop.test/products/two');
    await waitFor(() => expect(JSON.parse(schema().textContent)['@graph'][0]).toEqual(reviewSchema));
    expect(schema().textContent).toContain('\\u003c/script>');
    expect(document.querySelector('meta[property="product:price:amount"]').content).toBe('0');
  });

  it.each([
    ['disabled SEO', '/products/one', false],
    ['designer preview', '/products/one?previewMode=1', true],
    ['checkout utility', '/gift-cards', true],
  ])('omits discovery metadata for %s', async (name, path, enabled) => {
    renderSeo(path, <PageSEO title="Page title" description="Fallback description" structuredData={product} />, { enabled });
    await waitFor(() => expect(document.title).toBe('Page title | Shop'));
    expect(seoService.getMetadata).not.toHaveBeenCalled();
    expect(canonical()).toBeNull();
    expect(schema()).toBeNull();
    await waitFor(() => expect(robots()).toBe(name === 'disabled SEO' ? undefined : 'noindex, nofollow'));
  });

  it.each([
    { label: 'default layout' },
    { label: 'designer template', document: { schemaVersion: 1, routes: { blog: 'blog-layout' }, templates: {
      'blog-layout': { route: 'blog', blocks: [{ id: 'content', type: 'page-content' }] },
    } } },
    { label: 'Aster Vale', theme: 'aster-vale' },
    { label: 'The Spray Theory', theme: 'the-spray-theory' },
  ])('renders shared canonical, metadata, and schema in $label', async (appearance) => {
    seoService.getMetadata.mockResolvedValue({
      title: 'Editorial title', description: 'Editorial description', keywords: 'editorial term', ogImage: 'https://shop.test/share.jpg',
      canonicalUrl: 'https://shop.test/blogs', schemaGraph: { '@graph': [{ '@type': 'CollectionPage', name: 'Journal' }] },
    });
    renderSeo('/blogs', <StorefrontTemplate page="blog"><PageSEO title="Template title" /></StorefrontTemplate>, appearance);
    await waitFor(() => expect(document.title).toBe('Editorial title | Shop'));
    await waitFor(() => expect(canonical()?.href).toBe('https://shop.test/blogs'));
    expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(document.querySelector('meta[name="keywords"]').content).toBe('editorial term');
    expect(document.querySelector('meta[property="og:image"]').content).toBe('https://shop.test/share.jpg');
    expect(JSON.parse(schema().textContent)['@graph'][0]['@type']).toBe('CollectionPage');
  });
});
