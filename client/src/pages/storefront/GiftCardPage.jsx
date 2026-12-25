import { useEffect, useState } from 'react';
import { Alert, Box, Button, Container, Divider, Paper, Stack, TextField, Typography } from '@mui/material';
import CardGiftcardOutlined from '@mui/icons-material/CardGiftcardOutlined';
import { formatGiftMoney } from '../../utils/giftCards';
import GiftCardCodeForm from '../../components/gift-cards/GiftCardCodeForm';
import { useGiftCardPolicy } from '../../hooks/useGiftCardPolicy';
import { useGiftCardPurchase } from '../../hooks/useGiftCardPurchase';

const initialForm = { amount: '', buyerEmail: '', recipientEmail: '', senderName: '', message: '', deliveryDate: '' };
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const date = value => new Date(value).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric',
});

function PurchaseStatus({ purchase, salesEnabled, onClose }) {
  const { access, status, busy, pay, correct, refresh, error } = purchase;
  const [correction, setCorrection] = useState('');
  const [updated, setUpdated] = useState(false);
  const pending = status?.payment === 'pending';
  const deliveryIssue = ['bounced', 'failed'].includes(status?.delivery);
  return (
    <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
      <Typography variant="h5" component="h2" aria-live="polite">
        {status ? 'Payment ' + status.payment : error ? 'Purchase status unavailable' : 'Checking payment…'}
      </Typography>
      {status?.amount > 0 && <Typography variant="h6">{formatGiftMoney(status.amount)}</Typography>}
      <Typography variant="body2" color="text.secondary">Purchase reference {access.id}</Typography>
      {status?.refund ? <Alert severity="info">Refund {status.refund}. This gift card has been disabled.</Alert> : (
        <>
          {status?.delivery === 'pending' && <Alert severity="info">
            {status.dueAt && Date.parse(status.dueAt) > Date.now()
              ? 'Scheduled for ' + date(status.dueAt) + ' from 9 a.m. IST.'
              : 'The gift card is queued for email delivery.'}
          </Alert>}
          {status?.delivery === 'sent' && <Alert severity="success">Gift card email sent.</Alert>}
          {deliveryIssue && <Alert severity="warning">Recipient email {status.delivery}.
            {status.recipientSent && ' Contact the store to arrange redelivery.'}
          </Alert>}
          {status?.canChangeRecipient ? (
            <Stack component="form" spacing={1.5} onSubmit={async event => {
              event.preventDefault();
              setUpdated(false);
              if (await correct(correction.trim())) { setCorrection(''); setUpdated(true); }
            }}>
              <TextField label="Correct recipient email" type="email" required value={correction} disabled={busy}
                inputProps={{ maxLength: 254 }} onChange={event => { setCorrection(event.target.value); setUpdated(false); }} />
              <Button variant="outlined" type="submit" disabled={busy}>Update recipient</Button>
              {updated && <Alert severity="success">Recipient email updated.</Alert>}
            </Stack>
          ) : !status?.recipientSent && (deliveryIssue || status?.delivery === 'pending') && (
            <Typography variant="body2">Use the link in your purchase receipt to correct the recipient email.</Typography>
          )}
        </>
      )}
      {(pending || status?.payment === 'failed') && (
        <Button variant="contained" disabled={busy} onClick={() => pay()}>Resume payment</Button>
      )}
      <Button variant="outlined" disabled={busy} onClick={refresh}>Refresh status</Button>
      {pending && <Typography variant="body2">If you’ve paid, check the status before starting another gift. Leaving this purchase clears its saved reference in this tab.</Typography>}
      <Button disabled={busy} onClick={onClose}>
        {salesEnabled && status?.payment === 'confirmed' ? 'Buy another gift card' : 'Back to gift cards'}
      </Button>
    </Stack>
  );
}

export default function GiftCardPage() {
  const { policy, error: policyError, reload } = useGiftCardPolicy();
  const [form, setForm] = useState(initialForm);
  const [review, setReview] = useState(false);
  const purchase = useGiftCardPurchase(() => { setReview(false); reload(); });
  const { access, error, busy, pay } = purchase;
  const confirmed = purchase.status?.payment === 'confirmed';
  useEffect(() => {
    // The first confirmed purchase can make balance checks available for the first time.
    if (confirmed) reload();
  }, [confirmed, reload]);
  const update = name => event => setForm({ ...form, [name]: event.target.value });
  const validity = policy?.validity_days
    ? `Valid for ${policy.validity_days} days from the delivery due date` : 'No expiry';
  const showForm = policy?.enabled && !access;

  return (
    <Container maxWidth={showForm ? 'md' : 'sm'} sx={{ py: { xs: 4, md: 7 } }}>
      <Stack spacing={3}>
        <Typography variant="h4" fontWeight={700} component="h1">Digital gift card</Typography>
        {policyError && <Alert severity="error" action={<Button color="inherit" onClick={reload}>Retry</Button>}>{policyError}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {!policy && !policyError && !access && <Typography role="status">Loading gift card options…</Typography>}
        {access && (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <PurchaseStatus key={access.id} purchase={purchase} salesEnabled={policy?.enabled} onClose={() => {
              purchase.reset();
              setForm(initialForm);
              setReview(false);
              reload();
            }} />
          </Paper>
        )}
        {!access && policy && !policy.enabled && <Alert severity="info">Gift card sales are currently paused.</Alert>}
        {showForm && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 3fr' }, gap: 3, alignItems: 'start' }}>
            <Stack spacing={2}>
              <Stack spacing={2} sx={{ p: 3, borderRadius: 3, bgcolor: 'primary.main', color: 'primary.contrastText', overflowWrap: 'anywhere' }}>
                <CardGiftcardOutlined fontSize="large" />
                <Typography variant="h4" fontWeight={700}>{form.amount ? inr.format(form.amount) : 'A gift by email'}</Typography>
                <Typography variant="body2">{form.senderName.trim() ? 'From ' + form.senderName : 'Redeem at checkout'}</Typography>
              </Stack>
              <Typography variant="body2">{validity}</Typography>
              <Typography variant="body2" color="text.secondary">We email the code to the recipient and send a receipt with a tracking link to you.</Typography>
            </Stack>
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
              {review ? (
                <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
                  <Typography variant="h6" component="h2">Review your gift</Typography>
                  <Typography>To {form.recipientEmail}</Typography>
                  <Typography>Receipt to {form.buyerEmail}</Typography>
                  <Typography>{form.deliveryDate ? `Send on ${date(form.deliveryDate)} from 9 a.m. IST` : 'Send by email after payment'}</Typography>
                  {form.message && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{form.message}</Typography>}
                  <Divider />
                  <Button variant="contained" disabled={busy}
                    onClick={() => pay({ ...form, amount: Number(form.amount), expectedValidityDays: policy.validity_days })}>
                    Pay {inr.format(form.amount)}
                  </Button>
                  <Button onClick={() => setReview(false)} disabled={busy}>Edit gift</Button>
                </Stack>
              ) : (
                <Stack component="form" spacing={2} onSubmit={event => { event.preventDefault(); setReview(true); }}>
                  <TextField required label="Amount in INR" type="number" value={form.amount} onChange={update('amount')}
                    helperText={`Choose a whole amount from ${inr.format(policy.minimum)} to ${inr.format(policy.maximum)}`}
                    inputProps={{ min: policy.minimum, max: policy.maximum, step: 1 }} />
                  <TextField required label="Your email" type="email" autoComplete="email" value={form.buyerEmail}
                    inputProps={{ maxLength: 254 }} onChange={update('buyerEmail')} />
                  <TextField required label="Recipient email" type="email" autoComplete="off" value={form.recipientEmail}
                    inputProps={{ maxLength: 254 }} onChange={update('recipientEmail')} />
                  <TextField label="Sender name" value={form.senderName} onChange={update('senderName')} inputProps={{ maxLength: 100 }} />
                  <TextField label="Personal message" multiline minRows={3} value={form.message} onChange={update('message')} inputProps={{ maxLength: 500 }} />
                  <TextField label="Delivery date" type="date" InputLabelProps={{ shrink: true }} value={form.deliveryDate}
                    inputProps={{ min: policy.minDeliveryDate, max: policy.maxDeliveryDate }} onChange={update('deliveryDate')}
                    helperText="Leave blank to send after payment, or schedule delivery from 9 a.m. IST within 90 days." />
                  <Button type="submit" variant="contained">Review gift</Button>
                </Stack>
              )}
            </Paper>
          </Box>
        )}
        {policy?.redeemable && (
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={1.5}>
              <Typography variant="h6" component="h2">Already have a gift card?</Typography>
              <Typography variant="body2" color="text.secondary">
                Check your balance here. Enter your code at checkout to apply it to an order. Keep the code private.
              </Typography>
              <GiftCardCodeForm />
            </Stack>
          </Paper>
        )}
      </Stack>
    </Container>
  );
}
