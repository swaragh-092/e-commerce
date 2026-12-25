import { useEffect, useState } from 'react';
import { useFeatureVisible, useSettings } from './useSettings';
import { useSupportLink } from './useSupportLink';
import PageService from '../services/pageService';
import api from '../services/api';
import { filterFeatureLinks } from '../utils/featureNavigation';
import { getStorefrontDesign } from '../utils/storefrontDesign';

export function useStorefrontFooterLinks() {
  const { settings, features } = useSettings();
  const cartVisible = useFeatureVisible('cart');
  const checkoutVisible = useFeatureVisible('checkout');
  const ordersVisible = useFeatureVisible('orders');
  const pagesEnabled = features?.pages === true;
  const [dynamicLinks, setDynamicLinks] = useState([]);
  const [giftCardsEnabled, setGiftCardsEnabled] = useState(false);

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

  useEffect(() => {
    if (features?.checkout !== true || features?.payments !== true) return undefined;
    const controller = new AbortController();
    api.get('/gift-cards/policy', { signal: controller.signal })
      .then(({ data }) => setGiftCardsEnabled(data.data.enabled))
      .catch(() => {});
    return () => controller.abort();
  }, [features?.checkout, features?.payments]);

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
  const giftLinks = giftCardsEnabled && features?.checkout && features?.payments && !baseLinks.some((link) => link.url === '/gift-cards')
    ? [{ label: 'Gift cards', url: '/gift-cards' }] : [];
  const allLinks = dedupeLinks(filterFeatureLinks([...baseLinks, ...giftLinks], {
    ...features, cart: cartVisible, checkout: checkoutVisible, orders: ordersVisible,
  }, getStorefrontDesign(settings)?.pages));
  return { allLinks };
}
