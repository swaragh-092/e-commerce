'use strict';

const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');
const { sequelize, Product, ProductVariant, Setting, Order, OrderRefund } = require('../index');
const AppError = require('../../utils/AppError');

const scan = promisify(execFile);
const MAX_BYTES = 20 * 1024 * 1024;

async function scanFile(content) {
  const directory = await mkdtemp(join(tmpdir(), 'digital-download-'));
  const path = join(directory, 'asset');
  try {
    await writeFile(path, content, { flag: 'wx', mode: 0o600 });
    await scan('clamscan', ['--no-summary', '--alert-exceeds-max=yes', path], { timeout: 120000 });
  } catch (error) {
    if (error.code === 1) throw new AppError('DIGITAL_FILE_REJECTED', 422, 'The file did not pass the malware scan.');
    throw new AppError('DIGITAL_SCAN_UNAVAILABLE', 503, 'The file could not be scanned. Try again later.');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function uploadAsset({ productId, variantId, file, userId }) {
  if (!file?.buffer?.length || file.buffer.length > MAX_BYTES) {
    throw new AppError('DIGITAL_FILE_INVALID', 400, 'Choose a non-empty file up to 20 MB.');
  }
  const filename = file.originalname.replace(/[\\/\x00-\x1f\x7f]/g, '_').trim().slice(0, 255);
  if (!filename) throw new AppError('DIGITAL_FILE_INVALID', 400, 'Choose a file with a valid name.');
  await scanFile(file.buffer);

  return sequelize.transaction(async (transaction) => {
    const mode = await Setting.findOne({
      where: { group: 'general', key: 'mode' },
      transaction,
      lock: transaction.LOCK.SHARE,
    });
    if (mode?.value !== 'ecommerce') {
      throw new AppError('DIGITAL_SETUP_UNAVAILABLE', 403, 'Digital file setup requires Ecommerce mode.');
    }

    const product = await Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!product) throw new AppError('NOT_FOUND', 404, 'Product not found.');
    if (product.requiresShipping !== false || product.type === 'combo' || (product.type === 'variable') !== Boolean(variantId)) {
      throw new AppError('DIGITAL_PRODUCT_INVALID', 422, 'Choose a non-shipping simple product or a variant of a non-shipping variable product.');
    }
    if (variantId && !await ProductVariant.findOne({ where: { id: variantId, productId }, transaction, lock: transaction.LOCK.UPDATE })) {
      throw new AppError('NOT_FOUND', 404, 'Variant not found.');
    }

    const bind = { id: randomUUID(), productId, variantId: variantId ?? null, filename, content: file.buffer, userId };
    await sequelize.query(`
      UPDATE digital_download_assets SET active = false
      WHERE product_id = $productId AND variant_id IS NOT DISTINCT FROM CAST($variantId AS uuid) AND active
    `, { bind, transaction, logging: false });
    await sequelize.query(`
      INSERT INTO digital_download_assets (id, product_id, variant_id, filename, content, uploaded_by)
      VALUES ($id, $productId, $variantId, $filename, $content, $userId)
    `, { bind, transaction, logging: false });
    return { id: bind.id, filename };
  });
}

async function listCurrentAssets(productId) {
  const [rows] = await sequelize.query(`
    SELECT id, variant_id AS "variantId", filename FROM digital_download_assets
    WHERE product_id = $productId AND active
  `, { bind: { productId }, logging: false });
  return rows;
}

async function findCheckoutAsset(product, variantId, transaction) {
  if (process.env.DIGITAL_DOWNLOAD_CHECKOUT !== 'true' || product.requiresShipping !== false || product.type === 'combo') {
    return null;
  }
  const [[asset]] = await sequelize.query(`
    SELECT id FROM digital_download_assets
    WHERE product_id = $productId AND variant_id IS NOT DISTINCT FROM CAST($variantId AS uuid) AND active
  `, {
    bind: { productId: product.id, variantId: variantId ?? null },
    transaction,
    logging: false,
  });
  return asset?.id ?? null;
}

async function recordPurchase(orderItemId, assetId, transaction) {
  await sequelize.query(`
    INSERT INTO digital_download_purchases (order_item_id, asset_id)
    VALUES ($orderItemId, $assetId)
  `, { bind: { orderItemId, assetId }, transaction, logging: false });
}

async function reviewableRefunds(orderId) {
  const [rows] = await sequelize.query(`
    SELECT refund.id, refund.amount, refund.currency
    FROM order_refunds refund
    WHERE refund.order_id = $orderId AND refund.return_id IS NULL
      AND refund.status IN ('refunded', 'partially_refunded')
      AND refund.metadata->'downloadReview' IS NULL
      AND (SELECT status FROM payments WHERE order_id = $orderId) <> 'refunded'
      AND EXISTS (
        SELECT 1 FROM digital_download_purchases purchase
        JOIN order_items item ON item.id = purchase.order_item_id WHERE item.order_id = $orderId
      )
    ORDER BY refund.created_at
  `, { bind: { orderId }, logging: false });
  if (!rows.length) return { refunds: [], items: [] };
  const items = await downloadOrderItems(orderId);
  return { refunds: rows, items };
}

async function downloadOrderItems(orderId, transaction) {
  const [items] = await sequelize.query(`
    SELECT item.id, item.snapshot_name AS name, item.quantity
    FROM digital_download_purchases purchase
    JOIN order_items item ON item.id = purchase.order_item_id WHERE item.order_id = $orderId
    ORDER BY item.id
  `, { bind: { orderId }, transaction, logging: false });
  return items;
}

async function reviewRefund({ orderId, refundId, actorId, reason, items }) {
  return sequelize.transaction(async (transaction) => {
    const lock = transaction.LOCK.UPDATE;
    const refund = await OrderRefund.findOne({ where: { id: refundId, orderId }, transaction, lock });
    if (!refund || refund.returnId || !['refunded', 'partially_refunded'].includes(refund.status)) {
      throw new AppError('NOT_FOUND', 404, 'An amount-only confirmed refund was not found.');
    }
    await Order.findByPk(orderId, { transaction, lock });
    if (refund.metadata?.downloadReview) {
      throw new AppError('DIGITAL_REFUND_REVIEWED', 409, 'This download refund has already been reviewed.');
    }
    const purchased = new Map((await downloadOrderItems(orderId, transaction)).map((item) => [item.id, item.quantity]));
    if (purchased.size === 0 || items.some(({ orderItemId, quantity }) => quantity > (purchased.get(orderItemId) ?? 0))) {
      throw new AppError('DIGITAL_REFUND_QUANTITY', 422, 'Review quantities against downloads on this order.');
    }
    const review = { actorId, reason, items, reviewedAt: new Date().toISOString() };
    await refund.update({ metadata: { ...refund.metadata, downloadReview: review } }, { transaction });
    return review;
  });
}

const paidPurchaseQuery = `
  FROM digital_download_purchases purchase
  JOIN digital_download_assets asset ON asset.id = purchase.asset_id
  JOIN order_items item ON item.id = purchase.order_item_id
  JOIN orders buyer_order ON buyer_order.id = item.order_id
  JOIN payments payment ON payment.order_id = buyer_order.id
  WHERE buyer_order.status NOT IN ('cancelled', 'pending_payment')
    AND payment.status IN ('paid_online', 'partially_refunded')
    AND payment.metadata->'lateSettlement' IS NULL
    AND NULLIF(payment.metadata->>'fullyRefundedAt', '') IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(payment.metadata->'downloadDisputes') AS dispute
      WHERE dispute->>'status' IN ('open', 'lost')
    )
    AND NOT EXISTS (
      SELECT 1 FROM order_refunds refund
      WHERE refund.order_id = buyer_order.id AND refund.status IN ('refunded', 'partially_refunded')
        AND refund.return_id IS NULL AND refund.metadata->'downloadReview' IS NULL
    )
    AND item.quantity > COALESCE((
      SELECT SUM(return_item.quantity)
      FROM order_return_items return_item
      JOIN (
        SELECT refund.return_id
        FROM order_refunds refund
        WHERE refund.order_id = buyer_order.id AND refund.return_id IS NOT NULL
          AND refund.status IN ('refunded', 'partially_refunded')
        GROUP BY refund.return_id
        HAVING SUM(refund.amount) >= MAX((refund.metadata->>'refundScopeAmount')::numeric)
      ) settled_return ON settled_return.return_id = return_item.return_id
      WHERE return_item.order_item_id = item.id
    ), 0) + COALESCE((
      SELECT SUM((review_item->>'quantity')::integer)
      FROM order_refunds refund
      CROSS JOIN LATERAL jsonb_array_elements(refund.metadata->'downloadReview'->'items') AS review_item
      WHERE refund.order_id = buyer_order.id AND refund.return_id IS NULL
        AND refund.status IN ('refunded', 'partially_refunded')
        AND review_item->>'orderItemId' = item.id::text
    ), 0)
`;

async function listBuyerDownloads(userId, offset) {
  const [rows] = await sequelize.query(`
    SELECT item.id AS "orderItemId", item.snapshot_name AS "productName", asset.filename
    ${paidPurchaseQuery}
    AND buyer_order.user_id = $userId
    ORDER BY purchase.created_at DESC, item.id DESC LIMIT 50 OFFSET $offset
  `, { bind: { userId, offset }, logging: false });
  return rows;
}

async function getBuyerDownload(userId, orderItemId, includeContent = false) {
  const [[asset]] = await sequelize.query(`
    SELECT asset.filename${includeContent ? ', asset.content' : ''}
    ${paidPurchaseQuery} AND buyer_order.user_id = $userId AND item.id = $orderItemId
  `, { bind: { userId, orderItemId }, logging: false });
  if (!asset) throw new AppError('NOT_FOUND', 404, 'Download not found.');
  return asset;
}

async function findGuestOrder(orderNumber, email) {
  const [[order]] = await sequelize.query(`
    SELECT buyer_order.id ${paidPurchaseQuery}
    AND buyer_order.user_id IS NULL AND buyer_order.order_number = $orderNumber
    AND lower(buyer_order.guest_email) = $email LIMIT 1
  `, { bind: { orderNumber, email }, logging: false });
  return order;
}

async function guestDownloads(orderId, email, orderItemId) {
  const [rows] = await sequelize.query(`
    SELECT item.id AS "orderItemId", item.snapshot_name AS "productName", asset.filename
      ${orderItemId ? ', asset.content' : ''}
    ${paidPurchaseQuery}
    AND buyer_order.id = $orderId AND buyer_order.user_id IS NULL
    AND lower(buyer_order.guest_email) = $email
    ${orderItemId ? 'AND item.id = $orderItemId' : ''}
    ORDER BY item.id
  `, {
    bind: { orderId, email, ...(orderItemId ? { orderItemId } : {}) },
    logging: false,
  });
  return rows;
}

module.exports = {
  MAX_BYTES, uploadAsset, listCurrentAssets, findCheckoutAsset, recordPurchase,
  listBuyerDownloads, getBuyerDownload, reviewableRefunds, reviewRefund, findGuestOrder, guestDownloads,
};
