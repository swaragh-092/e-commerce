'use strict';

const { randomUUID } = require('node:crypto');
const { sequelize, OrderHistory } = require('../index');
const AppError = require('../../utils/AppError');
const { getClientBaseUrl } = require('../auth/authRedirects');
const emailChannel = require('../notification/channels/email.channel');
const { queueEligibleDeliveries, findDeliveryRecipient } = require('./digitalDownload.service');

async function deliverOne() {
  const leaseId = randomUUID();
  const [[job]] = await sequelize.query(`
    WITH candidate AS (
      SELECT order_id FROM digital_download_deliveries
      WHERE status = 'pending' AND due_at <= now()
        AND (lease_until IS NULL OR lease_until <= now())
      ORDER BY due_at, order_id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE digital_download_deliveries delivery
    SET lease_id = $leaseId, lease_until = now() + interval '5 minutes'
    FROM candidate WHERE delivery.order_id = candidate.order_id
    RETURNING delivery.order_id AS "orderId", delivery.attempts, delivery.generation
  `, { bind: { leaseId }, logging: false });
  if (!job) return false;

  let status = 'skipped';
  try {
    const recipient = await findDeliveryRecipient(job.orderId);
    if (recipient?.email) {
      const url = new URL(getClientBaseUrl());
      const target = recipient.isGuest ? '/downloads' : '/account';
      const instructions = recipient.isGuest
        ? `Enter order ${recipient.orderNumber} and the email used at checkout to request your secure link.`
        : 'Sign in and open Downloads in My Account.';
      await emailChannel.send({
        to: recipient.email,
        subject: 'Your downloads are ready',
        text: `Your files are ready for order ${recipient.orderNumber}.\n\n${instructions}\n${getClientBaseUrl()}${target}`,
        confidential: true,
        messageId: `<downloads-${job.orderId}-${job.generation}@${url.hostname}>`,
      });
      status = 'sent';
    }
  } catch {
    status = job.attempts >= 4 ? 'failed' : 'pending';
  }

  await sequelize.query(`
    UPDATE digital_download_deliveries
    SET status = $status, attempts = attempts + 1,
      due_at = now() + (attempts + 1) * interval '5 minutes',
      sent_at = CASE WHEN $status = 'sent' THEN now() ELSE sent_at END,
      lease_id = NULL, lease_until = NULL
    WHERE order_id = $orderId AND lease_id = $leaseId
  `, { bind: { status, orderId: job.orderId, leaseId }, logging: false });
  return true;
}

async function processDeliveries() {
  await queueEligibleDeliveries();
  for (let count = 0; count < 20; count += 1) {
    if (!await deliverOne()) break;
  }
}

async function getDeliveryStatus(orderId) {
  const [[delivery]] = await sequelize.query(`
    SELECT status, attempts, sent_at AS "sentAt"
    FROM digital_download_deliveries WHERE order_id = $orderId
  `, { bind: { orderId }, logging: false });
  const recipient = await findDeliveryRecipient(orderId);
  if (!delivery && !recipient) return null;
  return { status: 'not_queued', ...delivery, canSend: Boolean(recipient?.email) && delivery?.status !== 'pending' };
}

async function queueStaffDelivery(orderId, actorId) {
  return sequelize.transaction(async (transaction) => {
    const recipient = await findDeliveryRecipient(orderId, transaction);
    if (!recipient?.email) {
      throw new AppError('DIGITAL_DELIVERY_UNAVAILABLE', 409, 'This order has no eligible download or recipient.');
    }
    const [[queued]] = await sequelize.query(`
      INSERT INTO digital_download_deliveries (order_id) VALUES ($orderId)
      ON CONFLICT (order_id) DO UPDATE SET
        status = 'pending', attempts = 0, due_at = now(),
        generation = digital_download_deliveries.generation + 1,
        lease_id = NULL, lease_until = NULL
      WHERE digital_download_deliveries.status <> 'pending'
        AND (digital_download_deliveries.sent_at IS NULL
          OR digital_download_deliveries.sent_at <= now() - interval '1 minute')
      RETURNING status
    `, { bind: { orderId }, transaction, logging: false });
    if (!queued) throw new AppError('DIGITAL_DELIVERY_ALREADY_QUEUED', 409, 'Delivery is already queued or was sent within the last minute.');
    await OrderHistory.create({
      orderId,
      eventType: 'download_email_queued',
      description: 'Staff queued a download delivery email.',
      actorId,
      actorType: 'admin',
    }, { transaction });
    return { status: queued.status, attempts: 0, canSend: false };
  });
}

module.exports = { deliverOne, processDeliveries, getDeliveryStatus, queueStaffDelivery };
