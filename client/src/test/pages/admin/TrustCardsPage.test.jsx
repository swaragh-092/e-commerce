import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, it, expect } from 'vitest';
import Page from '../../../pages/admin/TrustCardsPage';
import api from '../../../services/api';
import { SettingsContext } from '../../../context/ThemeContext';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../../services/categoryService', () => ({ getCategoryTree: async () => ({ data: [] }) }));
vi.mock('../../../services/productService', () => ({ getProducts: async () => ({ data: [] }) }));
it('links to the saved product and explains when its assigned template hides cards', async () => {
    const productPage = { alternateTemplates: [
        { productSlugs: ['shirt'], settings: { sections: [{ type: 'value-props', hideOnMobile: true }] } },
    ] };
    api.get.mockImplementation(path => Promise.resolve({ data: { data: path.endsWith('/assignment/1') ? {
        product: { name: 'Summer shirt', slug: 'shirt', status: 'published', isEnabled: true },
        links: [{ id: 'c', name: 'Summer', is_primary: true }], overrides: [],
        defaults: [{ category_id: 'c', policy_group: 'returns', title: '14-day returns' }],
    } : [] } }));
    render(<MemoryRouter initialEntries={['/admin/trust-cards?product=1']}>
        <SettingsContext.Provider value={{ settings: { productPage } }}><Page /></SettingsContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'View on storefront' })).toHaveAttribute('href', expect.stringMatching(/\/products\/shirt$/));
    expect(screen.getByText(/hides trust cards on mobile/)).toBeVisible();
    expect(screen.getByText('14-day returns · Inherited')).toBeVisible();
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
    api.get.mockClear();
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
