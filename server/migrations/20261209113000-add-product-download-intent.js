'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn('products', 'download_enabled', {
        type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false,
      }, { transaction });
      await queryInterface.sequelize.query(`
        UPDATE products SET download_enabled = true
        WHERE requires_shipping = false AND type IN ('simple', 'variable')
          AND EXISTS (SELECT 1 FROM digital_download_assets asset WHERE asset.product_id = products.id AND asset.active)
      `, { transaction });
    });
  },
  down: (queryInterface) => queryInterface.removeColumn('products', 'download_enabled'),
};
