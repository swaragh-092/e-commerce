'use strict';

const { execFile } = require('node:child_process');
const sharp = require('sharp');
const { Op } = require('sequelize');
const { sequelize, ReviewImage, Review, Product } = require('../index');
const SettingsService = require('../settings/settings.service');
const AuditService = require('../audit/audit.service');
const AppError = require('../../utils/AppError');
const { DEFAULT_POLICY, VIDEO_TYPES, isVideo, MB, DAY } = require('./reviewImage.policy');

const publicProduct = { status: 'published', isEnabled: true };
const active = () => ({ [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }] });
const staged = (userId, productId) => ({ userId, productId, status: 'staged' });
const notFound = () => new AppError('NOT_FOUND', 404, 'Review image not found');
const metadata = ({ id, status, sourceType }) => ({ id, status, ...(isVideo(sourceType) && { kind: 'video' }) });
const getPolicy = async () => ({ ...DEFAULT_POLICY, ...await SettingsService.getByGroup('reviewMedia') });

function validateMediaPolicy(file, policy) {
  if (!policy.enabled) throw new AppError('FORBIDDEN', 403, 'Review attachments are disabled');
  const video = isVideo(file.sourceType);
  if (video && !policy.videosEnabled) throw new AppError('FORBIDDEN', 403, 'Review video uploads are disabled');
  const formats = video ? policy.videoFormats : policy.formats;
  const maxMb = video ? policy.maxVideoMb : policy.maxImageMb;
  if (!formats.includes(file.sourceType)) {
    throw new AppError('VALIDATION_ERROR', 400, 'This file format is not allowed');
  }
  if (file.sourceBytes > maxMb * MB) {
    throw new AppError('FILE_TOO_LARGE', 413, `Each ${video ? 'video' : 'photo'} must be at most ${maxMb} MB`);
  }
}

function checkCount(count, video, policy) {
  const limit = video ? policy.maxVideos : policy.maxImages;
  if (count > limit) {
    throw new AppError('VALIDATION_ERROR', 400, `You can attach up to ${limit} ${video ? 'videos' : 'photos'}`);
  }
}

function validateVideoTrack(buffer) {
  return new Promise((resolve, reject) => {
    const probe = execFile('ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'pipe', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height', '-of', 'json', '-i', 'pipe:0',
    ], { timeout: 8000, maxBuffer: 16 * 1024 }, (error, stdout) => {
      if (error?.code === 'ENOENT') {
        return reject(new AppError('SERVICE_UNAVAILABLE', 503, 'Video uploads are temporarily unavailable'));
      }
      if (!error) {
        try {
          const [track] = JSON.parse(stdout).streams;
          if (track?.codec_name && track.width > 0 && track.height > 0) return resolve();
        } catch {
          // Reject invalid or incomplete probe output.
        }
      }
      return reject(new AppError('VALIDATION_ERROR', 400, 'Upload a video with a readable video track'));
    });
    // The probe can finish or reject malformed data before consuming the whole input.
    probe.stdin.on('error', () => {});
    probe.stdin.end(buffer);
  });
}

async function normalize(file, policy) {
  if (!file) throw new AppError('VALIDATION_ERROR', 400, 'Choose a photo or video to upload');
  const source = { sourceType: file.mimetype, sourceBytes: file.size };
  validateMediaPolicy(source, policy);

  const { fileTypeFromBuffer } = await import('file-type');
  try {
    const detected = await fileTypeFromBuffer(file.buffer);
    if (detected?.mime !== source.sourceType) throw new Error('File type does not match');
    // Videos use the existing attachment storage and have no generated thumbnail.
    if (isVideo(source.sourceType)) {
      await validateVideoTrack(file.buffer);
      return { ...source, image: file.buffer, thumbnail: Buffer.alloc(0) };
    }
    const input = sharp(file.buffer, { limitInputPixels: 40_000_000, failOn: 'warning' }).rotate();
    // Re-encoding keeps only pixels and strips embedded metadata.
    const image = await input.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    const thumbnail = await sharp(image).resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return { ...source, image, thumbnail };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('VALIDATION_ERROR', 400, isVideo(source.sourceType)
      ? 'Upload a valid MP4 or WebM video' : 'Upload a valid JPEG, PNG, or WebP image');
  }
}

async function stage({ id, userId, productId, file, policy, transaction }) {
  const where = { ...staged(userId, productId), ...active() };
  const existing = await ReviewImage.findOne({ where: { ...where, id }, transaction });
  if (existing) return metadata(existing);
  validateMediaPolicy(file, policy);
  const video = isVideo(file.sourceType);
  const count = await ReviewImage.count({
    where: { ...where, sourceType: { [video ? Op.in : Op.notIn]: VIDEO_TYPES } }, transaction,
  });
  checkCount(count + 1, video, policy);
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
  const rows = await ReviewImage.findAll({
    where: { id: ids, ...staged(review.userId, review.productId), ...active() }, transaction, lock: true,
  });
  if (rows.length !== ids.length) {
    throw new AppError('VALIDATION_ERROR', 400, 'One or more review attachments are unavailable. Refresh your uploads and try again.');
  }
  const videoCount = rows.filter((row) => isVideo(row.sourceType)).length;
  checkCount(videoCount, true, policy);
  checkCount(rows.length - videoCount, false, policy);
  for (const row of rows) {
    validateMediaPolicy(row, policy);
    await row.update({ reviewId: review.id, status: 'pending', position: ids.indexOf(row.id), expiresAt: null }, { transaction });
  }
}

async function withImages(reviews, { publicOnly = false } = {}) {
  if (!reviews.length) return [];
  const rows = await ReviewImage.findAll({
    attributes: ['id', 'status', 'reviewId', 'sourceType'],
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

async function read({ id, slug, reviewId, userId, audience, size, selectRange }) {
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

  if (selectRange && field === 'image') {
    const imageColumn = sequelize.col('ReviewImage.image');
    const metadata = await ReviewImage.unscoped().findOne({
      attributes: ['sourceType', [sequelize.fn('octet_length', imageColumn), 'byteLength']],
      where, include,
    });
    if (!metadata) throw notFound();
    if (isVideo(metadata.sourceType)) {
      const length = metadata.get('byteLength');
      const range = selectRange(length);
      if (range === -1) return { type: metadata.sourceType, length, unsatisfiable: true };
      if (range?.type === 'bytes' && range.length === 1) {
        const [{ start, end }] = range;
        const chunk = await ReviewImage.unscoped().findOne({
          attributes: [[sequelize.fn('substr', imageColumn, start + 1, end - start + 1), 'chunk']],
          where, include,
        });
        if (!chunk) throw notFound();
        return { bytes: chunk.get('chunk'), type: metadata.sourceType, length, start, end };
      }
    }
  }

  const row = await ReviewImage.unscoped().findOne({ attributes: [field, 'sourceType'], where, include });
  if (!row || (field === 'thumbnail' && isVideo(row.sourceType))) throw notFound();
  return { bytes: row[field], type: isVideo(row.sourceType) ? row.sourceType : 'image/webp' };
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
