const image = name => `/demo-media/${name}.webp`;
const uuid = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

function fragranceCatalogue(reference, pages) {
  const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
  const brands = [...new Set(reference.map(item => item.brand))].map((name, index) => ({
    id: uuid(200 + index), name, slug: slug(name), isActive: true,
  }));
  const categories = [...new Set(reference.flatMap(item => [item.kind, item.family]))].map((name, index) => ({
    id: uuid(100 + index), name, slug: slug(name), isActive: true, children: [],
  }));
  const attribute = { id: uuid(400), name: 'Volume', unit: 'ml', displayType: 'button' };
  const products = reference.map((item, index) => {
    const brand = brands.find(candidate => candidate.name === item.brand);
    const variants = Object.entries(item.prices || {}).map(([size, price], optionIndex) => {
      const value = { id: uuid(401 + optionIndex), value: size };
      return { id: uuid(500 + index * 10 + optionIndex), sku: `DEMO-${index}-${size}`, stockQty: 12,
        availableStock: 12, isActive: true, price, options: [{ attribute, attributeId: attribute.id, value, valueId: value.id }] };
    });
    return {
      id: uuid(300 + index), name: item.name, slug: item.slug, sku: `DEMO-FRAGRANCE-${index}`, currency: 'USD',
      type: variants.length ? 'variable' : 'simple', status: 'published', isEnabled: true, requiresShipping: true,
      price: item.price, effectivePrice: item.price, quantity: 12, availableStock: 12, variants, brand, brandId: brand.id,
      images: [{ id: uuid(700 + index), url: `/demo-media/spray-theory/${item.image}`, alt: item.name, isPrimary: true }],
      shortDescription: item.description, description: item.description,
      categories: categories.filter(category => [item.kind, item.family].includes(category.name)),
    };
  });
  return { products, categories, brands, pages };
}

export function demoCatalogue(profile, reference = []) {
  const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const pages = ['About', 'Contact', 'Shipping & returns', 'Privacy policy', 'Terms & conditions'].map((title, index) => ({
    id: uuid(80 + index), title, slug: slug(title), position: index, status: 'published', linkPosition: index < 2 ? 'top' : 'bottom',
    content: '<p>This page uses sample content so you can edit the layout of customer information and policy pages.</p>',
  }));
  if (profile === 'fragrances') return fragranceCatalogue(reference, pages);
  const inventory = profile === 'seeds'
    ? [
      ['Fruit', 'Horizon Melon Seeds', 48, '/themes/orbi/editorial/crops/muskmelon.webp'],
      ['Vegetables', 'Orchard Tomato Seeds', 30, '/themes/orbi/editorial/crops/cherry-tomato.webp'],
      ['Flowers', 'Golden Marigold Seeds', 18, '/themes/orbi/editorial/crops/marigold.webp'],
    ]
    : [
      ['Horizon', 'Horizon Automatic', 780, image('horizon')],
      ['Nocturne', 'Nocturne Titanium', 620, image('nocturne')],
      ['Solstice', 'Solstice Classic', 540, image('solstice')],
    ];
  const brand = { id: uuid(71), name: profile === 'seeds' ? 'Demo Growers' : 'Aster Vale', slug: 'sample-brand', image: profile === 'seeds' ? inventory[0][3] : image('detail'), isActive: true };
  const categories = inventory.map(([name, , , src], index) => ({
    id: uuid(index + 10), name, slug: slug(name), image: src, bannerImage: src, isActive: true, children: [],
    productCount: 1, description: `Explore the ${name.toLowerCase()} collection.`,
  }));
  const option = { id: uuid(50), name: profile === 'seeds' ? 'Pack size' : 'Case diameter', slug: 'size', displayType: 'button' };
  const products = inventory.map(([, name, price, src], index) => {
    const salePrice = index === 1 ? Math.round(price * 0.85) : null;
    const sizes = profile === 'seeds' ? ['50 seeds', '100 seeds'] : ['38 mm', '41 mm'];
    const variants = index === 0 ? sizes.map((value, sizeIndex) => {
      const attributeValue = { id: uuid(51 + sizeIndex), value, name: value };
      return {
        id: uuid(21 + sizeIndex), sku: `DEMO-0-${sizeIndex + 1}`, price: price + sizeIndex * 10,
        stockQty: 8 - sizeIndex, availableStock: 8 - sizeIndex, isActive: true,
        options: [{ attributeId: option.id, valueId: attributeValue.id, attribute: option, value: attributeValue }],
      };
    }) : [];
    return {
      id: uuid(index + 1), name, slug: slug(name), sku: `DEMO-${index + 1}`, price, currency: 'USD',
      salePrice, isSaleActive: salePrice !== null,
      effectivePrice: salePrice ?? price,
      quantity: index === 2 ? 0 : 12, availableStock: index === 2 ? 0 : 12,
      type: variants.length ? 'variable' : 'simple', status: 'published', isEnabled: true, isFeatured: true,
      requiresShipping: true, images: [
        { id: uuid(31 + index), url: src, alt: name, isPrimary: true },
        { id: uuid(41 + index), url: profile === 'seeds' ? '/themes/orbi/about-us.jpg' : image('detail'), alt: 'Product detail' },
      ],
      description: '<p>A sample product for previewing your storefront design.</p>',
      shortDescription: 'A sample product with images, stock and pricing for design previews.',
      variants, categories: [categories[index]], brand, brandId: brand.id, averageRating: 4.6, reviewCount: 1,
    };
  });
  return { products, categories, brands: [brand], pages };
}

export const customer = {
  id: uuid(90), firstName: 'Demo', lastName: 'Shopper', email: 'shopper@example.test', phone: '5550100100', role: 'customer',
  emailVerified: true, permissions: ['account.self'],
};

export const demoEnquiries = (product) => [
  {
    id: uuid(95), subject: product.name, status: 'responded', createdAt: '2026-11-26T10:30:00Z',
    message: 'Is this item available?',
    replies: [{ id: uuid(96), message: 'Yes, it is in stock.', createdAt: '2026-11-27T09:00:00Z' }],
  },
  {
    id: uuid(94), subject: 'Cart enquiry', status: 'pending', createdAt: '2026-11-23T11:15:00Z',
    message: 'Can these items be shipped together?', replies: [],
  },
];

export const address = {
  id: uuid(91), addressLine1: '100 Sample Avenue', fullName: 'Demo Shopper', phone: '5550100100',
  city: 'Portland', state: 'OR', postalCode: '97201', country: 'US', label: 'Home', isDefault: true,
};
