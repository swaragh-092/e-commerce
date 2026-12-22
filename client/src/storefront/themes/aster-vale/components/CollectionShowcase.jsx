import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { Link } from 'react-router-dom';

export default function CollectionShowcase({ settings, categories, isFirstOfType }) {
  return (
    <section className="av-collections" id={isFirstOfType ? 'collections' : undefined}>
      <h2>{settings.title}</h2>
      {categories.length ? <div className="av-collection-grid">
        {categories.slice(0, 6).map(category => (
          <Link className="av-collection-tile" key={category.id || category.slug} to={category.href}>
            {category.image && <StorefrontImage src={category.image} alt="" loading="lazy" />}
            <span>{category.name} <span aria-hidden="true">↗</span></span>
          </Link>
        ))}
      </div> : <p>Collections will appear here when published.</p>}
    </section>
  );
}
