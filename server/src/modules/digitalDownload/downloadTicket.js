'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');
const AppError = require('../../utils/AppError');

const LIFETIME_MS = 5 * 60 * 1000;
const guestSubject = (email) => `guest-download:${email.trim().toLowerCase()}`;

function signature(userId, orderItemId, expiresAt) {
  const secret = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!secret) throw new AppError('DIGITAL_ACCESS_UNAVAILABLE', 503, 'Digital access is unavailable.');
  return createHmac('sha256', secret)
    .update(JSON.stringify(['digital-download-ticket-v1', userId, orderItemId, expiresAt]))
    .digest();
}

function issueTicket(userId, orderItemId, now = Date.now()) {
  const expiresAt = now + LIFETIME_MS;
  return { expiresAt, ticket: signature(userId, orderItemId, expiresAt).toString('hex') };
}

function verifyTicket(userId, orderItemId, expiresAt, ticket, now = Date.now()) {
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt - now > LIFETIME_MS
    || typeof ticket !== 'string' || !/^[0-9a-f]{64}$/.test(ticket)) {
    return false;
  }
  return timingSafeEqual(signature(userId, orderItemId, expiresAt), Buffer.from(ticket, 'hex'));
}

module.exports = { issueTicket, verifyTicket, guestSubject };
