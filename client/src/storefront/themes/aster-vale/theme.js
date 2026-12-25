export default {
  id: 'aster-vale',
  version: '1.0.0',
  name: 'Aster Vale Watches',
  description: 'A watch boutique with an oversized campaign, a collection showcase, and a dedicated purchase layout.',
  category: 'fashion',
  thumbnail: 'assets/campaign.webp',
  groups: ['Navigation', 'Colors and type', 'Catalogue', 'Product page', 'Footer'],
  previewByArea: { Catalogue: '/products', 'Product page': 'product', Footer: '/#footer', footer: '/#footer' },
  fields: {
    brand: { group: 'Navigation', type: 'text', label: 'Brand name', default: 'Aster Vale', max: 80 },
    logo: { group: 'Navigation', type: 'image', label: 'Store logo', default: '' },
    shopLabel: { group: 'Navigation', type: 'text', label: 'Shop menu label', default: 'Watches', max: 40 },
    collectionsLabel: { group: 'Navigation', type: 'text', label: 'Collections menu label', default: 'Collections', max: 40 },
    materialsLabel: { group: 'Navigation', type: 'text', label: 'Materials menu label', default: 'Materials', max: 40 },
    collectionsLink: { group: 'Navigation', type: 'link', label: 'Collections menu link', default: '/#collections' },
    materialsLink: { group: 'Navigation', type: 'link', label: 'Materials menu link', default: '/#materials' },
    shopLink: { group: 'Navigation', type: 'link', label: 'Shop menu link', default: '/products' },
    accent: { group: 'Colors and type', type: 'color', label: 'Accent color', default: '#a9c1f3' },
    ink: { group: 'Colors and type', type: 'color', label: 'Dark background', default: '#141b29' },
    paper: { group: 'Colors and type', type: 'color', label: 'Light background', default: '#f5f2eb' },
    typography: { group: 'Colors and type', type: 'select', label: 'Heading typeface', values: ['Serif', 'Sans serif'], default: 'Serif' },
    catalogueTitle: { group: 'Catalogue', type: 'text', label: 'Catalogue title', default: 'The watch collection', max: 100 },
    catalogueImage: { group: 'Catalogue', type: 'image', label: 'Catalogue banner', default: 'asset:assets/detail.webp' },
    productLayout: { group: 'Product page', type: 'select', label: 'Product layout', values: ['Sticky sidebar', 'Gallery above details'], default: 'Sticky sidebar' },
    policyGroup: { group: 'Footer', type: 'text', label: 'Footer policy group', default: '', max: 50 },
    supportLabel: { group: 'Footer', type: 'text', label: 'Support link label', default: 'Support', max: 60 },
  },
  sections: {
    campaign: {
      label: 'Campaign banner',
      fields: {
        kicker: { type: 'text', label: 'Text above heading', default: 'THE HORIZON COLLECTION', max: 100 },
        title: { type: 'text', label: 'Heading', default: 'Time in a different light.', max: 110 },
        text: { type: 'text', label: 'Description', default: 'A sunray dial and brushed steel, designed to catch the changing light.', max: 280 },
        image: { type: 'image', label: 'Campaign image', default: 'asset:assets/campaign.webp' },
        link: { type: 'link', label: 'Shop link', default: '/products' },
        label: { type: 'text', label: 'Button label', default: 'Explore watches', max: 60 },
      },
    },
    collections: {
      label: 'Collection showcase',
      fields: { title: { type: 'text', label: 'Heading', default: 'Find your collection', max: 110 } },
    },
    story: {
      label: 'Image and story',
      fields: {
        title: { type: 'text', label: 'Heading', default: 'A finish that changes with the light.', max: 110 },
        text: { type: 'text', label: 'Description', default: 'Fine brushing brings a satin finish to the case. Radial lines across the dial give each turn of the wrist a different reflection.', max: 500 },
        image: { type: 'image', label: 'Story image', default: 'asset:assets/detail.webp' },
      },
    },
    footerNote: {
      label: 'Watch care column',
      fields: {
        title: { type: 'text', label: 'Heading', default: 'Watch care', max: 60 },
        text: { type: 'text', label: 'Description', default: 'Use a soft, dry cloth on the case and store your watch away from moisture.', max: 240 },
      },
    },
    policies: {
      label: 'Published policy links',
      fields: { title: { type: 'text', label: 'Heading', default: 'Store policies', max: 60 } },
    },
  },
  regions: {
    home: { label: 'Home', allowed: ['campaign', 'collections', 'story'], defaults: ['campaign', 'collections', 'story'] },
    footer: { label: 'Footer', allowed: ['footerNote', 'policies'], defaults: ['footerNote', 'policies'] },
  },
};
