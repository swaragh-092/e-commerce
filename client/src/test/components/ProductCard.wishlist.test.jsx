import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProductCard from '../../components/product/ProductCard';
import { WishlistProvider } from '../../context/WishlistContext';
import { wishlistService } from '../../services/wishlistService';

const settings = vi.hoisted(() => ({ actionPlacement: 'footer', notify: vi.fn() }));
vi.mock('../../hooks/useSettings', () => ({
  useCurrency: () => ({ formatPrice: String }),
  useSettings: () => ({ settings: {} }),
  useComponentStyles: () => ({ actionPlacement: settings.actionPlacement }),
  useFeature: (name) => name === 'wishlist',
  useFeatureVisible: () => false,
}));
vi.mock('../../hooks/useCart', () => ({ useCart: () => ({}) }));
vi.mock('../../context/NotificationContext', () => ({ useNotification: () => ({ notify: settings.notify }) }));
vi.mock('../../services/wishlistService', () => ({
  wishlistService: { getWishlist: vi.fn(), addItem: vi.fn(), removeItem: vi.fn() },
}));

const product = {
  id: 'phone', slug: 'phone', name: 'Phone', type: 'variable', price: 20000,
  defaultVariantId: 'default',
  variants: [
    { id: 'other', price: 22000, stockQty: 3 },
    { id: 'default', price: 20000, stockQty: 5 },
  ],
};

const mount = (item = product) => render(
  <MemoryRouter><WishlistProvider><ProductCard product={item} /></WishlistProvider></MemoryRouter>,
);

beforeEach(() => {
  vi.resetAllMocks();
  settings.actionPlacement = 'footer';
  let items = [];
  wishlistService.getWishlist.mockImplementation(async () => ({ data: items }));
  wishlistService.addItem.mockImplementation(async (productId, variantId) => {
    items = [...items, { productId, variantId }];
  });
  wishlistService.removeItem.mockImplementation(async (productId, variantId) => {
    items = items.filter((item) => item.productId !== productId || item.variantId !== variantId);
  });
});

describe('Product card wishlist', () => {
  it.each(['footer', 'image-overlay'])('saves and removes the default variant from the %s heart', async (placement) => {
    settings.actionPlacement = placement;
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Wishlist' }));
    expect(wishlistService.addItem).toHaveBeenCalledWith(product.id, product.defaultVariantId);

    const remove = await screen.findByRole('button', { name: 'Remove from Wishlist' });
    await waitFor(() => expect(remove).toBeEnabled());
    fireEvent.click(remove);
    expect(wishlistService.removeItem).toHaveBeenCalledWith(product.id, product.defaultVariantId);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Wishlist' })).toBeEnabled());
  });

  it('can remove an older product-only entry from the listing heart', async () => {
    wishlistService.getWishlist.mockResolvedValueOnce({ data: [{ productId: product.id, variantId: null }] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Wishlist' }));
    expect(wishlistService.removeItem).toHaveBeenCalledWith(product.id, null);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Wishlist' })).toBeEnabled());
  });

  it('saves a simple product without a variant', async () => {
    mount({ ...product, type: 'simple', variants: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Add to Wishlist' }));
    expect(wishlistService.addItem).toHaveBeenCalledWith(product.id, null);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove from Wishlist' })).toBeEnabled());
  });
});
