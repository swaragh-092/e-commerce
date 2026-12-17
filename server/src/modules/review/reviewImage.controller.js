'use strict';

const ReviewImages = require('./reviewImage.service');
const ReviewService = require('./review.service');
const { success } = require('../../utils/response');
const AppError = require('../../utils/AppError');
const { reviewImageUpload } = require('../../middleware/upload.middleware');
const { MAX_VIDEO_MB, isVideo } = require('./reviewImage.policy');

const handle = (action) => async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try { await action(req, res); } catch (error) { next(error); }
};

const preflight = async (req, res, next) => {
  try {
    req.reviewImagePolicy = (await ReviewService.checkImageUpload(req.user.id, req.params.slug)).policy;
    next();
  } catch (error) {
    next(error);
  }
};

const singleImage = reviewImageUpload.single('file');
const parseUpload = (req, res, next) => singleImage(req, res, (error) => {
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return next(new AppError('FILE_TOO_LARGE', 413, `Each attachment must be at most ${MAX_VIDEO_MB} MB`));
  }
  if (error?.name === 'MulterError') {
    return next(new AppError('VALIDATION_ERROR', 400, 'Upload one attachment per request'));
  }
  return next(error);
});

const list = handle(async (req, res) => {
  const product = await ReviewService.findPublicProduct(req.params.slug);
  return success(res, await ReviewImages.listStaged(req.user.id, product.id));
});

const upload = handle(async (req, res) => success(res, await ReviewService.stageImage({
  id: req.params.imageId, userId: req.user.id, slug: req.params.slug, file: req.file, policy: req.reviewImagePolicy,
}), 'Review attachment uploaded', 201));

const discard = handle(async (req, res) => {
  const product = await ReviewService.findPublicProduct(req.params.slug);
  await ReviewImages.discard(req.params.imageId, req.user.id, product.id);
  res.status(204).end();
});

const read = (audience) => handle(async (req, res) => {
  if (audience !== 'staff' && !(await ReviewImages.getPolicy()).enabled) {
    throw new AppError('NOT_FOUND', 404, 'Review image not found');
  }
  const { bytes, type, length, start, end, unsatisfiable } = await ReviewImages.read({
    id: req.params.imageId, slug: req.params.slug, reviewId: req.params.id, userId: req.user?.id,
    audience, size: req.query.size,
    selectRange: req.get('Range') ? (length) => req.range(length, { combine: true }) : undefined,
  });
  res.set({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  if (isVideo(type)) {
    res.set('Accept-Ranges', 'bytes');
    if (unsatisfiable) return res.set('Content-Range', `bytes */${length}`).status(416).end();
    if (start !== undefined) return res.set('Content-Range', `bytes ${start}-${end}/${length}`).status(206).send(bytes);
  }
  return res.send(bytes);
});

const moderate = handle(async (req, res) => success(res, await ReviewImages.moderate({
  reviewId: req.params.id, id: req.params.imageId, status: req.validated.status, userId: req.user.id,
})));

const eligibility = handle(async (req, res) => success(res, await ReviewService.getEligibility(req.user.id, req.params.slug)));

module.exports = { preflight, parseUpload, list, upload, discard, read, moderate, eligibility };
