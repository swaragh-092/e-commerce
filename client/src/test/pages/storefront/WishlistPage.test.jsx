import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { CartContext } from '../../../context/CartContext';
import { NotificationProvider } from '../../../context/NotificationContext';
import { SettingsContext } from '../../../context/ThemeContext';
import { useWishlist } from '../../../context/WishlistContext';
import WishlistPage from '../../../pages/storefront/WishlistPage';

vi.mock('../../../context/WishlistContext', () => ({ useWishlist: vi.fn() }));

it('keeps the digital product label when a saved download is unavailable', async () => {
  useWishlist.mockReturnValue({ refreshWishlist: async () => ({ items: [{
    id: 'saved', Product: { id: 'guide', name: 'Guide', slug: 'guide', downloadEnabled: true },
    availability: { inStock: false },
  }] }) });
  render(<MemoryRouter><SettingsContext.Provider value={{ features: { wishlist: true } }}>
    <NotificationProvider><CartContext.Provider value={{}}><WishlistPage /></CartContext.Provider></NotificationProvider>
  </SettingsContext.Provider></MemoryRouter>);
  expect(await screen.findByText('Digital Product')).toBeVisible();
  expect(screen.getByText('Download unavailable')).toBeVisible();
  expect(screen.queryByText('Out of Stock')).toBeNull();
});

it('uses the matching variant and base image text for wishlist items', async () => {
  const Product = { id: 'phone', name: 'Mobile phone', slug: 'phone', images: [
    { url: '/base.jpg', media: { alt: 'Mobile phone front', title: 'Front view' } },
  ] };
  useWishlist.mockReturnValue({ refreshWishlist: async () => ({ items: [
    { id: 'base', Product },
    { id: 'variant', Product, variant: { id: 'blue', media: { url: '/blue.jpg', alt: 'Blue phone', title: 'Blue finish' } } },
  ] }) });
  render(<MemoryRouter><SettingsContext.Provider value={{ features: { wishlist: true } }}>
    <NotificationProvider><CartContext.Provider value={{}}><WishlistPage /></CartContext.Provider></NotificationProvider>
  </SettingsContext.Provider></MemoryRouter>);
  const variant = await screen.findByAltText('Blue phone');
  expect(variant).toHaveAttribute('src', '/blue.jpg');
  expect(variant).toHaveAttribute('title', 'Blue finish');
  expect(screen.getByAltText('Mobile phone front')).toHaveAttribute('title', 'Front view');
});

it('uses a gap between wrapping wishlist badges and allows long variant labels to wrap', async () => {
  const optionLabel = 'colour: SkyBlue, RAM: 4GB, Storage: 256GB';
  useWishlist.mockReturnValue({ refreshWishlist: async () => ({ items: [{
    id: 'saved', Product: { id: 'phone', name: 'Mobile phone', slug: 'phone' },
    variant: { id: 'blue', optionLabel }, availability: { inStock: true },
  }] }) });
  render(<MemoryRouter><SettingsContext.Provider value={{ features: { wishlist: true } }}>
    <NotificationProvider><CartContext.Provider value={{}}><WishlistPage /></CartContext.Provider></NotificationProvider>
  </SettingsContext.Provider></MemoryRouter>);

  const label = await screen.findByText(optionLabel);
  const badges = screen.getByText('In Stock').closest('.MuiStack-root');
  expect(badges).toContainElement(label);
  expect(badges).toHaveStyle({ flexWrap: 'wrap', gap: '8px' });
  expect(getComputedStyle(label).overflowWrap).toBe('anywhere');
  expect(label.closest('.MuiChip-root')).toHaveStyle({ height: 'auto' });
});
