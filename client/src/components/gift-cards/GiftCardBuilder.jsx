import api from '../../services/api';
import { formatGiftMoney } from '../../utils/giftCards';
import { useRef, useState } from 'react';
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import CardGiftcardRounded from '@mui/icons-material/CardGiftcardRounded';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { GiftCardDesigns, GiftCardPreview } from './GiftCardPreview';
import GiftCardDelivery from './GiftCardDelivery';
import styles from './GiftCard.module.css';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const steps = ['Gift card', 'Delivery', 'Review'];
const initial = {
  design: 'classic', self: false, custom: false, customAmount: '', buyerEmail: '',
  recipientEmail: '', message: '', deliveryDate: '', scheduled: false,
};

function denominations({ minimum, maximum }) {
  const amounts = [500, 1000, 2000, 5000].filter(value => value >= minimum && value <= maximum);
  return [...new Set([minimum, ...amounts, maximum])];
}

function Progress({ step, goTo, busy }) {
  return (
    <ol className={styles.progress} aria-label="Gift card steps">
      {steps.map((name, index) => (
        <li key={name} aria-current={index === step ? 'step' : undefined}>
          {index < step ? (
            <button type="button" onClick={() => goTo(index)} disabled={busy}>
              <span><CheckRounded fontSize="inherit" /></span>{name}
            </button>
          ) : <><span>{index + 1}</span>{name}</>}
        </li>
      ))}
    </ol>
  );
}

function GiftOptions({ draft, update, policy, amount, validAmount }) {
  const choices = denominations(policy);
  const range = inr.format(policy.minimum) + ' to ' + inr.format(policy.maximum);
  return (
    <Stack spacing={3.5}>
      <fieldset className={styles.options}>
        <legend>Choose an amount</legend>
        <div className={styles.amounts} style={{ '--amount-width': policy.maximum >= 100000 ? '100px' : undefined }}>
          {choices.map(value => (
            <button key={value} type="button" aria-pressed={!draft.custom && value === amount}
              onClick={() => update({ amount: value, custom: false })}>{inr.format(value)}</button>
          ))}
          {choices.length > 1 && (
            <button type="button" aria-pressed={draft.custom} onClick={() => update({ custom: true })}>Custom</button>
          )}
        </div>
        {draft.custom && (
          <TextField label="Amount in INR" type="number" autoFocus fullWidth required sx={{ mt: 2 }}
            value={draft.customAmount} onChange={event => update({ customAmount: event.target.value })}
            error={!!draft.customAmount && !validAmount} helperText={'Enter a whole amount from ' + range}
            inputProps={{ min: policy.minimum, max: policy.maximum, step: 1, inputMode: 'numeric' }} />
        )}
      </fieldset>
      <fieldset className={styles.options}>
        <legend>Who’s it for?</legend>
        <div className={styles.choices}>
          <button type="button" aria-pressed={!draft.self} onClick={() => update({ self: false })}>
            <CardGiftcardRounded />Someone else
          </button>
          <button type="button" aria-pressed={draft.self} onClick={() => update({ self: true })}>
            <PersonOutlineRounded />Myself
          </button>
        </div>
      </fieldset>
    </Stack>
  );
}

function Review({ gift, self, goTo, busy, price }) {
  return (
    <div>
      <div className={styles.row}>
        <Typography variant="h6" component="h2" fontWeight={700}>Review your gift</Typography>
        <Button color="inherit" onClick={() => goTo(1)} disabled={busy}>Edit details</Button>
      </div>
      <dl className={styles.summary}>
        <dt>{self ? 'Gift and receipt' : 'Send to'}</dt><dd>{gift.recipientEmail}</dd>
        {!self && <><dt>Receipt to</dt><dd>{gift.buyerEmail}</dd></>}
        <dt>Delivery</dt><dd>{gift.deliveryDate
          ? new Date(gift.deliveryDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' }) + ' from 9 a.m. IST'
          : 'By email after payment'}</dd>
      </dl>
      {price && <Stack spacing={0.5} sx={{ my: 2 }}>
        <Typography variant="body2">Gift card value {formatGiftMoney(price.value)}</Typography>
        <Typography variant="body2">Promo discount {formatGiftMoney(price.value - price.paidAmount)}</Typography>
      </Stack>}
      <div className={styles.total}><span>Total</span><span>{price ? formatGiftMoney(price.paidAmount) : inr.format(gift.amount)}</span></div>
    </div>
  );
}

export default function GiftCardBuilder({ policy, purchase, shopper, storeName, accountEmail, step, setStep }) {
  const [draft, setDraft] = useState(initial);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [code, setCode] = useState('');
  const [quote, setQuote] = useState(null);
  const [promoError, setPromoError] = useState('');
  const [applying, setApplying] = useState(false);
  const [buyerPhone, setBuyerPhone] = useState('');
  const root = useRef(null);
  const update = changes => setDraft(prev => ({ ...prev, ...changes }));
  const goTo = next => {
    setStep(next);
    root.current?.focus({ preventScroll: true });
    if (root.current?.getBoundingClientRect().top < 110) root.current.scrollIntoView?.({ block: 'start' });
  };
  // Keep edits while the server refreshes changed terms. Never submit against stale limits.
  if (!policy?.enabled) return null;
  const buyerEmail = accountEmail || draft.buyerEmail.trim();
  const senderName = draft.senderName ?? [shopper?.firstName, shopper?.lastName].filter(Boolean).join(' ').slice(0, 100);
  const amount = draft.custom ? Number(draft.customAmount) : draft.amount ?? policy.minimum;
  const validAmount = Number.isInteger(amount) && amount >= policy.minimum && amount <= policy.maximum;
  const providers = policy.providers || ['razorpay'];
  const provider = providers.includes(selectedProvider) ? selectedProvider : providers[0];
  const phone = buyerPhone.trim();
  const validPhone = provider !== 'cashfree' || /^[6-9][0-9]{9}$/.test(phone);
  const price = quote?.code === code && quote.value === amount * 100 ? quote : null;
  const applyPromo = async () => {
    setApplying(true);
    setPromoError('');
    setQuote(null);
    try {
      const { data } = await api.post('/gift-cards/promo-quote', { amount, promoCode: code }, { skipAuthRefresh: true });
      setQuote({ ...data.data, code });
    } catch (err) {
      setPromoError(err.response?.data?.error?.message || 'Could not apply this gift card promo code.');
    } finally {
      setApplying(false);
    }
  };
  const gift = {
    amount, design: draft.design, buyerEmail,
    recipientEmail: draft.self ? buyerEmail : draft.recipientEmail.trim(),
    senderName: draft.self ? '' : senderName.trim(),
    message: draft.self ? '' : draft.message.trim(),
    deliveryDate: draft.scheduled ? draft.deliveryDate : '',
    expectedValidityDays: policy.validity_days,
    ...(price && { promoCode: code, expectedPaidAmount: price.paidAmount }),
    ...(policy.providers && { provider }),
    ...(provider === 'cashfree' && { buyerPhone: phone }),
  };
  const { busy, pay, error } = purchase;

  return (
    <div className={styles.builder} ref={root} tabIndex={-1}>
      <Progress step={step} goTo={goTo} busy={busy} />
      <div className={styles.preview} data-editing={step === 1}>
        <GiftCardPreview design={draft.design} storeName={storeName} amount={validAmount ? inr.format(amount) : ''} />
        {step === 0 ? (
          <GiftCardDesigns design={draft.design} onSelect={design => update({ design })} />
        ) : (
          <>
            {(gift.message || gift.senderName) && <div className={styles.note}>
              {gift.message && <div>{gift.message}</div>}
              {gift.senderName && <strong>From {gift.senderName}</strong>}
            </div>}
            <Button color="inherit" onClick={() => goTo(0)} disabled={busy} sx={{ mt: 1.5 }}>Change design or amount</Button>
          </>
        )}
      </div>
      <div className={styles.details}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {step === 2 ? (
          <>
            <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
              <TextField label="Gift card promo code" size="small" fullWidth value={code}
                inputProps={{ maxLength: 32 }} disabled={busy || applying}
                onChange={event => { setCode(event.target.value.trim().toUpperCase()); setQuote(null); setPromoError(''); }} />
              <Button disabled={!code || !validAmount || busy || applying} onClick={applyPromo}>Apply</Button>
            </Stack>
            {promoError && <Alert severity="error" sx={{ mb: 2 }}>{promoError}</Alert>}
            <Review gift={gift} self={draft.self} goTo={goTo} busy={busy} price={price} />
            {providers.length > 1 && (
              <TextField select fullWidth label="Payment method" value={provider} disabled={busy}
                onChange={event => setSelectedProvider(event.target.value)} sx={{ mb: 2 }}>
                {providers.map(name => (
                  <MenuItem key={name} value={name}>{{ razorpay: 'Razorpay', stripe: 'Stripe', cashfree: 'Cashfree' }[name]}</MenuItem>
                ))}
              </TextField>
            )}
            {provider === 'cashfree' && (
              <TextField fullWidth required label="Buyer mobile number" type="tel" value={buyerPhone}
                onChange={event => setBuyerPhone(event.target.value)} disabled={busy}
                helperText="Enter a 10-digit Indian mobile number for Cashfree." sx={{ mb: 2 }} />
            )}
            <Button variant="contained" fullWidth size="large" startIcon={<LockOutlined />}
              disabled={busy || !validAmount || !validPhone || !provider || applying || Boolean(code && !price)}
              onClick={() => pay(gift)}>{busy ? 'Opening payment…' : 'Pay ' + (price ? formatGiftMoney(price.paidAmount) : inr.format(amount))}</Button>
          </>
        ) : (
          <form key={step} onSubmit={event => { event.preventDefault(); if (validAmount) goTo(step + 1); }}>
            {step === 0 ? (
              <GiftOptions {...{ draft, update, policy, amount, validAmount }} />
            ) : (
              <GiftCardDelivery {...{ draft, update, policy, accountEmail, senderName }} />
            )}
            <Button type="submit" variant="contained" fullWidth size="large" endIcon={<ArrowForwardRounded />}
              disabled={busy || !validAmount}>{step === 0 ? 'Continue to delivery' : 'Review gift'}</Button>
          </form>
        )}
        <p className={styles.terms}>{policy.validity_days
          ? 'Valid for ' + policy.validity_days + ' days from the delivery due date' : 'No expiry'}</p>
      </div>
    </div>
  );
}
