import { useCallback } from 'react';
import { Link as MuiLink } from '@mui/material';
import { Link } from 'react-router-dom';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';
import { useSettings } from '../../hooks/useSettings';
import { support, supportGet, useSupportResource } from './supportApi';

export default function SupportLink({ placement, orderId, ...props }) {
  const { features } = useSettings();
  const enabled = !isReadOnlyStorefrontPreview && features?.customerSupport === true;
  const load = useCallback(() => supportGet(`${support}/config`), []);
  const { data } = useSupportResource(enabled ? load : null);
  if (!enabled || !data?.enabled || !data[placement] || (orderId && !data.orders)) return null;
  return <MuiLink component={Link} to={orderId ? `/help?order=${encodeURIComponent(orderId)}` : '/help'} {...props}>
    {orderId ? 'Get help' : 'Help'}
  </MuiLink>;
}
