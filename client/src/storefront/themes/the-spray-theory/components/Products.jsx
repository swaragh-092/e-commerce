import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { useCart } from '../../../../hooks/useCart';
import DigitalProductBadge from '../../../../components/product/DigitalProductBadge';
import { useWishlist } from '../../../../context/WishlistContext';
import { useCurrency, useFeature, useFeatureVisible } from '../../../../hooks/useSettings';
import { wishlistService } from '../../../../services/wishlistService';
import { getApiErrorMessage } from '../../../../utils/apiErrors';
import { isReadOnlyStorefrontPreview } from '../../../../utils/previewStorage';
import { getAvailableStock } from '../../../features/product/availableStock';
import { getDefaultVariant } from '../../../features/product/variantSelection';
import { productInfo } from './catalogue';

export function Icon({ name, style = 'solid' }) {
  return <i aria-hidden="true" className={`fa-${style} fa-${name}`} />;
}

export function Modal({ className = '', title, children, onClose }) {
  const box = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const escape = event => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const items = [...(box.current?.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), summary') || [])]
          .filter(item => item.getClientRects().length > 0);
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault();
          items.at(-1).focus();
        } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
          event.preventDefault();
          items[0].focus();
        }
      }
    };
    document.addEventListener('keydown', escape);
    document.body.classList.add('modal-open');
    (box.current?.querySelector('input, button') || box.current)?.focus();
    return () => {
      document.removeEventListener('keydown', escape);
      document.body.classList.remove('modal-open');
      if (previous?.isConnected) previous.focus();
    };
  }, [onClose]);
  const target = document.querySelector('[data-react-store-theme="the-spray-theory"]') || document.body;
  return createPortal(<div className={`modal-backdrop active ${className}`} ref={box} role="dialog" tabIndex={-1} aria-modal="true" aria-label={title}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    {children}
  </div>, target);
}

function Purchase({ product, compact, listing, bottle }) {
  const info = productInfo(product);
  const { addItem } = useCart();
  const { formatPrice } = useCurrency();
  const canBuy = useFeatureVisible('cart');
  const pricingEnabled = useFeatureVisible('pricing');
  const showPrice = useFeature('showPrice') && pricingEnabled;
  const [variantId, setVariantId] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const available = option => getAvailableStock(option, 'stockQty') > 0;
  const variant = info.options.find(option => option.id === variantId) || getDefaultVariant(product, info.options);
  const selections = listing && info.options.length > 3 ? (
    <select className="decant-variant-select" aria-label={`Variant for ${product.name}`} value={variant?.id || ''}
      onChange={event => { setVariantId(event.target.value); setMessage(''); }}>
      {info.options.map(option => <option key={option.id} value={option.id} disabled={!available(option)}>{option.label}</option>)}
    </select>
  ) : info.options.length > 0 && <div className={listing ? 'decant-size-pills' : 'size-pill-group'} role="group" aria-label="Product variants">
    {info.options.map(option => <button key={option.id} type="button" aria-pressed={variant?.id === option.id}
      disabled={!available(option)} className={`${listing ? 'd-size-btn' : 'size-pill'}${variant?.id === option.id ? ' active' : ''}`}
      onClick={() => { setVariantId(option.id); setMessage(''); }}>{option.label}</button>)}
  </div>;
  const price = <div className={listing ? 'decant-price-wrap' : 'product-price'}>
    <span className={listing ? 'decant-price-val' : 'price-val'}>{formatPrice(info.price(variant)).replace(/\.00$/, '')}</span>
  </div>;
  const requiresVariant = product.type === 'variable' || product.hasVariants;
  const stock = variant ? available(variant) : getAvailableStock(product, 'quantity') > 0;
  const action = canBuy && (requiresVariant && !variant
    ? <Link className="btn-add-bottle" to={info.href}>View options</Link>
    : <button type="button"
        className={listing ? 'btn-decant-cart' : bottle || !compact ? 'btn-add-bottle' : 'btn-add-cart'}
        aria-label={`Add ${product.name} to bag`} disabled={!stock || saving || isReadOnlyStorefrontPreview}
        onClick={async () => {
          setSaving(true);
          setMessage('');
          try {
            await addItem(product.id, 1, variant?.id || null);
            setMessage('Added to your bag.');
          } catch (error) {
            setMessage(getApiErrorMessage(error, 'The product could not be added to your bag.'));
          } finally { setSaving(false); }
        }}>
        <Icon name={listing ? 'cart-shopping' : 'bag-shopping'} />
        {bottle || !compact ? (saving ? ' Adding…' : stock ? ' Add to Bag' : ' Out of stock') : null}
      </button>);
  return <>
    {showPrice && price}
    {listing ? <>
      {selections}
      {action && <div className="decant-actions-strip">{action}</div>}
    </> : <div className="product-controls">{selections}{action}</div>}
    {message && <p role="status" className="tst-action-message">{message}</p>}
  </>;
}

export function ProductCard({ product, listing = false, bottle = false }) {
  const info = productInfo(product);
  const { isInWishlist, setWishlistItem } = useWishlist();
  const enableWishlist = useFeature('wishlist');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [quickView, setQuickView] = useState(false);
  const defaultVariantId = getDefaultVariant(product)?.id ?? null;
  const savedVariantId = isInWishlist(product.id, defaultVariantId) ? defaultVariantId : null;
  const saved = isInWishlist(product.id, savedVariantId);
  return <article className={listing ? 'decant-card-item' : `product-card${bottle ? ' bottle-card' : ''}`}>
    <div className="tst-card-media">
      <Link className={listing ? 'decant-card-thumb' : 'product-thumb'} to={info.href}>
        <img src={info.image} {...info.imageText} loading="lazy" />
      </Link>
      <div className="tst-card-actions">
        {enableWishlist && (product.type !== 'variable' || defaultVariantId) && <button type="button" className={listing ? 'decant-wishlist-toggle' : 'btn-wishlist'}
          aria-label={`${saved ? 'Remove' : 'Save'} ${product.name} ${saved ? 'from' : 'to'} wishlist`}
          aria-pressed={saved} disabled={pending || isReadOnlyStorefrontPreview}
          onClick={async () => {
            setPending(true);
            setError('');
            try {
              const variantId = saved ? savedVariantId : defaultVariantId;
              await wishlistService[saved ? 'removeItem' : 'addItem'](product.id, variantId);
              setWishlistItem(product.id, variantId, !saved);
            } catch (error) {
              setError(getApiErrorMessage(error, 'Your wishlist could not be updated.'));
            } finally { setPending(false); }
          }}><Icon name="heart" style={saved ? 'solid' : 'regular'} /></button>}
        {!listing && <button type="button" className="btn-card-quickview" aria-label={`Quick view ${product.name}`}
          onClick={() => setQuickView(true)}><Icon name="eye" style="regular" /></button>}
      </div>
    </div>
    <div className={listing ? 'decant-card-details' : 'product-info'}>
      {!listing && <span className="product-brand">{info.brand}</span>}
      {product.downloadEnabled && <DigitalProductBadge compact />}
      <h3 className={listing ? 'decant-title' : 'product-title'}><Link to={info.href}>{product.name}</Link></h3>
      <Purchase product={product} compact listing={listing} bottle={bottle} />
      {error && <p role="alert" className="tst-error">{error}</p>}
    </div>
    {quickView && <QuickView product={product} bottle={bottle} onClose={() => setQuickView(false)} />}
  </article>;
}

export function QuickView({ product, onClose, bottle }) {
  const info = productInfo(product);
  return <Modal title={`Quick view ${product.name}`} onClose={onClose}>
    <div className="quickview-box">
      <button className="modal-close-btn" type="button" aria-label="Close quick view" onClick={onClose}>×</button>
      <div className="quickview-grid">
        <div className="quickview-img-col"><div className="quickview-img-wrap"><img src={info.image} {...info.imageText} /></div></div>
        <div className="quickview-info-col">
          <span className="qv-brand">{info.brand}</span>
          {product.downloadEnabled && <DigitalProductBadge compact />}
          <h3 className="qv-title">{product.name}</h3>
          {Number(product.averageRating) > 0 && <div className="qv-rating"><Icon name="star" /><span>{product.averageRating} / 5 ({product.reviewCount} reviews)</span></div>}
          <p className="qv-desc">{info.description}</p>
          <Purchase product={product} bottle={bottle} />
          <Link className="qv-view-full-page-link" to={info.href} onClick={onClose}>View full details →</Link>
        </div>
      </div>
    </div>
  </Modal>;
}
