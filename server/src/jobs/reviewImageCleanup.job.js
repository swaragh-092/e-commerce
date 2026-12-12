'use strict';

const cron = require('node-cron');
const { purgeExpired } = require('../modules/review/reviewImage.service');
const logger = require('../utils/logger');

const run = () => cron.schedule('*/15 * * * *', async () => {
  try {
    await purgeExpired();
  } catch (error) {
    logger.error('Review image cleanup failed', { error: error.message });
  }
});

module.exports = { run };
