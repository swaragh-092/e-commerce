'use strict';

const { Media, ProductImage } = require('../index');

// Cart and wishlist lines can reference a product photo, variant photo or direct variant media.
// Sequelize attaches the parent association to each include. Sharing one nested
// object across these paths produces incorrect SQL aliases for variant photos.
const mediaInclude = () => ({ model: Media, as: 'media', attributes: ['id', 'url', 'alt', 'title'], required: false });
const imagesInclude = () => ({ model: ProductImage, as: 'images', required: false, include: [mediaInclude()] });
const imageMedia = mediaInclude();
const variantImages = imagesInclude();
const productImages = { ...imagesInclude(), separate: true, where: { variantId: null } };

module.exports = { imageMedia, variantImages, productImages };
