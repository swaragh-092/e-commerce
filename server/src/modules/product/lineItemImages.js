'use strict';

const { Media, ProductImage } = require('../index');

// Cart and wishlist lines can reference a product photo, variant photo or direct variant media.
const imageMedia = { model: Media, as: 'media', attributes: ['id', 'url', 'alt', 'title'], required: false };
const variantImages = { model: ProductImage, as: 'images', required: false, include: [imageMedia] };
const productImages = { ...variantImages, separate: true, where: { variantId: null } };

module.exports = { imageMedia, variantImages, productImages };
