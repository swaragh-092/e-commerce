'use strict';

const { randomUUID } = require('node:crypto');
const { sequelize, OrderHistory } = require('../index');
const AppError = require('../../utils/AppError');
const { getClientBaseUrl } = require('../auth/authRedirects');
const emailChannel = require('../notification/channels/email.channel');
const { queueEligibleDeliveries, findDeliveryRecipient } = require('./digitalDownload.service');
const { issueTicket, guestSubject } = require('./downloadTicket');

async function deliverOne() {
  const leaseId = randomUUID();
  const [[job]] = await sequelize.query(`
    WITH candidate AS (
      SELECT order_id, kind FROM digital_download_deliveries
      WHERE status = 'pending' AND due_at <= now()
        AND (lease_until IS NULL OR lease_until <= now())
      ORDER BY due_at, order_id, kind LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE digital_download_deliveries delivery
    SET lease_id = $leaseId, lease_until = now() + interval '5 minutes'
    FROM candidate WHERE delivery.order_id = candidate.order_id AND delivery.kind = candidate.kind
    RETURNING delivery.order_id AS "orderId", delivery.kind, delivery.attempts, delivery.generation
  `, { bind: { leaseId }, logging: false });
  if (!job) return false;

  let status = 'skipped';
  try {
    const recipient = await findDeliveryRecipient(job.orderId);
    const isGuestLink = job.kind === 'guest_link';
    if (recipient?.email && (!isGuestLink || recipient.isGuest)) {
      const baseUrl = getClientBaseUrl();
      const url = new URL(baseUrl);
      let subject;
      let text;
      if (isGuestLink) {
        const { expiresAt, ticket } = issueTicket(guestSubject(recipient.email), job.orderId);
        subject = 'Access your purchased downloads';
        text = `Open this link within five minutes to access your files: ${baseUrl}/downloads#${job.orderId}/${expiresAt}/${ticket}`;
      } else {
        const target = recipient.isGuest ? '/downloads' : '/account';
        const instructions = recipient.isGuest
          ? `Enter order ${recipient.orderNumber} and the email used at checkout to request your secure link.`
          : 'Sign in and open Downloads in My Account.';
        subject = 'Your downloads are ready';
        text = `Your files are ready for order ${recipient.orderNumber}.\n\n${instructions}\n${baseUrl}${target}`;
      }
      await emailChannel.send({
        to: recipient.email,
        subject,
        text,
        confidential: true,
        messageId: `<downloads-${job.kind}-${job.orderId}-${job.generation}@${url.hostname}>`,
      });
      status = 'sent';
    }
  } catch {
    status = job.attempts >= 4 ? 'failed' : 'pending';
  }

  await sequelize.query(`
    UPDATE digital_download_deliveries
    SET status = CAST($status AS varchar), attempts = attempts + 1,
      due_at = now() + (attempts + 1) * interval '5 minutes',
      sent_at = CASE WHEN CAST($status AS varchar) = 'sent' THEN now() ELSE sent_at END,
      lease_id = NULL, lease_until = NULL
    WHERE order_id = $orderId AND kind = $kind AND lease_id = $leaseId
  `, { bind: { status, orderId: job.orderId, kind: job.kind, leaseId }, logging: false });
  return true;
}

async function processDeliveries(autoEmail) {
  if (autoEmail) await queueEligibleDeliveries();
  for (let count = 0; count < 20; count += 1) {
    if (!await deliverOne()) break;
  }
}

async function getDeliveryStatus(orderId) {
  const [deliveries] = await sequelize.query(`
    SELECT kind, status, attempts, sent_at AS "sentAt"
    FROM digital_download_deliveries WHERE order_id = $orderId
  `, { bind: { orderId }, logging: false });
  const delivery = deliveries.find(({ kind }) => kind === 'ready');
  const guestLinkStatus = deliveries.find(({ kind }) => kind === 'guest_link')?.status ?? null;
  const recipient = await findDeliveryRecipient(orderId);
  if (!delivery && !recipient && !guestLinkStatus) return null;
  return {
    status: delivery?.status ?? 'not_queued',
    attempts: delivery?.attempts ?? 0,
    sentAt: delivery?.sentAt ?? null,
    guestLinkStatus,
    canSend: Boolean(recipient?.email) && delivery?.status !== 'pending',
  };
}

async function queueDelivery(orderId, kind, transaction) {
  const [[queued]] = await sequelize.query(`
    INSERT INTO digital_download_deliveries (order_id, kind) VALUES ($orderId, $kind)
    ON CONFLICT (order_id, kind) DO UPDATE SET
      status = 'pending', attempts = 0, due_at = now(),
      generation = digital_download_deliveries.generation + 1,
      lease_id = NULL, lease_until = NULL
    WHERE digital_download_deliveries.status <> 'pending'
      AND (digital_download_deliveries.sent_at IS NULL
        OR digital_download_deliveries.sent_at <= now() - interval '1 minute')
    RETURNING status
  `, { bind: { orderId, kind }, transaction, logging: false });
  return queued;
}

async function queueGuestLink(orderId) {
  await queueDelivery(orderId, 'guest_link');
}

async function queueStaffDelivery(orderId, actorId) {
  return sequelize.transaction(async (transaction) => {
    const recipient = await findDeliveryRecipient(orderId, transaction);
    if (!recipient?.email) {
      throw new AppError('DIGITAL_DELIVERY_UNAVAILABLE', 409, 'This order has no eligible download or recipient.');
    }
    const queued = await queueDelivery(orderId, 'ready', transaction);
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

module.exports = { deliverOne, processDeliveries, getDeliveryStatus, queueGuestLink, queueStaffDelivery };
