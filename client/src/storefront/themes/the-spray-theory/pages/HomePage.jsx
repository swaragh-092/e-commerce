import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '../components/Products';
import { collectionCategory, useCatalogue, useCatalogueCategories } from '../components/catalogue';

const HomeSettings = createContext({});

export default function HomePage({ regions, settings }) {
  return <HomeSettings.Provider value={settings}>{regions.home}</HomeSettings.Provider>;
}

function ProductRow({ kind, settings, isFirstOfType }) {
  const homeSettings = useContext(HomeSettings);
  const bottles = kind === 'bottles';
  const category = collectionCategory(kind, homeSettings);
  const { allCategories } = useCatalogueCategories();
  const heading = settings.title || allCategories.find(item => item.slug === category)?.name || (bottles ? 'Full bottles' : 'Decants');
  const { products, loading, error } = useCatalogue({ category, sort: settings.sort, limit: 6 });
  const query = new URLSearchParams({ category, ...(settings.sort && { sort: settings.sort }) });
  return <section className={`products-section ${bottles ? 'featured-bottles-section' : 'bestselling-decants-section'}`}
    id={isFirstOfType ? (bottles ? 'featuredFullBottles' : 'bestsellingDecants') : undefined}>
    <div className="fluid-container">
      <div className="section-title-row">
        <div className="title-left">
          <h2 className="section-main-heading">{heading}</h2>
          {settings.description && <p className="section-sub-heading">{settings.description}</p>}
        </div>
        <div className="title-right">
          <Link to={`/products?${query}`} className="view-all-link">View All →</Link>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading products…</p>}
      {!loading && !error && !products.length && <p>No products in this collection yet.</p>}
      {!loading && <div className={bottles ? 'products-grid bottles-grid' : 'products-grid'}>
        {products.map(product => <ProductCard key={product.id} product={product} bottle={bottles} />)}
      </div>}
    </div>
  </section>;
}

export const Decants = props => <ProductRow {...props} kind="decants" />;
export const Bottles = props => <ProductRow {...props} kind="bottles" />;
