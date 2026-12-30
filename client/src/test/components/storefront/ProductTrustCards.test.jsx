import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProductTrustCards from '../../../components/storefront/ProductTrustCards';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const theme = createTheme();
const view = (quantity = 1, props = {}) => (
    <ThemeProvider theme={theme}>
        <ProductTrustCards productId="product-id" variantId="variant-id" quantity={quantity} showCod {...props} />
    </ThemeProvider>
);

describe('ProductTrustCards', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        api.get.mockResolvedValue({ data: { data: [{
            id: 'returns', icon: 'return', title: '7-Day Return', details: 'Keep the original packaging.',
        }] } });
    });

    it('opens the terms for an assigned card', async () => {
        render(view());
        fireEvent.click(await screen.findByRole('button', { name: '7-Day Return' }));
        expect(await screen.findByText('Keep the original packaging.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('keeps the assigned order and displays plain-text details and only valid policy links', async () => {
        api.get.mockResolvedValue({ data: { data: [
            { id: 'support', title: 'Support', icon: 'support', details: 'Line one\nLine two', link: 'https://example.org/support' },
            { id: 'old', title: 'Archived', details: 'Old terms', active: false },
            { id: 'returns', title: 'Returns', icon: 'return', details: '<b>Original box</b>', link: 'javascript:alert(1)' },
        ] } });
        render(view(1, { showCod: false }));
        const region = await screen.findByRole('region', { name: 'Product policies' });
        const buttons = within(region).getAllByRole('button');
        expect(buttons.map(button => button.textContent)).toEqual(['Support', 'Returns']);
        fireEvent.click(buttons[0]);
        expect(screen.getByRole('dialog', { name: 'Support' })).toHaveTextContent('Line one Line two');
        expect(screen.getByRole('link', { name: 'View full policy' })).toHaveAttribute('href', 'https://example.org/support');
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        fireEvent.click(buttons[1]);
        expect(screen.getByText('<b>Original box</b>')).toBeVisible();
        expect(screen.queryByRole('link')).toBeNull();
    });

    it('offers a retry on failure and ignores a late response after navigation', async () => {
        let finish;
        api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
            .mockRejectedValueOnce(new Error('Unavailable'));
        const { rerender } = render(view());
        const { signal } = api.get.mock.calls[0][1];
        rerender(view(1, { productId: 'second' }));
        expect(signal.aborted).toBe(true);
        fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
        expect(await screen.findByRole('button', { name: '7-Day Return' })).toBeVisible();
        expect(api.get).toHaveBeenLastCalledWith('/trust-cards/product/second', expect.any(Object));
        await act(async () => finish({ data: { data: [] } }));
        expect(screen.getByRole('button', { name: '7-Day Return' })).toBeVisible();
    });

    it('omits the whole region for empty assignments without COD or a disabled storefront', async () => {
        api.get.mockResolvedValueOnce({ data: { data: [] } })
            .mockResolvedValueOnce({ data: { data: [], meta: { enabled: false } } });
        const { rerender } = render(view(1, { showCod: false }));
        await act(async () => api.get.mock.results[0].value);
        expect(screen.queryByRole('region')).toBeNull();
        rerender(view(1, { productId: 'second' }));
        await act(async () => api.get.mock.results[1].value);
        expect(screen.queryByRole('region')).toBeNull();
    });

    it('checks actual item details and clears the COD result when quantity changes', async () => {
        api.post.mockResolvedValue({ data: { data: { status: 'available' } } });
        const { rerender } = render(view());
        fireEvent.click(await screen.findByRole('button', { name: 'Check COD availability' }));
        const input = await screen.findByRole('textbox', { name: /Delivery PIN code/ });
        expect(input).toHaveAttribute('inputmode', 'numeric');
        fireEvent.change(input, { target: { value: '001234' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check availability' }));
        expect(api.post).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { value: '560001' } });
        fireEvent.click(await screen.findByRole('button', { name: 'Check availability' }));
        await screen.findByRole('alert');
        expect(api.post).toHaveBeenCalledWith('/shipping/cod-preview', {
            pincode: '560001', productId: 'product-id', variantId: 'variant-id', quantity: 1,
        }, expect.any(Object));
        rerender(view(2));
        expect(screen.queryByRole('alert')).toBeNull();
        rerender(view(1));
        expect(screen.queryByRole('alert')).toBeNull();
        expect(api.post).toHaveBeenCalledTimes(1);
    });
});
