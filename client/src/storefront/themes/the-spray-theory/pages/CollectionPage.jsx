import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useFeature, useFeatureVisible } from '../../../../hooks/useSettings';
import { getImageText, getMediaUrl } from '../../../../utils/media';
import { Icon, ProductCard, QuickView } from '../components/Products';
import { Families, Houses } from '../components/ReferenceLayout';
import { collectionCategory, useCatalogue, useCatalogueCategories, useFragranceBrands } from '../components/catalogue';

function readPrice(value) {
  return value?.trim() && Number.isFinite(Number(value)) && Number(value) >= 0 ? value : undefined;
}

function ScentQuiz() {
  const { allCategories, loading: categoriesLoading, error: categoryError } = useCatalogueCategories();
  const [category, setCategory] = useState('');
  const [detail, setDetail] = useState(false);
  const { products, loading, error } = useCatalogue({ category, enabled: Boolean(category), limit: 1 });
  const result = loading ? undefined : products[0];
  return <section className="discover-scent-section">
    <div className="fluid-container">
      <div className="discover-scent-card">
        <div className="discover-content-col"><h1 className="discover-title">Discover your scent</h1></div>
      </div>
      <div className="tst-article">
        {categoriesLoading && <p role="status">Loading categories…</p>}
        {categoryError && <p role="alert">{categoryError}</p>}
        {!categoriesLoading && !categoryError && !allCategories.length && <p>No product categories are available yet.</p>}
        {allCategories.length > 0 && <label className="tst-filters">Which category would you like to explore?
          <select value={category} onChange={event => { setCategory(event.target.value); setDetail(false); }}>
            <option value="">Choose a category</option>
            {allCategories.map(item => <option key={item.id} value={item.slug}>{item.name}</option>)}
          </select>
        </label>}
        {category && <>
          {error && <p role="alert">{error}</p>}
          {loading && <p role="status">Finding a product…</p>}
          {!error && !loading && !result && <p>No products are available in this category.</p>}
          {result && <p><button type="button" className="btn-hero-primary" onClick={() => setDetail(true)}>Explore {result.name}</button></p>}
          {detail && result && <QuickView product={result} onClose={() => setDetail(false)} />}
        </>}
      </div>
    </div>
  </section>;
}

function CatalogueView({ params, setParams, settings }) {
  const collection = params.get('collection') || '';
  const name = params.get('name') || '';
  const query = params.get('q') || '';
  const { allCategories } = useCatalogueCategories();
  const hasBrands = useFeature('brands');
  const pricingVisible = useFeatureVisible('pricing');
  const showPrice = useFeature('showPrice');
  const pricingEnabled = pricingVisible && showPrice;
  const canChooseCategory = !collection || collection === 'brand';
  const category = canChooseCategory ? params.get('category') || params.get('family') || undefined : collection === 'family'
    ? name || undefined : collectionCategory(collection, settings);
  const brand = hasBrands ? (collection === 'brand' && name ? name : params.get('house')) || undefined : undefined;
  const requestedSort = params.get('sort');
  const sort = requestedSort === 'name_asc' || requestedSort === 'newest' || requestedSort === 'best-selling'
    || (pricingEnabled && ['price_asc', 'price_desc'].includes(requestedSort)) ? requestedSort : undefined;
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const minPrice = pricingEnabled ? readPrice(params.get('minPrice')) : undefined;
  const maxPrice = pricingEnabled ? readPrice(params.get('maxPrice')) : undefined;
  const { products, loading, error, total, totalPages } = useCatalogue({ search: query, page, sort, category, brand, minPrice, maxPrice });
  const { brands } = useFragranceBrands(hasBrands);
  const [filtersOpen, setFiltersOpen] = useState(false);

  function update(values) {
    const next = new URLSearchParams(params);
    if (!Object.hasOwn(values, 'page')) next.delete('page');
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  const categoryEntry = allCategories.find(item => item.slug === category);
  const brandEntry = brands.find(item => item.slug === brand);
  const heading = query ? 'Search products' : categoryEntry?.name || brandEntry?.name
    || (collection === 'brand' && !name ? 'Brands' : 'Shop products');
  const image = categoryEntry?.bannerImage || categoryEntry?.image || brandEntry?.image;
  const media = categoryEntry?.bannerImage ? categoryEntry.bannerMedia : categoryEntry?.image ? categoryEntry.imageMedia : brandEntry?.imageMedia;
  const shopBrand = hasBrands && !(collection === 'brand' && name) && brands.length > 0;
  const shopCategory = canChooseCategory && allCategories.length > 0;
  const hasFilters = shopBrand || shopCategory || pricingEnabled;
  const clear = brand && !(collection === 'brand' && name) || canChooseCategory && category || minPrice || maxPrice;
  return <>
    {hasBrands && collection === 'brand' && !name && <Houses />}
    <nav className="breadcrumb-nav" aria-label="Breadcrumb">
      <div className="fluid-container"><ol className="breadcrumb-trail">
        <li><Link to="/">Home</Link></li><li className="breadcrumb-slash" aria-hidden="true">/</li>
        <li className="active-crumb" aria-current="page">{heading}</li>
      </ol></div>
    </nav>
    <section className="category-hero-section">
      <div className="fluid-container"><div className={`category-hero-banner${image ? '' : ' tst-category-text-only'}`}>
        <div className="category-hero-text">
          <h1 className="category-hero-title">{heading}</h1>
          {categoryEntry?.description && <p className="category-hero-subtitle">{categoryEntry.description}</p>}
        </div>
        {image && <div className="category-hero-media"><div className="category-media-frame">
          <StorefrontImage className="category-banner-img" src={getMediaUrl(image)} {...getImageText(media)} />
        </div></div>}
      </div></div>
    </section>
    <section className="catalog-filter-bar-section">
      <div className="fluid-container"><div className="catalog-filter-toolbar">
        <div className="filter-controls-group">
          {hasFilters && <button type="button" className="btn-filter-pill" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}>
            <Icon name="sliders" /><span>Filter</span>
          </button>}
          <div className={`tst-catalog-options${filtersOpen ? ' is-open' : ''}`}>
            {shopCategory && <select className="filter-pill-select" aria-label="Category" value={category || ''}
              onChange={event => update({ category: event.target.value, family: '' })}>
              <option value="">All categories</option>
              {allCategories.map(item => <option value={item.slug} key={item.id}>{item.name}</option>)}
            </select>}
            {shopBrand && <select className="filter-pill-select" aria-label="Brand" value={brand || ''}
              onChange={event => update({ house: event.target.value })}>
              <option value="">All brands</option>
              {brands.map(item => <option value={item.slug} key={item.id}>{item.name}</option>)}
            </select>}
            {pricingEnabled && <form className="tst-price-filter" key={`${minPrice}:${maxPrice}`} onSubmit={event => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              update({ minPrice: form.get('minPrice'), maxPrice: form.get('maxPrice') });
            }}>
              <input type="number" name="minPrice" min="0" step="0.01" aria-label="Minimum price" placeholder="Min price" defaultValue={minPrice} />
              <input type="number" name="maxPrice" min="0" step="0.01" aria-label="Maximum price" placeholder="Max price" defaultValue={maxPrice} />
              <button type="submit" className="search-tag-pill">Apply price</button>
            </form>}
          </div>
          {clear && <button type="button" className="btn-clear-filters" onClick={() => update({ house: '', category: '', family: '', minPrice: '', maxPrice: '' })}>
            Clear filters <Icon name="xmark" />
          </button>}
        </div>
        <div className="sort-controls-group">
          <select className="filter-pill-select sort-select-btn" aria-label="Sort products" value={sort || ''} onChange={event => update({ sort: event.target.value })}>
            <option value="">Sort by</option>
            <option value="newest">Newest</option>
            <option value="name_asc">Name: A to Z</option>
            {pricingEnabled && <option value="price_asc">Price: Low to High</option>}
            {pricingEnabled && <option value="price_desc">Price: High to Low</option>}
          </select>
        </div>
      </div></div>
    </section>
    <section className="decants-catalog-section">
      <div className="fluid-container">
        {loading && <p role="status">Loading products…</p>}
        {error && <p className="tst-error" role="alert">{error}</p>}
        {!loading && !error && <>
          <div className="catalog-status-bar"><span className="catalog-results-count">Showing <strong>{products.length}</strong> of {total} products</span></div>
          {!products.length && <p>No products match this selection.</p>}
          <div className="decants-cards-grid">{products.map(product => <ProductCard key={product.id} product={product} listing />)}</div>
          {totalPages > 1 && <nav className="tst-filters" aria-label="Catalogue pages">
            <button type="button" className="search-tag-pill" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>Previous</button>
            <span>Page {page} of {totalPages}</span>
            <button type="button" className="search-tag-pill" disabled={page >= totalPages} onClick={() => update({ page: String(page + 1) })}>Next</button>
          </nav>}
        </>}
      </div>
    </section>
  </>;
}

export default function CollectionPage({ settings }) {
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  if (view === 'families') return <Families standalone parentCategory={params.get('parent')} />;
  if (view === 'discover') return <ScentQuiz />;
  if (view === 'journal') {
    const query = new URLSearchParams(params);
    query.delete('view');
    return <Navigate replace to={{ pathname: '/blogs', search: query.toString() }} />;
  }
  if (view === 'article') return <Navigate replace to={'/blogs/' + encodeURIComponent(params.get('id') || '')} />;
  if (view === 'about') return <Navigate replace to="/p/about" />;
  if (view === 'information') return <Navigate replace to={'/p/' + encodeURIComponent(params.get('topic') || '')} />;
  return <CatalogueView params={params} setParams={setParams} settings={settings} />;
}
