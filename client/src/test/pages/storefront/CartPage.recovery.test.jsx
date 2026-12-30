import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CartPage from '../../../pages/storefront/CartPage';
import { CartProvider } from '../../../context/CartContext';
import { AuthContext } from '../../../context/AuthContext';
import cartService from '../../../services/cartService';
import { useCart } from '../../../hooks/useCart';

const { notify, settingsState } = vi.hoisted(() => ({ notify: vi.fn(), settingsState: { current: {} } }));
vi.mock('../../../services/cartService', () => ({ default: {
  getSaved: vi.fn(), moveItems: vi.fn(), getCart: vi.fn(), addItem: vi.fn(), updateItem: vi.fn(), removeItem: vi.fn(), clearCart: vi.fn(),
} }));
vi.mock('../../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: settingsState.current }),
  useFeature: () => true,
  useFeatureVisible: () => true,
  useFeaturesResolved: () => true,
  useComponentStyles: () => ({}),
  useCurrency: () => ({ formatPrice: value => `$${value}` }),
}));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify }) }));
vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../components/storefront/EnquiryModal', () => ({ default: () => null }));

const item = {
  id: 'item-1', quantity: 2,
  product: { id: 'product-1', name: 'Test product', slug: 'test-product', price: 10, quantity: 10 },
};
const response = items => ({ data: { data: { items } } });
const AddProduct = () => {
  const { addItem } = useCart();
  return <button onClick={() => addItem('product-1')}>Add product</button>;
};
const mount = () => render(
  <MemoryRouter><AuthContext.Provider value={{ user: null }}>
    <CartProvider><AddProduct /><CartPage /></CartProvider>
  </AuthContext.Provider></MemoryRouter>
);

beforeEach(() => {
  vi.resetAllMocks();
  cartService.getSaved.mockResolvedValue({ data: { data: [] } });
  cartService.getCart.mockResolvedValue(response([item]));
});

it('uses the selected variant photo and its library text in the cart', async () => {
  cartService.getCart.mockResolvedValue(response([{
    ...item,
    product: { ...item.product, images: [{ url: '/base.jpg', media: { alt: 'Base photo' } }] },
    variant: { stockQty: 5, images: [{ isPrimary: true, url: '/blue.jpg', alt: 'blue.jpg',
      media: { alt: 'Blue phone from the side', title: 'Side view' } }] },
  }]));
  mount();
  const photo = await screen.findByAltText('Blue phone from the side');
  expect(photo).toHaveAttribute('src', '/blue.jpg');
  expect(photo).toHaveAttribute('title', 'Side view');
});

it.each([false, true])('only shows quantity and shipping for the physical part of a cart (mixed = %s)', async (mixed) => {
  const download = {
    id: 'file', quantity: 1, variantId: 'pdf',
    product: { name: 'Workbook', price: 25, unit: 'pc', downloadEnabled: true, requiresShipping: false },
    variant: { id: 'pdf', price: 25, unlimitedStock: true, downloadFile: { format: 'PDF', sizeBytes: 8090 } },
  };
  cartService.getCart.mockResolvedValue(response(mixed ? [download, item] : [download]));
  mount();
  expect(await screen.findByText('PDF file · 7.9 KB')).toBeVisible();
  expect(screen.queryAllByRole('button', { name: 'Increase quantity' })).toHaveLength(mixed ? 1 : 0);
  expect(screen.queryAllByText('Shipping')).toHaveLength(mixed ? 1 : 0);
  expect(screen.queryByText(/Tracked & insured|COD|\/ pc/)).not.toBeInTheDocument();
});

describe('cart failure recovery', () => {
  it('clears a previous load error when adding a product succeeds', async () => {
    cartService.getCart.mockRejectedValueOnce(new Error('Offline'));
    cartService.addItem.mockResolvedValue(response([item]));
    mount();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }));
    expect(await screen.findByText('Test product')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('distinguishes a failed load from an empty cart and retries', async () => {
    cartService.getCart.mockRejectedValueOnce(new Error('Offline'));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load your cart');
    expect(screen.queryByText('Your cart is empty')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test product')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(cartService.getCart).toHaveBeenCalledTimes(2);
  });

  it('still shows the empty state after a successful empty response', async () => {
    cartService.getCart.mockResolvedValue(response([]));
    mount();
    expect(await screen.findByRole('link', { name: 'Browse Products' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['Increase quantity', 'updateItem', ['item-1', 3]],
    ['Remove', 'removeItem', ['item-1']],
    ['Clear all items', 'clearCart', []],
  ])('explains a failed %s and restores usable controls', async (label, method, args) => {
    cartService[method].mockRejectedValue({ response: { data: { error: { message: 'Please try again later.' } } } });
    mount();
    const button = await screen.findByRole('button', { name: label });
    fireEvent.click(button);
    await waitFor(() => expect(cartService[method]).toHaveBeenCalledWith(...args));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Please try again later.', 'error'));
    await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled());
    expect(screen.getByText('Test product')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decrease quantity' }).nextElementSibling).toHaveTextContent('2');
  });
});


describe('cart designer controls', () => {
  it.each([
    ['showCartTitle', /Shopping Cart/, 'Test product'],
    ['showCartProducts', 'Test product', 'Order Summary'],
    ['showCartSummary', 'Order Summary', 'Test product'],
  ])('hides only the selected Cart block with %s', async (key, hidden, visible) => {
    settingsState.current = { cartPage: { [key]: false } };
    mount();
    expect(await screen.findByText(visible)).toBeInTheDocument();
    expect(screen.queryByText(hidden)).not.toBeInTheDocument();
  });

  it('applies empty-cart copy and a safe internal recovery link', async () => {
    settingsState.current = { cartPage: { emptyStateTitle: 'Basket waiting', emptyStateText: 'Pick something you love.', emptyStateButtonLabel: 'Explore flowers', emptyStateButtonLink: '/category/flowers' } };
    cartService.getCart.mockResolvedValue(response([]));
    mount();
    expect(await screen.findByRole('heading', { name: 'Basket waiting' })).toBeInTheDocument();
    expect(screen.getByText('Pick something you love.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explore flowers' })).toHaveAttribute('href', '/category/flowers');
  });

  it('uses cart labels and respects optional CTA, payment, trust, secure and clear controls', async () => {
    settingsState.current = { cartPage: {
      cartTitle: 'Your basket', cartSubtitle: 'Check these items', summaryTitle: 'Your total',
      checkoutButtonLabel: 'Continue securely', showEnquiryButton: false,
      showContinueShopping: false, showClearCart: false, showTrustBadges: false,
      showPaymentMethods: false, showSecureCheckout: false,
    } };
    mount();
    expect(await screen.findByRole('heading', { name: /Your basket/ })).toBeInTheDocument();
    expect(screen.getByText('Check these items')).toBeInTheDocument();
    expect(screen.getByText('Your total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue securely' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enquire About Cart' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all items' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue shopping/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Easy Returns')).not.toBeInTheDocument();
    expect(screen.queryByText('WE ACCEPT')).not.toBeInTheDocument();
    expect(screen.queryByText('256-BIT SSL ENCRYPTED CHECKOUT')).not.toBeInTheDocument();
  });
});


describe('cart designer settings', () => {
  it('customizes the empty-cart recovery action with an internal path', async () => {
    settingsState.current = { cartPage: { emptyStateTitle: 'Basket empty', emptyStateText: 'Find something fresh.', emptyStateButtonLabel: 'Browse flowers', emptyStateButtonLink: '/category/flowers' } };
    cartService.getCart.mockResolvedValue(response([]));
    mount();
    expect(await screen.findByRole('heading', { name: 'Basket empty' })).toBeInTheDocument();
    expect(screen.getByText('Find something fresh.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse flowers' })).toHaveAttribute('href', '/category/flowers');
  });

  it('applies cart layout labels and optional recovery/trust/payment controls', async () => {
    settingsState.current = { cartPage: { cartTitle: 'Your basket', cartSubtitle: 'Check your items', summaryTitle: 'Your total', checkoutButtonLabel: 'Checkout securely', showEnquiryButton: false, showContinueShopping: false, showClearCart: false, showTrustBadges: false, showPaymentMethods: false, showSecureCheckout: false } };
    mount();
    expect(await screen.findByRole('heading', { name: /Your basket/ })).toBeInTheDocument();
    expect(screen.getByText('Check your items')).toBeInTheDocument();
    expect(screen.getByText('Your total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checkout securely' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enquire About Cart' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all items' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue shopping/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Easy Returns')).not.toBeInTheDocument();
    expect(screen.queryByText('WE ACCEPT')).not.toBeInTheDocument();
    expect(screen.queryByText('256-BIT SSL ENCRYPTED CHECKOUT')).not.toBeInTheDocument();
  });
});

it('saves only unavailable lines after consent and restores them through the cart API', async () => {
  const blocked = { ...item, id: 'blocked', deliveryBlocked: true, product: { ...item.product, name: 'Unavailable item' } };
  cartService.getCart.mockResolvedValue(response([item, blocked]));
  cartService.moveItems.mockResolvedValueOnce(response([item])).mockResolvedValueOnce(response([item, { ...blocked, deliveryBlocked: false }]));
  mount();
  const save = await screen.findByRole('button', { name: 'Save for later' });
  expect(cartService.moveItems).not.toHaveBeenCalled();
  expect(screen.getByText(/check out 2 available units/)).toBeVisible();
  cartService.getSaved.mockResolvedValue({ data: { data: [{ ...blocked, deliveryBlocked: false }] } });
  fireEvent.click(save);
  const restore = await screen.findByRole('button', { name: 'Move to cart' });
  expect(cartService.moveItems).toHaveBeenCalledWith('save', ['blocked']);
  cartService.getSaved.mockResolvedValue({ data: { data: [] } });
  fireEvent.click(restore);
  await waitFor(() => expect(screen.queryByText('Saved for later')).not.toBeInTheDocument());
  expect(cartService.moveItems).toHaveBeenCalledWith('restore', ['blocked']);
  expect(cartService.removeItem).not.toHaveBeenCalled();
});

it('never offers checkout with an empty remaining cart', async () => {
  cartService.getCart.mockResolvedValue(response([{ ...item, deliveryBlocked: true }]));
  mount();
  await screen.findByText('Temporarily unavailable');
  expect(screen.queryByText(/check out .*available units/)).not.toBeInTheDocument();
});
