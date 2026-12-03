export default function ProductPage({ slots }) {
  return <div className="fluid-container tst-product-view">
    <div className="tst-product-main">
      <div className="tst-product-gallery">{slots.gallery}</div>
      <section aria-label="Fragrance details and purchase">
        {slots.summary}
        {slots.purchase}
      </section>
    </div>
    {slots.details}
    {slots.reviews}
    {slots.recommendations}
  </div>;
}
