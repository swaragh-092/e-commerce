import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { Link } from 'react-router-dom';
import { getImageText } from '../../../../utils/media';

export default function ContentPageBanner({ title, image, media, breadcrumbLabel = title, designBlockId }) {
  return (
    <header className="tst-collection-hero tst-content-page-banner" data-store-template-block={designBlockId}
      data-store-template-region={designBlockId ? 'body' : undefined}>
      {image && <StorefrontImage src={image} {...getImageText(media)} fetchpriority="high" />}
      <div className="fluid-container">
        <nav className="tst-content-breadcrumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{breadcrumbLabel}</span>
        </nav>
        <h1>{title}</h1>
      </div>
    </header>
  );
}
