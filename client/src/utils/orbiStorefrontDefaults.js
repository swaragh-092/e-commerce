const policyPagesBlock = {
  id: 'policies',
  type: 'footer-pages',
  props: { title: 'Policies', footerPageGroup: 'Policies' },
};

const policyPagesPattern = { label: 'Policies', region: 'footer', blocks: [policyPagesBlock] };

const footerSupportBlock = { id: 'footer-support', type: 'link', props: { label: 'Support', url: '/help' } };
const footerSupportPattern = { label: 'Support', region: 'footer', blocks: [footerSupportBlock] };

function hasSupportLink(blocks) {
  return blocks?.some(block => block.props?.url === '/help' || hasSupportLink(block.children));
}

const contactSocialUrls = {
  facebook: /^https?:\/\/(?:www\.)?facebook\.com(?:\/|$)/i,
  linkedin: /^https?:\/\/(?:www\.)?linkedin\.com(?:\/|$)/i,
};

function upgradeContactSocialLinks(pages) {
  const page = pages?.['contact-us'];
  const contact = page?.blocks?.find(({ id, type, props }) => id === 'contact' && type === 'group' && props?.panelStyle === 'illustrated');
  const offices = contact?.children?.find(({ id, type }) => id === 'offices' && type === 'group');
  if (!offices?.children || offices.children.some(({ id }) => id === 'contact-socials')) return pages;

  const links = offices.children.filter(({ id, type, enabled, visibility, props }) => (
    Object.hasOwn(contactSocialUrls, id) && type === 'link' && enabled !== false && (!visibility || visibility === 'all')
    && props?.label && !props.linkPrefix && (!props.linkStyle || props.linkStyle === 'text') && contactSocialUrls[id].test(props.url)
  ));
  const [firstLink] = links;
  if (!firstLink) return pages;

  const socials = {
    id: 'contact-socials',
    type: 'social-bar',
    props: { title: 'Social media' },
    children: links.map(({ id, props: { label, url } }) => ({ id, type: 'social-link', props: { label, url, socialIcon: id } })),
  };
  const updatedOffices = {
    ...offices,
    children: offices.children
      .filter((block) => block === firstLink || !links.includes(block))
      .map((block) => block === firstLink ? socials : block),
  };
  const updatedContact = { ...contact, children: contact.children.map((block) => block === offices ? updatedOffices : block) };
  return { ...pages, 'contact-us': { ...page, blocks: page.blocks.map((block) => block === contact ? updatedContact : block) } };
}

// Refresh the stock blocks in previously installed designs. The updated credit
// and panel appearance mark the defaults as applied when the design is saved.
export function upgradeOrbiStorefrontDefaults(document) {
  if (document.shell?.footer !== 'seed-footer') return document;
  const pages = upgradeContactSocialLinks(document.pages);
  const footer = document.parts?.['seed-footer'];
  const support = document.parts?.['seed-support'];
  const credits = footer?.blocks?.find(({ id }) => id === 'footer-links');
  const stockCredit = credits?.children?.find(({ id, props }) => id === 'website-credit'
    && props?.url === 'https://swaragh.com' && props.label === 'Website Design Company: Swaragh');
  const company = footer?.blocks?.find(({ id, props }) => id === 'company-and-offices' && props?.panelStyle === 'footer-columns');
  const supportPanel = support?.blocks?.find(({ id }) => id === 'support');
  const supportLink = supportPanel?.children?.find(({ id }) => id === 'support-link');
  const updateSupport = supportPanel?.type === 'group' && !supportPanel.props?.panelStyle
    && supportLink?.type === 'link' && !supportLink.props?.linkStyle;
  const patterns = { ...document.patterns };
  if (!patterns['policy-links'] && Object.keys(patterns).length < 28) patterns['policy-links'] = policyPagesPattern;
  const addFooterSupport = !patterns['footer-support'] && Object.keys(patterns).length < 28;
  if (addFooterSupport) patterns['footer-support'] = footerSupportPattern;
  const patternsChanged = Object.keys(patterns).length !== Object.keys(document.patterns || {}).length;
  if (!stockCredit && !updateSupport && !patternsChanged && pages === document.pages) return document;

  const parts = { ...document.parts };
  if (stockCredit) {
    const links = credits.children
      .filter(({ id, props }) => id !== 'sitemap' || props?.url !== '/sitemap' || props.label !== 'Sitemap')
      .map((block) => block === stockCredit ? {
        ...block, props: { ...block.props, label: 'Swaragh', linkPrefix: 'Designed and Developed by' },
      } : block);
    const updatedCredits = {
      ...credits,
      props: { ...credits.props, ...(credits.props?.columns === '3' && links.length === 2 && { columns: '2' }) },
      children: links,
    };
    let updatedCompany = company;
    if (company?.children && company.children.length < 4 && !company.children.some(({ id }) => id === policyPagesBlock.id)) {
      updatedCompany = {
        ...company,
        props: { ...company.props, ...(company.props.columns === '3' && { columns: '4' }) },
        children: [...company.children, policyPagesBlock],
      };
    }
    parts['seed-footer'] = { ...footer, blocks: footer.blocks.map((block) => (
      block === credits ? updatedCredits : block === company ? updatedCompany : block
    )) };
  }
  // Only upgrade the two stock credits once. The saved pattern lets a designer
  // remove the link later or add it back in another footer group.
  const updatedFooter = parts['seed-footer'];
  const bar = updatedFooter?.blocks?.find(block => block.id === 'footer-links');
  if (addFooterSupport && bar?.props?.columns === '2' && bar.children?.length === 2
    && bar.children[0].id === 'copyright' && bar.children[1].id === 'website-credit'
    && !hasSupportLink(updatedFooter.blocks)) {
    const [copyright, credit] = bar.children;
    const updatedBar = {
      ...bar, props: { ...bar.props, columns: '3' }, children: [copyright, footerSupportBlock, credit],
    };
    parts['seed-footer'] = { ...updatedFooter, blocks: updatedFooter.blocks.map(block => block === bar ? updatedBar : block) };
  }
  if (updateSupport) {
    parts['seed-support'] = {
      ...support, blocks: support.blocks.map((block) => block === supportPanel ? {
        ...block,
        props: { ...block.props, panelStyle: 'call-to-action' },
        children: block.children.map((child) => child === supportLink
          ? { ...child, props: { ...child.props, linkStyle: 'button' } } : child),
      } : block),
    };
  }
  return {
    ...document,
    parts,
    ...(pages !== document.pages && { pages }),
    ...(patternsChanged && { patterns }),
  };
}
