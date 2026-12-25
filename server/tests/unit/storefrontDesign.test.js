import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { assertStorefrontDesign } = require('../../src/modules/settings/storefrontDesign');
const { packageSchema } = require('../../src/modules/theme/theme.validation');
const orbi = require('../../src/modules/theme/builtin/orbi-seeds.theme.json');
const market = require('../../src/modules/theme/builtin/market-counter.theme.json');

const core = { id: 'content', type: 'page-content' };
const product = (blocks) => ({
  schemaVersion: 1,
  routes: { product: 'details' },
  templates: { details: { route: 'product', label: 'Details', blocks } },
});

describe('composable storefront packages', () => {
  it.each([orbi, market])('validates the real theme package', (pkg) => {
    expect(packageSchema.validate(JSON.parse(JSON.stringify(pkg))).error).toBeUndefined();
    expect(() => assertStorefrontDesign(pkg.storefrontDesign)).not.toThrow();
  });

  it('accepts supported catalogue menu settings and rejects out-of-range choices', () => {
    const design = structuredClone(orbi.storefrontDesign);
    const header = design.parts['seed-header'].blocks.find(block => block.type === 'native-header');
    const { props } = header.children.find(link => link.id === 'products');
    props.menuColumns = '3';
    props.menuItemLimit = 'all';
    expect(() => assertStorefrontDesign(design)).not.toThrow();
    props.menuColumns = '0';
    expect(() => assertStorefrontDesign(design)).toThrow(/props.menuColumns/);
    props.menuColumns = '5';
    props.menuItemLimit = '-1';
    expect(() => assertStorefrontDesign(design)).toThrow(/props.menuItemLimit/);
  });

  it('requires one usable core page and keeps it available on both devices', () => {
    expect(() => assertStorefrontDesign(product([]))).toThrow(/requires the Product gallery/);
    expect(() => assertStorefrontDesign(product([core, { ...core, id: 'copy' }]))).toThrow(/duplicates/);
    expect(() => assertStorefrontDesign(product([{ id: 'group', type: 'group', visibility: 'mobile', children: [core] }])))
      .toThrow(/mobile and desktop/);
  });

  it('accepts a My Enquiries page template with standard sections around the required content', () => {
    const design = {
      schemaVersion: 1,
      routes: { 'my-enquiries': 'history' },
      templates: {
        history: { route: 'my-enquiries', label: 'History', blocks: [{ id: 'intro', type: 'text', props: { title: 'Your history' } }, core] },
      },
    };
    expect(() => assertStorefrontDesign(design)).not.toThrow();
    design.templates.history.blocks.pop();
    expect(() => assertStorefrontDesign(design)).toThrow(/requires a Main page content block/);
  });

  it('requires all purchase dependencies in a split product and rejects cross-route blocks', () => {
    const blocks = ['product-summary', 'product-media', 'product-purchase'].map((type) => ({ id: type, type }));
    expect(() => assertStorefrontDesign(product(blocks))).not.toThrow();
    expect(() => assertStorefrontDesign(product([...blocks, core]))).toThrow(/mixes main page content/);
    expect(() => assertStorefrontDesign(product(blocks.slice(0, 2)))).toThrow(/requires the Variant selector/);
    expect(() => assertStorefrontDesign(product(blocks.map((block) => block.type === 'product-media'
      ? { ...block, visibility: 'desktop' } : block)))).toThrow(/mobile and desktop/);
    expect(() => assertStorefrontDesign({ schemaVersion: 1, pages: { 'our-story': { title: 'Story', blocks } } }))
      .toThrow(/cannot use the Product title/);
  });

  it('validates standalone pages independently of existing route templates', () => {
    const page = { title: 'About us', description: 'Read about the business', blocks: [{ id: 'form', type: 'contact-form' }] };
    const design = { schemaVersion: 1, pages: { 'our-story': page } };
    expect(() => assertStorefrontDesign(design)).not.toThrow();
    expect(() => assertStorefrontDesign({ ...design, pages: { products: page } })).toThrow(/reserved storefront URL/);
    expect(() => assertStorefrontDesign({ ...design, pages: { 'our-story': { ...page, blocks: [core] } } }))
      .toThrow(/cannot use the Main page content/);
    expect(Object.keys(orbi.storefrontDesign.pages)).toEqual([
      'about-orbis', 'research-and-development', 'partners', 'testimonials', 'contact-us', 'sitemap',
    ]);
  });

  it('allows groups to arrange core content among registered content blocks', () => {
    expect(() => assertStorefrontDesign(product([{ id: 'group', type: 'group', props: { columns: '2' },
      children: [{ id: 'office', type: 'contact-office', props: { email: 'orders@example.org', address: '25 Market Street' } }, core] }])))
      .not.toThrow();
  });

  it('accepts a saved orbit motion preference', () => {
    const story = { id: 'story', type: 'feature-story', props: { storyStyle: 'orbit', storyMotion: 'still' } };
    expect(() => assertStorefrontDesign(product([core, story]))).not.toThrow();
  });

  it('rejects invalid fields, unsupported child types, and executable links', () => {
    expect(() => assertStorefrontDesign(product([core, { id: 'link', type: 'link', props: { url: 'javascript:alert(1)' } }])))
      .toThrow(/props.url/);
    expect(() => assertStorefrontDesign(product([core, { id: 'office', type: 'contact-office', props: { email: 'invalid' } }])))
      .toThrow(/props.email/);
    expect(() => assertStorefrontDesign(product([core, { id: 'slider', type: 'slideshow', children: [{ id: 'office', type: 'contact-office' }] }])))
      .toThrow(/requires hero/);
  });

  it('rejects missing, incompatible, and circular reusable parts', () => {
    const circular = product([core, { id: 'part', type: 'part', props: { part: 'body' } }]);
    expect(() => assertStorefrontDesign(circular)).toThrow(/missing, incompatible, or circular/);
    circular.parts = { body: { region: 'body', label: 'Body', blocks: [{ id: 'self', type: 'part', props: { part: 'body' } }] } };
    expect(() => assertStorefrontDesign(circular)).toThrow(/missing, incompatible, or circular/);
  });

  it('validates route and record assignments and allows legacy designs without layouts', () => {
    const document = product([core]);
    document.assignments = [{ route: 'product', recordId: '4c650d58-7bba-44d1-9180-82c97d82976f', template: 'details' }];
    expect(() => assertStorefrontDesign(document)).not.toThrow();
    document.assignments.push(document.assignments[0]);
    expect(() => assertStorefrontDesign(document)).toThrow(/duplicate template assignment/);
    expect(packageSchema.validate({ ...orbi, schemaVersion: 3, storefrontDesign: undefined }).error).toBeUndefined();
    expect(packageSchema.validate({ ...orbi, schemaVersion: 3 }).error).toBeDefined();
  });
});
