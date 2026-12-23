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
const { isGuestSessionId } = require('../../utils/guestSession');
const { getPolicy, savePolicy } = require('./downloadSettings');
const { auditLog } = require('../audit/audit.middleware');
const AppError = require('../../utils/AppError');
const {
  MAX_BYTES, uploadAsset, listCurrentAssets, listBuyerDownloads, getBuyerDownload, confirmationDownloads, reviewableRefunds, reviewRefund,
  findGuestOrder, findGuestOrderBySession, guestDownloads, listSandboxProducts,
} = require('./digitalDownload.service');
const { issueTicket, verifyTicket, guestSubject } = require('./downloadTicket');
const { recordDispute, listDisputes } = require('./downloadDispute');
const { getDeliveryStatus, queueGuestLink, queueStaffDelivery } = require('./downloadDelivery');
const { Order } = require('../index');

// Multer rejects on reaching its limit. The service accepts exactly MAX_BYTES.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES + 1, files: 1, fields: 1, parts: 3 } });
const limit = createLimiter(5, 60, 'Too many digital file uploads.', { prefix: 'digital-download-upload' });
const buyerLimit = createLimiter(60, 60, 'Too many download requests.', { prefix: 'digital-download-buyer' });
const policyAccess = (...keys) => async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const policy = await getPolicy();
    if (keys.some((key) => !policy[key])) throw new AppError('NOT_FOUND', 404, 'Not found.');
    next();
  } catch (error) {
    next(error);
  }
};

router.get('/settings', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_MANAGE), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    return success(res, {
      ...await getPolicy(),
      sandboxEnabled: process.env.DIGITAL_DOWNLOAD_SANDBOX === 'true',
    });
  } catch (error) { next(error); }
});

router.put('/settings', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_MANAGE),
  validate(Joi.object({
    assetSetup: Joi.boolean().required(),
    buyerAccess: Joi.boolean().required(),
    checkout: Joi.boolean().required(),
    autoEmail: Joi.boolean().required(),
  })), auditLog('Setting'), async (req, res, next) => {
    try {
      return success(res, await savePolicy(req.validated, req.user.id));
    } catch (error) { next(error); }
  },
);

const buyerAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ACCOUNT_SELF),
  buyerLimit,
  policyAccess('buyerAccess'),
];
const orderItemParams = validate(Joi.object({ orderItemId: Joi.string().uuid().required() }), 'params');
const refundReviewAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ORDERS_REFUND),
  buyerLimit,
  policyAccess('buyerAccess'),
];
const uuid = Joi.string().uuid().required();

const sandboxAccess = [authenticate,
  authorizePermissions(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.CHECKOUT_SELF),
  featureGate('checkout'),
  async (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store');
      const policy = await getPolicy();
      if (process.env.DIGITAL_DOWNLOAD_SANDBOX !== 'true' || policy.checkout || !policy.buyerAccess) {
        throw new AppError('DIGITAL_SANDBOX_UNAVAILABLE', 403, 'Enable server sandbox testing and buyer access, and keep new digital sales off.');
      }
      next();
    } catch (error) { next(error); }
  },
];

router.get('/sandbox/products', ...sandboxAccess, buyerLimit,
  validate(Joi.object({ search: Joi.string().trim().allow('').max(255).default('') }), 'query'),
  async (req, res, next) => {
    try {
      return success(res, await listSandboxProducts(req.query.search));
    } catch (error) { next(error); }
  },
);

router.post('/sandbox/orders', ...sandboxAccess, limit,
  validate(Joi.object({
    productId: uuid,
    variantId: Joi.string().uuid(),
    billingState: Joi.string().trim().min(1).max(100).required(),
  })),
  async (req, res, next) => {
    try {
      await require('../payment/payment.service').getRazorpayClient(true);
      const { productId, variantId, billingState } = req.validated;
      const { order } = await require('../order/order.service').placeOrder(req.user.id, {
        billingState, paymentMethod: 'razorpay', buyNowItem: { productId, variantId, quantity: 1 },
      }, { sandboxDownload: true });
      return success(res, { orderId: order.id }, 'Sandbox order created.', 201);
    } catch (error) {
      next(error);
    }
  },
);
const staffDeliveryAccess = [
  authenticate,
  authorizePermissions(PERMISSIONS.ORDERS_UPDATE_STATUS),
  buyerLimit,
  policyAccess('buyerAccess'),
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
  policyAccess('buyerAccess'),
  buyerLimit,
];
const guestRequestLimit = createLimiter(5, 300, 'Too many download link requests.', { prefix: 'digital-download-guest-request' });
const guestTicket = Joi.object({
  orderId: uuid,
  expiresAt: Joi.number().integer().required(),
  ticket: Joi.string().hex().length(64).required(),
});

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
    if (order) await queueGuestLink(order.id);
    return success(res, { message: 'If downloads are available, look for an email with your link. Check your spam folder or contact support if it doesn’t arrive.' });
  } catch (error) {
    next(error);
  }
});

router.post('/guest/orders/:orderId/request', ...guestAccess, guestRequestLimit,
  validate(Joi.object({ orderId: uuid }), 'params'),
  async (req, res, next) => {
    try {
      const sessionId = req.get('X-Session-Id') || req.cookies?.sessionId;
      const order = isGuestSessionId(sessionId)
        ? await findGuestOrderBySession(req.params.orderId, sessionId)
        : null;
      if (!order) throw new AppError('NOT_FOUND', 404, 'Request a new link from Guest downloads.');
      await queueGuestLink(order.id);
      return success(res, { message: 'Download link requested. Check the email you used at checkout.' }, 'Request accepted', 202);
    } catch (error) { next(error); }
  },
);

function confirmDownload(isGuest, includeContent = false) {
  return async (req, res, next) => {
    try {
      const { orderId, orderItemId } = req.params;
      const guestSessionId = isGuest ? req.get('X-Session-Id') || req.cookies?.sessionId : null;
      if (isGuest && !isGuestSessionId(guestSessionId)) {
        throw new AppError('NOT_FOUND', 404, 'Download not found.');
      }
      const files = await confirmationDownloads({
        orderId, orderItemId, guestSessionId, userId: isGuest ? null : req.user.id,
      });
      if (!files.length) throw new AppError('NOT_FOUND', 404, 'Download not found.');
      return includeContent ? sendFile(res, files[0]) : success(res, files);
    } catch (error) { next(error); }
  };
}

const confirmationOrder = validate(Joi.object({ orderId: uuid }), 'params');
const confirmationItem = validate(Joi.object({ orderId: uuid, orderItemId: uuid }), 'params');

const guestPaymentAccess = [
  policyAccess('buyerAccess', 'checkout'), featureGate('guestCheckout'), featureGate('payments'),
  createLimiter(15, 30, 'Too many guest payment attempts.', { prefix: 'digital-download-payment' }),
  confirmationOrder,
];
const handleGuestPayment = (verify) => async (req, res, next) => {
  try {
    const sessionId = req.get('X-Session-Id') || req.cookies?.sessionId;
    const result = await require('../payment/payment.service').guestDownloadPayment(
      req.params.orderId, sessionId, verify ? (req.validated || {}) : null,
    );
    return success(res, result);
  } catch (error) { next(error); }
};
router.post('/guest/orders/:orderId/payment', ...guestPaymentAccess, handleGuestPayment(false));
router.post('/guest/orders/:orderId/verify', ...guestPaymentAccess,
  validate(require('../payment/payment.validation').verifyPaymentSchema), handleGuestPayment(true));

router.get('/buyer/orders/:orderId/files', ...buyerAccess, confirmationOrder, confirmDownload(false));
router.post('/buyer/orders/:orderId/files/:orderItemId', ...buyerAccess, confirmationItem, confirmDownload(false, true));
router.get('/guest/orders/:orderId/files', ...guestAccess, confirmationOrder, confirmDownload(true));
router.post('/guest/orders/:orderId/files/:orderItemId', ...guestAccess, confirmationItem, confirmDownload(true, true));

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
  policyAccess('assetSetup'),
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
  (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      return next(new AppError('DIGITAL_FILE_MULTIPART_REQUIRED', 415, 'The request did not include a file upload. Select the file again and retry.'));
    }
    return upload.single('file')(req, res, (error) => {
      if (error?.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('DIGITAL_FILE_TOO_LARGE', 413, 'This file exceeds the 20 MB limit. Choose a smaller file.'));
      }
      if (error instanceof multer.MulterError) {
        return next(new AppError('DIGITAL_FILE_INVALID', 400, 'Upload one file at a time.'));
      }
      return next(error);
    });
  },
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
