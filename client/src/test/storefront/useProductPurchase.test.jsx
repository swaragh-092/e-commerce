import { act, renderHook } from '@testing-library/react';
import { Router } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { CartContext } from '../../context/CartContext';
import { useProductPurchase } from '../../storefront/features/product/useProductPurchase';

it('uses the latest variant for immediate purchase actions while the router is still updating', async () => {
  const navigator = { replace: vi.fn(), push: vi.fn() };
  const addItem = vi.fn();
  const product = {
    id: 'shirt', type: 'variable', variants: [
      { id: '1', sku: 'black', stockQty: 5 },
      { id: '2', sku: 'red', stockQty: 3 },
    ],
  };
  // Keep the old location for the duration of the simulated router transition.
  const wrapper = ({ children }) => (
    <Router navigator={navigator} location="/products/shirt?variant=black">
      <CartContext.Provider value={{ addItem }}>{children}</CartContext.Provider>
    </Router>
  );
  const { result } = renderHook(() => useProductPurchase(product), { wrapper });
  act(() => result.current.setQty(4));
  act(() => result.current.handleVariantSelect(product.variants[1]));
  expect(navigator.replace.mock.calls[0][0].search).toBe('?variant=red');
  expect(result.current.qty).toBe(1);
  act(() => result.current.setQty(2));
  await act(() => result.current.handleAddToCart());
  expect(addItem).toHaveBeenCalledWith('shirt', 2, '2');
  await act(() => result.current.handleBuyNow());
  expect(navigator.push.mock.calls[0][1].buyNowItem).toMatchObject({ variantId: '2', quantity: 2 });
});

it('keeps a blocked variant unavailable even when stock exists', async () => {
  const navigator = { replace: vi.fn(), push: vi.fn() };
  const addItem = vi.fn();
  const product = { id: 'shirt', type: 'variable', variants: [{ id: '1', sku: 'black', stockQty: 5, deliveryBlocked: true }] };
  const wrapper = ({ children }) => (
    <Router navigator={navigator} location="/products/shirt?variant=black">
      <CartContext.Provider value={{ addItem }}>{children}</CartContext.Provider>
    </Router>
  );
  const { result } = renderHook(() => useProductPurchase(product), { wrapper });
  expect(result.current.stockAvailable).toBe(false);
  await act(() => result.current.handleAddToCart());
  await act(() => result.current.handleBuyNow());
  expect(addItem).not.toHaveBeenCalled();
  expect(navigator.push).not.toHaveBeenCalled();
});
