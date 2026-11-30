const policyPagesBlock = {
  id: 'policies',
  type: 'footer-pages',
  props: { title: 'Policies', footerPageGroup: 'Policies' },
};

const policyPagesPattern = { label: 'Policies', region: 'footer', blocks: [policyPagesBlock] };

// Refresh the stock blocks in previously installed designs. The updated credit
// and panel appearance mark the defaults as applied when the design is saved.
export function upgradeOrbiStorefrontDefaults(document) {
  if (document.shell?.footer !== 'seed-footer') return document;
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
  const addPoliciesPattern = !Object.hasOwn(document.patterns || {}, 'policy-links')
    && Object.keys(document.patterns || {}).length < 28;
  if (!stockCredit && !updateSupport && !addPoliciesPattern) return document;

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
    ...(addPoliciesPattern && { patterns: { ...document.patterns, 'policy-links': policyPagesPattern } }),
  };
}
