import { createRequire } from 'node:module';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);
const { Op } = require('sequelize');
const { sequelize, Shipment, ShippingOperation, ShippingProvider, Setting } = require('../../src/modules');
const operations = require('../../src/modules/shipping/shippingOperation.service');
const { testCalculation } = require('../../src/modules/shipping/shipping.service');
const { parseLanes } = require('../../src/modules/shipping/shipping.settings');
const { resolveProvider } = require('../../src/modules/shipping/providers');
const Shiprocket = require('../../src/modules/shipping/providers/shiprocket.provider');
const { planParcels } = require('../../src/modules/shipping/shipping.packages');
const { mapConcurrent, withDeadline } = require('../../src/modules/shipping/shipping.pool');

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

const box = { id: 'b', name: 'Box', lengthCm: 10, breadthCm: 10, heightCm: 10,
    emptyWeightGrams: 10, maxItems: 10, maxContentsWeightGrams: 5000 };
const item = { productId: 'a', lengthCm: 6, breadthCm: 6, heightCm: 6, weightGrams: 100, quantity: 2 };

describe('Physical placement', () => {
    it('splits cubes even when their combined volume fits', () => {
        expect(planParcels([item], [box]).map(p => p.items[0].quantity)).toEqual([1, 1]);
    });
    it('uses the larger feasible box and refuses a geometrically invalid downsize', () => {
        const large = { ...box, id: 'large', lengthCm: 12 };
        const parcels = planParcels([item], [box, large]);
        expect(parcels.map(p => p.packageId)).toEqual(['large']);
        expect(parcels[0]).not.toHaveProperty('_spaces');
    });
    it('fits all eight exact cubes and respects interior clearance', () => {
        const cubes = [{ ...item, quantity: 8, lengthCm: 5, breadthCm: 5, heightCm: 5 }];
        expect(planParcels(cubes, [box])).toHaveLength(1);
        expect(planParcels(cubes, [{ ...box, innerLengthCm: 9, innerBreadthCm: 10, innerHeightCm: 10 }])).toHaveLength(2);
    });
    it('does not combine separate units or incompatible groups', () => {
        const small = { ...item, quantity: 1, heightCm: 2 };
        const entries = ['A', 'B'].map(productId => ({ ...small, productId, mixGroup: productId }));
        expect(planParcels([...entries, { ...small, packingMode: 'separate', quantity: 2 }], [box])).toHaveLength(4);
    });
});

describe('Shipping preview and policy', () => {
    function previewSettings(laneOverrides = '') {
        vi.spyOn(ShippingProvider, 'findOne').mockResolvedValue({ id: 'manual', code: 'manual', enabled: true, maxWeightKg: 20 });
        vi.spyOn(Setting, 'findAll').mockResolvedValue(Object.entries({
            pricingMode: 'standard', packageProfiles: [box], warehousePincode: '781001', laneOverrides,
        }).map(([key, value]) => ({ group: 'shipping', key, value })));
    }
    it('checks each parcel independently and recognizes identical remote pincodes', async () => {
        previewSettings();
        const result = await testCalculation({ pincode: '781001', parcelWeightsGrams: [12000, 12000] });
        expect(result).toMatchObject({ packageCount: 2, chargeableWeightGrams: 24000, zone: 'same_city', decision: { serviceable: true } });
    });
    it('respects an explicit tariff lane and runs the checkout planner', async () => {
        previewSettings('781001 781002 national');
        const result = await testCalculation({ pincode: '781002', items: [item] });
        expect(result).toMatchObject({ packageCount: 2, zone: 'national', parcelWeightsGrams: [500, 500] });
    });
    it('rejects ambiguous overrides', () => {
        expect(() => parseLanes('110001 400001 remote\n110001 400001 national')).toThrow();
    });
    it('blocks simulator execution in production', () => {
        vi.stubEnv('NODE_ENV', 'production');
        expect(() => resolveProvider({ code: 'ekart' })).toThrow(/simulation/);
    });
});

function booking() {
    vi.spyOn(sequelize, 'transaction').mockImplementation(fn => fn({ LOCK: { UPDATE: 'UPDATE' } }));
    const record = {
        id: 'op', providerId: 'p', shipmentId: 's', attempts: 1, status: 'processing',
        lockedAt: new Date(Date.now() - 700000),
        requestPayload: { order: {}, shipment: { providerRequestId: 'stable', actualWeightGrams: 2600 }, address: {} },
        update: async values => Object.assign(record, values),
        get: () => ({ ...record }),
    };
    vi.spyOn(ShippingOperation, 'findByPk').mockResolvedValue(record);
    vi.spyOn(ShippingOperation, 'findAll').mockResolvedValue([record]);
    vi.spyOn(ShippingOperation, 'update').mockResolvedValue([1]);
    const shipment = { update: vi.fn() };
    vi.spyOn(Shipment, 'findByPk').mockResolvedValue(shipment);
    vi.spyOn(Shipment, 'update').mockResolvedValue([1]);
    vi.spyOn(Setting, 'findAll').mockResolvedValue([]);
    vi.spyOn(ShippingProvider, 'findByPk').mockResolvedValue({ id: 'p', enabled: true, code: 'shiprocket', settings: {} });
    const lookup = vi.spyOn(Shiprocket.prototype, 'checkShipmentExists').mockResolvedValue({ awbCode: 'existing' });
    const create = vi.spyOn(Shiprocket.prototype, 'createShipment').mockRejectedValue(new Error('unexpected new booking'));
    return { record, shipment, lookup, create };
}

describe('Booking ownership', () => {
    it('reconciles abandoned claims using the original carrier identifier', async () => {
        const { lookup, create, shipment } = booking();
        expect(await operations.processQueued()).toBe(1);
        expect(ShippingOperation.findAll.mock.calls[0][0].where[Op.or][1].status).toBe('processing');
        expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ providerRequestId: 'stable' }));
        expect(shipment.update).toHaveBeenCalledWith(expect.objectContaining({ awb: 'existing' }), expect.anything());
        expect(create).not.toHaveBeenCalled();
    });
    it('requires review when recovery cannot prove a booking exists', async () => {
        const { lookup, create } = booking();
        lookup.mockResolvedValue(null);
        expect(await operations.processOperation('op')).toMatchObject({ success: false, terminal: true });
        expect(create).not.toHaveBeenCalled();
    });
    it.each([true, false])('ignores a superseded result, success=%s', async success => {
        const { record, lookup, shipment } = booking();
        lookup.mockImplementation(async () => {
            record.attempts++;
            if (!success) throw new Error('late failure');
            return { awbCode: 'obsolete' };
        });
        expect(await operations.processOperation('op')).toMatchObject({ skipped: true });
        expect(shipment.update).not.toHaveBeenCalled();
        expect(Shipment.update).not.toHaveBeenCalled();
        expect(ShippingOperation.update).not.toHaveBeenCalled();
    });
    it('reselects an eligible COD courier before creating a measured repack', async () => {
        const { record, lookup, create } = booking();
        record.status = 'queued';
        record.requestPayload.shipment.courierCompanyId = 1;
        record.requestPayload.order.paymentMethod = 'cod';
        lookup.mockResolvedValue(null);
        create.mockResolvedValue({ awbCode: 'new' });
        const rates = vi.spyOn(Shiprocket.prototype, 'getServiceability')
            .mockResolvedValueOnce({ serviceable: true, codAvailable: false, courierCompanyId: 1 })
            .mockResolvedValueOnce({ serviceable: true, codAvailable: true, courierCompanyId: 2 });
        expect(await operations.processOperation('op')).toMatchObject({ success: true });
        expect(rates.mock.calls[0][0]).toMatchObject({ courierCompanyId: 1, paymentMode: 'cod', weightGrams: 2600 });
        expect(rates.mock.calls[1][0].courierCompanyId).toBeUndefined();
        expect(create).toHaveBeenCalledWith(expect.objectContaining({
            shipment: expect.objectContaining({ courierCompanyId: 2 }),
        }));
    });

    it('marks an uncertain create and keeps later attempts reconciliation-only', async () => {
        const { record, lookup, create } = booking();
        record.status = 'queued';
        lookup.mockResolvedValue(null);
        vi.spyOn(Shiprocket.prototype, 'getServiceability').mockResolvedValue({ serviceable: true });
        vi.mocked(ShippingOperation.update).mockImplementation(async values => {
            Object.assign(record, values);
            return [1];
        });
        expect(await operations.processOperation('op')).toMatchObject({ success: false });
        expect(record.responsePayload).toEqual({ reconcileOnly: true });
        record.nextAttemptAt = null;
        expect(await operations.processOperation('op')).toMatchObject({ success: false, terminal: true });
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('excludes live leases from the processed count', async () => {
        const { record, lookup } = booking();
        record.lockedAt = new Date();
        expect(await operations.processQueued()).toBe(0);
        expect(lookup).not.toHaveBeenCalled();
    });
});

it('limits concurrent calls and preserves parcel order', async () => {
    let active = 0;
    let peak = 0;
    const values = [1, 2, 3, 4, 5];
    const results = await mapConcurrent(values, 3, async value => {
        peak = Math.max(peak, ++active);
        await Promise.resolve();
        active--;
        return value;
    });
    expect(peak).toBe(3);
    expect(results).toEqual(values);
});

it('stops scheduling work after the quote deadline', async () => {
    vi.useFakeTimers();
    const check = expect(withDeadline(10, () => new Promise(() => {}))).rejects.toMatchObject({ code: 'CARRIER_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(11);
    await check;
});
