import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProductTrustCards from '../../../components/storefront/ProductTrustCards';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const theme = createTheme();
const view = (quantity = 1) => (
    <ThemeProvider theme={theme}>
        <ProductTrustCards productId="product-id" variantId="variant-id" quantity={quantity} showCod />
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

    it('checks actual item details and clears the COD result when quantity changes', async () => {
        api.post.mockResolvedValue({ data: { data: { status: 'available' } } });
        const { rerender } = render(view());
        fireEvent.click(await screen.findByRole('button', { name: 'Check COD availability' }));
        fireEvent.change(await screen.findByRole('textbox', { name: /Delivery PIN code/ }), { target: { value: '560001' } });
        fireEvent.click(await screen.findByRole('button', { name: 'Check availability' }));
        await screen.findByRole('alert');
        expect(api.post).toHaveBeenCalledWith('/shipping/cod-preview', {
            pincode: '560001', productId: 'product-id', variantId: 'variant-id', quantity: 1,
        }, expect.any(Object));
        rerender(view(2));
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
