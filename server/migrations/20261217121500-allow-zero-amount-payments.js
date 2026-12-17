'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE payments
        DROP CONSTRAINT chk_payment_amount,
        ADD CONSTRAINT chk_payment_amount CHECK (amount >= 0)
    `);
  },

  async down(queryInterface) {
    // Restore the positive amount requirement for writes while keeping settled free orders.
    await queryInterface.sequelize.query(`
      ALTER TABLE payments
        DROP CONSTRAINT chk_payment_amount,
        ADD CONSTRAINT chk_payment_amount CHECK (amount > 0) NOT VALID
    `);
  },
};
