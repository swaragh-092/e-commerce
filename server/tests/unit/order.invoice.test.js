import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { sequelize, Order, OrderItem, OrderHistory, OrderStatusHistory, Product, ProductVariant, Setting, User } = require('../../src/modules');
const OrderService = require('../../src/modules/order/order.service');
const SettingsService = require('../../src/modules/settings/settings.service');
const PaymentService = require('../../src/modules/payment/payment.service');
const CouponService = require('../../src/modules/coupon/coupon.service');
const DigitalDownloadService = require('../../src/modules/digitalDownload/digitalDownload.service');
const InventoryService = require('../../src/modules/inventory/inventory.service');
const AuditService = require('../../src/modules/audit/audit.service');
const NotificationService = require('../../src/modules/notification/notification.service');

const options = [{
    variantId: 'variant-1', attributeId: 'size', valueId: '25-grams',
    attribute: { id: 'size', name: 'Pack size', unit: 'g' },
    value: { id: '25-grams', value: '25' },
}];

afterEach(() => vi.restoreAllMocks());

it('loads retained variant options for old orders without replacing purchase snapshots', async () => {
    const legacy = OrderItem.build({ id: 'item-1', variantId: 'variant-1', variantInfo: { mediaId: null } });
    const snapshotted = OrderItem.build({ id: 'item-2', variantId: 'variant-2', variantInfo: { options: [] } });
    const archivedVariant = ProductVariant.build({ id: 'variant-1', options }, {
        include: [{ association: 'options', include: ['attribute', 'value'] }],
    });
    vi.spyOn(Order, 'findOne').mockResolvedValue({ status: 'cancelled', items: [legacy, snapshotted] });
    vi.spyOn(sequelize, 'transaction').mockResolvedValue(undefined);
    const query = vi.spyOn(sequelize, 'query').mockResolvedValue([archivedVariant]);

    await OrderService.getOrderById('order-1', 'buyer-1', false);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('"ProductVariant"."id" IN (\'variant-1\')');
    expect(query.mock.calls[0][0]).not.toContain('"ProductVariant"."deleted_at"');
    expect(legacy.toJSON()).toMatchObject({ variantInfo: { mediaId: null }, variantOptions: options });
    expect(snapshotted.toJSON()).not.toHaveProperty('variantOptions');
});

it('captures the selected variant options when checkout writes the order item', async () => {
    const product = { id: 'product-1', name: 'Seeds', status: 'published', type: 'variable', requiresShipping: false };
    const variant = { id: 'variant-1', sku: 'SEEDS-25', price: 100, costPrice: 50 };
    vi.spyOn(Product, 'findByPk').mockResolvedValue(product);
    vi.spyOn(ProductVariant, 'findOne').mockImplementation(async ({ include }) => (
        include?.some(({ association }) => association === 'options') ? { ...variant, options } : variant
    ));
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }));
    vi.spyOn(SettingsService, 'getFeatures').mockResolvedValue({ features: {} });
    vi.spyOn(Setting, 'findAll').mockResolvedValue([]);
    vi.spyOn(Setting, 'findOne').mockResolvedValue(null);
    vi.spyOn(PaymentService, 'getGatewayStatuses').mockResolvedValue([]);
    vi.spyOn(CouponService, 'resolveCoupons').mockResolvedValue({});
    vi.spyOn(DigitalDownloadService, 'findCheckoutAsset').mockResolvedValue(null);
    vi.spyOn(InventoryService, 'reserve').mockResolvedValue(undefined);
    vi.spyOn(Order, 'create').mockImplementation(async (data) => ({ ...data, id: 'order-1' }));
    const createItem = vi.spyOn(OrderItem, 'create').mockResolvedValue({ id: 'item-1' });
    vi.spyOn(OrderHistory, 'create').mockResolvedValue({});
    vi.spyOn(OrderStatusHistory, 'create').mockResolvedValue({});
    vi.spyOn(User, 'findByPk').mockResolvedValue(null);
    vi.spyOn(AuditService, 'log').mockResolvedValue({});
    vi.spyOn(NotificationService, 'sendToAdmins').mockResolvedValue({});

    await OrderService.placeOrder('buyer-1', { buyNowItem: { productId: product.id, variantId: variant.id, quantity: 1 } });

    expect(createItem.mock.calls[0][0]).toMatchObject({ snapshotSku: 'SEEDS-25', variantInfo: { options } });
    expect(createItem.mock.calls[0][0].variantInfo).not.toHaveProperty('costPrice');
});
