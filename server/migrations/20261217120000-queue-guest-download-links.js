'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE digital_download_deliveries
        ADD COLUMN kind varchar(16) NOT NULL DEFAULT 'ready' CHECK (kind IN ('ready', 'guest_link')),
        DROP CONSTRAINT digital_download_deliveries_pkey,
        ADD PRIMARY KEY (order_id, kind)
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        DELETE FROM digital_download_deliveries WHERE kind = 'guest_link';
        ALTER TABLE digital_download_deliveries
          DROP CONSTRAINT digital_download_deliveries_pkey,
          DROP COLUMN kind,
          ADD PRIMARY KEY (order_id)
      `, { transaction });
    });
  },
};
