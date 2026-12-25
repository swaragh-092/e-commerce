import { describe, expect, it } from 'vitest';
import { filterFeatureLinks, getNavigationFeature } from '../../utils/featureNavigation';
import { ADMIN_ACCESS_PERMISSIONS, getFirstAccessibleAdminPath } from '../../utils/permissions';
describe('Disabled content navigation', () => {
  it('hides disabled local commerce routes and preserves links to other stores', () => {
    const external = { url: 'https://other.example.test/cart' };
    const checkout = { url: '/checkout' };
    const links = [{ url: '/cart?source=footer' }, checkout, { url: '/account/orders/123' }, external];
    expect(filterFeatureLinks(links, { cart: false, checkout: true, orders: false })).toEqual([checkout, external]);
  });
  it('hides nested local links while keeping unrelated and external links', () => {
    const links = [
      { url: '/products' }, { url: '/blogs?tag=latest' },
      { url: '/demo-orbis-seeds-v1-html/gallery.html' },
      { url: 'https://other.example.test/blogs' },
      { targetType: 'none', children: [{ url: '/blogs/news' }] },
    ];
    expect(filterFeatureLinks(links, { blogs: false, gallery: false })).toEqual([links[0], links[3]]);
    expect(getNavigationFeature('/blogs?tag=latest')).toBe('blogs');
  });
  it('retains a heading with more pages even if the current batch contains only disabled features', () => {
    const parent = { targetType: 'none', children: [{ url: '/blogs' }], childrenPagination: { hasMore: true, nextOffset: 1 } };
    expect(filterFeatureLinks([parent], { blogs: false })).toEqual([{ ...parent, children: [] }]);
  });
  it('does not loop through a disabled admin feature as the only landing page', () => {
    for (const key of ['newsletter', 'gallery', 'blogs', 'pages', 'customers']) {
      expect(getFirstAccessibleAdminPath({ permissions: [`${key}.read`] }, { [key]: false })).toBeNull();
      expect(getFirstAccessibleAdminPath({ permissions: [`${key}.read`] }, { [key]: true })).toBe(`/admin/${key}`);
    }
  });
  it('keeps staff review moderation reachable while storefront reviews are disabled', () => {
    expect(getFirstAccessibleAdminPath({ permissions: ['reviews.read'] }, { reviews: false })).toBe('/admin/reviews');
    expect(getFirstAccessibleAdminPath({ permissions: [] }, { reviews: false })).toBeNull();
  });
  it('admits gift-card-only staff in E-commerce even when sales and issuance are paused', () => {
    expect(ADMIN_ACCESS_PERMISSIONS).toContain('gift_cards.read');
    for (const permission of ['read', 'issue', 'manage', 'refund']) {
      const user = { permissions: ['gift_cards.' + permission] };
      expect(getFirstAccessibleAdminPath(user, { checkout: true, giftCards: false })).toBe('/admin/gift-cards');
      expect(getFirstAccessibleAdminPath(user, { checkout: false })).toBeNull();
    }
    expect(filterFeatureLinks([{ url: '/gift-cards' }], { checkout: false })).toEqual([]);
  });
  it('hides custom page links when Pages is off and retains external links', () => {
    const links = [{ url: '/p/about' }, { url: '/p/contact?from=footer' }, { url: 'https://other.example.test/p/about' }];
    expect(filterFeatureLinks(links, { pages: false })).toEqual([links[2]]);
    expect(filterFeatureLinks(links, { pages: true })).toEqual([{ url: '/about' }, { url: '/contact?from=footer' }, links[2]]);
    expect(filterFeatureLinks(links, { pages: true }, { about: {} })[0].url).toBe('/p/about');
  });
});
