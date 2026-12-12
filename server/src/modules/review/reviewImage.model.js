'use strict';

module.exports = (sequelize, DataTypes) => {
  const ReviewImage = sequelize.define('ReviewImage', {
    id: { type: DataTypes.UUID, primaryKey: true },
    reviewId: DataTypes.UUID,
    userId: { type: DataTypes.UUID, allowNull: false },
    productId: { type: DataTypes.UUID, allowNull: false },
    status: { type: DataTypes.STRING(12), allowNull: false },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sourceBytes: { type: DataTypes.INTEGER, allowNull: false },
    sourceType: { type: DataTypes.STRING(20), allowNull: false },
    image: { type: DataTypes.BLOB, allowNull: false },
    thumbnail: { type: DataTypes.BLOB, allowNull: false },
    expiresAt: DataTypes.DATE,
  }, {
    tableName: 'review_images',
    underscored: true,
    defaultScope: { attributes: { exclude: ['image', 'thumbnail'] } },
  });

  ReviewImage.associate = ({ Review, Product }) => {
    ReviewImage.belongsTo(Review, { foreignKey: 'reviewId' });
    ReviewImage.belongsTo(Product, { foreignKey: 'productId' });
  };

  return ReviewImage;
};
