const key = 'storefront-enquiry-list';
export const enquiryListChange = 'storefront-enquiry-list:change';
export const enquiryLineKey = ({ productId, variantId }) => `${productId}:${variantId || ''}`;

export function getEnquiryList() {
  try {
    const items = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(items) ? items.filter((item) => typeof item?.productId === 'string'
      && typeof item.slug === 'string' && Number.isInteger(item.quantity) && item.quantity > 0).slice(0, 100) : [];
  } catch {
    return [];
  }
}

export function saveEnquiryList(items) {
  sessionStorage.setItem(key, JSON.stringify(items));
  window.dispatchEvent(new Event(enquiryListChange));
}

export function addEnquiryLine(product, variant, quantity) {
  const line = { productId: product.id, slug: product.slug, variantId: variant?.id || null, quantity };
  const items = getEnquiryList();
  const index = items.findIndex((item) => enquiryLineKey(item) === enquiryLineKey(line));
  if (index === -1) {
    if (items.length >= 100) throw new Error('The enquiry list is full.');
    items.push(line);
  } else {
    items[index] = { ...line, quantity: Math.min(999999, items[index].quantity + quantity) };
  }
  saveEnquiryList(items);
}
