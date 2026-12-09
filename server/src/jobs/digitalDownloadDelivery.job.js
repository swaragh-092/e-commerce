'use strict';

const cron = require('node-cron');
const { processDeliveries } = require('../modules/digitalDownload/downloadDelivery');
const logger = require('../utils/logger');

function run() {
  let running = false;
  cron.schedule('* * * * *', async () => {
    if (running || process.env.DIGITAL_DOWNLOAD_BUYER_ACCESS !== 'true'
      || process.env.DIGITAL_DOWNLOAD_AUTO_EMAIL !== 'true') return;
    running = true;
    try {
      await processDeliveries();
    } catch (error) {
      logger.error('Digital download delivery worker failed', { type: error.name });
    } finally {
      running = false;
    }
  });
}

module.exports = { run };
