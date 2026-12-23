'use strict';

const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { extname, join } = require('node:path');
const { promisify } = require('node:util');
const { sequelize, Product, ProductVariant, Setting, Order, OrderRefund } = require('../index');
const { getPolicy } = require('./downloadSettings');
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
  if (!file) throw new AppError('DIGITAL_FILE_MISSING', 400, 'No file reached the server. Select the file again and retry.');
  if (!file.buffer?.length) throw new AppError('DIGITAL_FILE_EMPTY', 400, 'This file is empty. Choose a file that contains data.');
  if (file.buffer.length > MAX_BYTES) throw new AppError('DIGITAL_FILE_TOO_LARGE', 413, 'This file exceeds the 20 MB limit. Choose a smaller file.');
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

    await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('product-variant-generation'), hashtext($productId))", {
      bind: { productId }, transaction, logging: false,
    });
    const product = await Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!product) throw new AppError('NOT_FOUND', 404, 'Product not found.');
    if (!product.downloadEnabled || product.requiresShipping !== false || product.type === 'combo' || (product.type === 'variable') !== Boolean(variantId)) {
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
    return { id: bind.id, filename, sizeBytes: file.buffer.length };
  });
}

async function listCurrentAssets(productId) {
  const [rows] = await sequelize.query(`
    SELECT id, variant_id AS "variantId", filename, octet_length(content) AS "sizeBytes" FROM digital_download_assets
    WHERE product_id = $productId AND active
  `, { bind: { productId }, logging: false });
  return rows;
}

async function findCheckoutAsset(product, variantId, transaction, { sandboxDownload = false, quantity = 1 } = {}) {
  if (!product.downloadEnabled) return null;
  // A purchase grants one file per order line, regardless of warehouse stock.
  if (quantity !== 1) {
    throw new AppError('DIGITAL_QUANTITY_INVALID', 400, 'Each download can only be purchased once per order.');
  }
  const policy = await getPolicy(transaction);
  const available = policy.buyerAccess && (sandboxDownload ? !policy.checkout : policy.checkout);
  if (!available || product.requiresShipping !== false || product.type === 'combo'
      || (product.type === 'variable' && !variantId) || (product.type === 'simple' && variantId)) {
    throw new AppError('DIGITAL_DOWNLOAD_UNAVAILABLE', 409, 'This download is unavailable for purchase.');
  }
  const [[asset]] = await sequelize.query(`
    SELECT id FROM digital_download_assets
    WHERE product_id = $productId AND variant_id IS NOT DISTINCT FROM CAST($variantId AS uuid) AND active
  `, {
    bind: { productId: product.id, variantId: variantId ?? null },
    transaction,
    logging: false,
  });
  if (!asset) throw new AppError('DIGITAL_DOWNLOAD_UNAVAILABLE', 409, 'This download has no ready file.');
  return asset.id;
}

async function salesEnabled(transaction) {
  const policy = await getPolicy(transaction);
  return policy.checkout && policy.buyerAccess;
}

async function validateDownloadProduct(data, product, pricingEnabled, transaction) {
  if (!pricingEnabled) {
    if (data.downloadEnabled !== undefined || (product?.downloadEnabled && data.requiresShipping !== undefined)) {
      throw new AppError('DIGITAL_SETUP_UNAVAILABLE', 403, 'Digital file setup requires Ecommerce mode.');
    }
    return;
  }
  if (!(data.downloadEnabled ?? product?.downloadEnabled)) return;
  const type = data.type ?? product?.type;
  if (type === 'combo' || (data.requiresShipping ?? product?.requiresShipping) !== false) {
    throw new AppError('DIGITAL_PRODUCT_INVALID', 422, 'Download products must be simple or variable and have shipping turned off.');
  }
  if ((data.status ?? product?.status) !== 'published') return;
  if (!product || (type === 'variable' && data.variants !== undefined)) {
    throw new AppError('DIGITAL_FILE_REQUIRED', 422, 'Save as a draft and upload a file before publishing.');
  }
  const [[readiness]] = await sequelize.query(`
    SELECT CASE WHEN $variable THEN
      EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = $productId AND v.is_active AND v.deleted_at IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM product_variants v WHERE v.product_id = $productId AND v.is_active AND v.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM digital_download_assets asset WHERE asset.variant_id = v.id AND asset.active)
      )
    ELSE EXISTS (
      SELECT 1 FROM digital_download_assets asset WHERE asset.product_id = $productId AND asset.variant_id IS NULL AND asset.active
    ) END AS ready
  `, { bind: { productId: product.id, variable: type === 'variable' }, transaction, logging: false });
  if (!readiness?.ready) throw new AppError('DIGITAL_FILE_REQUIRED', 422, 'Upload a scanned file for this product and each active variant before publishing.');
  if (!await salesEnabled(transaction)) throw new AppError('DIGITAL_SALES_DISABLED', 409, 'Digital sales are disabled. Keep this product as a draft.');
}

async function markUnlimitedStock(products, transaction, { includeFileDetails = false } = {}) {
  const downloads = products.filter((product) => product.downloadEnabled);
  if (!downloads.length) return;
  const eligible = downloads.filter((product) => product.requiresShipping === false && product.type !== 'combo');
  const configured = new Map();
  if (eligible.length && await salesEnabled(transaction)) {
    const [rows] = await sequelize.query(`
      SELECT product_id AS "productId", variant_id AS "variantId"
        ${includeFileDetails ? ', filename, octet_length(content) AS "sizeBytes"' : ''}
      FROM digital_download_assets WHERE active AND product_id = ANY(CAST($ids AS uuid[]))
    `, { bind: { ids: [...new Set(eligible.map(({ id }) => id))] }, transaction, logging: false });
    for (const row of rows) configured.set(`${row.productId}/${row.variantId ?? ''}`, row);
  }
  for (const product of downloads) {
    // Digital stock comes from the file, even when the product still has physical inventory.
    product.quantity = 0;
    const file = configured.get(`${product.id}/`);
    product.unlimitedStock = product.type !== 'variable' && Boolean(file);
    if (includeFileDetails && product.unlimitedStock) product.downloadFile = publicFileDetails(file);
    for (const variant of product.variants ?? []) {
      variant.stockQty = 0;
      const variantFile = configured.get(`${product.id}/${variant.id}`);
      variant.unlimitedStock = variant.isActive !== false && Boolean(variantFile);
      if (includeFileDetails && variant.unlimitedStock) variant.downloadFile = publicFileDetails(variantFile);
    }
  }
}

function publicFileDetails({ filename, sizeBytes }) {
  const extension = extname(filename).slice(1);
  return { format: /^[a-z0-9]{1,12}$/i.test(extension) ? extension.toUpperCase() : null, sizeBytes };
}

async function listSandboxProducts(search) {
  const [rows] = await sequelize.query(`
    WITH ready_files AS (
      SELECT product.id, product.name, product.type, asset.filename,
        variant.id AS variant_id, variant.sku, variant.sort_order
      FROM products product
      JOIN digital_download_assets asset ON asset.product_id = product.id AND asset.active
      LEFT JOIN product_variants variant
        ON variant.id = asset.variant_id AND variant.product_id = product.id
        AND variant.is_active AND variant.deleted_at IS NULL AND variant.price > 0
      WHERE product.status = 'draft' AND product.is_enabled AND product.deleted_at IS NULL
        AND product.download_enabled AND product.requires_shipping = false
        AND (strpos(lower(product.name), lower($search)) > 0
          OR strpos(lower(COALESCE(product.sku, '')), lower($search)) > 0)
        AND ((product.type = 'variable' AND variant.id IS NOT NULL)
          OR (product.type = 'simple' AND asset.variant_id IS NULL AND product.price > 0
            AND NOT EXISTS (
              SELECT 1 FROM product_variants active_variant
              WHERE active_variant.product_id = product.id
                AND active_variant.is_active AND active_variant.deleted_at IS NULL
            )))
    ), matched_products AS (
      SELECT DISTINCT id, name, type FROM ready_files ORDER BY name, id LIMIT 50
    )
    SELECT product.id, product.name, product.type,
      MAX(file.filename) FILTER (WHERE file.variant_id IS NULL) AS filename,
      COALESCE(jsonb_agg(jsonb_build_object(
        'id', file.variant_id, 'label', COALESCE(options.label, NULLIF(file.sku, ''), file.filename),
        'filename', file.filename
      ) ORDER BY file.sort_order, file.variant_id) FILTER (WHERE file.variant_id IS NOT NULL), '[]') AS variants
    FROM matched_products product
    JOIN ready_files file ON file.id = product.id
    LEFT JOIN LATERAL (
      SELECT string_agg(attribute.name || ': ' || value.value, ', ' ORDER BY attribute.sort_order, attribute.name) AS label
      FROM variant_options choice
      JOIN attribute_templates attribute ON attribute.id = choice.attribute_id
      JOIN attribute_values value ON value.id = choice.value_id
      WHERE choice.variant_id = file.variant_id
    ) options ON true
    GROUP BY product.id, product.name, product.type
    ORDER BY product.name, product.id
  `, { bind: { search }, logging: false });
  return rows;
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

async function confirmationDownloads({ orderId, userId, guestSessionId, orderItemId }) {
  const owner = userId
    ? 'buyer_order.user_id = $ownerId'
    : 'buyer_order.user_id IS NULL AND buyer_order.guest_session_id = $ownerId';
  const [rows] = await sequelize.query(`
    SELECT item.id AS "orderItemId", item.snapshot_name AS "productName", asset.filename
      ${orderItemId ? ', asset.content' : ''}
    ${paidPurchaseQuery}
    AND buyer_order.id = $orderId AND ${owner}
    ${orderItemId ? 'AND item.id = $orderItemId' : ''}
    ORDER BY item.id
  `, {
    bind: { orderId, ownerId: userId || guestSessionId, ...(orderItemId ? { orderItemId } : {}) },
    logging: false,
  });
  return rows;
}

async function findGuestOrder(orderNumber, email) {
  const [[order]] = await sequelize.query(`
    SELECT buyer_order.id ${paidPurchaseQuery}
    AND buyer_order.user_id IS NULL AND buyer_order.order_number = $orderNumber
    AND lower(buyer_order.guest_email) = $email LIMIT 1
  `, { bind: { orderNumber, email }, logging: false });
  return order;
}

async function findGuestOrderBySession(orderId, guestSessionId) {
  const [[order]] = await sequelize.query(`
    SELECT buyer_order.id ${paidPurchaseQuery}
    AND buyer_order.id = $orderId AND buyer_order.user_id IS NULL
    AND buyer_order.guest_session_id = $guestSessionId
    AND NULLIF(trim(buyer_order.guest_email), '') IS NOT NULL
    LIMIT 1
  `, { bind: { orderId, guestSessionId }, logging: false });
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

async function queueEligibleDeliveries() {
  await sequelize.query(`
    INSERT INTO digital_download_deliveries (order_id)
    SELECT DISTINCT buyer_order.id
    ${paidPurchaseQuery}
    AND NOT EXISTS (
      SELECT 1 FROM digital_download_deliveries delivery
      WHERE delivery.order_id = buyer_order.id AND delivery.kind = 'ready'
    )
    ORDER BY buyer_order.id LIMIT 100
    ON CONFLICT (order_id, kind) DO NOTHING
  `, { logging: false });
}

async function findDeliveryRecipient(orderId, transaction) {
  const [[recipient]] = await sequelize.query(`
    SELECT buyer_order.order_number AS "orderNumber", buyer_order.user_id IS NULL AS "isGuest",
      CASE WHEN buyer_order.user_id IS NULL THEN buyer_order.guest_email
        ELSE (SELECT email FROM users WHERE id = buyer_order.user_id AND status = 'active') END AS email
    ${paidPurchaseQuery}
    AND buyer_order.id = $orderId LIMIT 1
  `, { bind: { orderId }, transaction, logging: false });
  return recipient;
}

async function hasEligibleOrderDownload(orderId) {
  const [rows] = await sequelize.query(`
    SELECT 1 ${paidPurchaseQuery} AND buyer_order.id = $orderId LIMIT 1
  `, { bind: { orderId }, logging: false });
  return rows.length > 0;
}

module.exports = {
  MAX_BYTES, uploadAsset, listCurrentAssets, findCheckoutAsset, markUnlimitedStock, validateDownloadProduct, recordPurchase,
  listSandboxProducts, listBuyerDownloads, getBuyerDownload, confirmationDownloads, reviewableRefunds, reviewRefund, findGuestOrder, findGuestOrderBySession, guestDownloads,
  queueEligibleDeliveries, findDeliveryRecipient, hasEligibleOrderDownload,
};
