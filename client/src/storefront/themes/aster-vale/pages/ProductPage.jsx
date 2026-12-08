export default function ProductPage({ settings, slots }) {
  return (
    <div className="av-product" data-store-template-region="product" data-store-template-block="productLayout">
      <div className={`av-product-grid${settings.productLayout === 'Gallery above details' ? ' av-product-stacked' : ''}`}>
        <div className="av-product-media">{slots.gallery}</div>
        <section className="av-product-panel" aria-label="Product details and purchase">
          {slots.summary}
          {slots.purchase}
        </section>
        {slots.details && <div className="av-product-details">{slots.details}</div>}
      </div>
      {slots.reviews}
      {slots.recommendations}
    </div>
  );
}
