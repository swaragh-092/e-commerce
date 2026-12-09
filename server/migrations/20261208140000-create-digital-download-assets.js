'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        CREATE TABLE digital_download_assets (
          id uuid PRIMARY KEY,
          product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
          variant_id uuid REFERENCES product_variants(id) ON DELETE RESTRICT,
          filename varchar(255) NOT NULL,
          content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 20971520),
          active boolean NOT NULL DEFAULT true,
          uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX digital_download_current_product
          ON digital_download_assets (product_id) WHERE active AND variant_id IS NULL;
        CREATE UNIQUE INDEX digital_download_current_variant
          ON digital_download_assets (variant_id) WHERE active AND variant_id IS NOT NULL;
      `, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('digital_download_assets');
  },
};
