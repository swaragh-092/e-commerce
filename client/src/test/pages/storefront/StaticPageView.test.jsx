import { render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StaticPageView from '../../../pages/storefront/StaticPageView';
import PageService from '../../../services/pageService';
import { SettingsContext } from '../../../context/ThemeContext';

vi.mock('../../../services/pageService', () => ({
  default: {
    getPageBySlug: vi.fn(),
  },
}));

const renderPage = (settings = { general: { storeName: 'Test Shop' } }) =>
  render(
    <HelmetProvider>
      <SettingsContext.Provider value={{ settings }}>
      <MemoryRouter
        initialEntries={['/pages/about']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route path="/pages/:slug" element={<StaticPageView />} />
        </Routes>
      </MemoryRouter>
      </SettingsContext.Provider>
    </HelmetProvider>
  );

describe('StaticPageView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
  });

  it('sanitizes CMS HTML before rendering it', async () => {
    PageService.getPageBySlug.mockResolvedValue({
      data: {
        title: 'About',
        content: '<p>Safe copy</p><img src="x" onerror="window.__xss = true" /><script>alert("xss")</script>',
      },
    });

    const { container } = renderPage();

    await screen.findByText('Safe copy');
    await waitFor(() => expect(PageService.getPageBySlug).toHaveBeenCalledWith('about'));

    expect(container.querySelector('script')).not.toBeInTheDocument();
    expect(container.querySelector('img')).not.toHaveAttribute('onerror');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('About'))
      .toHaveAttribute('aria-current', 'page');
  });

  it.each([false, true])('renders breadcrumbs with the saved cover image (editorial: %s)', async (editorial) => {
    PageService.getPageBySlug.mockResolvedValue({
      data: { title: 'Privacy Policy', bannerUrl: '/uploads/policy-banner.jpg', content: '<p>Policy content</p>',
        bannerMedia: { alt: 'A padlock', title: 'Privacy illustration' } },
    });
    const design = {
      schemaVersion: 1,
      shell: { header: 'header' },
      parts: { header: { region: 'header', blocks: [
        { id: 'navigation', type: 'native-header', props: { headerLayout: editorial ? 'editorial' : 'standard' } },
      ] } },
    };
    renderPage({ storefrontDesign: { document: design } });

    const heading = await screen.findByRole('heading', { name: 'Privacy Policy', level: 1 });
    const banner = heading.closest('header');
    const crumbs = within(banner).getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(crumbs).getByText('Privacy Policy')).toHaveAttribute('aria-current', 'page');
    if (editorial) expect(banner).toHaveClass('editorial-cover--page');
    const image = within(banner).getByAltText('A padlock');
    expect(image).toHaveAttribute('src', '/uploads/policy-banner.jpg?mediaVersion=editable1');
    expect(image).toHaveAttribute('title', 'Privacy illustration');
  });

  it.each([
    ['/themes/orbi/pages/company-cover.avif', null],
    ['/uploads/policy-banner.jpg', '/uploads/policy-banner.jpg?mediaVersion=editable1'],
  ])('uses the active theme for a CMS page with banner %s', async (bannerUrl, expectedImage) => {
    PageService.getPageBySlug.mockResolvedValue({
      data: { title: 'Privacy Policy', bannerUrl, content: '<p>Policy content</p>' },
    });
    const document = {
      schemaVersion: 1,
      shell: { header: 'seed-header' },
      parts: { 'seed-header': { region: 'header', blocks: [
        { id: 'navigation', type: 'native-header', props: { headerLayout: 'editorial' } },
      ] } },
    };
    renderPage({ storefrontDesign: { document, reactTheme: 'the-spray-theory' } });

    const heading = await screen.findByRole('heading', { name: 'Privacy Policy', level: 1 });
    const banner = heading.closest('header');
    expect(banner).toHaveClass('tst-content-page-banner');
    expect(banner.querySelector('img')?.getAttribute('src') ?? null).toBe(expectedImage);
    expect(screen.getByText('Policy content')).toBeInTheDocument();
  });

  it.each([
    [{}, '/privacy-policy?from=footer#details'],
    [{ 'privacy-policy': { title: 'Theme privacy page' } }, '/p/privacy-policy?from=footer#details'],
  ])('uses the clean address when it is available and preserves the original query and hash', async (pages, expected) => {
    PageService.getPageBySlug.mockResolvedValue({
      data: { title: 'Privacy Policy', slug: 'privacy-policy', content: '<p>Policy content</p>' },
    });
    function Address() {
      const { pathname, search, hash } = useLocation();
      return <output>{pathname + search + hash}</output>;
    }
    render(
      <HelmetProvider>
        <SettingsContext.Provider value={{ settings: { storefrontDesign: { document: { schemaVersion: 1, pages } } } }}>
          <MemoryRouter initialEntries={['/p/privacy-policy?from=footer#details']}>
            <Address />
            <Routes>
              <Route path="/p/:slug" element={<StaticPageView canonicalize />} />
              <Route path="/privacy-policy" element={<StaticPageView slug="privacy-policy" canonicalize />} />
            </Routes>
          </MemoryRouter>
        </SettingsContext.Provider>
      </HelmetProvider>,
    );
    await screen.findByRole('heading', { name: 'Privacy Policy' });
    expect(screen.getByText(expected)).toBeVisible();
  });
});
