'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        CREATE TABLE digital_download_purchases (
          order_item_id uuid PRIMARY KEY REFERENCES order_items(id) ON DELETE RESTRICT,
          asset_id uuid NOT NULL REFERENCES digital_download_assets(id) ON DELETE RESTRICT,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX digital_download_purchases_asset_idx ON digital_download_purchases (asset_id);
      `, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('digital_download_purchases');
  },
};
