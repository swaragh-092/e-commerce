'use strict';

module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('orders', 'billing_location_snapshot', {
    type: Sequelize.JSONB,
    allowNull: true,
  }),
  down: (queryInterface) => queryInterface.removeColumn('orders', 'billing_location_snapshot'),
};
