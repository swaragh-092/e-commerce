import { useEffect, useState } from 'react';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/apiErrors';
import loadScript from '../utils/loadPaymentScript';

const statusPollMs = 5000;
const statusRetryMs = 60000;
const storageKey = 'digitalGiftCardPurchase';
const accessPattern = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/([0-9a-f]{64})$/i;
const post = async (path, body, options) => {
  const url = '/gift-cards/' + path;
  // These routes are public or use the purchase token, not the shopper session.
  const response = await api.post(url, body, { ...options, skipAuthRefresh: true });
  return response.data.data;
};

function getAccess() {
  const receipt = window.location.hash.slice(1).match(accessPattern);
  if (receipt) return { id: receipt[1], token: receipt[2] };
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (saved && accessPattern.test(saved.id + '/' + saved.token)) return { id: saved.id, token: saved.token };
  } catch { /* Storage can be disabled. */ }
  return null;
}

export function useGiftCardPurchase(onPolicyChange) {
  const [access, setAccess] = useState(getAccess);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => {
    setError('');
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const readReceipt = (event) => {
      const receipt = window.location.hash.slice(1).match(accessPattern);
      if (!receipt) return;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      // Initial access already came from getAccess. A same-tab link can switch purchases.
      if (!event) return;
      setAccess({ id: receipt[1], token: receipt[2] });
      setStatus(null);
      setError('');
      setStatusError('');
    };
    readReceipt();
    window.addEventListener('hashchange', readReceipt);
    return () => window.removeEventListener('hashchange', readReceipt);
  }, []);

  // Pause polling during checkout and corrections so older results cannot undo a verification.
  useEffect(() => {
    if (!access || busy) return undefined;
    const controller = new AbortController();
    let timer;
    const check = async () => {
      try {
        const result = await post('status', access, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setStatus(result);
        setStatusError('');
        if (result.payment === 'pending' || result.refund === 'pending') {
          timer = setTimeout(check, statusPollMs);
        } else if (!result.refund && result.delivery === 'pending') {
          const scheduledWait = result.dueAt ? Date.parse(result.dueAt) - Date.now() : 0;
          const delay = Math.min(3600000, Math.max(statusPollMs, scheduledWait || 0));
          timer = setTimeout(check, delay);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setStatusError(getApiErrorMessage(err, 'Could not check the purchase. Try again.'));
        const responseStatus = err.response?.status;
        if (!responseStatus || responseStatus === 429 || responseStatus >= 500) {
          timer = setTimeout(check, statusRetryMs);
        }
      }
    };
    check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [access, busy, revision]);

  const pay = async form => {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatusError('');
    try {
      const resumed = access && await post('resume', access);
      if (resumed?.settled) {
        setBusy(false);
        return;
      }
      const order = resumed || await post('purchases', form);
      const current = { id: order.id, token: order.token };
      try { sessionStorage.setItem(storageKey, JSON.stringify(current)); } catch { /* Keep in memory. */ }
      setAccess(current);
      setStatus({ payment: 'pending', amount: order.value ?? order.amount, paidAmount: order.amount });
      if (order.provider === 'stripe') {
        if (!order.url) throw new Error('Stripe payment session is unavailable.');
        window.location.assign(order.url);
        return;
      }
      if (order.provider === 'cashfree') {
        if (!order.paymentSessionId) throw new Error('Cashfree payment session is unavailable.');
        const Cashfree = await loadScript('https://sdk.cashfree.com/js/v3/cashfree.js', 'Cashfree');
        const result = await Cashfree({ mode: order.mode }).checkout({
          paymentSessionId: order.paymentSessionId,
          redirectTarget: '_modal',
        });
        if (result?.paymentDetails) await post('resume', current);
        setBusy(false);
        return;
      }
      const Razorpay = await loadScript('https://checkout.razorpay.com/v1/checkout.js', 'Razorpay');
      if (!Razorpay) throw new Error('Could not load Razorpay. Please try again.');
      new Razorpay({
        key: order.keyId,
        order_id: order.providerOrder,
        amount: order.amount,
        currency: 'INR',
        description: 'Digital gift card',
        prefill: { email: form?.buyerEmail || '' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async ({ razorpay_payment_id: paymentId }) => {
          try {
            setStatus(await post('verify', { ...current, paymentId }));
          } catch {
            setStatusError('Waiting for payment confirmation. Check the status before paying again.');
          } finally { setBusy(false); }
        },
      }).open();
    } catch (err) {
      const code = err.response?.data?.error?.code;
      if (['GIFT_CARD_TERMS_CHANGED', 'INVALID_GIFT_CARD_AMOUNT', 'GIFT_CARD_UNAVAILABLE',
        'INVALID_DELIVERY_DATE', 'FEATURE_DISABLED', 'PAYMENT_UNAVAILABLE'].includes(code) && !access) {
        onPolicyChange();
      }
      if (code === 'GIFT_GATEWAY_AUTH_FAILED' || err.response?.status === 401) {
        setError('Gift card payments are unavailable. Please contact the store or try again later.');
      } else if (code === 'GIFT_GATEWAY_UNAVAILABLE') {
        setError('We couldn’t reach the payment provider. Please try again later.');
      } else if (code !== 'GIFT_CARD_ALREADY_PAID') {
        setError(err.response?.data?.error?.details?.[0]?.message || getApiErrorMessage(err, 'Could not open payment. Please try again.'));
      }
      setBusy(false);
    }
  };

  const correct = async recipientEmail => {
    setBusy(true);
    setError('');
    try {
      await post('recipient', { ...access, recipientEmail });
      setStatus(previous => ({ ...previous, delivery: 'pending' }));
      return true;
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update the recipient.'));
      return false;
    } finally { setBusy(false); }
  };

  const reset = () => {
    try {
      if (JSON.parse(sessionStorage.getItem(storageKey))?.id === access.id) sessionStorage.removeItem(storageKey);
    } catch { /* Storage can be disabled. */ }
    setAccess(null);
    setStatus(null);
    setError('');
    setStatusError('');
  };

  return { access, status, busy, error: error || statusError, pay, correct, reset, refresh };
}
