import StorefrontImage from '../../../../components/storefront/StorefrontImage';
export default function CollectionPage({ settings, children }) {
  return (
    <div className="av-catalogue">
      <section className="av-catalogue-banner" data-store-template-region="body" data-store-template-block="catalogueTitle">
        <div><h1>{settings.catalogueTitle}</h1></div>
        {settings.catalogueImage && <StorefrontImage src={settings.catalogueImage} alt="" />}
      </section>
      {children}
    </div>
  );
}


export function CategoryHeader({ collection, settings }) {
  const image = collection.image || settings.catalogueImage;
  return (
    <header className="av-catalogue-banner av-category-banner">
      <div>
        <h1>{collection.name}</h1>
        {collection.description && <p>{collection.description}</p>}
      </div>
      {image && <StorefrontImage src={image} alt="" />}
    </header>
  );
}
