import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useFeature, useSettings } from '../../../../hooks/useSettings';
import { getImageText, getMediaUrl, onImageError } from '../../../../utils/media';
import { categoryDirectoryHref, useCatalogueCategories, useFragranceBrands } from './catalogue';
import { StoreLink } from './Navigation';

export function Hero({ settings, isFirstOfType }) {
  const showBrands = useFeature('brands');
  const { settings: store } = useSettings();
  const hero = store?.hero || {};
  const title = settings.firstLine || hero.title;
  const description = settings.description || hero.subtitle;
  const primaryLabel = settings.primaryLabel || hero.buttonText;
  const primaryLink = settings.primaryLink || hero.buttonLink || '/products';
  return <section className="hero-section" id={isFirstOfType ? 'homeHero' : undefined}>
    <div className="fluid-container">
      <div className={`hero-grid${settings.campaignImage ? '' : ' hero-grid-text-only'}`}>
        <div className="hero-content">
          {(title || settings.secondLine) && <h1 className="hero-title">{title}
            {settings.secondLine && <><br />{settings.secondLine}</>}
          </h1>}
          {description && <p className="hero-subtitle">{description}</p>}
          <div className="hero-actions">
            {primaryLabel && <StoreLink to={primaryLink} className="btn-hero-primary">{primaryLabel}</StoreLink>}
            {showBrands && settings.brandsLabel && <Link to="/products?collection=brand" className="btn-hero-secondary">{settings.brandsLabel}</Link>}
          </div>
        </div>
        {settings.campaignImage && <div className="hero-media-wrap">
          <div className="hero-showcase-box"><StorefrontImage src={settings.campaignImage} className="hero-showcase-img" alt="" /></div>
        </div>}
      </div>
    </div>
  </section>;
}

export function Families({ settings = {}, isFirstOfType = true, standalone = false, parentCategory = settings.parentCategory }) {
  const { categories, allCategories, loading, error } = useCatalogueCategories();
  const parentSlug = parentCategory?.trim();
  const parent = parentSlug ? allCategories.find(item => item.slug === parentSlug) : undefined;
  const items = parentSlug ? parent?.children || [] : categories;
  const Heading = standalone ? 'h1' : 'h2';
  return <section className={standalone ? 'fragrance-family-section tst-category-directory' : 'fragrance-family-section'}
    id={isFirstOfType ? 'fragranceFamilies' : undefined}>
    <div className="fluid-container">
      <div className="section-title-row">
        <div className="title-left">
          <Heading className="section-main-heading">{settings.title || (standalone && parent?.name) || 'Shop by category'}</Heading>
          {settings.description && <p className="section-sub-heading">{settings.description}</p>}
        </div>
        {!standalone && items.length > 0 && <Link to={categoryDirectoryHref(parentSlug)} className="view-all-link">View All →</Link>}
        {standalone && parentSlug && <Link to={categoryDirectoryHref()} className="view-all-link">All categories</Link>}
      </div>
      {loading && <p role="status">Loading categories…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !items.length && <p>No product categories are available.</p>}
      <div className="families-grid">{(standalone ? items : items.slice(0, 6)).map(item => {
        const image = item.image || item.bannerImage;
        const href = standalone && item.children?.length
          ? categoryDirectoryHref(item.slug) : `/products?category=${encodeURIComponent(item.slug)}`;
        return <Link className="family-card" key={item.id} to={href}>
          {image && <div className="family-img-wrap"><StorefrontImage src={getMediaUrl(image)} alt="" loading="lazy" onError={onImageError()} /></div>}
          <span className="family-name">{item.name}</span>
        </Link>;
      })}</div>
    </div>
  </section>;
}

export function QuizBanner({ settings, isFirstOfType }) {
  const { categories } = useCatalogueCategories();
  if (!categories.length) return null;
  return <section className="discover-scent-section" id={isFirstOfType ? 'scentQuiz' : undefined}>
    <div className="fluid-container">
      <div className="discover-scent-card">
        <div className="discover-content-col">
          <h2 className="discover-title">{settings.title}</h2>
          <p className="discover-desc">{settings.description}</p>
          <Link to="/products?view=discover" className="btn-quiz-primary">{settings.actionLabel}</Link>
        </div>
      </div>
    </div>
  </section>;
}

export function Houses({ settings = {}, isFirstOfType = true }) {
  const enabled = useFeature('brands');
  const { brands, error, loading } = useFragranceBrands(enabled);
  const carousel = useRef(null);
  const scroll = direction => carousel.current?.scrollBy({ left: direction * carousel.current.clientWidth * 0.7, behavior: 'smooth' });
  if (!enabled) return null;
  return <section className="fragrance-houses-section" id={isFirstOfType ? 'trustedBrands' : undefined}>
    <div className="fluid-container">
      <div className="houses-header"><h2 className="houses-title">{settings.title || 'Brands'}</h2></div>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading brands…</p>}
      {!loading && !error && !brands.length && <p>No brands are available yet.</p>}
      {brands.length > 0 && <div className="houses-carousel-wrapper">
        <button type="button" className="brand-arrow-btn prev-btn" onClick={() => scroll(-1)}
          aria-label="Previous brands"><i aria-hidden="true" className="fa-solid fa-angle-left" /></button>
        <div className="houses-carousel" ref={carousel}>
          {brands.map(brand => <Link key={brand.id} to={`/products?collection=brand&name=${encodeURIComponent(brand.slug)}`} className="brand-item">
            {brand.image ? <img src={getMediaUrl(brand.image)} loading="lazy" {...getImageText(brand.imageMedia, brand.name)} onError={onImageError()} /> : <span>{brand.name}</span>}
          </Link>)}
        </div>
        <button type="button" className="brand-arrow-btn next-btn" onClick={() => scroll(1)}
          aria-label="Next brands"><i aria-hidden="true" className="fa-solid fa-angle-right" /></button>
      </div>}
    </div>
  </section>;
}
