import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sequelize } = require('../../src/modules');
const service = require('../../src/modules/giftCard/giftCard.service');
const payment = require('../../src/modules/payment/payment.service');

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it('prices an active 10% gift card code without reducing face value', async () => {
    const query = vi.spyOn(sequelize, 'query').mockResolvedValue([[{ percent_off: 10 }]]);
    expect(await service.pricePurchase(500, 'GIFT10')).toEqual({ value: 50000, paidAmount: 45000 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('AND active'), expect.objectContaining({ bind: { code: 'GIFT10' } }));
    query.mockResolvedValue([[]]);
    await expect(service.pricePurchase(500, 'GIFT10')).rejects.toMatchObject({ code: 'INVALID_GIFT_CARD_PROMO' });
});

it('checks the paid amount and issues the full gift balance only after capture', async () => {
    vi.stubEnv('CREDENTIAL_ENCRYPTION_KEY', 'a'.repeat(64));
    vi.spyOn(sequelize, 'transaction').mockImplementation(callback => callback({}));
    const purchase = { id: 'purchase', provider_order: 'cs_test_123', amount: 50000, paid_amount: 45000 };
    const query = vi.spyOn(sequelize, 'query').mockImplementation(async sql => [sql.includes('FOR UPDATE') ? [purchase] : []]);
    const capture = { id: 'pi_test', order_id: purchase.provider_order, status: 'captured', currency: 'INR' };
    await expect(service.capture(purchase.id, { ...capture, amount: 44000 })).rejects.toMatchObject({ code: 'INVALID_GIFT_CARD_PAYMENT' });
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO gift_cards'), expect.anything());
    await service.capture(purchase.id, { ...capture, amount: 45000 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO gift_cards'),
        expect.objectContaining({ bind: expect.objectContaining({ balance: 50000 }) }));
});

it('refunds the actual payment while revoking the full unused card', async () => {
    vi.spyOn(sequelize, 'transaction').mockImplementation(callback => callback({}));
    const purchase = { id: 'purchase', provider_order: 'cs_test_123', provider_payment: 'pi_test', amount: 50000, paid_amount: 45000 };
    vi.spyOn(sequelize, 'query').mockImplementation(async sql => [sql.includes('SELECT * FROM gift_card_purchases')
        ? [purchase] : sql.includes('SELECT * FROM gift_cards') ? [{ id: 'card', balance: 50000, held: 0 }] : []]);
    const refund = vi.spyOn(payment, 'initiateProviderRefund').mockResolvedValue({ status: 'succeeded' });
    await service.refundPurchase({ id: purchase.id, actor: 'admin', reason: 'Customer request' });
    expect(refund).toHaveBeenCalledWith(expect.objectContaining({ amount: 450 }));
});

it('scopes captured purchase history to the buyer email and paginates', async () => {
    const rows = Array.from({ length: 26 }, (_, index) => ({ id: String(index), amount: 50000, paid_amount: 45000 }));
    const query = vi.spyOn(sequelize, 'query').mockResolvedValue([rows]);
    expect(await service.listPurchases('buyer@example.org', 25)).toEqual({ purchases: rows.slice(0, 25), hasNext: true });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('lower(p.buyer_email) = lower($email) AND p.captured_at IS NOT NULL'),
        expect.objectContaining({ bind: { email: 'buyer@example.org', offset: 25 } }));
});
