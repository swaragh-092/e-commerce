'use strict';

module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('order_items', 'unlimited_stock', {
    type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false,
  }),
  down: (queryInterface) => queryInterface.removeColumn('order_items', 'unlimited_stock'),
};
