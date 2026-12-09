'use strict';

const router = require('express').Router();
const multer = require('multer');
const Joi = require('joi');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { featureGate } = require('../../middleware/featureGate.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { createLimiter } = require('../../middleware/rateLimiter.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const { success } = require('../../utils/response');
const AppError = require('../../utils/AppError');
const {
  MAX_BYTES, uploadAsset, listCurrentAssets, listBuyerDownloads, getBuyerDownload, reviewableRefunds, reviewRefund,
  findGuestOrder, guestDownloads,
} = require('./digitalDownload.service');
const { issueTicket, verifyTicket } = require('./downloadTicket');
const { recordDispute, listDisputes } = require('./downloadDispute');
const { getDeliveryStatus, queueStaffDelivery } = require('./downloadDelivery');
const { getClientBaseUrl } = require('../auth/authRedirects');
const emailChannel = require('../notification/channels/email.channel');
const { Order } = require('../index');
const logger = require('../../utils/logger');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 1, parts: 3 } });
const limit = createLimiter(5, 60, 'Too many digital file uploads.', { prefix: 'digital-download-upload' });
const buyerLimit = createLimiter(60, 60, 'Too many download requests.', { prefix: 'digital-download-buyer' });
const buyerAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ACCOUNT_SELF),
  buyerLimit,
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (process.env.DIGITAL_DOWNLOAD_BUYER_ACCESS !== 'true') return next(new AppError('NOT_FOUND', 404, 'Not found.'));
    next();
  },
];
const orderItemParams = validate(Joi.object({ orderItemId: Joi.string().uuid().required() }), 'params');
const refundReviewAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ORDERS_REFUND),
  buyerLimit,
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (process.env.DIGITAL_DOWNLOAD_BUYER_ACCESS !== 'true') return next(new AppError('NOT_FOUND', 404, 'Not found.'));
    next();
  },
];
const uuid = Joi.string().uuid().required();
const staffDeliveryAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ORDERS_UPDATE_STATUS),
  buyerLimit,
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (process.env.DIGITAL_DOWNLOAD_BUYER_ACCESS !== 'true' || process.env.DIGITAL_DOWNLOAD_AUTO_EMAIL !== 'true') {
      return next(new AppError('NOT_FOUND', 404, 'Not found.'));
    }
    next();
  },
  validate(Joi.object({ orderId: uuid }), 'params'),
];

router.get('/orders/:orderId/delivery', ...staffDeliveryAccess, async (req, res, next) => {
  try {
    return success(res, await getDeliveryStatus(req.params.orderId));
  } catch (error) {
    next(error);
  }
});

router.post('/orders/:orderId/delivery', ...staffDeliveryAccess, async (req, res, next) => {
  try {
    return success(res, await queueStaffDelivery(req.params.orderId, req.user.id), 'Download email queued.', 202);
  } catch (error) {
    next(error);
  }
});
const guestAccess = [
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (process.env.DIGITAL_DOWNLOAD_BUYER_ACCESS !== 'true') return next(new AppError('NOT_FOUND', 404, 'Not found.'));
    next();
  },
  buyerLimit,
];
const guestRequestLimit = createLimiter(5, 300, 'Too many download link requests.', { prefix: 'digital-download-guest-request' });
const guestTicket = Joi.object({
  orderId: uuid,
  expiresAt: Joi.number().integer().required(),
  ticket: Joi.string().hex().length(64).required(),
});
const guestSubject = (email) => `guest-download:${email}`;

async function verifiedGuestEmail({ orderId, expiresAt, ticket }) {
  const order = await Order.findByPk(orderId, { attributes: ['guestEmail', 'userId'] });
  const email = order?.guestEmail?.trim().toLowerCase();
  if (!email || order.userId || !verifyTicket(guestSubject(email), orderId, expiresAt, ticket)) {
    throw new AppError('DIGITAL_TICKET_INVALID', 403, 'Request a new download link.');
  }
  return email;
}

function sendFile(res, asset) {
  res.attachment(asset.filename);
  res.set('Content-Type', 'application/octet-stream');
  res.set('X-Content-Type-Options', 'nosniff');
  return res.send(asset.content);
}

router.post('/guest/request', ...guestAccess, guestRequestLimit, validate(Joi.object({
  orderNumber: Joi.string().trim().uppercase().max(64).required(),
  email: Joi.string().trim().lowercase().email().max(255).required(),
})), async (req, res, next) => {
  try {
    const { orderNumber, email } = req.validated;
    const order = await findGuestOrder(orderNumber, email);
    if (order) {
      const { expiresAt, ticket } = issueTicket(guestSubject(email), order.id);
      const url = `${getClientBaseUrl()}/downloads#${order.id}/${expiresAt}/${ticket}`;
      try {
        await emailChannel.send({
          to: email,
          subject: 'Access your purchased downloads',
          text: `Open this link within five minutes to access your files: ${url}`,
          confidential: true,
        });
      } catch {
        logger.warn('Guest download access email could not be sent', { orderId: order.id });
      }
    }
    return success(res, { message: 'If the order has available downloads, we’ll send a link to the email on the order.' });
  } catch (error) {
    next(error);
  }
});

router.post('/guest/files', ...guestAccess, validate(guestTicket), async (req, res, next) => {
  try {
    return success(res, await guestDownloads(req.validated.orderId, await verifiedGuestEmail(req.validated)));
  } catch (error) {
    next(error);
  }
});

router.post('/guest/files/:orderItemId', ...guestAccess, orderItemParams, validate(guestTicket), async (req, res, next) => {
  try {
    const [asset] = await guestDownloads(req.validated.orderId, await verifiedGuestEmail(req.validated), req.params.orderItemId);
    if (!asset) throw new AppError('NOT_FOUND', 404, 'Download not found.');
    return sendFile(res, asset);
  } catch (error) {
    next(error);
  }
});

router.get('/orders/:orderId/disputes', ...refundReviewAccess,
  validate(Joi.object({ orderId: uuid }), 'params'),
  async (req, res, next) => {
    try {
      return success(res, await listDisputes(req.params.orderId));
    } catch (error) {
      next(error);
    }
  },
);

router.post('/orders/:orderId/disputes', ...refundReviewAccess,
  validate(Joi.object({ orderId: uuid }), 'params'),
  validate(Joi.object({
    reference: Joi.string().trim().max(150).required(),
    status: Joi.string().valid('open', 'won', 'lost').required(),
    reason: Joi.string().trim().min(3).max(500).required(),
  })),
  async (req, res, next) => {
    try {
      return success(res, await recordDispute({
        ...req.validated, paymentWhere: { orderId: req.params.orderId }, actorId: req.user.id,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get('/orders/:orderId/refund-reviews', ...refundReviewAccess,
  validate(Joi.object({ orderId: uuid }), 'params'),
  async (req, res, next) => {
    try {
      return success(res, await reviewableRefunds(req.params.orderId));
    } catch (error) {
      next(error);
    }
  },
);

router.post('/orders/:orderId/refund-reviews/:refundId', ...refundReviewAccess,
  validate(Joi.object({ orderId: uuid, refundId: uuid }), 'params'),
  validate(Joi.object({
    reason: Joi.string().trim().min(3).max(500).required(),
    items: Joi.array().items(Joi.object({
      orderItemId: uuid,
      quantity: Joi.number().integer().min(1).max(2147483647).required(),
    })).unique('orderItemId').max(100).required(),
  })),
  async (req, res, next) => {
    try {
      return success(res, await reviewRefund({ ...req.params, ...req.validated, actorId: req.user.id }));
    } catch (error) {
      next(error);
    }
  },
);

router.get('/me', ...buyerAccess,
  validate(Joi.object({ offset: Joi.number().integer().min(0).max(100000).default(0) }), 'query'),
  async (req, res, next) => {
    try {
      return success(res, await listBuyerDownloads(req.user.id, req.query.offset));
    } catch (error) {
      next(error);
    }
  },
);

router.post('/me/:orderItemId/ticket', ...buyerAccess, orderItemParams, async (req, res, next) => {
  try {
    await getBuyerDownload(req.user.id, req.params.orderItemId);
    return success(res, issueTicket(req.user.id, req.params.orderItemId));
  } catch (error) {
    next(error);
  }
});

router.post('/me/:orderItemId/download', ...buyerAccess, orderItemParams,
  validate(Joi.object({ expiresAt: Joi.number().integer().required(), ticket: Joi.string().hex().length(64).required() })),
  async (req, res, next) => {
    try {
      const { orderItemId } = req.params;
      const { expiresAt, ticket } = req.validated;
      if (!verifyTicket(req.user.id, orderItemId, expiresAt, ticket)) {
        throw new AppError('DIGITAL_TICKET_INVALID', 403, 'Request a new download link.');
      }
      const asset = await getBuyerDownload(req.user.id, orderItemId, true);
      return sendFile(res, asset);
    } catch (error) {
      next(error);
    }
  },
);

const setupAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE, PERMISSIONS.MEDIA_UPLOAD),
  featureGate('pricing'),
  (req, res, next) => {
    if (process.env.DIGITAL_DOWNLOAD_ASSET_SETUP !== 'true') return next(new AppError('NOT_FOUND', 404, 'Not found.'));
    next();
  },
  limit,
  validate(Joi.object({ productId: Joi.string().uuid().required() }), 'params'),
];

router.get('/products/:productId/assets', ...setupAccess, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    return success(res, await listCurrentAssets(req.params.productId));
  } catch (error) {
    next(error);
  }
});

router.post('/products/:productId/assets', ...setupAccess,
  (req, res, next) => upload.single('file')(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      return next(new AppError('DIGITAL_FILE_INVALID', 400, 'Upload one file up to 20 MB.'));
    }
    next(error);
  }),
  validate(Joi.object({ variantId: Joi.string().uuid() })),
  async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      return success(res, await uploadAsset({
        productId: req.params.productId,
        variantId: req.validated.variantId,
        file: req.file,
        userId: req.user.id,
      }));
    } catch (error) {
      next(error);
    }
  },
);

module.exports = router;
