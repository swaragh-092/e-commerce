'use strict';

const { sequelize, Payment } = require('../index');
const { getPolicy } = require('./downloadSettings');
const AppError = require('../../utils/AppError');

const razorpayEvents = new Map([
  ['payment.dispute.created', 'open'],
  ['payment.dispute.under_review', 'open'],
  ['payment.dispute.action_required', 'open'],
  ['payment.dispute.closed', 'open'],
  ['payment.dispute.won', 'won'],
  ['payment.dispute.lost', 'lost'],
]);

async function recordDispute({ paymentWhere, reference, status, actorId, reason, event }) {
  return sequelize.transaction(async (transaction) => {
    const payment = await Payment.findOne({ where: paymentWhere, transaction, lock: transaction.LOCK.UPDATE });
    if (!payment) {
      if (actorId) throw new AppError('NOT_FOUND', 404, 'Order payment not found.');
      return null;
    }
    const [[purchase]] = await sequelize.query(`
      SELECT 1 FROM digital_download_purchases purchase
      JOIN order_items item ON item.id = purchase.order_item_id WHERE item.order_id = $orderId LIMIT 1
    `, { bind: { orderId: payment.orderId }, transaction, logging: false });
    if (!purchase) {
      if (actorId) throw new AppError('NOT_FOUND', 404, 'This order has no download purchases.');
      return null;
    }
    const disputes = payment.metadata?.downloadDisputes ?? [];
    const previous = disputes.find((dispute) => dispute.reference === reference);
    if (previous?.status === status || (previous && previous.status !== 'open')) return previous;
    if (actorId && status !== 'open' && !previous) {
      throw new AppError('DIGITAL_DISPUTE_NOT_OPEN', 409, 'Record the open dispute before its outcome.');
    }
    const record = {
      reference,
      status,
      history: [...(previous?.history ?? []), { status, actorId, reason, event, at: new Date().toISOString() }],
    };
    await payment.update({
      metadata: {
        ...payment.metadata,
        downloadDisputes: [...disputes.filter((dispute) => dispute.reference !== reference), record],
      },
    }, { transaction });
    return record;
  });
}

async function handleRazorpayDispute(event, dispute) {
  const status = razorpayEvents.get(event);
  if (!status || !dispute?.payment_id || !dispute.id) return false;
  const policy = await getPolicy();
  if (policy.checkout || policy.buyerAccess) {
    await recordDispute({
      paymentWhere: { provider: 'razorpay', transactionId: dispute.payment_id },
      reference: dispute.id,
      status,
      event,
    });
  }
  return true;
}

async function listDisputes(orderId) {
  const [[payment]] = await sequelize.query(`
    SELECT payment.metadata FROM payments payment WHERE payment.order_id = $orderId
      AND EXISTS (
        SELECT 1 FROM digital_download_purchases purchase
        JOIN order_items item ON item.id = purchase.order_item_id WHERE item.order_id = $orderId
      )
  `, { bind: { orderId }, logging: false });
  if (!payment) return null;
  return (payment.metadata?.downloadDisputes ?? []).map(({ reference, status }) => ({ reference, status }));
}

module.exports = { recordDispute, handleRazorpayDispute, listDisputes };
