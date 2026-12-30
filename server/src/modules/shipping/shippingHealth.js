'use strict';

const Joi = require('joi');
const { Product, ProductVariant, Setting, AuditLog, sequelize } = require('../index');
const { inspect, getBoxes } = require('./readiness');
const { success } = require('../../utils/response');
const { events, PRODUCT_EVENTS } = require('../../utils/events');
const { ACTIONS, ENTITIES } = require('../../config/constants');
const AppError = require('../../utils/AppError');
const audit = require('../audit/audit.service');

const keys = ['weightGrams', 'lengthCm', 'breadthCm', 'heightCm'];
const applySchema = Joi.object({
    profileId: Joi.string().uuid().required(),
    targets: Joi.array().items(Joi.object({
        id: Joi.string().uuid().required(),
        updatedAt: Joi.string().isoDate().required(),
    })).min(1).max(100).unique('id').required(),
    replace: Joi.boolean().strict().required(),
    verified: Joi.boolean().strict().valid(true).required(),
    packMode: Joi.string().valid('keep', 'standard', 'separate').required(),
    expectedProfile: Joi.object(Object.fromEntries(keys.map(k => [k, Joi.number().required()]))).required(),
});

const measure = product => Object.fromEntries(keys.map(k => [k, product[k] ?? null]));
const changesFor = (product, profile, replace, packMode) => {
    const updates = {};
    const missing = inspect(product, null);
    for (const key of keys) {
        if ((replace || missing.includes(key)) && Number(product[key]) !== profile[key]) updates[key] = profile[key];
    }
    if (packMode !== 'keep' && product.packingMode !== packMode) updates.packingMode = packMode;
    return updates;
};

const assess = (product, boxes) => {
    const variants = product.type === 'variable' ? product.variants || [] : [];
    const issues = inspect(product, null, boxes);
    const blockedVariants = variants.filter(v => v.isActive && inspect(product, v, boxes).length).map(v => v.sku || v.id);
    return {
        id: product.id, name: product.name, sku: product.sku, updatedAt: product.updatedAt,
        ...measure(product), packingMode: product.packingMode, issues, blockedVariants,
    };
};

const health = async (req, res, next) => {
    try {
        const boxes = await getBoxes();
        const { count, rows } = await Product.findAndCountAll({
            where: { requiresShipping: true, status: 'published', isEnabled: true },
            attributes: ['id', 'sku', 'name', 'type', 'updatedAt', 'packingMode', ...keys],
            include: [{ model: ProductVariant, as: 'variants', separate: true,
                attributes: ['id', 'productId', 'sku', 'isActive', ...keys] }],
            order: [['id', 'ASC']], limit: 200, offset: req.query.offset,
        });
        return success(res, { count, rows: rows.map(p => assess(p, boxes)) });
    } catch (err) { next(err); }
};

const apply = async (req, res, next) => {
    try {
        const { targets, profileId, expectedProfile, replace, packMode } = req.validated;
        const updated = await sequelize.transaction(async transaction => {
            const setting = await Setting.findOne({ where: { group: 'shipping', key: 'itemProfiles' },
                transaction, lock: transaction.LOCK.SHARE });
            const profile = setting?.value?.find(p => p.id === profileId);
            if (!profile || keys.some(k => profile[k] !== expectedProfile[k])) {
                throw new AppError('CONFLICT', 409, 'Profile changed. Refresh and review it again.');
            }
            const boxes = await getBoxes(transaction);
            const products = await Product.findAll({
                where: { id: targets.map(t => t.id), requiresShipping: true, status: 'published', isEnabled: true },
                order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
            });
            if (products.length !== targets.length || products.some(p => p.downloadEnabled ||
                p.updatedAt.getTime() !== Date.parse(targets.find(t => t.id === p.id).updatedAt))) {
                throw new AppError('CONFLICT', 409, 'The selection changed. Refresh and review the products again.');
            }
            const ids = [];
            for (const product of products) {
                const changes = changesFor(product, profile, replace, packMode);
                if (!Object.keys(changes).length) continue;
                const before = { ...measure(product), packingMode: product.packingMode };
                const after = { ...before, ...changes };
                if (inspect(after, null, boxes).length) {
                    throw new AppError('INVALID_SHIPPING_PACKAGE', 400, `No enabled box fits ${product.name}. Check the resulting measurements.`);
                }
                await product.update(changes, { transaction });
                await audit.log({ userId: req.user.id, entity: ENTITIES.PRODUCT, entityId: product.id,
                    action: ACTIONS.UPDATE, changes: { profileId, before, after } }, transaction, { required: true });
                ids.push(product.id);
            }
            return ids;
        });
        if (updated.length) events.emit(PRODUCT_EVENTS.BULK_UPDATED, { productIds: updated, changes: { profileId }, actingUserId: req.user.id });
        return success(res, { count: updated.length });
    } catch (err) { next(err); }
};

const history = async (req, res, next) => {
    try {
        const rows = await AuditLog.findAll({
            where: { entity: ['ShippingBlock', 'ShippingRateCheck'] },
            attributes: ['createdAt', 'entity', 'changes'], order: [['createdAt', 'DESC']], limit: 100,
        });
        return success(res, rows);
    } catch (err) { next(err); }
};

module.exports = { health, apply, history, assess, changesFor, applySchema };
