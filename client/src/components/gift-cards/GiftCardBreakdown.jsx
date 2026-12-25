import { Stack, Typography } from '@mui/material';
import { formatGiftMoney, getGiftCardBreakdown } from '../../utils/giftCards';

export default function GiftCardBreakdown({ order }) {
  const split = getGiftCardBreakdown(order);
  if (!split) return null;
  return (
    <Stack spacing={0.5} sx={{ my: 1 }}>
      <Typography variant="body2">{split.label} {formatGiftMoney(split.gift)}</Typography>
      {split.showOnline && (
        <Typography variant="body2">{split.onlineLabel} {formatGiftMoney(split.online)}</Typography>
      )}
    </Stack>
  );
}
