'use strict';
const { Transaction } = require('sequelize');
const {
    sequelize,
    Cart,
    CartItem,
    Product,
    ProductVariant,
    VariantOption,
    AttributeTemplate,
    AttributeValue,
} = require('../index');
const readiness = require('../shipping/readiness');
const AppError = require('../../utils/AppError');
const { isGuestSessionId } = require('../../utils/guestSession');
const { imageMedia, variantImages, productImages } = require('../product/lineItemImages');
const { attachProductImageText } = require('../media/storefrontImages');
const { serializeProductPricing, serializeVariantPricing } = require('../product/product.pricing');
const { getSaleLabels } = require('../settings/saleLabel.service');
const { findCheckoutAsset, markUnlimitedStock } = require('../digitalDownload/digitalDownload.service');

const ATTRIBUTE_TEMPLATE_FIELDS = ['id', 'name', 'slug', 'sortOrder', 'displayType', 'valueType', 'unit'];
const ATTRIBUTE_VALUE_FIELDS = ['id', 'value', 'slug', 'sortOrder', 'displayLabel', 'swatchColor', 'imageUrl', 'unitLabel', 'metadata'];

const variantInclude = {
    model: ProductVariant,
    as: 'variant',
    required: false,
    include: [variantImages, imageMedia, {
        model: VariantOption,
        as: 'options',
        include: [
            { model: AttributeTemplate, as: 'attribute', attributes: ATTRIBUTE_TEMPLATE_FIELDS, paranoid: false },
            { model: AttributeValue, as: 'value', attributes: ATTRIBUTE_VALUE_FIELDS },
        ],
    }],
};

const getActiveCartByOwner = async (userId, sessionId, transaction) => {
    let whereClause = {};
    if (userId) {
        whereClause = { userId, status: 'active' };
    } else if (sessionId) {
        whereClause = { sessionId, status: 'active' };
    } else {
        throw new AppError('VALIDATION_ERROR', 400, 'Must provide userId or sessionId');
    }

    const lookup = { where: whereClause, transaction };
    const cart = await Cart.findOne(lookup);
    if (cart) return cart;

    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:scope), hashtext(:owner))', {
        replacements: { scope: userId ? 'active-cart-user' : 'active-cart-session', owner: userId || sessionId },
        transaction,
    });
    const active = await Cart.findOne(lookup);
    return active || Cart.create({
        userId: userId || null,
        sessionId: userId ? null : sessionId,
        status: 'active',
    }, { transaction });
};

const fetchCartWithItems = async (cartId, transaction) => {
    const cartWithItems = await Cart.findByPk(cartId, {
        include: [{
            model: CartItem,
            as: 'items',
            separate: true,
            order: [['createdAt', 'ASC'], ['id', 'ASC']],
            include: [
                {
                    model: Product,
                    as: 'product',
                    required: false,
                    include: [productImages],
                },
                variantInclude,
            ]
        }],
        transaction
    });

    const labelPresets = await getSaleLabels(transaction).catch(() => []);
    const items = cartWithItems.items
        ? cartWithItems.items.filter(item => item.product !== null && item.product.isEnabled !== false)
            .map((item) => {
                const plainItem = item.toJSON();
                const serializedProduct = serializeProductPricing(item.product, {}, labelPresets);

                return {
                    ...plainItem,
                    product: serializedProduct,
                    variant: plainItem.variant
                        ? serializeVariantPricing(serializedProduct, plainItem.variant)
                        : null,
                };
            })
        : [];

    const boxes = await readiness.cartBoxes(items.map(i => i.product), transaction);
    if (boxes) {
        for (const item of items) {
            item.deliveryBlocked = readiness.inspect(item.product, item.variant, boxes).length > 0;
        }
    }
    await attachProductImageText(items.flatMap(({ product, variant }) => variant ? [product, variant] : [product]), transaction);
    const stockProducts = items.map(({ product, variant }) => ({
        ...product,
        variants: variant ? [variant] : [],
    }));
    await markUnlimitedStock(stockProducts, transaction, { includeFileDetails: true });
    const legacyDownloads = [];
    stockProducts.forEach((product, index) => {
        if (product.downloadEnabled) {
            if (items[index].quantity !== 1) {
                legacyDownloads.push(items[index].id);
                items[index].quantity = 1;
            }
            items[index].product.quantity = product.quantity;
            items[index].product.unlimitedStock = product.unlimitedStock;
            if (product.downloadFile) items[index].product.downloadFile = product.downloadFile;
        }
    });
    // Reconcile carts saved before the single-copy rule, including merged guest carts.
    if (legacyDownloads.length) {
        await CartItem.update({ quantity: 1 }, { where: { cartId, id: legacyDownloads }, transaction });
    }

    return {
        id: cartWithItems.id,
        status: cartWithItems.status,
        userId: cartWithItems.userId,
        sessionId: cartWithItems.sessionId,
        items
    };
};

const getCart = async (userId, sessionId) => {
    return sequelize.transaction(async (t) => {
        const cart = await getActiveCartByOwner(userId, sessionId, t);
        return fetchCartWithItems(cart.id, t);
    });
};

const addItem = async (userId, sessionId, payload) => sequelize.transaction(async t => {
    const cart = await getActiveCartByOwner(userId, sessionId, t);
    return addToCart(cart, payload, t);
});

const addToCart = async (cart, payload, t) => {
        // Lock the cart to prevent concurrent item additions from bypassing stock limits
        await Cart.findByPk(cart.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
        const { productId, variantId, quantity = 1 } = payload;

        const product = await Product.findByPk(productId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!product || !product.isEnabled || product.status !== 'published') {
            throw new AppError('NOT_FOUND', 404, 'Product not found or unavailable');
        }

        let availableStock;
        let variant = null;
        if (variantId) {
            if (product.type !== 'variable') throw new AppError('VALIDATION_ERROR', 400, 'This product uses standalone stock. Add it without a variant.');
            variant = await ProductVariant.findOne({
                where: { id: variantId, productId, isActive: true },
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
            if (!variant) {
                throw new AppError('NOT_FOUND', 404, 'Selected variant not found or is currently unavailable');
            }
            availableStock = Number(variant.stockQty || 0) - Number(variant.reservedQty || 0);
        } else {
            if (product.type === 'variable') {
                throw new AppError('VALIDATION_ERROR', 400, 'Please select a variant option before adding to cart');
            }
            availableStock = Number(product.quantity || 0) - Number(product.reservedQty || 0);
        }

        const download = await findCheckoutAsset(product, variantId, t, { quantity });
        if (download) availableStock = 1;
        else await readiness.assertAvailable(product, variant, t);

        let item = await CartItem.findOne({
            where: { cartId: cart.id, productId, variantId: variantId || null },
            transaction: t
        });

        if (item) {
            const newQty = download ? 1 : item.quantity + quantity;
            if (newQty > availableStock) {
                throw new AppError('CONFLICT', 409, 'Insufficient stock');
            }
            await item.update({ quantity: newQty }, { transaction: t });
        } else {
            if (quantity > availableStock) {
                throw new AppError('CONFLICT', 409, 'Insufficient stock');
            }
            item = await CartItem.create({
                cartId: cart.id,
                productId,
                variantId: variantId || null,
                quantity
            }, { transaction: t });
        }

        return fetchCartWithItems(cart.id, t);
};

const savedOwner = (userId, sessionId) => ({
    userId: userId || null, sessionId: userId ? null : sessionId, status: 'saved',
});

const getSaved = (userId, sessionId) => sequelize.transaction(async t => {
    const saved = await Cart.findOne({ where: savedOwner(userId, sessionId), transaction: t });
    return saved ? (await fetchCartWithItems(saved.id, t)).items : [];
});

const moveItems = (userId, sessionId, { action, ids }) => sequelize.transaction(async t => {
    const active = await getActiveCartByOwner(userId, sessionId, t);
    await Cart.findByPk(active.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
    const where = savedOwner(userId, sessionId);
    let saved = await Cart.findOne({ where, transaction: t, lock: Transaction.LOCK.UPDATE });
    const conflict = () => new AppError('CONFLICT', 409, 'Your cart changed. Refresh and try again.');
    if (action === 'save') {
        const current = await fetchCartWithItems(active.id, t);
        const blocked = current.items.filter(item => item.deliveryBlocked);
        if (!ids.length || blocked.length !== ids.length || !blocked.every(item => ids.includes(item.id))) throw conflict();
        if (!saved) saved = await Cart.create(where, { transaction: t });
        for (const item of blocked) {
            const previous = await CartItem.findOne({ where: {
                cartId: saved.id, productId: item.productId, variantId: item.variantId || null,
            }, transaction: t });
            const source = { id: item.id, cartId: active.id, quantity: item.quantity };
            if (previous) {
                await previous.update({ quantity: previous.quantity + item.quantity }, { transaction: t });
                if (await CartItem.destroy({ where: source, transaction: t }) !== 1) throw conflict();
            } else {
                const [count] = await CartItem.update({ cartId: saved.id }, { where: source, transaction: t });
                if (count !== 1) throw conflict();
            }
        }
    } else {
        if (!saved || ids.length !== 1) throw conflict();
        const item = await CartItem.findOne({ where: { cartId: saved.id, id: ids[0] }, transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!item) throw conflict();
        if (action === 'restore') await addToCart(active, item, t);
        else if (action !== 'discard') throw conflict();
        await item.destroy({ transaction: t });
    }
    return fetchCartWithItems(active.id, t);
});

const updateItem = async (userId, sessionId, itemId, quantity) => {
    return sequelize.transaction(async (t) => {
        const cart = await getActiveCartByOwner(userId, sessionId, t);
        // Lock the cart to prevent concurrent updates
        await Cart.findByPk(cart.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
        
        const item = await CartItem.findOne({
            where: { id: itemId, cartId: cart.id },
            transaction: t,
            lock: Transaction.LOCK.UPDATE // Lock the cart item itself
        });

        if (!item) throw new AppError('NOT_FOUND', 404, 'Cart item not found');

        // Fetch associations separately: Postgres can reject FOR UPDATE on nullable outer joins.
        const product = await Product.findByPk(item.productId, {
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });

        let variant = null;
        if (item.variantId) {
            variant = await ProductVariant.findOne({
                where: { id: item.variantId, productId: item.productId },
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
        }

        if (!product || product.deletedAt !== null || !product.isEnabled || product.status !== 'published') {
            await item.destroy({ transaction: t });
            throw new AppError('NOT_FOUND', 404, 'Product no longer available and removed from cart');
        }

        if (item.variantId && product.type !== 'variable') throw new AppError('CONFLICT', 409, 'This product now uses standalone stock. Remove it and add the product again.');

        if (item.variantId && (!variant || variant.deletedAt !== null || variant.isActive === false)) {
            await item.destroy({ transaction: t });
            throw new AppError('NOT_FOUND', 404, 'Variant no longer available and removed from cart');
        }

        if (!item.variantId) {
            if (product.type === 'variable') {
                await item.destroy({ transaction: t });
                throw new AppError('CONFLICT', 409, 'Product now requires option selection and was removed from cart');
            }
        }

        const availableStock = item.variantId
            ? Number(variant.stockQty || 0) - Number(variant.reservedQty || 0)
            : Number(product.quantity || 0) - Number(product.reservedQty || 0);
        const download = await findCheckoutAsset(product, item.variantId, t, { quantity });
        if (!download && quantity > item.quantity) await readiness.assertAvailable(product, variant, t);
        if (!download && quantity > availableStock) {
             throw new AppError('CONFLICT', 409, 'Insufficient stock');
        }

        await item.update({ quantity }, { transaction: t });
        return fetchCartWithItems(cart.id, t);
    });
};

const removeItem = async (userId, sessionId, itemId) => {
    return sequelize.transaction(async (t) => {
        const cart = await getActiveCartByOwner(userId, sessionId, t);
        const item = await CartItem.findOne({
            where: { id: itemId, cartId: cart.id },
            transaction: t
        });
        if (!item) throw new AppError('NOT_FOUND', 404, 'Cart item not found');
        
        await item.destroy({ transaction: t });
        return fetchCartWithItems(cart.id, t);
    });
};

const clearCart = async (userId, sessionId) => {
    return sequelize.transaction(async (t) => {
        const cart = await getActiveCartByOwner(userId, sessionId, t);
        await CartItem.destroy({ where: { cartId: cart.id }, transaction: t });
        return { success: true };
    });
};

const mergeGuestCart = async (guestSessionId, userId) => {
    if (!userId) throw new AppError('FORBIDDEN', 403, 'Sign in before merging a guest cart');
    if (!isGuestSessionId(guestSessionId)) {
        throw new AppError('VALIDATION_ERROR', 400, 'A valid guest session ID is required');
    }

    return sequelize.transaction(async (t) => {
        const guestCart = await Cart.findOne({
            where: { sessionId: guestSessionId, status: 'active' },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        const guestItems = guestCart ? await CartItem.findAll({
            where: { cartId: guestCart.id },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        }) : [];

        if (!guestCart || guestItems.length === 0) {
            const userCart = await getActiveCartByOwner(userId, null, t);
            return fetchCartWithItems(userCart.id, t);
        }

        const userCart = await getActiveCartByOwner(userId, null, t);

        await Cart.findByPk(userCart.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
        const downloads = await Product.findAll({
            attributes: ['id'], where: { id: guestItems.map(item => item.productId), downloadEnabled: true }, transaction: t,
        });
        const downloadIds = new Set(downloads.map(product => product.id));
        for (const guestItem of guestItems) {
            const existingItem = await CartItem.findOne({
                where: { 
                    cartId: userCart.id, 
                    productId: guestItem.productId, 
                    variantId: guestItem.variantId 
                },
                transaction: t
            });

            if (existingItem) {
                await existingItem.update({
                    quantity: downloadIds.has(guestItem.productId) ? 1 : existingItem.quantity + guestItem.quantity
                }, { transaction: t });
            } else {
                await CartItem.create({
                    cartId: userCart.id,
                    productId: guestItem.productId,
                    variantId: guestItem.variantId,
                    quantity: downloadIds.has(guestItem.productId) ? 1 : guestItem.quantity
                }, { transaction: t });
            }
        }

        await guestCart.update({ status: 'merged' }, { transaction: t });
        return fetchCartWithItems(userCart.id, t);
    });
};

module.exports = {
    getSaved, moveItems,
    getActiveCartByOwner,
    getCart,
    addItem,
    updateItem,
    removeItem,
    clearCart,
    mergeGuestCart
};
