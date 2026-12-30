'use strict';

const router = require('express').Router();
const Joi = require('joi');
const { sequelize } = require('../index');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { publicApiLimiter } = require('../../middleware/rateLimiter.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { auditLog } = require('../audit/audit.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const { success, error } = require('../../utils/response');

const uuid = Joi.string().uuid();
const group = Joi.string().pattern(/^[a-z][a-z0-9-]{0,59}$/);
const card = Joi.object({
    policy_group: group.required(),
    icon: Joi.string().valid('return', 'shield', 'delivery', 'support', 'payment').required(),
    title: Joi.string().trim().max(100).required(),
    details: Joi.string().trim().max(4000).required(),
    link: Joi.string().uri({ scheme: ['https', 'http'] }).max(1000).allow(null, ''),
    active: Joi.boolean().default(true),
});
const query = (sql, bind = {}, transaction) => sequelize.query(sql, { bind, transaction, type: 'SELECT' });
const write = (sql, bind, transaction) => sequelize.query(sql, { bind, transaction });
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const manage = [authenticate, authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE)];
const categories = [authenticate, authorizePermissions(PERMISSIONS.CATEGORIES_MANAGE)];

router.get('/product/:id', publicApiLimiter, validate(Joi.object({ id: uuid.required() }), 'params'), handle(async (req, res) => {
    if (process.env.TRUST_CARDS_STOREFRONT === 'false') return success(res, [], undefined, 200, { enabled: false });
    const rows = await query(`
        WITH inherited AS (
            SELECT c.*, a.position
            FROM product_categories pc JOIN category_trust_cards a USING (category_id)
            JOIN trust_cards c ON c.id = a.card_id
            WHERE pc.product_id = $id AND pc.is_primary
        ), resolved AS (
            SELECT i.* FROM inherited i
            WHERE NOT EXISTS (SELECT 1 FROM product_trust_overrides o WHERE o.product_id = $id AND o.policy_group = i.policy_group)
            UNION ALL
            SELECT c.*, COALESCE(i.position, 100 + o.position)
            FROM product_trust_overrides o JOIN trust_cards c ON c.id = o.card_id
            LEFT JOIN inherited i ON i.policy_group = o.policy_group
            WHERE o.product_id = $id
        )
        SELECT id, icon, title, details, link FROM resolved
        WHERE active AND EXISTS (SELECT 1 FROM products WHERE id = $id AND status = 'published' AND is_enabled AND deleted_at IS NULL)
        ORDER BY position, id`, req.params);
    return success(res, rows);
}));

router.get('/library', ...manage, handle(async (_req, res) => success(res, await query(`
    SELECT c.*, (SELECT count(*) FROM category_trust_cards WHERE card_id = c.id)
        + (SELECT count(*) FROM product_trust_overrides WHERE card_id = c.id) AS usage
    FROM trust_cards c ORDER BY title, id`))));

router.put('/library/:id', ...manage, validate(Joi.object({ id: uuid.required() }), 'params'),
    validate(card), auditLog('TrustCard'), handle(async (req, res) => {
        const values = { ...req.body, link: req.body.link || null, id: req.params.id };
        const rows = await query(`
            INSERT INTO trust_cards (id, policy_group, icon, title, details, link, active)
            VALUES ($id, $policy_group, $icon, $title, $details, $link, $active)
            ON CONFLICT (id) DO UPDATE SET icon = EXCLUDED.icon, title = EXCLUDED.title,
                details = EXCLUDED.details, link = EXCLUDED.link, active = EXCLUDED.active
            WHERE trust_cards.policy_group = EXCLUDED.policy_group RETURNING *`, values);
        return rows.length ? success(res, rows[0]) : error(res, 'A saved card’s policy group cannot change.', 409);
    }));

router.get('/category/:id', ...categories, validate(Joi.object({ id: uuid.required() }), 'params'),
    handle(async (req, res) => success(res, await query(
        'SELECT card_id FROM category_trust_cards WHERE category_id = $id ORDER BY position', req.params))));

router.put('/category/:id', ...categories, validate(Joi.object({ id: uuid.required() }), 'params'),
    validate(Joi.object({ cardIds: Joi.array().items(uuid).unique().max(50).required() })),
    auditLog('Category'), handle(async (req, res) => {
        const { id } = req.params;
        const { cardIds } = req.body;
        const saved = await sequelize.transaction(async (tx) => {
            const [category] = await query('SELECT id FROM categories WHERE id = $id FOR UPDATE', { id }, tx);
            if (!category) return false;
            const cards = await query('SELECT id, policy_group FROM trust_cards WHERE id = ANY($ids::uuid[])', { ids: cardIds }, tx);
            if (cards.length !== cardIds.length || new Set(cards.map(c => c.policy_group)).size !== cards.length) return false;
            await write('DELETE FROM category_trust_cards WHERE category_id = $id', { id }, tx);
            for (const [position, cardId] of cardIds.entries()) {
                await write('INSERT INTO category_trust_cards VALUES ($id, $cardId, $position)', { id, cardId, position }, tx);
            }
            return true;
        });
        return saved ? success(res, null) : error(res, 'Select valid cards with one card per policy group.', 400);
    }));

router.get('/products', ...manage, validate(Joi.object({
    search: Joi.string().trim().allow('').max(200).default(''),
    status: Joi.string().valid('all', 'published', 'draft', 'archived').default('all'),
    category: Joi.string().valid('all', 'uncategorized', 'needs-primary', 'assigned').default('all'),
    offset: Joi.number().integer().min(0).default(0),
}), 'query'), handle(async (req, res) => {
    const { search, status, category, offset } = req.query;
    const rows = await query(`
        SELECT p.id, p.name, p.sku, p.status, links.primary_name AS primary_category, links.category_state
        FROM products p
        CROSS JOIN LATERAL (
            SELECT max(c.name) FILTER (WHERE pc.is_primary) AS primary_name,
                CASE WHEN count(*) = 0 THEN 'uncategorized'
                    WHEN bool_or(pc.is_primary) THEN 'assigned'
                    ELSE 'needs-primary' END AS category_state
            FROM product_categories pc JOIN categories c ON c.id = pc.category_id
            WHERE pc.product_id = p.id
        ) links
        WHERE p.deleted_at IS NULL
          AND ($search = '' OR strpos(lower(p.name), lower($search)) > 0
            OR strpos(lower(coalesce(p.sku, '')), lower($search)) > 0)
          AND ($status = 'all' OR p.status::text = $status)
          AND ($category = 'all' OR links.category_state = $category)
        ORDER BY lower(p.name), p.id LIMIT 26 OFFSET $offset
    `, { search, status, category, offset });
    return success(res, { products: rows.slice(0, 25), hasNext: rows.length > 25 });
}));

router.get('/review', ...manage,
    validate(Joi.object({ offset: Joi.number().integer().min(0).default(0) }), 'query'),
    handle(async (req, res) => success(res, await query(`
    SELECT p.id, p.name FROM products p WHERE p.deleted_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.is_primary
    ) ORDER BY p.name, p.id LIMIT 101 OFFSET $offset`, { offset: Number(req.query.offset || 0) }))));

router.get('/assignment/:id', ...manage, validate(Joi.object({ id: uuid.required() }), 'params'),
    handle(async (req, res) => {
        const [[product], links, overrides, defaults] = await Promise.all([
            query('SELECT name, slug, status, is_enabled AS "isEnabled" FROM products WHERE id = $id AND deleted_at IS NULL', req.params),
            query('SELECT c.id, c.name, pc.is_primary FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = $id ORDER BY c.name', req.params),
            query('SELECT policy_group, card_id FROM product_trust_overrides WHERE product_id = $id ORDER BY position', req.params),
            query(`SELECT a.category_id, c.id, c.title, c.policy_group
                FROM product_categories pc JOIN category_trust_cards a USING (category_id)
                JOIN trust_cards c ON c.id = a.card_id
                WHERE pc.product_id = $id AND c.active ORDER BY a.position`, req.params),
        ]);
        if (!product) return error(res, 'Product not found.', 404, 'NOT_FOUND');
        return success(res, { product, links, overrides, defaults, storefrontEnabled: process.env.TRUST_CARDS_STOREFRONT !== 'false' });
    }));

router.put('/assignment/:id', ...manage, validate(Joi.object({ id: uuid.required() }), 'params'),
    validate(Joi.object({
        primaryCategoryId: uuid.allow(null).required(),
        overrides: Joi.array().items(Joi.object({
            policy_group: group.required(),
            card_id: uuid.allow(null).required(),
        })).unique('policy_group').max(50).required(),
    })), auditLog('Product'), handle(async (req, res) => {
        const { id } = req.params;
        const { primaryCategoryId, overrides } = req.body;
        const saved = await sequelize.transaction(async (tx) => {
            const [product] = await query('SELECT id FROM products WHERE id = $id AND deleted_at IS NULL FOR UPDATE', { id }, tx);
            if (!product) return false;
            const links = await query('SELECT category_id FROM product_categories WHERE product_id = $id FOR UPDATE', { id }, tx);
            const primary = links.length === 1 ? links[0].category_id : primaryCategoryId;
            if (primary && !links.some(link => link.category_id === primary)) return false;
            const cards = await query('SELECT id, policy_group FROM trust_cards WHERE id = ANY($ids::uuid[])',
                { ids: overrides.flatMap(o => o.card_id ? [o.card_id] : []) }, tx);
            if (overrides.some(o => o.card_id && !cards.some(c => c.id === o.card_id && c.policy_group === o.policy_group))) return false;
            await write('UPDATE product_categories SET is_primary = false WHERE product_id = $id AND is_primary', { id }, tx);
            if (primary) await write('UPDATE product_categories SET is_primary = true WHERE product_id = $id AND category_id = $primary', { id, primary }, tx);
            await write('DELETE FROM product_trust_overrides WHERE product_id = $id', { id }, tx);
            for (const [position, override] of overrides.entries()) {
                await write('INSERT INTO product_trust_overrides VALUES ($id, $policy_group, $card_id, $position)',
                    { id, position, ...override }, tx);
            }
            return true;
        });
        return saved ? success(res, null) : error(res, 'Check the category and policy assignments.', 400);
    }));

module.exports = router;
