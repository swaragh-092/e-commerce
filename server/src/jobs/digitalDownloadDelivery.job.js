'use strict';

const { getPolicy } = require('../modules/digitalDownload/downloadSettings');
const cron = require('node-cron');
const { processDeliveries } = require('../modules/digitalDownload/downloadDelivery');
const logger = require('../utils/logger');

function run() {
  let running = false;
  cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const policy = await getPolicy();
      if (policy.buyerAccess && policy.autoEmail) await processDeliveries();
    } catch (error) {
      logger.error('Digital download delivery worker failed', { type: error.name });
    } finally {
      running = false;
    }
  });
}

module.exports = { run };
