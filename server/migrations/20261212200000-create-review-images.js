'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable('review_images', {
        id: { type: Sequelize.UUID, primaryKey: true },
        review_id: { type: Sequelize.UUID, references: { model: 'reviews', key: 'id' }, onDelete: 'CASCADE' },
        user_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
        product_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'products', key: 'id' }, onDelete: 'CASCADE' },
        status: { type: Sequelize.STRING(12), allowNull: false },
        position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        source_bytes: { type: Sequelize.INTEGER, allowNull: false },
        source_type: { type: Sequelize.STRING(20), allowNull: false },
        image: { type: Sequelize.BLOB, allowNull: false },
        thumbnail: { type: Sequelize.BLOB, allowNull: false },
        expires_at: { type: Sequelize.DATE },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex('review_images', ['review_id', 'position'], { transaction });
      await queryInterface.addIndex('review_images', ['user_id', 'product_id', 'status'], { transaction });
      await queryInterface.addIndex('review_images', ['expires_at'], { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('review_images');
  },
};
