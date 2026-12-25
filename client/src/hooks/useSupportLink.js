import { useSettings } from './useSettings';
import { support, supportGet, useSupportResource } from '../components/support/supportApi';
import { isReadOnlyStorefrontPreview } from '../utils/previewStorage';

const loadConfig = () => supportGet(`${support}/config`);

export function useSupportLink(placement, options = {}) {
  const { features, settings } = useSettings();
  const { orderId, label, footer = settings?.footer } = options;
  const enabled = !isReadOnlyStorefrontPreview && features?.customerSupport === true
    && (placement !== 'footer' || (footer?.enabled !== false && footer?.showLinks !== false));
  const { data } = useSupportResource(enabled ? loadConfig : null);
  if (!enabled || !data?.enabled || !data[placement] || (orderId && !data.orders)) return null;
  if (orderId) return { label: 'Get help', url: `/help?order=${encodeURIComponent(orderId)}` };
  if (placement === 'footer') {
    return { label: !label || label === 'Help' ? 'Support' : label, url: '/help' };
  }
  return { label: 'Help', url: '/help' };
}
