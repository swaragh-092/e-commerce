'use strict';

module.exports = {
  up(queryInterface, Sequelize) {
    return queryInterface.addColumn('media', 'title', { type: Sequelize.STRING(255), allowNull: true });
  },
  down(queryInterface) {
    return queryInterface.removeColumn('media', 'title');
  },
};
