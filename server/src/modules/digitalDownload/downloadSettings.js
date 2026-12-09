'use strict';

const { Setting } = require('../index');
const AppError = require('../../utils/AppError');

const key = 'digitalDownloadPolicy';
const flags = {
  assetSetup: 'DIGITAL_DOWNLOAD_ASSET_SETUP',
  buyerAccess: 'DIGITAL_DOWNLOAD_BUYER_ACCESS',
  checkout: 'DIGITAL_DOWNLOAD_CHECKOUT',
  autoEmail: 'DIGITAL_DOWNLOAD_AUTO_EMAIL',
};

async function getPolicy(transaction) {
  const row = await Setting.findOne({ where: { group: 'advanced', key }, transaction });
  return Object.fromEntries(Object.entries(flags).map(([name, env]) => [
    name, row?.value?.[name] ?? (process.env[env] === 'true'),
  ]));
}

async function savePolicy(policy, userId) {
  if ((policy.checkout || policy.autoEmail) && !policy.buyerAccess) {
    throw new AppError('DIGITAL_POLICY_INVALID', 422, 'Enable buyer access before checkout or delivery emails.');
  }
  if (policy.checkout) {
    const mode = await Setting.findOne({ where: { group: 'general', key: 'mode' } });
    if (mode?.value !== 'ecommerce') {
      throw new AppError('DIGITAL_POLICY_INVALID', 422, 'New digital sales require Ecommerce mode.');
    }
  }
  await Setting.upsert({ group: 'advanced', key, value: policy, updatedBy: userId });
  return policy;
}

module.exports = { getPolicy, savePolicy };
