'use strict';

module.exports = {
  up(queryInterface, Sequelize) {
    return queryInterface.addColumn('pages', 'meta_keywords', { type: Sequelize.STRING(500), allowNull: true });
  },
  down(queryInterface) {
    return queryInterface.removeColumn('pages', 'meta_keywords');
  },
};
