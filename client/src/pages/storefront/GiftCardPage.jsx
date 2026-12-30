import { useEffect, useState } from 'react';
import { Alert, Button, Container, Dialog, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import CloseRounded from '@mui/icons-material/CloseRounded';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import ShoppingBagOutlined from '@mui/icons-material/ShoppingBagOutlined';
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined';
import GiftCardBuilder from '../../components/gift-cards/GiftCardBuilder';
import { GiftCardPreview } from '../../components/gift-cards/GiftCardPreview';
import styles from '../../components/gift-cards/GiftCard.module.css';
import { useAuth } from '../../hooks/useAuth';
import { useSettings } from '../../hooks/useSettings';
import { getStoreName } from '../../utils/store';
import { formatGiftMoney } from '../../utils/giftCards';
import GiftCardCodeForm from '../../components/gift-cards/GiftCardCodeForm';
import { useGiftCardPolicy } from '../../hooks/useGiftCardPolicy';
import { useGiftCardPurchase } from '../../hooks/useGiftCardPurchase';

const date = value => new Date(value).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric',
});

function PurchaseStatus({ purchase, salesEnabled, accountEmail, onClose }) {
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
      {status?.paidAmount != null && status.paidAmount !== status.amount && (
        <Typography variant="body2">Amount paid {formatGiftMoney(status.paidAmount)}</Typography>
      )}
      <Typography variant="body2" color="text.secondary">Purchase reference {access.id}</Typography>
      {status?.refund ? <Alert severity="info">Refund {status.refund}. This gift card has been disabled.</Alert> : (
        <>
          {status?.delivery === 'pending' && <Alert severity="info" role="status">
            {status.dueAt && Date.parse(status.dueAt) > Date.now()
              ? 'Scheduled for ' + date(status.dueAt) + ' from 9 a.m. IST.'
              : 'Sending gift card…'}
          </Alert>}
          {status?.delivery === 'sent' && <Alert severity="success" role="status">Email sent.</Alert>}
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
        <Button variant="contained" disabled={busy} onClick={() => pay({ buyerEmail: accountEmail })}>Resume payment</Button>
      )}
      <Button variant="outlined" disabled={busy} onClick={refresh}>Refresh status</Button>
      {pending && <Typography variant="body2">If you’ve paid, check the status before starting another gift. Leaving this purchase clears its saved reference in this tab.</Typography>}
      <Button disabled={busy} onClick={onClose}>
        {salesEnabled && status?.payment === 'confirmed' ? 'Buy another gift card' : 'Back to gift cards'}
      </Button>
    </Stack>
  );
}

function BalanceChecker() {
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Enter the code from your gift card email to see what’s left. Keep the code private.
      </Typography>
      <GiftCardCodeForm />
    </Stack>
  );
}

function GiftGuide() {
  return (
    <div className={styles.guide}>
      <div><ScheduleOutlined /><span><strong>Send now or later</strong>Choose a day for email delivery.</span></div>
      <div><MailOutlineRounded /><span><strong>Delivered by email</strong>They get the gift. You get a receipt.</span></div>
      <div><ShoppingBagOutlined /><span><strong>Use at checkout</strong>Enter the code to pay for an order.</span></div>
    </div>
  );
}

export default function GiftCardPage() {
  const { policy, error: policyError, reload } = useGiftCardPolicy();
  const { user, isAuthenticated } = useAuth();
  const shopper = isAuthenticated ? user : null;
  const profileEmail = shopper?.email?.trim() || '';
  const accountEmail = /@phone\.local$/i.test(profileEmail) ? '' : profileEmail;
  const { settings } = useSettings();
  const storeName = getStoreName(settings);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [step, setStep] = useState(0);
  const purchase = useGiftCardPurchase(() => { setStep(0); reload(); });
  const { access, status, error } = purchase;
  const confirmed = status?.payment === 'confirmed';
  useEffect(() => {
    // The first confirmed purchase can make balance checks available for the first time.
    if (confirmed) reload();
  }, [confirmed, reload]);
  const buying = policy?.enabled && !access;
  const key = shopper ? shopper.id + '/' + accountEmail : 'guest';
  useEffect(() => { setStep(0); }, [key]);

  return (
    <Container maxWidth={buying || access ? 'lg' : 'sm'} sx={theme => ({
      '--gift-accent': theme.palette.primary.main,
      '--gift-contrast': theme.palette.primary.contrastText,
      '--gift-muted': theme.palette.text.secondary,
      '--gift-paper': theme.palette.background.paper,
      '--gift-line': theme.palette.divider,
      py: { xs: 3, md: 6 },
    })}>
      <div className={styles.page}>
        <div className={styles.header}>
          <Typography variant="h4" component="h1" fontWeight={750} sx={{ fontSize: { xs: '1.55rem', sm: '2.25rem' } }}>
            Digital gift cards
          </Typography>
          {buying && policy.redeemable && (
            <Button color="inherit" startIcon={<AccountBalanceWalletOutlined />} onClick={() => setBalanceOpen(true)}>
              Check balance
            </Button>
          )}
        </div>
        {policyError && <Alert severity="error" action={<Button color="inherit" onClick={reload}>Retry</Button>}>{policyError}</Alert>}
        {!policy && !policyError && !access && <Typography role="status">Loading gift card options…</Typography>}
        {access ? (
          <div className={styles.status}>
            {status?.design && <GiftCardPreview storeName={storeName} design={status.design} amount={formatGiftMoney(status.amount)} />}
            <div>
              {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
              <PurchaseStatus key={access.id} purchase={purchase} accountEmail={accountEmail} salesEnabled={policy?.enabled} onClose={() => {
                purchase.reset();
                setStep(0);
                reload();
              }} />
            </div>
          </div>
        ) : (
          <GiftCardBuilder key={key} {...{ shopper, accountEmail, storeName, policy, purchase, step, setStep }} />
        )}
        {!access && policy && !policy.enabled && <Alert severity="info">Gift card sales are currently paused.</Alert>}
        {buying && <GiftGuide />}
        {policy?.redeemable && (buying ? (
          <Dialog open={balanceOpen} onClose={() => setBalanceOpen(false)} fullWidth maxWidth="sm" aria-labelledby="balance-title">
            <DialogTitle id="balance-title">Check gift card balance
              <IconButton aria-label="Close" onClick={() => setBalanceOpen(false)} sx={{ float: 'right' }}><CloseRounded /></IconButton>
            </DialogTitle>
            <DialogContent><BalanceChecker /></DialogContent>
          </Dialog>
        ) : (
          <Stack spacing={1} sx={{ mt: 4, maxWidth: 560 }}>
            <Typography variant="h6" component="h2">Already have a gift card?</Typography>
            <BalanceChecker />
          </Stack>
        ))}
      </div>
    </Container>
  );
}
