import Typography from '@mui/material/Typography';
import { getVariantOptionLabel } from '../../../utils/variantOptions';

export default function OrderItemVariantLabel({ item, color = 'text.secondary' }) {
  const snapshot = item.variantInfo;
  const variant = Array.isArray(snapshot?.options) || snapshot?.optionLabel
    ? snapshot
    : { options: item.variantOptions };
  const label = getVariantOptionLabel(variant);

  return label ? (
    <Typography variant="caption" color={color} display="block" sx={{ overflowWrap: 'anywhere' }}>
      {label}
    </Typography>
  ) : null;
}
