'use strict';

const reservationTimeoutJob = require('./reservationTimeout.job');
const cartCleanupJob = require('./cartCleanup.job');
const couponExpiryJob = require('./couponExpiry.job');
const lowStockAlertJob = require('./lowStockAlert.job');
const shippingQuoteCleanupJob = require('./shippingQuoteCleanup.job');
const notificationQueueJob = require('./notificationQueue.job');
const shippingOperationJob = require('./shippingOperation.job');
const trackingReconciliationJob = require('./trackingReconciliation.job');
const authCleanupJob = require('./authCleanup.job');
const analyticsReportJob = require('./analyticsReport.job');
const refundReconciliationJob = require('./refundReconciliation.job');
const productRankingsJob = require('./productRankings.job');
const logger = require('../utils/logger');

const startJobs = () => {
  logger.info('Initializing background jobs...');
  reservationTimeoutJob.run();
  cartCleanupJob.run();
  couponExpiryJob.run();
  lowStockAlertJob.run();
  shippingQuoteCleanupJob.run();
  notificationQueueJob.run();
  require('./newsletterCampaign.job').run();
  shippingOperationJob.run();
  trackingReconciliationJob.run();
  authCleanupJob.run();
  require('./reviewImageCleanup.job').run();
  analyticsReportJob.run();
  refundReconciliationJob.run();
  require('./digitalDownloadDelivery.job').run();
  productRankingsJob.run();
  require("./giftCardDelivery.job").run();
};

module.exports = startJobs;
