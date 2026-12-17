import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { issueTicket, verifyTicket } = require('../../src/modules/digitalDownload/downloadTicket');
const { getBuyerDownload } = require('../../src/modules/digitalDownload/digitalDownload.service');
const { sequelize } = require('../../src/modules');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('bounds a download ticket to its buyer, order item, and five-minute lifetime', () => {
  vi.stubEnv('CREDENTIAL_ENCRYPTION_KEY', 'test-secret');
  const now = 1000;
  const { ticket, expiresAt } = issueTicket('buyer', 'line', now);
  expect(verifyTicket('buyer', 'line', expiresAt, ticket, expiresAt - 1)).toBe(true);
  expect(verifyTicket('buyer', 'line', expiresAt, ticket, expiresAt)).toBe(false);
  expect(verifyTicket('other', 'line', expiresAt, ticket, now)).toBe(false);
  expect(verifyTicket('buyer', 'other', expiresAt, ticket, now)).toBe(false);
  expect(verifyTicket('buyer', 'line', expiresAt, 'invalid', now)).toBe(false);
});

it('returns no file when the buyer has no eligible purchase', async () => {
  const query = vi.spyOn(sequelize, 'query').mockResolvedValue([[]]);
  await expect(getBuyerDownload('buyer', 'line', true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const [sql, options] = query.mock.calls[0];
  expect(sql).toContain('buyer_order.user_id = $userId');
  expect(sql).toContain("payment.status IN ('paid_online', 'partially_refunded')");
  expect(sql).toContain("payment.metadata->>'fullyRefundedAt'");
  expect(sql).toContain('refund.return_id IS NULL');
  expect(sql).toContain('SUM(return_item.quantity)');
  expect(sql).not.toMatch(/refund\.metadata->'downloadReview' IS NULL/);
  expect(sql).toContain("review_item->>'orderItemId' = item.id::text");
  expect(options.bind).toEqual({ userId: 'buyer', orderItemId: 'line' });
});

it('records staff attribution and selected quantities once per amount-only refund', async () => {
  const { reviewRefund } = require('../../src/modules/digitalDownload/digitalDownload.service');
  const { Order, OrderRefund } = require('../../src/modules');
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const refund = { status: 'partially_refunded', metadata: { providerStatus: 'succeeded' } };
  refund.update = vi.fn(async ({ metadata }) => { refund.metadata = metadata; });
  vi.spyOn(sequelize, 'transaction').mockImplementation((callback) => callback(transaction));
  vi.spyOn(OrderRefund, 'findOne').mockResolvedValue(refund);
  vi.spyOn(Order, 'findByPk').mockResolvedValue({ id: 'order' });
  vi.spyOn(sequelize, 'query').mockResolvedValue([[{ id: 'line', quantity: 2 }]]);
  const request = { orderId: 'order', refundId: 'refund', actorId: 'staff', reason: 'Refunded one copy' };
  await expect(reviewRefund({ ...request, items: [{ orderItemId: 'other', quantity: 1 }] }))
    .rejects.toMatchObject({ code: 'DIGITAL_REFUND_QUANTITY' });
  const items = [{ orderItemId: 'line', quantity: 1 }];
  await expect(reviewRefund({ ...request, items })).resolves.toMatchObject({ actorId: 'staff', items });
  expect(refund.metadata).toMatchObject({ providerStatus: 'succeeded', downloadReview: { actorId: 'staff', items } });
  await expect(reviewRefund({ ...request, items })).rejects.toMatchObject({ code: 'DIGITAL_REFUND_REVIEWED' });
});

it('scopes guest download bytes to the paid order and current unclaimed email', async () => {
  const { guestDownloads } = require('../../src/modules/digitalDownload/digitalDownload.service');
  const query = vi.spyOn(sequelize, 'query').mockResolvedValue([[]]);
  await expect(guestDownloads('order', 'guest@example.test', 'line')).resolves.toEqual([]);
  const [sql, options] = query.mock.calls[0];
  expect(sql).toContain('buyer_order.id = $orderId AND buyer_order.user_id IS NULL');
  expect(sql).toContain('lower(buyer_order.guest_email) = $email');
  expect(sql).toContain('item.id = $orderItemId');
  expect(options.bind).toEqual({ orderId: 'order', email: 'guest@example.test', orderItemId: 'line' });
});
