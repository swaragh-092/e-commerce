import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { Payment, Setting, sequelize } = require('../../src/modules');
const { handleRazorpayDispute, recordDispute } = require('../../src/modules/digitalDownload/downloadDispute');

beforeEach(() => vi.spyOn(Setting, 'findOne').mockResolvedValue(null));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('records provider outcomes without reopening on a late event and preserves other payment metadata', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'true');
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const payment = { orderId: 'order', metadata: { preserved: true } };
  payment.update = vi.fn(async ({ metadata }) => { payment.metadata = metadata; });
  vi.spyOn(Payment, 'findOne').mockResolvedValue(payment);
  vi.spyOn(sequelize, 'transaction').mockImplementation((callback) => callback(transaction));
  vi.spyOn(sequelize, 'query').mockResolvedValue([[{}]]);

  const dispute = { payment_id: 'pay_1', id: 'dispute_1' };
  await handleRazorpayDispute('payment.dispute.created', dispute);
  await handleRazorpayDispute('payment.dispute.won', dispute);
  await handleRazorpayDispute('payment.dispute.under_review', dispute);

  expect(payment.update).toHaveBeenCalledTimes(2);
  expect(payment.metadata).toMatchObject({ preserved: true, downloadDisputes: [{ reference: 'dispute_1', status: 'won' }] });
  await expect(recordDispute({
    paymentWhere: { orderId: 'order' }, reference: 'unknown', status: 'lost', actorId: 'staff', reason: 'Verified with provider',
  })).rejects.toMatchObject({ code: 'DIGITAL_DISPUTE_NOT_OPEN' });
  await recordDispute({ paymentWhere: { orderId: 'order' }, reference: 'manual', status: 'open', actorId: 'staff', reason: 'Verified with provider' });
  await recordDispute({ paymentWhere: { orderId: 'order' }, reference: 'manual', status: 'lost', actorId: 'staff', reason: 'Provider confirmed loss' });
  expect(payment.metadata.downloadDisputes[1]).toMatchObject({
    status: 'lost',
    history: [{ actorId: 'staff', status: 'open' }, { actorId: 'staff', status: 'lost' }],
  });
});
