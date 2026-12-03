export default {
  id: 'the-spray-theory',
  name: 'The Spray Theory',
  description: 'The Spray Theory’s warm stone storefront for designer and niche fragrance decants and full bottles.',
  version: '1.0.0',
  category: 'beauty',
  thumbnail: 'assets/luxury-indulgence-fragrance-still-life-1.jpg',
  groups: ['Colors', 'Catalogue', 'Branding', 'Contact links'],
  previewByArea: { Colors: '/', Catalogue: '/', Branding: '/', 'Contact links': '/' },
  fields: {
    paper: { group: 'Colors', label: 'Page background', type: 'color', default: '#faf7f2' },
    ink: { group: 'Colors', label: 'Body text', type: 'color', default: '#111111' },
    decantsCategory: { group: 'Catalogue', label: 'Decants category slug', type: 'text', default: 'decants', max: 128 },
    bottlesCategory: { group: 'Catalogue', label: 'Full bottles category slug', type: 'text', default: 'bottles', max: 128 },
    wordmarkTagline: { group: 'Branding', label: 'Wordmark tagline', type: 'text', default: 'Your scent. Your theory.', max: 80 },
    whatsapp: { group: 'Contact links', label: 'WhatsApp URL', type: 'link', default: '' },
    instagram: { group: 'Contact links', label: 'Instagram URL', type: 'link', default: '' },
    facebook: { group: 'Contact links', label: 'Facebook URL', type: 'link', default: '' },
    pinterest: { group: 'Contact links', label: 'Pinterest URL', type: 'link', default: '' },
  },
  sections: {
    hero: {
      label: 'Campaign hero',
      fields: {
        firstLine: { label: 'First heading line', type: 'text', default: '', max: 80 },
        secondLine: { label: 'Second heading line', type: 'text', default: '', max: 80 },
        description: { label: 'Introduction', type: 'text', default: '', max: 200 },
        primaryLabel: { label: 'Main button label', type: 'text', default: '', max: 80 },
        primaryLink: { label: 'Main button link', type: 'link', default: '' },
        brandsLabel: { label: 'Brands button label', type: 'text', default: 'Explore brands', max: 80 },
        campaignImage: { label: 'Campaign image', type: 'image', default: 'asset:assets/luxury-indulgence-fragrance-still-life-1.jpg' },
      },
    },
    families: {
      label: 'Product categories',
      fields: {
        title: { label: 'Heading', type: 'text', default: 'Shop by category', max: 80 },
        description: { label: 'Introduction', type: 'text', default: '', max: 160 },
        parentCategory: { label: 'Parent category slug', type: 'text', default: '', max: 128 },
      },
    },
    decants: {
      label: 'Bestselling decants',
      fields: {
        title: { label: 'Heading (optional)', type: 'text', default: '', max: 80 },
        description: { label: 'Introduction', type: 'text', default: '', max: 160 },
        sort: { label: 'Product order', type: 'select', default: 'newest', values: ['newest', 'best-selling', 'name_asc'] },
      },
    },
    quiz: {
      label: 'Fragrance discovery',
      fields: {
        title: { label: 'Heading', type: 'text', default: 'Discover your scent', max: 80 },
        description: { label: 'Introduction', type: 'text', default: 'Find a product by category.', max: 160 },
        actionLabel: { label: 'Button label', type: 'text', default: 'Explore categories', max: 80 },
      },
    },
    bottles: {
      label: 'Featured full bottles',
      fields: {
        title: { label: 'Heading (optional)', type: 'text', default: '', max: 80 },
        description: { label: 'Introduction', type: 'text', default: '', max: 160 },
        sort: { label: 'Product order', type: 'select', default: 'newest', values: ['newest', 'best-selling', 'name_asc'] },
      },
    },
    journal: {
      label: 'Journal',
      fields: {
        title: { label: 'Heading', type: 'text', default: 'From the journal', max: 80 },
        description: { label: 'Introduction', type: 'text', default: '', max: 160 },
      },
    },
    houses: {
      label: 'Brands',
      fields: { title: { label: 'Heading', type: 'text', default: 'Brands', max: 80 } },
    },
  },
  regions: {
    home: {
      label: 'Home',
      allowed: ['hero', 'families', 'decants', 'quiz', 'bottles', 'journal', 'houses'],
      defaults: ['hero', 'families', 'decants', 'quiz', 'bottles', 'journal', 'houses'],
    },
  },
};
