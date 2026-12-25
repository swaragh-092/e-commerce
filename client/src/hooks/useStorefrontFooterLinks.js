import { useEffect, useState } from 'react';
import { useFeatureVisible, useSettings } from './useSettings';
import { useSupportLink } from './useSupportLink';
import { useGiftCardPolicy } from './useGiftCardPolicy';
import PageService from '../services/pageService';
import { filterFeatureLinks } from '../utils/featureNavigation';
import { getStorefrontDesign } from '../utils/storefrontDesign';

export function useGiftCardFooterLink(footer) {
  const checkout = useFeatureVisible('checkout');
  const { policy } = useGiftCardPolicy(checkout && footer?.enabled !== false && footer?.showLinks !== false);
  return policy?.enabled || policy?.redeemable ? { label: 'Gift cards', url: '/gift-cards' } : null;
}

export function useStorefrontFooterLinks() {
  const { settings, features } = useSettings();
  const cartVisible = useFeatureVisible('cart');
  const checkoutVisible = useFeatureVisible('checkout');
  const ordersVisible = useFeatureVisible('orders');
  const pagesEnabled = features?.pages === true;
  const [dynamicLinks, setDynamicLinks] = useState([]);
  const giftLink = useGiftCardFooterLink(settings?.footer);

  useEffect(() => {
    if (!pagesEnabled) return undefined;
    const controller = new AbortController();
    PageService.getPublicPages('bottom', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDynamicLinks(data || []); })
      .catch((error) => {
        if (!controller.signal.aborted) console.error('Error fetching dynamic footer links:', error);
      });
    return () => controller.abort();
  }, [pagesEnabled]);

  const f = settings?.footer || {};
  const toFooterLink = (link) => {
    const label = link?.label || link?.title || link?.name || '';
    const url = link?.url || (link?.slug ? `/p/${link.slug}` : '');
    if (!label || !url || url === '#') return null;
    return {
      label,
      url,
      targetType: link.slug ? 'page' : undefined,
      openInNewTab: Boolean(link?.openInNewTab),
    };
  };
  const dedupeLinks = (links) => {
    const seen = new Set();
    return links.filter((link) => {
      const key = `${link.label}|${link.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const quickLinks = Array.isArray(f.links) ? f.links : [];
  const links = [...quickLinks, ...(pagesEnabled ? dynamicLinks : [])].map(toFooterLink).filter(Boolean);
  const supportIndex = links.findIndex(link => link.url === '/help');
  const supportLink = useSupportLink('footer', { label: links[supportIndex]?.label });
  // Honor the designer's first Support link and apply the same visibility rules to it.
  const baseLinks = links.filter(link => link.url !== '/help');
  if (supportLink) {
    if (supportIndex < 0) baseLinks.push(supportLink);
    else baseLinks.splice(supportIndex, 0, { ...links[supportIndex], ...supportLink });
  }
  const isGiftLink = link => /^\/gift-cards\/?(?:[?#].*)?$/.test(link.url);
  const giftIndex = baseLinks.findIndex(isGiftLink);
  const visibleLinks = baseLinks.filter(link => !isGiftLink(link));
  if (giftLink) {
    if (giftIndex < 0) visibleLinks.push(giftLink);
    else visibleLinks.splice(giftIndex, 0, baseLinks[giftIndex]);
  }
  const allLinks = dedupeLinks(filterFeatureLinks(visibleLinks, {
    ...features, cart: cartVisible, checkout: checkoutVisible, orders: ordersVisible,
  }, getStorefrontDesign(settings)?.pages));
  return { allLinks };
}
