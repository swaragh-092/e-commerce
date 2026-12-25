import { expect, it } from 'vitest';
import { upgradeOrbiStorefrontDefaults } from '../../utils/orbiStorefrontDefaults';

it('updates an installed Orbi footer and support panel while retaining edited pages and content', () => {
  const privacyPage = { title: 'Our privacy policy', blocks: [] };
  const legacy = {
    shell: { footer: 'seed-footer' },
    pages: { 'privacy-policy': privacyPage },
    parts: {
      'seed-footer': { blocks: [
        { id: 'company-and-offices', props: { panelStyle: 'footer-columns', columns: '3' }, children: [
          { id: 'company' }, { id: 'india' }, { id: 'us' },
        ] },
        { id: 'footer-links', props: { columns: '3' }, children: [
          { id: 'copyright' },
          { id: 'sitemap', props: { label: 'Sitemap', url: '/sitemap' } },
          { id: 'website-credit', props: { label: 'Website Design Company: Swaragh', url: 'https://swaragh.com' } },
        ] },
      ] },
      'seed-support': { blocks: [{ id: 'support', type: 'group', children: [
        { id: 'support-title', props: { title: 'Ask our growers' } },
        { id: 'support-link', type: 'link', props: { label: 'Ask us', url: '/contact-us' } },
      ] }] },
    },
  };

  const upgraded = upgradeOrbiStorefrontDefaults(legacy);
  const [company, credits] = upgraded.parts['seed-footer'].blocks;
  const [support] = upgraded.parts['seed-support'].blocks;
  expect(upgraded.pages['privacy-policy']).toBe(privacyPage);
  expect(upgraded.pages).toBe(legacy.pages);
  expect(company.children.at(-1)).toEqual({
    id: 'policies', type: 'footer-pages', props: { title: 'Policies', footerPageGroup: 'Policies' },
  });
  expect(credits.props.columns).toBe('3');
  expect(credits.children.map(({ id }) => id)).toEqual(['copyright', 'footer-support', 'website-credit']);
  expect(credits.children[1].props).toEqual({ label: 'Support', url: '/help' });
  expect(credits.children[2].props).toEqual({
    label: 'Swaragh', linkPrefix: 'Designed and Developed by', url: 'https://swaragh.com',
  });
  expect(support.props.panelStyle).toBe('call-to-action');
  expect(support.children[0]).toBe(legacy.parts['seed-support'].blocks[0].children[0]);
  expect(support.children[1].props).toEqual({ label: 'Ask us', url: '/contact-us', linkStyle: 'button' });
  expect(upgradeOrbiStorefrontDefaults(upgraded)).toBe(upgraded);
  expect(legacy.parts['seed-footer'].blocks[1].children).toHaveLength(3);
});

it('adds Support to installed two-column credits only once and respects a moved or removed link', () => {
  const credit = { id: 'website-credit', type: 'link', props: { label: 'Studio', url: '/studio' } };
  const bar = { id: 'footer-links', type: 'group', props: { columns: '2', panelStyle: 'footer-links' },
    children: [{ id: 'copyright', type: 'text' }, credit] };
  const installed = { shell: { footer: 'seed-footer' }, parts: { 'seed-footer': { blocks: [bar] } } };
  const upgraded = upgradeOrbiStorefrontDefaults(installed);
  const [updated] = upgraded.parts['seed-footer'].blocks;
  expect(updated.children).toEqual([bar.children[0], upgraded.patterns['footer-support'].blocks[0], credit]);
  const removed = { ...installed, patterns: upgraded.patterns };
  expect(upgradeOrbiStorefrontDefaults(removed)).toBe(removed);
  const moved = { id: 'support', type: 'link', props: { label: 'Talk to us', url: '/help' } };
  const custom = { ...installed, parts: { 'seed-footer': { blocks: [moved, bar] } } };
  expect(upgradeOrbiStorefrontDefaults(custom).parts['seed-footer']).toBe(custom.parts['seed-footer']);
});
