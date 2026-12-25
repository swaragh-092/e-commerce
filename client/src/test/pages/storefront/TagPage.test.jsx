import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TagPage from '../../../pages/storefront/TagPage';
import { getPublicTag } from '../../../services/tagService';
import { getProducts } from '../../../services/productService';
const settings = vi.hoisted(() => ({ catalog: { showFilters: false }, seo: { canonicalBaseUrl: 'https://shop.example.test' } }));
vi.mock('../../../services/tagService', () => ({ getPublicTag: vi.fn() }));
vi.mock('../../../services/productService', () => ({ getProducts: vi.fn() }));
vi.mock('../../../services/categoryService', () => ({
  getCategories: vi.fn().mockResolvedValue({ data: [] }),
  getCategoryTree: vi.fn().mockResolvedValue({ data: [] }),
}));
vi.mock('../../../components/common/PageSEO', () => ({ default: ({ title, description, url, type, structuredData }) => <div data-testid="seo" data-title={title} data-description={description} data-url={url} data-type={type} data-schemas={JSON.stringify(structuredData)} /> }));
vi.mock('../../../components/product/ProductGrid', () => ({ default: ({ hasActiveFilters, onClearFilters, variant, gridCols }) =>
  <button data-layout={variant} data-columns={gridCols} onClick={onClearFilters}>Clear filters {String(hasActiveFilters)}</button> }));
vi.mock('../../../components/product/ProductFilters', () => ({ default: () => null }));
vi.mock('../../../hooks/useSettings', () => ({ useSettings: () => ({ settings }), useFeature: () => true, useFeatureVisible: () => true }));
const tag = { id: 'tag-1', name: 'Summer Planting', slug: 'summer-planting', description: 'Products for warm weather.' };
const mount = (url = '/tags/summer-planting') => render(<MemoryRouter initialEntries={[url]}><Link to="/tags/spring">Spring tag</Link><Routes><Route path="/tags/:slug" element={<TagPage />} /></Routes></MemoryRouter>);
const findResultCount = name => screen.findByRole('heading', { name, level: 2 }, { timeout: 5000 });
beforeEach(() => {
  vi.clearAllMocks(); settings.seo.canonicalBaseUrl = 'https://shop.example.test';
  settings.catalog = { showFilters: false };
  getPublicTag.mockResolvedValue({ data: tag });
  getProducts.mockResolvedValue({ data: [], meta: { page: 1, totalPages: 3 } });
});

describe('storefront tag landing pages', () => {
  it('places sorting with the single result below the tag heading and lets short filters scroll with the page', async () => {
    settings.catalog = { showFilters: true, templateLayout: 'editorial-cover-catalogue' };
    getProducts.mockResolvedValue({ data: [{ id: 'one' }], meta: { total: 1, totalPages: 1, page: 1 } });
    mount();
    const count = await findResultCount('1 product');
    const tagHeader = screen.getByRole('heading', { name: tag.name }).closest('header');
    const sort = screen.getByRole('combobox', { name: 'Sort products' });
    expect(tagHeader).toContainElement(screen.getByText(tag.description));
    expect(tagHeader).not.toContainElement(sort);
    expect(count.parentElement).toContainElement(sort);
    expect(screen.getByRole('complementary', { name: 'Product filters' })).not.toHaveStyle({ overflowY: 'auto' });
    expect(screen.getByText('Clear filters false')).toHaveAttribute('data-layout', 'single');
  });

  it('uses the catalogue grid and the overall result count even for one item on the last page', async () => {
    settings.catalog = { showFilters: true, gridColumns: 3, showBreadcrumbs: false };
    getProducts.mockResolvedValue({ data: [{ id: 'last' }], meta: { total: 21, totalPages: 2, page: 2 } });
    mount('/tags/summer-planting?page=2');
    expect(await findResultCount('21 products')).toBeVisible();
    expect(screen.getByText('Clear filters false')).toHaveAttribute('data-layout', 'grid');
    expect(screen.getByText('Clear filters false')).toHaveAttribute('data-columns', '3');
    expect(screen.queryByRole('navigation', { name: 'breadcrumb' })).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Product filters' })).toBeVisible();
  });

  it('respects the compact listing setting and displays the count with no matching products', async () => {
    settings.catalog = { showFilters: false, templateLayout: 'compact-b2b-list' };
    getProducts.mockResolvedValue({ data: [], meta: { total: 0, totalPages: 0, page: 1 } });
    mount();
    expect(await findResultCount('0 products')).toBeVisible();
    expect(screen.getByText('Clear filters false')).toHaveAttribute('data-layout', 'compact-list');
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('keeps the filter sidebar available while scrolling through multiple rows', async () => {
    settings.catalog = { showFilters: true, gridColumns: 3 };
    getProducts.mockResolvedValue({ data: Array.from({ length: 6 }, (_, id) => ({ id })), meta: { total: 6, totalPages: 1, page: 1 } });
    mount();
    expect(await findResultCount('6 products')).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Product filters' })).toHaveStyle({ position: 'sticky', overflowY: 'auto' });
  });

  it('shows the optional tag image beside the collection heading', async () => {
    getPublicTag.mockResolvedValue({ data: { ...tag, image: { url: '/uploads/summer.jpg', alt: 'Summer garden' } } });
    mount();
    expect(await screen.findByRole('img', { name: 'Summer garden' })).toHaveAttribute('src', '/uploads/summer.jpg?mediaVersion=editable1');
    expect(screen.getByRole('heading', { level: 1, name: 'Summer Planting' })).toBeInTheDocument();
  });

  it('shows a readable title and description with canonical collection metadata', async () => {
    mount();
    expect(await screen.findByRole('heading', { level: 1, name: 'Summer Planting' })).toBeInTheDocument();
    expect(screen.getByText('Products for warm weather.')).toBeInTheDocument();
    const seo = screen.getByTestId('seo');
    expect(seo).toHaveAttribute('data-title', 'Summer Planting');
    expect(seo).toHaveAttribute('data-url', 'https://shop.example.test/tags/summer-planting');
    expect(JSON.parse(seo.dataset.schemas)[0]['@type']).toBe('CollectionPage');
    await waitFor(() => expect(getProducts).toHaveBeenCalledWith(expect.objectContaining({ tags: 'summer-planting' })));
  });
  it('pins the path tag when filters are cleared or a conflicting query tag is supplied', async () => {
    mount('/tags/summer-planting?tags=wrong-tag&search=tomato');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters true' }));
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'summer-planting', search: '' })));
    expect(screen.getByRole('button', { name: 'Clear filters false' })).toBeInTheDocument();
  });
  it('keeps the tag across pagination and sorting', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to page 2' }));
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'summer-planting', page: 2 })));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sort products' }));
    fireEvent.click(screen.getByRole('option', { name: 'Name: A to Z' }));
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'summer-planting', page: 1, sort: 'name_asc' })));
  });
  it('shows noindex and a catalog link for an unavailable tag without fetching products', async () => {
    getPublicTag.mockRejectedValue({ response: { status: 404 } }); mount();
    expect(await screen.findByRole('heading', { name: 'Tag not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse products' })).toHaveAttribute('href', '/products');
    expect(screen.getByTestId('seo')).toHaveAttribute('data-type', 'noindex');
    expect(getProducts).not.toHaveBeenCalled();
  });
  it('lets customers retry transient metadata failures', async () => {
    getPublicTag.mockRejectedValueOnce(new Error('Connection unavailable')); mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Summer Planting' })).toBeInTheDocument();
  });
  it('does not display a stale tag while a new tag is loading', async () => {
    let finish;
    getPublicTag.mockResolvedValueOnce({ data: tag }).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    mount(); await screen.findByRole('heading', { name: 'Summer Planting' });
    fireEvent.click(screen.getByRole('link', { name: 'Spring tag' }));
    expect(await screen.findByRole('status', { name: 'Loading tag' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Summer Planting' })).not.toBeInTheDocument();
    finish({ data: { ...tag, slug: 'spring', name: 'Spring' } });
    expect(await screen.findByRole('heading', { name: 'Spring' })).toBeInTheDocument();
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'spring' })));
  });
  it('falls back to the browser origin when canonical configuration is invalid', async () => {
    settings.seo.canonicalBaseUrl = 'invalid url'; mount();
    await screen.findByRole('heading', { name: 'Summer Planting' });
    expect(screen.getByTestId('seo')).toHaveAttribute('data-url', `${window.location.origin}/tags/summer-planting`);
  });
});
