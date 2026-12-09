'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        CREATE TABLE digital_download_deliveries (
          order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
          status varchar(16) NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
          attempts integer NOT NULL DEFAULT 0,
          generation integer NOT NULL DEFAULT 0,
          due_at timestamptz NOT NULL DEFAULT now(),
          lease_id uuid,
          lease_until timestamptz,
          sent_at timestamptz
        );
        CREATE INDEX digital_download_deliveries_due_idx
          ON digital_download_deliveries (due_at) WHERE status = 'pending';
      `, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('digital_download_deliveries');
  },
};
