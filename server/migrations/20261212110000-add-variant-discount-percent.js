'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn('product_variants', 'variant_discount_percent', {
            type: Sequelize.SMALLINT,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('product_variants', 'variant_discount_percent');
    },
};
