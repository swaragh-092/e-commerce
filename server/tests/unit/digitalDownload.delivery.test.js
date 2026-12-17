import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { sequelize } = require('../../src/modules');
const email = require('../../src/modules/notification/channels/email.channel');
const { deliverOne } = require('../../src/modules/digitalDownload/downloadDelivery');
const { verifyTicket } = require('../../src/modules/digitalDownload/downloadTicket');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('emails guest retrieval instructions and finalizes the worker lease', async () => {
  vi.stubEnv('CLIENT_URL', 'https://store.example.test');
  const query = vi.spyOn(sequelize, 'query')
    .mockResolvedValueOnce([[{ orderId: 'order', kind: 'ready', attempts: 0 }]])
    .mockResolvedValueOnce([[{ orderNumber: 'ORD-1', isGuest: true, email: 'guest@example.test' }]])
    .mockResolvedValueOnce([]);
  const send = vi.spyOn(email, 'send').mockResolvedValue();
  await expect(deliverOne()).resolves.toBe(true);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    to: 'guest@example.test',
    text: expect.stringContaining('https://store.example.test/downloads'),
    confidential: true,
  }));
  expect(query.mock.calls[2][1].bind).toMatchObject({
    orderId: 'order', status: 'sent', leaseId: query.mock.calls[0][1].bind.leaseId,
  });
});

it('retries a temporary email error and stops after the fifth failure', async () => {
  vi.stubEnv('CLIENT_URL', 'https://store.example.test');
  const query = vi.spyOn(sequelize, 'query');
  vi.spyOn(email, 'send').mockRejectedValue(new Error('SMTP unavailable'));
  for (const [attempts, status] of [[0, 'pending'], [4, 'failed']]) {
    query.mockResolvedValueOnce([[{ orderId: 'order', kind: 'ready', attempts }]])
      .mockResolvedValueOnce([[{ orderNumber: 'ORD-1', email: 'buyer@example.test' }]])
      .mockResolvedValueOnce([]);
    await deliverOne();
    expect(query.mock.lastCall[1].bind.status).toBe(status);
  }
});

it('queues an authorized resend with order history in the same transaction', async () => {
  const { OrderHistory } = require('../../src/modules');
  const { queueStaffDelivery } = require('../../src/modules/digitalDownload/downloadDelivery');
  const transaction = {};
  vi.spyOn(sequelize, 'transaction').mockImplementation((callback) => callback(transaction));
  const query = vi.spyOn(sequelize, 'query')
    .mockResolvedValueOnce([[{ email: 'buyer@example.test' }]])
    .mockResolvedValueOnce([[{ status: 'pending' }]]);
  const history = vi.spyOn(OrderHistory, 'create').mockResolvedValue({});
  await expect(queueStaffDelivery('order', 'staff')).resolves.toMatchObject({ status: 'pending', canSend: false });
  expect(query.mock.calls[1][0]).toContain("digital_download_deliveries.status <> 'pending'");
  expect(history).toHaveBeenCalledWith(expect.objectContaining({
    orderId: 'order', actorId: 'staff', eventType: 'download_email_queued',
  }), { transaction });

  query.mockResolvedValueOnce([[]]);
  await expect(queueStaffDelivery('order', 'staff')).rejects.toMatchObject({ code: 'DIGITAL_DELIVERY_UNAVAILABLE' });
  expect(history).toHaveBeenCalledTimes(1);
});

it('issues the guest access link at send time and retries delivery failures', async () => {
  vi.stubEnv('CLIENT_URL', 'https://store.example.test');
  vi.stubEnv('CREDENTIAL_ENCRYPTION_KEY', 'test-secret');
  const query = vi.spyOn(sequelize, 'query');
  const send = vi.spyOn(email, 'send')
    .mockRejectedValueOnce(new Error('SMTP unavailable'))
    .mockResolvedValueOnce(true);
  for (const [attempts, status] of [[0, 'pending'], [1, 'sent']]) {
    query.mockResolvedValueOnce([[{ orderId: 'order', kind: 'guest_link', attempts }]])
      .mockResolvedValueOnce([[{ isGuest: true, email: 'guest@example.test' }]])
      .mockResolvedValueOnce([]);
    await expect(deliverOne()).resolves.toBe(true);
    expect(query.mock.lastCall[1].bind).toMatchObject({ kind: 'guest_link', status });
  }
  const [, expiresAt, ticket] = send.mock.lastCall[0].text.split('#')[1].split('/');
  expect(verifyTicket('guest-download:guest@example.test', 'order', Number(expiresAt), ticket)).toBe(true);
});
