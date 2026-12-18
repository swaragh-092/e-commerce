import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { CartContext } from '../../../context/CartContext';
import { NotificationProvider } from '../../../context/NotificationContext';
import { SettingsContext } from '../../../context/ThemeContext';
import { useWishlist } from '../../../context/WishlistContext';
import WishlistPage from '../../../pages/storefront/WishlistPage';

vi.mock('../../../context/WishlistContext', () => ({ useWishlist: vi.fn() }));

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
