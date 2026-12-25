import { Link as MuiLink } from '@mui/material';
import { Link } from 'react-router-dom';
import { useSupportLink } from '../../hooks/useSupportLink';

export default function SupportLink({ placement, orderId, label, ...props }) {
  const link = useSupportLink(placement, { orderId, label });
  return link && <MuiLink component={Link} to={link.url} {...props}>{link.label}</MuiLink>;
}
