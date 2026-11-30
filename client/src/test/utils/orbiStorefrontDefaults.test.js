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
  expect(credits.children.map(({ id }) => id)).toEqual(['copyright', 'website-credit']);
  expect(credits.children[1].props).toEqual({
    label: 'Swaragh', linkPrefix: 'Designed and Developed by', url: 'https://swaragh.com',
  });
  expect(support.props.panelStyle).toBe('call-to-action');
  expect(support.children[0]).toBe(legacy.parts['seed-support'].blocks[0].children[0]);
  expect(support.children[1].props).toEqual({ label: 'Ask us', url: '/contact-us', linkStyle: 'button' });
  expect(upgradeOrbiStorefrontDefaults(upgraded)).toBe(upgraded);
  expect(legacy.parts['seed-footer'].blocks[1].children).toHaveLength(3);
});
