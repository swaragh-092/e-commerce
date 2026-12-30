import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, vi, it, expect } from 'vitest';
import Page from '../../../pages/admin/TrustCardsPage';
import api from '../../../services/api';
import { SettingsContext } from '../../../context/ThemeContext';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../../services/categoryService', () => ({ getCategoryTree: async () => ({ data: [] }) }));

beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset();
});

it('links to the saved product and explains when its assigned template hides cards', async () => {
    const productPage = { alternateTemplates: [
        { productSlugs: ['shirt'], settings: { sections: [{ type: 'value-props', hideOnMobile: true }] } },
    ] };
    const assignment = {
        product: { name: 'Summer shirt', slug: 'shirt', status: 'published', isEnabled: true },
        links: [{ id: 'c', name: 'Summer', is_primary: true }], overrides: [],
        defaults: [{ category_id: 'c', policy_group: 'returns', title: '14-day returns' }],
    };
    api.get.mockImplementation(async path => {
        if (path.endsWith('/products')) return { data: { data: { products: [], hasNext: false } } };
        return { data: { data: path.endsWith('/assignment/1') ? assignment : [] } };
    });
    render(<MemoryRouter initialEntries={['/admin/trust-cards?product=1']}>
        <SettingsContext.Provider value={{ settings: { productPage } }}><Page /></SettingsContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'View on storefront' })).toHaveAttribute('href', expect.stringMatching(/\/products\/shirt$/));
    expect(screen.getByText(/hides trust cards on mobile/)).toBeVisible();
    expect(screen.getByText('14-day returns · Inherited')).toBeVisible();
});
it('refreshes the product search and library usage after saving an assignment', async () => {
    let saved;
    api.get.mockImplementation(async path => {
        if (path.endsWith('/products')) return { data: { data: { products: [
            { id: '1', name: 'Shirt', status: 'published', primary_category: saved?.primaryCategoryId === 'c' ? 'Summer' : 'Winter' },
        ], hasNext: false } } };
        if (path.endsWith('/library')) return { data: { data: [
            { id: 'card', title: 'Returns', active: true, policy_group: 'returns', usage: saved?.overrides.length ?? 0 },
        ] } };
        return { data: { data: {
            links: [{ id: 'w', name: 'Winter', is_primary: true }, { id: 'c', name: 'Summer' }],
            defaults: [], overrides: [],
        } } };
    });
    api.put.mockImplementation(async (_, body) => { saved = body; });
    render(<MemoryRouter initialEntries={['/admin/trust-cards?view=products']}><Page /></MemoryRouter>);
    expect(await screen.findByText('Published · Winter')).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Manage trust cards for Shirt' }));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Primary category/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Summer' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /returns/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Returns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }));
    expect(await screen.findByText('Product assignments saved.')).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Back to products' }));
    expect(await screen.findByText('Published · Summer')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Card library' }));
    expect(await screen.findByText('returns · 1 assignment')).toBeVisible();
});
it('shows loading until the library request resolves', async () => {
    let finish;
    api.get.mockImplementation(path => path.endsWith('/library')
        ? new Promise(resolve => { finish = resolve; })
        : Promise.resolve({ data: { data: [] } }));
    render(<MemoryRouter><Page /></MemoryRouter>);
    expect(screen.getByText('Loading trust cards…')).toBeTruthy();
    expect(screen.queryByText('No trust cards yet')).toBeNull();
    finish({ data: { data: [{ id: '1', title: 'Returns', active: true, usage: 1 }] } });
    expect(await screen.findByText('Returns')).toBeTruthy();
});
it('updates the library from the save response without a follow-up read', async () => {
    api.get.mockImplementation(path => Promise.resolve({ data: { data: path.endsWith('/library') ? [
        { id: '1', title: 'Returns', policy_group: 'returns', details: 'Within seven days', icon: 'return', active: true, usage: 1 },
    ] : [] } }));
    api.put.mockResolvedValue({ data: { data: {
        id: '1', title: 'Updated Returns', policy_group: 'returns', details: 'Within seven days', icon: 'return', active: true,
    } } });
    render(<MemoryRouter><Page /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Returns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Trust card saved.')).toBeTruthy();
    expect(screen.getByText('Updated Returns')).toBeTruthy();
    expect(api.get.mock.calls.filter(([path]) => path.endsWith('/library'))).toHaveLength(1);
});
it('normalizes a new policy group before saving', async () => {
    api.get.mockResolvedValue({ data: { data: [] } });
    api.put.mockResolvedValue({ data: { data: { id: '2', title: 'Test', policy_group: 'test' } } });
    render(<MemoryRouter><Page /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Create card' }));
    for (const label of [/^Title/, /^Policy group/, /^Details/]) {
        fireEvent.change(screen.getByLabelText(label), { target: { value: 'Test' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ policy_group: 'test' })));
});

it('uses a single server-side search list and distinguishes uncategorized products', async () => {
    api.get.mockImplementation(async (path, config) => {
        if (!path.endsWith('/products')) return { data: { data: [] } };
        const red = { id: 'red', name: 'Red Shirt', sku: 'RED-1', status: 'published', category_state: 'uncategorized' };
        const green = { id: 'green', name: 'Green Shirt', status: 'draft', category_state: 'needs-primary' };
        return { data: { data: {
            products: config.params.search === 'red' ? [red] : [red, green], hasNext: false,
        } } };
    });
    render(<MemoryRouter initialEntries={['/admin/trust-cards?view=products']}><Page /></MemoryRouter>);
    expect(await screen.findByText('Green Shirt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Assign category for Red Shirt' }))
        .toHaveAttribute('href', '/admin/products/red/edit');
    expect(screen.getByText('Draft · Needs primary category')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search by product name or SKU' }), { target: { value: 'red' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/trust-cards/products',
        { params: { search: 'red', category: 'all', status: 'all', offset: 0 } }));
    expect(await screen.findByText('Red Shirt')).toBeInTheDocument();
    expect(screen.queryByText('Green Shirt')).toBeNull();
});
