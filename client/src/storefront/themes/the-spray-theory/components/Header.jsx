import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isDownloadItem } from '../../../features/product/availableStock';
import { useCart } from '../../../../hooks/useCart';
import { useWishlist } from '../../../../context/WishlistContext';
import { useCurrency, useFeature, useFeatureVisible, useSettings } from '../../../../hooks/useSettings';
import { getApiErrorMessage } from '../../../../utils/apiErrors';
import { getCartItemUnitPrice } from '../../../../utils/variantPricing';
import { getVariantOptionLabel } from '../../../../utils/variantOptions';
import { ReferenceHeader, storeIdentity } from './Navigation';
import { Icon, Modal } from './Products';
import { productInfo, useCatalogue, useCatalogueCategories } from './catalogue';

function CartDrawer({ onClose }) {
  const { cart, cartCount, removeItem, updateItem } = useCart();
  const { formatPrice } = useCurrency();
  const { settings } = useSettings();
  const checkout = useFeatureVisible('checkout');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const items = cart?.items || [];
  const subtotal = items.reduce((sum, item) => sum + getCartItemUnitPrice(item) * item.quantity, 0);
  const shipping = settings?.shipping || {};
  const threshold = shipping.method === 'free_above_threshold' ? Number(shipping.freeThreshold) || 0 : 0;
  const cash = amount => formatPrice(amount).replace(/\.00$/, '');
  async function change(item, quantity) {
    setPending(item.id);
    setError('');
    try {
      if (quantity > 0) await updateItem(item.id, quantity);
      else await removeItem(item.id);
    } catch (failure) {
      setError(getApiErrorMessage(failure, 'Your bag could not be updated.'));
    } finally {
      setPending(null);
    }
  }
  return <Modal className="tst-cart-modal" title="Your Shopping Bag" onClose={onClose}>
    <aside className="cart-drawer active">
      <div className="cart-drawer-header">
        <div className="cart-header-title"><Icon name="bag-shopping" /><h3>Your Shopping Bag ({cartCount})</h3></div>
        <button type="button" className="cart-close-btn" aria-label="Close cart" onClick={onClose}><Icon name="xmark" /></button>
      </div>
      {threshold > 0 && <div className="cart-shipping-bar">
        <div className="shipping-bar-text">{subtotal < threshold ? <>Add <strong>{cash(threshold - subtotal)}</strong> more for <strong>free shipping</strong></> : <strong>You qualify for free shipping!</strong>}</div>
        <div className="shipping-progress-track"><div className="shipping-progress-fill" style={{ width: `${Math.min(100, subtotal * 100 / threshold)}%` }} /></div>
      </div>}
      <div className="cart-drawer-items">
        {error && <p role="alert" className="tst-error">{error}</p>}
        {items.length === 0 ? <div className="cart-empty-view">
          <div className="empty-icon-wrap"><Icon name="spray-can-sparkles" /></div>
          <h4>Your bag is currently empty</h4>
          <Link to="/products" className="btn-empty-shop" onClick={onClose}>Explore products →</Link>
        </div> : <div className="cart-items-list">{items.map(item => {
          const product = item.product || item.Product || {};
          const info = productInfo(product, item.variant);
          const disabled = pending !== null;
          return <div className="cart-item-row" key={item.id}>
            <div className="cart-item-thumb"><img src={info.image} {...info.imageText} /></div>
            <div className="cart-item-details">
              <span className="cart-item-brand">{info.brand}</span>
              <Link to={info.href} className="cart-item-title" onClick={onClose}>{product.name}</Link>
              {item.variant && <span className="cart-item-size-tag">{getVariantOptionLabel(item.variant)}</span>}
              {isDownloadItem(item) ? <span>Digital download</span> : <div className="cart-item-qty-controls">
                <button type="button" aria-label={`Decrease quantity for ${product.name}`} disabled={disabled || item.quantity <= 1} onClick={() => change(item, item.quantity - 1)}>−</button>
                <span>{item.quantity}</span>
                <button type="button" aria-label={`Increase quantity for ${product.name}`} disabled={disabled} onClick={() => change(item, item.quantity + 1)}>+</button>
              </div>}
            </div>
            <div className="cart-item-pricing"><span className="cart-item-price">{cash(getCartItemUnitPrice(item) * item.quantity)}</span>
              <button type="button" className="cart-item-remove" aria-label={`Remove ${product.name}`} disabled={disabled} onClick={() => change(item, 0)}><Icon name="trash-can" style="regular" /></button></div>
          </div>;
        })}</div>}
      </div>
      {items.length > 0 && <div className="cart-drawer-footer">
        <div className="cart-pricing-summary">
          <div className="price-row"><span>Subtotal</span><span className="price-val">{cash(subtotal)}</span></div>
          {items.some(item => !isDownloadItem(item) && item.product?.requiresShipping !== false) &&
            <div className="price-row"><span>Shipping</span><span>Calculated at checkout</span></div>}
        </div>
        {checkout && <Link to="/checkout" className="btn-cart-checkout" onClick={onClose}>Proceed to Checkout →</Link>}
        <button type="button" className="btn-cart-continue" onClick={onClose}>Continue Exploring Fragrances</button>
      </div>}
    </aside>
  </Modal>;
}

function SearchDialog({ onClose, showCategoryDropdown }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const navigate = useNavigate();
  const { allCategories } = useCatalogueCategories();
  const activeCategory = showCategoryDropdown ? category : '';
  const { products: results, loading, error } = useCatalogue({ search: query, category: activeCategory, limit: 6 });
  return <Modal className="search-modal-backdrop" title="Search products" onClose={onClose}>
    <div className="search-modal-box">
      <button className="search-modal-close" type="button" aria-label="Close search" onClick={onClose}><Icon name="xmark" /></button>
      <div className="search-modal-header">
        <span className="search-modal-eyebrow">STORE CATALOGUE</span>
        <h3 className="search-modal-title">Search products</h3>
      </div>
      <form className="search-bar-wrap" onSubmit={event => {
        event.preventDefault();
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        if (activeCategory) params.set('category', activeCategory);
        if (!params.size) return;
        onClose();
        navigate('/products?' + params);
      }}>
        <div className="search-bar-inner">
          <Icon name="magnifying-glass" />
          <input value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" aria-label="Search products"
            placeholder="Search products by name or keyword" />
          {query && <button className="search-clear-btn" type="button" aria-label="Clear search" onClick={() => setQuery('')}><Icon name="xmark" /></button>}
        </div>
        {showCategoryDropdown && allCategories.length > 0 && <select className="tst-search-category" aria-label="Search category"
          value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">All categories</option>
          {allCategories.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}
        </select>}
      </form>
      <div className="search-results-wrapper">
        <div className="search-section-label">{query ? 'Search Results' : 'Products'}</div>
        <div className="search-results-list">
          {error ? <p role="alert">{error}</p> : loading ? <p role="status">Loading products…</p> : !results.length && <p role="status">No matching products.</p>}
          {results.map(product => {
            const info = productInfo(product);
            return <Link className="tst-modal-result" key={product.id} to={info.href} onClick={onClose}>
              <img src={info.image} {...info.imageText} /><span><strong>{product.name}</strong><br />{info.brand}</span>
            </Link>;
          })}
        </div>
      </div>
    </div>
  </Modal>;
}

export default function Header({ settings = {}, navigation = {} }) {
  const { cartCount } = useCart();
  const { wishlistCount } = useWishlist();
  const cartVisible = useFeatureVisible('cart');
  const showCart = navigation.showCart ?? cartVisible;
  const wishlistEnabled = useFeature('wishlist');
  const showWishlist = navigation.showWishlist ?? wishlistEnabled;
  const accountsEnabled = useFeature('customers');
  const showAccount = accountsEnabled && navigation.showAccount !== false;
  const showBrands = useFeature('brands');
  const showBlogs = useFeature('blogs');
  const { settings: store } = useSettings();
  const { categories } = useCatalogueCategories();
  const [view, setView] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const close = useCallback(() => setView(''), []);
  useEffect(() => { close(); }, [location.key, close]);
  useEffect(() => {
    const scroll = () => setScrolled(window.scrollY > 40);
    scroll();
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, []);
  useEffect(() => {
    if (view !== 'menu') return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const check = () => { if (desktop.matches || navigation.showMenu === false) close(); };
    check();
    desktop.addEventListener('change', check);
    return () => desktop.removeEventListener('change', check);
  }, [view, close, navigation.showMenu]);
  const actions = {
    search: navigation.showSearch !== false && <button key="search" type="button" className="header-icon-btn"
      aria-label="Search products" onClick={() => setView('search')}><Icon name="magnifying-glass" /></button>,
    account: showAccount && <Link key="account" to="/account" className="header-icon-btn" aria-label="User Account">
      <Icon name="user" style="regular" /></Link>,
    wishlist: showWishlist && <Link key="wishlist" to="/wishlist" className="header-icon-btn" aria-label="View Wishlist">
      <Icon name="heart" style="regular" />{wishlistCount > 0 && <span className="wishlist-badge-count">{wishlistCount}</span>}</Link>,
    cart: showCart && <button key="cart" type="button" className="header-icon-btn" aria-label="View Shopping Cart" onClick={() => setView('cart')}>
      <Icon name="bag-shopping" /><span id="headerCartCount" className="cart-badge-count">{cartCount}</span></button>,
  };
  return <>
    <ReferenceHeader identity={storeIdentity(store, navigation)} navigation={navigation} categories={categories} settings={settings}
      capabilities={{ brands: showBrands, blogs: showBlogs }} menuOpen={view === 'menu'} scrolled={scrolled}
      toggleMenu={() => setView(value => value === 'menu' ? '' : 'menu')} closeMenu={close}
      actions={(navigation.actionsOrder || ['search', 'account', 'wishlist', 'cart']).map(action => actions[action])} />
    {view === 'cart' && showCart && <CartDrawer onClose={close} />}
    {view === 'search' && navigation.showSearch !== false && <SearchDialog onClose={close} showCategoryDropdown={navigation.showCategoryDropdown} />}
  </>;
}
