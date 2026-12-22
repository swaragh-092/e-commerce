import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { Link, useLocation } from 'react-router-dom';

export default function Header({ settings, categories, slots }) {
  const { pathname, search, hash } = useLocation();
  const links = [
    [settings.shopLabel, settings.shopLink],
    [settings.collectionsLabel, settings.collectionsLink],
    [settings.materialsLabel, settings.materialsLink],
  ].filter(([label, href]) => label && href).map(([label, href], index) => (
    href.startsWith('/') ? <Link key={index} to={href}>{label}</Link> : <a key={index} href={href}>{label}</a>
  ));
  return (
    <header className="av-header" data-store-template-region="header" data-store-template-block="brand">
      <Link to="/" className="av-brand">{settings.logo ? <StorefrontImage src={settings.logo} alt={settings.brand} /> : settings.brand}</Link>
      <nav aria-label="Main navigation" className="av-navigation">{links}</nav>
      <div className="av-header-actions">{slots.actions}</div>
      <details key={pathname + search + hash} className="av-mobile-menu">
        <summary aria-label="Open navigation menu"><span aria-hidden="true">☰</span></summary>
        <nav aria-label="Mobile navigation">
          {links}
          {categories.slice(0, 6).map(category => <Link key={category.id || category.slug} to={category.href}>{category.name}</Link>)}
        </nav>
      </details>
    </header>
  );
}
