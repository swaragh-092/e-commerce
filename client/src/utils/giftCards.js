const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const formatGiftMoney = paise => inr.format(paise / 100);

// The order total includes the card. Payment.amount contains only the gateway part.
export function getGiftCardBreakdown(order) {
  if (!(order?.giftCardAmountPaise > 0)) return null;
  const payment = order.Payment || order.payment;
  const pending = order.status === 'pending_payment';
  const lateSettlement = Boolean(payment?.metadata?.lateSettlement);
  const released = lateSettlement || (order.status === 'cancelled'
    && !['paid_online', 'partially_refunded', 'refunded'].includes(payment?.status));
  const gift = Number(order.giftCardAmountPaise);
  const online = Math.max(0, Math.round(Number(order.total) * 100) - gift);
  return {
    gift, online, showOnline: online > 0 && (!released || lateSettlement),
    label: released ? 'Gift card released' : pending ? 'Gift card reserved' : 'Gift card',
    onlineLabel: pending ? 'Razorpay due' : 'Razorpay',
  };
}
