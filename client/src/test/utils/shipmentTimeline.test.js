import { describe, it, expect } from 'vitest';
import { getCustomerOrderDisplayStatus } from '../../utils/orderHelpers';
import { buildProductTrackingItems, getShipmentTimeline } from '../../components/orders/order-detail/orderDetailUtils';

describe('parcel tracking history', () => {
  it('combines carrier scans and staff history without repeating the same status update', () => {
    const timeline = getShipmentTimeline({
      statusHistory: [
        { status: 'created', at: '2026-10-05T08:00:00Z', source: 'admin' },
        { status: 'out_for_delivery', at: '2026-10-05T09:00:00Z', source: 'webhook', location: 'Delivery hub' },
      ],
      events: [
        { id: 'event-1', eventStatus: 'out_for_delivery', eventTimestamp: '2026-10-05T09:00:00.000Z' },
        { id: 'event-2', eventStatus: 'delivered', eventTimestamp: '2026-10-05T10:00:00Z' },
      ],
    });
    expect(timeline.map((event) => event.status)).toEqual(['delivered', 'out_for_delivery', 'created']);
    expect(timeline[1].location).toBe('Delivery hub');
    expect(timeline[1].source).toBe('carrier');
  });

  it('uses the receipt time for a scan without a carrier timestamp', () => {
    expect(getShipmentTimeline({ events: [{ eventStatus: 'unknown', eventTimestamp: '1970-01-01T00:00:00Z', createdAt: '2026-10-05T09:00:00Z' }] })[0].at)
      .toBe('2026-10-05T09:00:00Z');
    expect(getShipmentTimeline({})).toEqual([]);
  });
});

it('distinguishes order-level delivery from verified item quantities for legacy orders', () => {
  const [item] = buildProductTrackingItems({
    orderItems: [{ id: 'item', quantity: 2 }],
    fulfillments: [],
    order: { orderShippingStatus: 'delivered' },
    payment: { status: 'paid' },
  });
  expect(item).toMatchObject({ status: 'delivery_reported', currentStep: 'delivered', deliveredQuantity: 0 });
});

describe('legacy order delivery reported without item records', () => {
  const order = {
    status: 'processing',
    orderShippingStatus: 'not_shipped',
    shipmentStatus: 'delivered',
    shipments: [],
    fulfillments: [],
  };
  const buildItem = (value) => buildProductTrackingItems({
    orderItems: [{ id: 'item', quantity: 1 }],
    fulfillments: value.fulfillments,
    order: value,
    payment: { status: 'paid' },
  })[0];

  it('shows reported delivery without counting the item as verified', () => {
    expect(getCustomerOrderDisplayStatus(order)).toBe('delivered');
    expect(buildItem(order)).toMatchObject({
      status: 'delivery_reported',
      statusMeta: { label: 'Order marked delivered' },
      totalQuantity: 1,
      deliveredQuantity: 0,
    });
  });

  it.each([
    ['shipment records', { shipments: [{ status: 'created' }] }, 'processing'],
    ['fulfillment records', { fulfillments: [{ status: 'created', items: [] }] }, 'processing'],
    ['an unloaded shipment collection', { shipments: undefined }, 'processing'],
    ['a cancelled order', { status: 'cancelled' }, 'cancelled'],
    ['a download-only order', { shippingAddressSnapshot: { downloadOnly: true } }, 'processing'],
  ])('does not infer delivery from the legacy flag with %s', (_, overrides, expected) => {
    const candidate = { ...order, ...overrides };
    expect(getCustomerOrderDisplayStatus(candidate)).toBe(expected);
    expect(buildItem(candidate).status).not.toBe('delivery_reported');
  });
});
