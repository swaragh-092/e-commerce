import { createRoutesFromElements, matchRoutes, Outlet } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { getCmsPagePath, isDesignPageSlug } from '../../utils/storefrontDesign';

vi.mock('../../hooks/useSettings', () => ({}));
vi.mock('../../hooks/useAuth', () => ({}));
vi.mock('../../components/storefront/TemplateBlocks', () => ({}));

it('loads the storefront routes for a read-only Store Designer preview', async () => {
  const originalUrl = window.location.href;
  window.history.replaceState(null, '', '/?previewMode=1&previewSession=test');

  try {
    const { storefrontRoutes } = await import('../../storefront/StorefrontRoutes');
    const routes = createRoutesFromElements(storefrontRoutes);
    const enquiries = matchRoutes(routes, '/account/enquiries');

    expect(enquiries.at(-2).route.element.type).toBe(Outlet);
    expect(enquiries.at(-1).route.element.props.preview).toBe(true);
    for (const path of ['/help', '/help/access', '/help/requests/example', '/account/support']) {
      expect(matchRoutes(routes, path).at(-1).route.path).toBe('*');
    }
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }
});

it('keeps an existing Help CMS page reachable under its explicit CMS path', () => {
  expect(getCmsPagePath('help')).toBe('/p/help');
  expect(isDesignPageSlug('help')).toBe(false);
});
