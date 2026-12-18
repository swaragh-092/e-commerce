import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SettingsContext } from '../../../context/ThemeContext';
import { StorefrontTemplate, TemplateBlocks } from '../../../components/storefront/TemplateBlocks';
import ComposedProductTemplate from '../../../components/product/ComposedProductTemplate';
import { getPageTemplate, getStorefrontDesign } from '../../../utils/storefrontDesign';
import PageService from '../../../services/pageService';

const core = { id: 'core', type: 'page-content' };
const office = { id: 'office', type: 'contact-office', props: { title: 'India office', email: 'seed@example.org' } };
const read = { id: 'read', type: 'link', props: { label: 'Shopping cart', url: '/cart' } };
const design = {
  schemaVersion: 1,
  routes: { product: 'default-product' },
  templates: {
    'default-product': { route: 'product', blocks: [core] },
    'assigned-product': { route: 'product', blocks: [{ id: 'group', type: 'group', children: [office, core] }] },
  },
  assignments: [{ route: 'product', recordId: 'd04e0556-f8cf-4cf3-bca7-36394bd5a7a6', template: 'assigned-product' }],
};

const view = (element, document = design) => render(
  <MemoryRouter>
    <SettingsContext.Provider value={{ settings: { storefrontDesign: { document } }, features: { cart: false } }}>
      {element}
    </SettingsContext.Provider>
  </MemoryRouter>,
);

describe('TemplateBlocks', () => {
  it('renders icon links on an installed Orbi contact page and preserves custom links', () => {
    const facebook = { id: 'facebook', type: 'link', props: { label: 'Facebook', url: 'https://www.facebook.com/OrbiSeeds/' } };
    const linkedin = { id: 'linkedin', type: 'link', props: { label: 'LinkedIn', url: 'https://www.linkedin.com/company/orbi/' } };
    const custom = { id: 'custom', type: 'link', props: { label: 'Contact details', url: '/details' } };
    const offices = { id: 'offices', type: 'group', children: [facebook, linkedin, custom] };
    const legacy = { schemaVersion: 1, shell: { footer: 'seed-footer' }, pages: {
      'contact-us': { blocks: [{ id: 'contact', type: 'group', props: { panelStyle: 'illustrated' }, children: [offices] }] },
    } };

    const document = getStorefrontDesign({ storefrontDesign: { document: legacy } });
    view(<TemplateBlocks blocks={document.pages['contact-us'].blocks} document={document} region="body" />, legacy);
    const socials = within(screen.getByRole('complementary', { name: 'Social media' }));
    for (const block of [facebook, linkedin]) {
      const link = socials.getByRole('link', { name: block.props.label });
      expect(link).toHaveAttribute('href', block.props.url);
      expect(link.querySelector('svg')).toBeInTheDocument();
      expect(link.textContent).toBe('');
    }
    expect(screen.getByRole('link', { name: 'Contact details' })).toHaveTextContent('Contact details');
    expect(offices.children).toEqual([facebook, linkedin, custom]);
  });

  it('uses the published Pages footer group and builds links from the current page slugs and titles', async () => {
    const getPages = vi.spyOn(PageService, 'getPublicPages').mockResolvedValue({ data: [
      { slug: 'privacy-notice', title: 'Updated privacy notice', linkPlacement: ' policies ' },
      { slug: 'our-office', title: 'Our office', linkPlacement: 'Company' },
    ] });
    try {
      render(
        <MemoryRouter>
          <SettingsContext.Provider value={{ features: { pages: true } }}>
            <TemplateBlocks region="footer" blocks={[{
              id: 'policies', type: 'footer-pages', props: { title: 'Policies', footerPageGroup: 'Policies' },
            }]} />
          </SettingsContext.Provider>
        </MemoryRouter>,
      );
      expect(await screen.findByRole('link', { name: 'Updated privacy notice' })).toHaveAttribute('href', '/privacy-notice');
      expect(getPages).toHaveBeenCalledWith('bottom', { signal: expect.any(AbortSignal) });
      expect(screen.queryByRole('link', { name: 'Our office' })).toBeNull();
    } finally {
      getPages.mockRestore();
    }
  });

  it('places the real page inside a group selected by record ID', () => {
    view(<StorefrontTemplate page="product" recordId={design.assignments[0].recordId}><h1>Tomato seeds</h1></StorefrontTemplate>);
    const group = document.querySelector('[data-store-template-block="group"]');
    expect(within(group).getByRole('heading', { name: 'India office' })).toBeVisible();
    expect(within(group).getByRole('heading', { name: 'Tomato seeds' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'seed@example.org' })).toHaveAttribute('href', 'mailto:seed@example.org');
  });

  it('falls back to the route default when a record has no assignment', () => {
    expect(getPageTemplate(design, 'product', 'other')).toBe(design.templates['default-product']);
    view(<StorefrontTemplate page="product" recordId="other"><h1>Other seeds</h1></StorefrontTemplate>);
    expect(screen.getByRole('heading', { name: 'Other seeds' })).toBeVisible();
    expect(screen.queryByText('India office')).toBeNull();
  });

  it('keeps existing route content when there is no published document', () => {
    view(<StorefrontTemplate page="product"><h1>Old layout</h1></StorefrontTemplate>, null);
    expect(screen.getByRole('heading', { name: 'Old layout' })).toBeVisible();
  });

  it('ignores disabled customer feature links and unsafe draft URLs', () => {
    view(<TemplateBlocks region="body" blocks={[read, { id: 'unsafe', type: 'link', props: { label: 'Unsafe', url: 'javascript:alert(1)' } }]} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('uses the configured story images and animation setting', () => {
    const story = { id: 'story', type: 'feature-story',
      props: { title: 'About our store', storyStyle: 'orbit', image: '/store.jpg', alt: 'Main photo' },
      children: [
        { id: 'first', type: 'image', props: { image: '/research.jpg', alt: 'Research', imageSize: 'icon' } },
        { id: 'hidden', type: 'image', enabled: false, props: { image: '/hidden.jpg', alt: 'Hidden photo' } },
      ],
    };
    const { unmount } = view(<TemplateBlocks region="body" blocks={[story]} />);
    expect(screen.getByRole('img', { name: 'Main photo' })).toHaveAttribute('src', '/store.jpg');
    expect(screen.getByRole('img', { name: 'Research' })).toHaveAttribute('src', '/research.jpg');
    expect(screen.getByRole('img', { name: 'Research' })).toHaveAttribute('data-image-size', 'icon');
    expect(screen.queryByRole('img', { name: 'Hidden photo' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Research' }).closest('.editorial-story-orbit')).toHaveAttribute('data-animated', 'true');
    expect(screen.queryByRole('button', { name: /animation/i })).toBeNull();
    unmount();

    view(<TemplateBlocks region="body" blocks={[{ ...story, props: { ...story.props, storyMotion: 'still' } }]} />);
    expect(screen.getByRole('img', { name: 'Research' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Research' }).closest('.editorial-story-orbit')).toHaveAttribute('data-animated', 'false');
  });
});

describe('product detail layouts', () => {
  const details = { id: 'details', type: 'product-details' };
  const template = {
    blocks: [
      { id: 'overview', type: 'group', children: [
        { id: 'gallery', type: 'product-media' },
        { id: 'buying', type: 'group', children: [
          { id: 'summary', type: 'product-summary' },
          { id: 'purchase', type: 'product-purchase' },
        ] },
      ] },
      { id: 'information', type: 'group', children: [details, office] },
    ],
  };
  const slots = {
    'product-media': <img src="/tomatoes.jpg" alt="Tomatoes" />,
    'product-summary': <h1>Tomato seeds</h1>,
    'product-purchase': <button>Buy seeds</button>,
    'product-details': <h2>Growing notes</h2>,
  };

  it('renders each required block once in the new layout and keeps the surrounding template', () => {
    view(<ComposedProductTemplate template={template} document={design} slots={slots} layout="gallery-top-details-below" />);
    const overview = document.querySelector('[data-store-template-block="overview"] [data-product-layout="gallery-top-details-below"]');
    expect(within(overview).getByRole('img', { name: 'Tomatoes' })).toBeVisible();
    expect(within(overview).getByRole('heading', { name: 'Tomato seeds' })).toBeVisible();
    expect(within(overview).getByRole('button', { name: 'Buy seeds' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Buy seeds' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Growing notes' }).closest('[data-store-template-block="information"]')).toBeVisible();
  });

  it('extends a sticky purchase panel alongside the product details and keeps other content in place', () => {
    view(<ComposedProductTemplate template={template} document={design} slots={slots} layout="sticky-purchase-panel" />);
    const overview = document.querySelector('[data-product-layout="sticky-purchase-panel"]');
    expect(within(overview).getByRole('heading', { name: 'Growing notes' })).toBeVisible();
    const information = document.querySelector('[data-store-template-block="information"]');
    expect(within(information).getByRole('heading', { name: 'India office' })).toBeVisible();
    expect(screen.getAllByRole('heading', { name: 'Growing notes' })).toHaveLength(1);
  });

  it('preserves the authored arrangement for a template without a named layout', () => {
    view(<ComposedProductTemplate template={template} document={design} slots={slots} />);
    const buying = document.querySelector('[data-store-template-block="buying"]');
    expect(within(buying).getByRole('button', { name: 'Buy seeds' })).toBeVisible();
    expect(document.querySelector('[data-product-layout]')).toBeNull();
  });
});
