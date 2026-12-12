'use strict';

const sharp = require('sharp');
const { Op } = require('sequelize');
const { sequelize, ReviewImage, Review, Product } = require('../index');
const SettingsService = require('../settings/settings.service');
const AuditService = require('../audit/audit.service');
const AppError = require('../../utils/AppError');
const { DEFAULT_POLICY, MB, DAY } = require('./reviewImage.policy');

const publicProduct = { status: 'published', isEnabled: true };
const active = () => ({ [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }] });
const staged = (userId, productId) => ({ userId, productId, status: 'staged' });
const notFound = () => new AppError('NOT_FOUND', 404, 'Review image not found');
const metadata = ({ id, status }) => ({ id, status });
const getPolicy = async () => ({ ...DEFAULT_POLICY, ...await SettingsService.getByGroup('reviewMedia') });

function validateImagePolicy(file, policy) {
  if (!policy.enabled) throw new AppError('FORBIDDEN', 403, 'Review images are disabled');
  if (!policy.formats.includes(file.sourceType)) {
    throw new AppError('VALIDATION_ERROR', 400, 'This image format is not allowed');
  }
  if (file.sourceBytes > policy.maxImageMb * MB) {
    throw new AppError('FILE_TOO_LARGE', 413, `Each image must be at most ${policy.maxImageMb} MB`);
  }
}

async function normalize(file, policy) {
  if (!file) throw new AppError('VALIDATION_ERROR', 400, 'Choose an image to upload');
  const source = { sourceType: file.mimetype, sourceBytes: file.size };
  validateImagePolicy(source, policy);

  const { fileTypeFromBuffer } = await import('file-type');
  try {
    const detected = await fileTypeFromBuffer(file.buffer);
    if (detected?.mime !== source.sourceType) throw new Error('Image type does not match');
    const input = sharp(file.buffer, { limitInputPixels: 40_000_000, failOn: 'warning' }).rotate();
    // Re-encoding keeps only pixels and strips embedded metadata.
    const image = await input.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    const thumbnail = await sharp(image).resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return { ...source, image, thumbnail };
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'Upload a valid JPEG, PNG, or WebP image');
  }
}

async function stage({ id, userId, productId, file, policy, transaction }) {
  const where = { ...staged(userId, productId), ...active() };
  const existing = await ReviewImage.findOne({ where: { ...where, id }, transaction });
  if (existing) return metadata(existing);
  if (await ReviewImage.count({ where, transaction }) >= policy.maxImages) {
    throw new AppError('VALIDATION_ERROR', 400, `You can attach up to ${policy.maxImages} images`);
  }
  validateImagePolicy(file, policy);
  await ReviewImage.destroy({
    where: { ...staged(userId, productId), id, expiresAt: { [Op.lte]: new Date() } }, transaction,
  });
  const row = await ReviewImage.create({
    ...file, id, ...staged(userId, productId), expiresAt: new Date(Date.now() + DAY),
  }, { transaction });
  return metadata(row);
}

async function listStaged(userId, productId) {
  const rows = await ReviewImage.findAll({
    where: { ...staged(userId, productId), ...active() },
    order: [['createdAt', 'ASC'], ['id', 'ASC']],
  });
  return rows.map(metadata);
}

const discard = (id, userId, productId) => ReviewImage.destroy({
  where: { id, ...staged(userId, productId) },
});

async function attach(review, ids, policy, transaction) {
  if (!ids?.length) return;
  if (ids.length > policy.maxImages) {
    throw new AppError('VALIDATION_ERROR', 400, `You can attach up to ${policy.maxImages} images`);
  }
  const rows = await ReviewImage.findAll({
    where: { id: ids, ...staged(review.userId, review.productId), ...active() }, transaction, lock: true,
  });
  if (rows.length !== ids.length) {
    throw new AppError('VALIDATION_ERROR', 400, 'One or more review images are unavailable. Refresh your uploads and try again.');
  }
  for (const row of rows) {
    validateImagePolicy(row, policy);
    await row.update({ reviewId: review.id, status: 'pending', position: ids.indexOf(row.id), expiresAt: null }, { transaction });
  }
}

async function withImages(reviews, { publicOnly = false } = {}) {
  if (!reviews.length) return [];
  const rows = await ReviewImage.findAll({
    attributes: ['id', 'status', 'reviewId'],
    where: { reviewId: reviews.map(review => review.id), ...active(), ...(publicOnly && { status: 'approved' }) },
    order: [['position', 'ASC'], ['id', 'ASC']],
  });
  const imagesByReview = new Map();
  for (const row of rows) {
    if (!imagesByReview.has(row.reviewId)) imagesByReview.set(row.reviewId, []);
    imagesByReview.get(row.reviewId).push(metadata(row));
  }
  return reviews.map(review => ({ ...review.toJSON(), images: imagesByReview.get(review.id) || [] }));
}

async function read({ id, slug, reviewId, userId, audience, size }) {
  const field = size === 'thumbnail' ? 'thumbnail' : 'image';
  const where = { id, ...active() };
  const include = [];
  if (audience === 'staff') {
    where.reviewId = reviewId;
  } else {
    include.push({ model: Product, attributes: [], where: { slug, ...publicProduct } });
    if (audience === 'public') {
      where.status = 'approved';
      include.push({ model: Review, attributes: [], where: { status: 'approved' } });
    } else {
      where.userId = userId;
      where[Op.and] = {
        [Op.or]: [
          { status: 'staged', reviewId: null },
          { status: { [Op.in]: ['pending', 'approved'] }, '$Review.status$': { [Op.in]: ['pending', 'approved'] } },
        ],
      };
      include.push({ model: Review, attributes: [], required: false });
    }
  }

  const row = await ReviewImage.unscoped().findOne({ attributes: [field], where, include });
  if (!row) throw notFound();
  return row[field];
}

async function updateReviewVisibility(review, status, transaction) {
  const where = { reviewId: review.id };
  if (status === 'rejected') {
    await ReviewImage.update({ expiresAt: new Date(Date.now() + 30 * DAY) }, {
      where: { ...where, expiresAt: null }, transaction,
    });
  } else if (review.status === 'rejected') {
    await ReviewImage.update({ expiresAt: null }, {
      where: { ...where, status: { [Op.ne]: 'rejected' }, expiresAt: { [Op.gt]: new Date() } }, transaction,
    });
  }
}

async function retainReplaced(review, transaction) {
  await ReviewImage.update({ reviewId: null, status: 'rejected' }, {
    where: { reviewId: review.id }, transaction,
  });
}

async function moderate({ reviewId, id, status, userId }) {
  const { image, before } = await sequelize.transaction(async (transaction) => {
    const review = await Review.findByPk(reviewId, { transaction, lock: true });
    if (!review) throw notFound();
    const image = await ReviewImage.findOne({ where: { id, reviewId, ...active() }, transaction, lock: true });
    if (!image) throw notFound();
    const before = image.status;
    if (before !== status) {
      const expiresAt = status === 'rejected' ? new Date(Date.now() + 30 * DAY)
        : review.status === 'rejected' ? image.expiresAt : null;
      await image.update({ status, expiresAt }, { transaction });
    }
    return { image, before };
  });
  if (before !== status) {
    await AuditService.log({
      userId, action: 'UPDATE', entity: 'Review', entityId: reviewId,
      changes: { imageId: id, before, after: status },
    });
  }
  return metadata(image);
}

const purgeExpired = () => ReviewImage.destroy({ where: { expiresAt: { [Op.lte]: new Date() } } });

module.exports = {
  publicProduct, getPolicy, normalize, stage, listStaged, discard, attach, withImages, read,
  updateReviewVisibility, retainReplaced, moderate, purgeExpired,
};
