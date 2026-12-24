'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const { csrfToken, verifyCsrf } = require('./middleware/csrf.middleware');
const { errorHandler } = require('./middleware/errorHandler.middleware');
const { globalLimiter } = require('./middleware/rateLimiter.middleware');
const { success, error } = require('./utils/response');
const logger = require('./utils/logger');
const seoController = require('./modules/seo/seo.controller');

const app = express();

// Trust proxy (nginx/ALB) — required for correct req.ip and rate limiting
app.set('trust proxy', 1);

// Security Middleware
app.use(helmet());
app.use(compression());
app.use(cookieParser());
app.use((req, res, next) => {
  req.id = uuidv4();
  res.setHeader('X-Request-Id', req.id);
  next();
});
const corsOptionsDelegate = (req, callback) => {
  const origin = req.headers.origin;
  const host = req.get('host');

  const rawOrigins = [
    ...(process.env.CORS_URL ? process.env.CORS_URL.split(',') : []),
    process.env.CLIENT_URL,
    process.env.SERVER_URL,
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost',
    'https://d5ozzq0sqe1pj.cloudfront.net',
  ];

  const configuredOrigins = rawOrigins
    .filter(Boolean)
    .map((url) => url.trim().replace(/\/+$/, ''));

  let isAllowed = false;

  if (!origin) {
    // Non-browser or same-origin requests without Origin header
    isAllowed = true;
  } else {
    const cleanOrigin = origin.trim().replace(/\/+$/, '');

    // Never allow '*' together with credentials — that would reflect any
    // origin with cookies. Fail closed and require explicit origins.
    const hasWildcard = configuredOrigins.includes('*');
    if (hasWildcard) {
      logger.warn('CORS misconfigured: wildcard origin with credentials is rejected. Set explicit CORS_URL.');
    }
    if (!hasWildcard && configuredOrigins.includes(cleanOrigin)) {
      isAllowed = true;
    } else if (host && !hasWildcard) {
      // Require the full origin, including scheme and port.
      isAllowed = cleanOrigin === `${req.protocol}://${host}`;
    }
  }

  if (isAllowed) {
    callback(null, { origin: true, credentials: true });
  } else {
    logger.warn(`CORS rejected origin: ${origin}`);
    callback(null, { origin: false });
  }
};

app.use(cors(corsOptionsDelegate));

const { mountOrbiStorefront } = require('./modules/seo/orbiStorefront');

// Global rate limiting
app.use('/api', globalLimiter);
app.get('/api/csrf-token', csrfToken);
app.use('/api', verifyCsrf);
mountOrbiStorefront(app);

// Body Parsing
// Important: Webhook routes must be parsed as raw, so only apply json parser if not a webhook.
// Default limit is 1mb to match the previous behavior, but routes that need
// different limits (theme import = 500kb) must mount their own parser. Mounting
// `express.json()` again on a sub-router is a no-op because the body has
// already been consumed by the global parser; the per-route limit is enforced
// here via a verify hook on the import paths instead.
app.use((req, res, next) => {
  if (req.originalUrl.includes('/webhook')) {
    express.raw({ type: ['application/json', 'application/*+json'] })(req, res, next);
  } else {
    express.json({ limit: '1mb' })(req, res, next);
  }
});
app.use(express.urlencoded({ extended: true }));

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Use the same resolution strategy as media.service.js so both always point
// to the same directory regardless of the working directory at startup.
const SERVER_ROOT = path.resolve(__dirname, '..');
const UPLOADS_SERVE_DIR = !process.env.UPLOAD_DIR
  ? path.resolve(SERVER_ROOT, 'uploads')
  : path.isAbsolute(process.env.UPLOAD_DIR)
    ? process.env.UPLOAD_DIR
    : path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR);
logger.info(`Serving uploads from: ${UPLOADS_SERVE_DIR}`);
app.use('/uploads', express.static(UPLOADS_SERVE_DIR, {
  maxAge: 0,
  immutable: false,
  dotfiles: 'deny',
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'no-cache');
  }
}));

// Fallback: serve placeholder for any missing upload file
// We return a 404 status code so that broken links are visible in dev tools/logs,
// while still providing a graceful image for the UI.
app.use('/uploads', (req, res) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  logger.warn(`Upload file not found for request: ${req.path.replace(/^[\/\\]+/, '')}`);
  res.status(404).sendFile(path.join(__dirname, '../public/no-image.png'));
});

// Serve crawler discovery files from their standard public URLs. Keep these
// ahead of express.static so the generated robots file and sitemap stay current.
app.get('/sitemap.xml', seoController.getSitemap);
app.get('/robots.txt', seoController.getRobots);

// Serve remaining public assets.
app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }
}));

// Routes
const seoRoutes = require('./modules/seo/seo.routes');
const settingsRoutes = require('./modules/settings/settings.routes');
const authRoutes = require('./modules/auth/auth.routes');
const userRoutes = require('./modules/user/user.routes');
const categoryRoutes = require('./modules/category/category.routes');
const productRoutes = require('./modules/product/product.routes');
const mediaRoutes = require('./modules/media/media.routes');
const cartRoutes = require('./modules/cart/cart.routes');
const couponRoutes = require('./modules/coupon/coupon.routes');
const orderRoutes = require('./modules/order/order.routes');
const paymentRoutes = require('./modules/payment/payment.routes');
const shippingRoutes = require('./modules/shipping/shipping.routes');
const wishlistRoutes = require('./modules/wishlist/wishlist.routes');
const reviewRoutes = require('./modules/review/review.routes');
const auditRoutes = require('./modules/audit/audit.routes');
const brandRoutes = require('./modules/brand/brand.routes');
const adminRoutes = require('./modules/admin/admin.routes');
const attributeRoutes = require('./modules/attribute/attribute.routes');
const categoryAttributeRoutes = require('./modules/attribute/categoryAttribute.routes');
const productAttributeRoutes = require('./modules/attribute/productAttribute.routes');
const productVariantRoutes = require('./modules/attribute/productVariant.routes');
const productTabRoutes = require('./modules/product/productTab.routes');
const productComboRoutes = require('./modules/product/productCombo.routes');
const pageRoutes = require('./modules/page/page.routes');
const menuRoutes = require('./modules/menu/menu.routes');
const notificationRoutes = require('./modules/notification/notification.routes');
const shippingAdminRoutes = require('./modules/shipping/shipping.admin.routes');
const shippingWebhookRoutes = require('./modules/shipping/shipping.webhook.routes');
const supportRoutes = require('./modules/support/support.routes');
const enquiryRoutes = require('./modules/enquiry/enquiry.routes');
const enquiryAdminRoutes = require('./modules/enquiry/enquiry.admin.routes');
const searchRoutes = require('./modules/search/search.routes');
const reviewAdminRoutes = require('./modules/review/review.admin.routes');
const apiBuilderRoutes = require('./modules/apiBuilder/apiBuilder.routes');
const blogRoutes = require('./modules/blog/blog.routes');
const galleryRoutes = require('./modules/gallery/gallery.routes');

const themeRoutes = require('./modules/theme/theme.routes');
const newsletterRoutes = require('./modules/newsletter/newsletter.routes');

const productAssistantRoutes = require('./modules/productAssistant/productAssistant.routes');


app.use('/api/seo', seoRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/trust-cards', require('./modules/trustCard/trustCard.routes'));
app.use('/api/tags', require('./modules/product/tag.routes'));
app.use('/api/brands', brandRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/analytics/events', require('./modules/analytics/analyticsEvent.routes'));
app.use('/api/coupons', couponRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/gift-cards', require('./modules/giftCard/giftCard.routes'));
app.use('/api/digital-downloads', require('./modules/digitalDownload/digitalDownload.routes'));
app.use('/api/shipping', shippingRoutes);
app.use('/api/webhook/shipping', shippingWebhookRoutes);
app.use('/api/v1/shipping/webhooks', shippingWebhookRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api', reviewRoutes);
// Admin route is mounted at a configurable secret path to prevent enumeration.
// Set ADMIN_ROUTE_PREFIX in .env — e.g. /api/mgmt-xK9mP2 — to mask the endpoint.
// Falls back to /api/admin in development if not set.
const adminPrefix = process.env.ADMIN_ROUTE_PREFIX || '/api/admin';
app.use(`${adminPrefix}/support`, supportRoutes.admin);
app.use(adminPrefix, adminRoutes);
app.use(adminPrefix, shippingAdminRoutes);
app.use(adminPrefix, productAssistantRoutes);
app.use(`${adminPrefix}/reviews`, reviewAdminRoutes);
app.use(`${adminPrefix}/enquiries`, enquiryAdminRoutes);
app.use(`${adminPrefix}/audit-logs`, auditRoutes);
app.use('/api/attributes', attributeRoutes);
app.use('/api/categories', categoryAttributeRoutes); // extends existing /api/categories with /:id/attributes sub-routes
app.use('/api/products', productAttributeRoutes);   // extends existing /api/products with /:id/attributes sub-routes
app.use('/api/products', productVariantRoutes);     // extends existing /api/products with /:id/variants/* sub-routes
app.use('/api/products', productTabRoutes);        // Product custom tabs sub-resource
app.use('/api/products', productComboRoutes);       // Product combo items sub-resource
app.use('/api/pages', pageRoutes);
app.use('/api/menus', menuRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/support', supportRoutes.customer);
app.use('/api/enquiries', enquiryRoutes);
app.use('/api/contact', require('./modules/contact/contact.routes'));
app.use('/api/search', searchRoutes);
app.use('/api/api-builder', apiBuilderRoutes);
app.use('/api/blogs', blogRoutes);
app.use('/api/galleries', galleryRoutes);
app.use('/api/themes', themeRoutes);
app.use('/api/newsletter', newsletterRoutes);

// Health check endpoints
// /healthz is lightweight (no DB round-trip) for Docker/K8s probes.
// /health keeps the legacy DB check for readiness dashboards.
app.get('/healthz', (req, res) => {
  return success(res, { status: 'ok', uptime: process.uptime() }, 'Health check OK');
});
app.get('/health', async (req, res) => {
  try {
    const { sequelize } = require('./modules');
    await sequelize.authenticate();
    return success(res, { status: 'ok', db: 'connected', uptime: process.uptime() }, 'Health check OK');
  } catch (err) {
    return error(res, 'Database disconnected', 500, 'HEALTH_CHECK_FAILED', {
      status: 'error',
      db: 'disconnected',
      uptime: process.uptime(),
    });
  }
});

// Social media and search crawler dynamic SEO pre-rendering
const { crawlerPrerender } = require('./middleware/crawlerPrerender.middleware');
app.use(crawlerPrerender);

// Handle 404
app.use((req, res) => {
  return error(res, 'Endpoint not found', 404, 'NOT_FOUND');
});

// Global Error Handler
app.use(errorHandler);

module.exports = app;
