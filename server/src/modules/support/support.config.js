'use strict';

const Joi = require('joi');

const defaults = {
  title: 'How can we help?',
  intro: 'Find answers about shopping, orders, and your account, or send us a message.',
  guest: true,
  footer: false,
  account: true,
  order: true,
  faqs: [],
  topics: [
    ['products', 'Products and availability'], ['account', 'Account and guest purchases'],
    ['checkout', 'Cart, coupons, checkout and payment'], ['delivery', 'Orders and delivery'],
    ['returns', 'Returns, replacements, refunds and billing'],
    ['digital', 'Digital downloads and gift cards'], ['other', 'Something else'],
  ].map(([id, label]) => ({ id, label, enabled: true })),
};

const commerce = new Set(['checkout', 'delivery', 'returns', 'digital']);

const schema = Joi.object({
  title: Joi.string().trim().max(120).required(),
  intro: Joi.string().trim().allow('').max(1500).required(),
  guest: Joi.boolean().required(),
  footer: Joi.boolean().required(),
  account: Joi.boolean().required(),
  order: Joi.boolean().required(),
  faqs: Joi.array().max(20).items(Joi.object({
    question: Joi.string().trim().max(200).required(),
    answer: Joi.string().trim().max(3000).required(),
  })).required(),
  topics: Joi.array().max(30).items(Joi.object({
    id: Joi.string().pattern(/^[a-z0-9-]{1,64}$/).required(),
    label: Joi.string().trim().max(120).required(),
    enabled: Joi.boolean().required(),
  })).unique('id').custom((topics, helpers) => topics.some(topic => topic.enabled && !commerce.has(topic.id))
    ? topics : helpers.message('Keep at least one general topic active for Catalog mode.')).required(),
});

const availableTopics = (settings, mode) => settings.topics.filter(topic =>
  topic.enabled && (mode === 'ecommerce' || !commerce.has(topic.id)));

module.exports = { defaults, schema, availableTopics };
