import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CategoryIcon from '../../../../components/common/CategoryIcon';
import { getMediaUrl, onImageError, PLACEHOLDER_CATEGORY } from '../../../../utils/media';
import { DEFAULT_STORE_NAME, getStoreName } from '../../../../utils/store';
import { getStorefrontHref } from '../../../../utils/storefrontDesign';
import theme from '../theme';
import { Modal } from './Products';
import { categoryDirectoryHref } from './catalogue';

const MEGA_MENU_CATEGORY_LIMIT = 6;
const MEGA_MENU_SUBCATEGORY_LIMIT = 3;

export function StoreLink({ to, newTab, children, ...props }) {
  const href = getStorefrontHref(to, true);
  if (!href) return <span {...props}>{children}</span>;
  const target = newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
  return href.startsWith('/')
    ? <Link to={href} {...target} {...props}>{children}</Link>
    : <a href={href} {...target} {...props}>{children}</a>;
}

export function storeIdentity(store, navigation = {}) {
  const name = navigation.storeName || store?.nav?.logoText || getStoreName(store);
  const logo = navigation.logoUrl ?? (store?.nav?.logoUrl || store?.logo?.main);
  return {
    name: name === DEFAULT_STORE_NAME ? theme.name : name,
    logo: logo === '/assets/logo.png' ? undefined : logo,
    showName: navigation.showStoreName ?? store?.nav?.showStoreName,
    maxWidth: navigation.logoMaxWidth ?? store?.nav?.logoMaxWidth,
  };
}

export function StoreIdentity({ name, logo, tagline, showName, maxWidth }) {
  const [failedLogo, setFailedLogo] = useState(null);
  const image = logo && logo !== failedLogo;
  const label = showName !== false || !image;
  const wordmark = name === theme.name;
  return <>
    {image && <StorefrontImage className="tst-store-logo" src={getMediaUrl(logo)} alt={label ? '' : name}
      style={maxWidth ? { '--tst-logo-width': maxWidth } : undefined} onError={() => setFailedLogo(logo)} />}
    {label && <span className="tst-wordmark">
      {wordmark && <span className="logo-sub">The</span>}
      <span className="logo-main">{wordmark ? 'Spray Theory' : name}</span>
      {tagline && <span className="logo-tagline">{tagline}</span>}
    </span>}
  </>;
}

const categoryHref = category => '/products?category=' + encodeURIComponent(category.slug);
const categoryLink = category => ({
  id: category.id || category.slug,
  label: category.name,
  url: categoryHref(category),
  browseUrl: categoryDirectoryHref(category.slug),
  icon: category.icon,
  image: category.image || category.bannerImage,
  children: (category.children || []).map(categoryLink),
});

function templateMenu(categories, { brands, blogs }, { customLinks, aboutHref, fallbackMenuLabels }) {
  const labels = typeof fallbackMenuLabels === 'string' ? fallbackMenuLabels.split(',').map(label => label.trim()) : [];
  const category = {
    id: 'catalogue', label: labels[0] || 'Category', url: categoryDirectoryHref(),
    children: categories.map(categoryLink),
  };
  const pages = [
    brands && { id: 'brands', label: labels[1] || 'Brands', url: '/products?collection=brand' },
    categories.length > 0 && { id: 'discover', label: labels[2] || 'Discover', url: '/products?view=discover' },
    blogs && { id: 'journal', label: labels[3] || 'Journal', url: '/blogs' },
    aboutHref && { id: 'about', label: labels[4] || 'About', url: aboutHref },
  ];
  const links = customLinks?.filter(({ url }) => url !== category.url) || pages.filter(Boolean);
  return [category, ...links];
}

const hasChildren = item => item.children?.length > 0;

function MobileMenuList({ items, onFollow, className }) {
  return <ul className={className}>{items.map(item => {
    return <li key={item.id}>
      {hasChildren(item) ? <details className="tst-mobile-group">
        <summary>{item.label}</summary>
        <StoreLink to={item.url} onClick={onFollow}>{item.id === 'catalogue' ? 'View all categories' : `View all ${item.label}`}</StoreLink>
        <MobileMenuList className="tst-menu-list" items={item.children} onFollow={onFollow} />
      </details> : <StoreLink to={item.url} onClick={onFollow}>{item.label}</StoreLink>}
    </li>;
  })}</ul>;
}

function CategoryPreview({ item, onFollow }) {
  const hasSubcategories = hasChildren(item);
  const showMore = item.children.length > MEGA_MENU_SUBCATEGORY_LIMIT || item.children.some(hasChildren);
  return <div className="tst-mega-preview" data-leaf={!hasSubcategories ? '' : undefined}>
    {item.image && <StorefrontImage className="tst-mega-preview-image" src={getMediaUrl(item.image)} alt=""
      onError={onImageError(PLACEHOLDER_CATEGORY)} />}
    <div className="tst-mega-preview-copy">
      <h2>{item.label}</h2>
      {hasSubcategories && <ul className="tst-mega-subcategories" aria-label={`${item.label} subcategories`}>
        {item.children.slice(0, MEGA_MENU_SUBCATEGORY_LIMIT).map(child => <li key={child.id}>
          <StoreLink to={child.url} onClick={onFollow}>{child.label}</StoreLink>
        </li>)}
      </ul>}
      <div className="tst-mega-actions">
        <StoreLink to={item.url} onClick={onFollow} className="tst-mega-shop">
          Shop {item.label}<i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </StoreLink>
        {showMore && <StoreLink to={item.browseUrl} onClick={onFollow} className="tst-mega-more"
          aria-label={`View more in ${item.label}`}>View more</StoreLink>}
      </div>
    </div>
  </div>;
}

function MegaMenuCategories({ items, onFollow }) {
  const [selectedId, setSelectedId] = useState(items[0].id);
  const tabs = useRef([]);
  const id = useId();
  const selected = items.find(item => item.id === selectedId) || items[0];

  function handleKeys(event, index) {
    const nextByKey = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (!Object.hasOwn(nextByKey, event.key)) return;
    event.preventDefault();
    const next = nextByKey[event.key];
    setSelectedId(items[next].id);
    tabs.current[next]?.focus();
  }

  if (items.length === 1) return <div className="tst-mega-content"><CategoryPreview item={selected} onFollow={onFollow} /></div>;

  return <div className="tst-mega-content">
    <div className="tst-mega-sidebar">
      <p className="tst-mega-label" id={`${id}-label`}>Shop by category</p>
      <div className="tst-mega-tabs" role="tablist" aria-orientation="vertical" aria-labelledby={`${id}-label`}>
        {items.map((item, index) => {
          const current = selected.id === item.id;
          return <button key={item.id} type="button" className="tst-mega-tab" role="tab" id={`${id}-tab-${index}`}
            aria-selected={current} aria-controls={`${id}-panel-${index}`} tabIndex={current ? 0 : -1}
            ref={element => { tabs.current[index] = element; }}
            onClick={() => setSelectedId(item.id)} onKeyDown={event => handleKeys(event, index)}
            onPointerEnter={event => { if (event.pointerType === 'mouse') setSelectedId(item.id); }}>
            <span className="tst-mega-thumb" aria-hidden="true">
              {item.image ? <StorefrontImage src={getMediaUrl(item.image)} alt="" onError={onImageError(PLACEHOLDER_CATEGORY)} />
                : <CategoryIcon value={item.icon || 'mui:category'} size={16} color="inherit" />}
            </span>
            <span>{item.label}</span>
            <i className="fa-solid fa-angle-right" aria-hidden="true" />
          </button>;
        })}
      </div>
    </div>
    {items.map((item, index) => <div key={item.id} className="tst-mega-detail" id={`${id}-panel-${index}`}
      role="tabpanel" aria-labelledby={`${id}-tab-${index}`} hidden={item.id !== selected.id}>
      {item.id === selected.id && <CategoryPreview item={item} onFollow={onFollow} />}
    </div>)}
  </div>;
}

function DesktopMenu({ items }) {
  const [expanded, setExpanded] = useState(null);
  const clicked = useRef(null);
  const closeTimer = useRef(null);
  const nav = useRef(null);
  const id = useId();
  const close = useCallback(() => {
    clearTimeout(closeTimer.current);
    clicked.current = null;
    setExpanded(null);
  }, []);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (expanded === null) return undefined;
    const dismiss = event => {
      if (!nav.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [expanded, close]);

  return <nav className="header-nav tst-header-nav" aria-label="Main navigation" data-store-component="headerMenu"
    ref={nav}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || expanded === null) return;
      const trigger = nav.current?.querySelector('button[aria-expanded="true"]');
      trigger?.focus();
      close();
    }}>
    <ul className="tst-nav-list">{items.map((item, index) => {
      const nested = hasChildren(item);
      const open = expanded === item.id;
      const panelId = `${id}-${index}`;
      return <li key={item.id} className="tst-nav-item"
        onPointerEnter={event => {
          if (event.pointerType !== 'mouse' || clicked.current === item.id) return;
          close();
          if (nested) setExpanded(item.id);
        }}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse' && clicked.current !== item.id && !event.currentTarget.contains(document.activeElement)) {
            closeTimer.current = setTimeout(() => setExpanded(current => current === item.id ? null : current), 220);
          }
        }}>
        <div className="tst-nav-trigger">
          <StoreLink to={item.url} onClick={close}>{item.label}</StoreLink>
          {nested && <button type="button" aria-label={`${item.label} menu`}
            aria-expanded={open} aria-controls={panelId} onClick={event => {
              if (open && (clicked.current === item.id || event.detail === 0)) close();
              else {
                clicked.current = item.id;
                setExpanded(item.id);
              }
            }}>
            <i className="fa-solid fa-angle-down nav-arrow" aria-hidden="true" />
          </button>}
        </div>
        {nested && <div className="tst-mega-panel" id={panelId} hidden={!open}
          onPointerEnter={() => clearTimeout(closeTimer.current)}>
          {open && <MegaMenuCategories items={item.children.slice(0, MEGA_MENU_CATEGORY_LIMIT)} onFollow={close} />}
          <div className="tst-mega-footer">
            <StoreLink to="/products" onClick={close}>Shop all products</StoreLink>
            <StoreLink to={item.url} onClick={close}>View all categories</StoreLink>
          </div>
        </div>}
      </li>;
    })}</ul>
  </nav>;
}

export function ReferenceHeader({
  identity, navigation, categories, settings, capabilities, menuOpen, toggleMenu, closeMenu, scrolled, actions,
}) {
  const items = templateMenu(categories, capabilities, navigation);
  const mobileItems = items.some(({ url }) => url === '/') ? items : [{ id: 'home', label: 'Home', url: '/' }, ...items];
  const announcement = navigation.announcement;
  const showMenu = navigation.showMenu !== false;
  const brand = <StoreIdentity {...identity} tagline={settings.wordmarkTagline} />;
  return <>
    {(announcement || settings.whatsapp) && <div className="top-announcement-bar tst-announcement" data-store-component="announcementBar"
      style={{ backgroundColor: announcement?.bgColor || undefined, color: announcement?.fgColor || undefined }}>
      <div className="fluid-container announcement-inner">
        {announcement && <StoreLink className="tst-announcement-copy" to={announcement.link}>{announcement.text}</StoreLink>}
        <div className="announcement-right">
          {settings.whatsapp && <StoreLink to={settings.whatsapp} newTab className="whatsapp-top-link">
            <span>WhatsApp</span><i aria-hidden="true" className="fa-brands fa-whatsapp" />
          </StoreLink>}
          {announcement?.dismissible !== false && announcement?.onDismiss && <button type="button"
            className="tst-announcement-dismiss" aria-label="Dismiss announcement" onClick={announcement.onDismiss}>×</button>}
        </div>
      </div>
    </div>}
    <header className={`main-header tst-header${scrolled ? ' scrolled-header' : ''}`} data-store-component="headerLayout"
      style={{ position: navigation.sticky === false ? 'relative' : undefined,
        backgroundColor: navigation.bgColor || undefined, color: navigation.fgColor || undefined }}>
      <div className="fluid-container header-inner">
        {showMenu && <button onClick={toggleMenu} aria-expanded={menuOpen} type="button"
          className="mobile-menu-btn" aria-label="Toggle navigation menu">
          <i aria-hidden="true" className="fa-solid fa-bars" />
        </button>}
        <div className="header-logo" data-store-component="headerLogo"><Link to="/" className="brand-link">{brand}</Link></div>
        {showMenu && <DesktopMenu items={items} />}
        <div className="header-actions" data-store-component="headerActions">{actions}</div>
      </div>
      {navigation.showCategoryBar && categories.length > 0 && <nav className="tst-category-bar" aria-label="Product categories">
        <div className="fluid-container">{categories.map(category => <Link key={category.id} to={categoryHref(category)}>{category.name}</Link>)}</div>
      </nav>}
    </header>
    {showMenu && menuOpen && <Modal className="tst-navigation-modal" title="Navigation menu" onClose={closeMenu}>
      <aside className="mobile-nav-drawer active">
        <div className="mobile-drawer-header">
          <Link className="brand-link" to="/" onClick={closeMenu}>{brand}</Link>
          <button type="button" className="mobile-drawer-close" onClick={closeMenu} aria-label="Close menu">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
        <nav className="mobile-drawer-body" aria-label="Mobile navigation">
          <MobileMenuList className="mobile-menu-list" items={mobileItems} onFollow={closeMenu} />
        </nav>
        {settings.whatsapp && <div className="mobile-drawer-footer">
          <StoreLink to={settings.whatsapp} newTab className="mobile-whatsapp-btn">Chat on WhatsApp</StoreLink>
        </div>}
      </aside>
    </Modal>}
  </>;
}
