'use strict';

const { sequelize, Review, Product, Order, OrderItem, User } = require('../index');
const logger = require('../../utils/logger');
const { Op } = require('sequelize');
const AppError = require('../../utils/AppError');
const AuditService = require('../audit/audit.service');
const { getPagination } = require('../../utils/pagination');
const { sanitizePlainText } = require('../../middleware/sanitize.middleware');
const SettingsService = require('../settings/settings.service');
const { ACTIONS, ENTITIES } = require('../../config/constants');
const ReviewImages = require('./reviewImage.service');

const refreshProductRating = async (productId, transaction) => {
  // Serialize rating snapshots across moderators, including different server workers.
  await Product.findByPk(productId, { attributes: ['id'], transaction, lock: true });
  const { avgRating, reviewCount } = await Review.findOne({
    where: { productId, status: 'approved' },
    attributes: [
      [sequelize.fn('AVG', sequelize.col('rating')), 'avgRating'],
      [sequelize.fn('COUNT', sequelize.col('id')), 'reviewCount'],
    ],
    raw: true,
    transaction,
  });
  const rating = {
    avgRating: avgRating === null ? null : Number(Number(avgRating).toFixed(2)),
    reviewCount: Number(reviewCount),
  };
  await Product.update(rating, { where: { id: productId }, transaction });
  return rating;
};

const findPublicProduct = async (slug, transaction) => {
  const product = await Product.findOne({ where: { slug, ...ReviewImages.publicProduct }, attributes: ['id'], transaction });
  if (!product) throw new AppError('NOT_FOUND', 404, 'Product not found');
  return product;
};

const findPurchase = (userId, productId, orderId, transaction) => Order.findOne({
  attributes: ['id'],
  where: {
    userId,
    ...(orderId && { id: orderId }),
    [Op.or]: [
      { orderShippingStatus: { [Op.in]: ['delivered', 'partially_delivered'] } },
      { status: 'closed' },
    ],
    status: { [Op.notIn]: ['cancelled', 'refunded'] },
    putBackStatus: { [Op.or]: [{ [Op.is]: null }, { [Op.notIn]: ['full_return'] }] },
  },
  include: [{ model: OrderItem, as: 'items', attributes: [], required: true, where: { productId } }],
  transaction,
});

const assertEligible = (features, purchase, existing) => {
  if (existing && existing.status !== 'rejected') {
    throw new AppError('DUPLICATE_ENTRY', 409, 'You have already reviewed this product');
  }
  if (features.requirePurchaseForReview && !purchase) {
    throw new AppError('FORBIDDEN', 403, 'You must purchase this product and have it delivered before leaving a review');
  }
};

const lockCustomer = (userId, transaction) => User.findByPk(userId, {
  attributes: ['id'], transaction, lock: true,
});

const getEligibility = async (userId, slug) => {
  const product = await findPublicProduct(slug);
  const [{ features }, purchase] = await Promise.all([
    SettingsService.getFeatures(),
    findPurchase(userId, product.id),
  ]);
  return {
    isVerifiedPurchase: Boolean(purchase),
    canSubmit: !features.requirePurchaseForReview || Boolean(purchase),
  };
};

const checkImageUpload = async (userId, slug) => {
  const product = await findPublicProduct(slug);
  const [{ features }, purchase, existing, policy] = await Promise.all([
    SettingsService.getFeatures(),
    findPurchase(userId, product.id),
    Review.findOne({ where: { userId, productId: product.id }, attributes: ['status'] }),
    ReviewImages.getPolicy(),
  ]);
  assertEligible(features, purchase, existing);
  if (!policy.enabled) throw new AppError('FORBIDDEN', 403, 'Review attachments are disabled');
  return { productId: product.id, policy };
};

const stageImage = async ({ id, userId, slug, file, policy }) => {
  const normalized = await ReviewImages.normalize(file, policy);
  const current = await checkImageUpload(userId, slug);
  return sequelize.transaction(async (transaction) => {
    await lockCustomer(userId, transaction);
    const existing = await Review.findOne({
      where: { userId, productId: current.productId }, attributes: ['status'], transaction,
    });
    if (existing && existing.status !== 'rejected') {
      throw new AppError('DUPLICATE_ENTRY', 409, 'You have already reviewed this product');
    }
    return ReviewImages.stage({ id, userId, file: normalized, ...current, transaction });
  });
};

const create = async (userId, slug, payload) => {
  const [{ features }, policy] = await Promise.all([
    SettingsService.getFeatures(),
    payload.imageIds?.length ? ReviewImages.getPolicy() : null,
  ]);

  const review = await sequelize.transaction(async (t) => {
    await lockCustomer(userId, t);
    const productId = (await findPublicProduct(slug, t)).id;
    const existing = await Review.findOne({ where: { userId, productId }, transaction: t, lock: true });
    const order = await findPurchase(userId, productId, payload.orderId, t);
    assertEligible(features, order, existing);
    if (existing) {
      await ReviewImages.retainReplaced(existing, t);
      await existing.destroy({ transaction: t });
    }

    const title = sanitizePlainText(payload.title);
    const body = sanitizePlainText(payload.body);
    if (!title?.trim() && !body?.trim()) {
      throw new AppError('VALIDATION_ERROR', 400, 'Enter a review title or body');
    }

    const created = await Review.create({
      userId,
      productId,
      orderId: order?.id || null,
      isVerifiedPurchase: Boolean(order),
      rating: payload.rating,
      title,
      body,
      status: 'pending' // waits admin moderation
    }, { transaction: t });
    await ReviewImages.attach(created, payload.imageIds, policy, t);
    return created;
  });

  // Audit log outside transaction

  try {
    if (AuditService && AuditService.log) {
      await AuditService.log({
        userId,
        action: ACTIONS.CREATE,
        entity: ENTITIES.REVIEW,
        entityId: review.id,
        details: { productId: review.productId, rating: payload.rating }
      });
    }
  } catch (err) {
    logger.error('Review audit log failed', {
      userId,
      action: ACTIONS.CREATE,
      entity: ENTITIES.REVIEW,
      entityId: review.id,
      error: err.message,
      stack: err.stack
    });
  }

  return review;
};

const list = async (slug, { page, limit, status, search, pendingImages }) => {
  let where = {};
  
  if (slug) {
    const product = await findPublicProduct(slug);
    where.productId = product.id;
  }

  const { limit: lmt, offset } = getPagination(page, limit);
  
  if (status) where.status = status;

  const include = [
    { model: User, attributes: slug ? ['firstName', 'lastName'] : ['id', 'firstName', 'lastName'] },
    { model: Product, attributes: ['id', 'name'] },
  ];

  if (search && !slug) {
    const searchEscaped = search.replace(/[%_]/g, '\\$&');
    const searchPattern = `%${searchEscaped}%`;
    where = {
      ...where,
      [Op.or]: [
        { title: { [Op.iLike]: searchPattern } },
        sequelize.where(
          sequelize.literal(`EXISTS (
            SELECT 1 FROM users AS u
            WHERE u.id = "Review"."user_id"
              AND (
                u.first_name ILIKE ${sequelize.escape(searchPattern)}
                OR u.last_name ILIKE ${sequelize.escape(searchPattern)}
                OR (u.first_name || ' ' || u.last_name) ILIKE ${sequelize.escape(searchPattern)}
              )
          )`),
          true
        ),
        sequelize.where(
          sequelize.literal(`EXISTS (
            SELECT 1 FROM products AS p
            WHERE p.id = "Review"."product_id"
              AND p.name ILIKE ${sequelize.escape(searchPattern)}
          )`),
          true
        ),
      ]
    };
  }

  if (!slug && pendingImages) {
    where[Op.and] = sequelize.literal(`EXISTS (
      SELECT 1 FROM review_images
      WHERE review_images.review_id = "Review"."id" AND review_images.status = 'pending'
        AND (review_images.expires_at IS NULL OR review_images.expires_at > NOW())
    )`);
  }

  const result = await Review.findAndCountAll({
    where,
    limit: lmt,
    offset,
    include,
    subQuery: false,
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    ...(slug && { attributes: ['id', 'rating', 'title', 'body', 'status', 'isVerifiedPurchase', 'createdAt'] }),
  });

  // If no slug, it's likely an admin list, so let's provide status counts
  let counts = {};
  if (!slug) {
    const countWhere = { ...where };
    delete countWhere.status;

    const statusCounts = await Review.findAll({
      where: countWhere,
      attributes: [
        [sequelize.col('Review.status'), 'status'],
        [sequelize.fn('COUNT', sequelize.fn('DISTINCT', sequelize.col('Review.id'))), 'count']
      ],
      group: [sequelize.col('Review.status')],
      raw: true
    });
    counts = statusCounts.reduce((acc, curr) => {
      acc[curr.status] = parseInt(curr.count, 10);
      return acc;
    }, { pending: 0, approved: 0, rejected: 0 });
    counts.total = Object.values(counts).reduce((a, b) => a + b, 0);
  }

  return {
    rows: slug && !(await ReviewImages.getPolicy()).enabled
      ? result.rows
      : await ReviewImages.withImages(result.rows, { publicOnly: Boolean(slug) }),
    count: result.count,
    counts
  };
};

const moderate = async (id, status, adminId) => {
  const beforeStatus = await sequelize.transaction(async (t) => {
    const review = await Review.findByPk(id, { transaction: t, lock: true });
    if (!review) throw new AppError('NOT_FOUND', 404, 'Review not found');

    const before = review.toJSON();
    await ReviewImages.updateReviewVisibility(review, status, t);
    await review.update({ status }, { transaction: t });

    if (status === 'approved' || before.status === 'approved') await refreshProductRating(review.productId, t);
    return before.status;
  });

  // Audit log outside transaction
  try {
    if (AuditService && AuditService.log) {
      await AuditService.log({
        userId: adminId,
        action: ACTIONS.UPDATE,
        entity: ENTITIES.REVIEW,
        entityId: id,
        changes: { before: beforeStatus, after: status }
      });
    }
  } catch (err) {
    logger.error('Review moderate audit log failed', {
      userId: adminId,
      action: ACTIONS.UPDATE,
      entity: ENTITIES.REVIEW,
      entityId: id,
      error: err.message,
      stack: err.stack
    });
  }

  return Review.findByPk(id);
};

const remove = async (id, actorId, { ownerSlug } = {}) => {
  const rating = await sequelize.transaction(async (t) => {
    const review = ownerSlug === undefined
      ? await Review.findByPk(id, { transaction: t, lock: true })
      : await Review.findOne({
        where: { id, userId: actorId, productId: (await findPublicProduct(ownerSlug, t)).id },
        transaction: t,
        lock: true,
      });
    if (!review) throw new AppError('NOT_FOUND', 404, 'Review not found');

    await review.destroy({ transaction: t });
    return review.status === 'approved' ? refreshProductRating(review.productId, t) : null;
  });

  // Audit log outside transaction
  try {
    if (AuditService && AuditService.log) {
      await AuditService.log({
        userId: actorId,
        action: ACTIONS.DELETE,
        entity: ENTITIES.REVIEW,
        entityId: id
      });
    }
  } catch (err) {
    logger.error('Review delete audit log failed', {
      userId: actorId,
      action: ACTIONS.DELETE,
      entity: ENTITIES.REVIEW,
      entityId: id,
      error: err.message,
      stack: err.stack
    });
  }
  return rating;
};

const getUserReviewForProduct = async (userId, slug) => {
  const product = await findPublicProduct(slug);
  const review = await Review.findOne({
    where: { userId, productId: product.id },
    include: [
      { model: User, attributes: ['id', 'firstName', 'lastName'] },
      { model: Product, attributes: ['id', 'name'] }
    ]
  });
  if (!review) return null;
  if (!(await ReviewImages.getPolicy()).enabled) return review;
  const [withImages] = await ReviewImages.withImages([review]);
  return withImages;
};

module.exports = {
  findPublicProduct,
  checkImageUpload,
  stageImage,
  getEligibility,
  create,
  list,
  moderate,
  remove,
  getUserReviewForProduct
};
