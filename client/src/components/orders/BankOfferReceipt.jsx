import { Box, Typography } from '@mui/material';

const BankOfferReceipt = ({ payment, formatPrice }) => {
  const offer = payment?.metadata?.bankOffer;
  if (!offer) return null;

  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="body2">Bank offer {offer.id}</Typography>
      {offer.discountPaise > 0 && (
        <Typography variant="body2">Bank offer savings {formatPrice(offer.discountPaise / 100)}</Typography>
      )}
      <Typography variant="body2">Amount charged {formatPrice(offer.capturedPaise / 100)}</Typography>
    </Box>
  );
};

export default BankOfferReceipt;
