'use strict';

module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.query(`
            ALTER TABLE gift_card_purchases ADD COLUMN design varchar(32) NOT NULL DEFAULT 'classic'
        `);
    },

    async down(queryInterface) {
        await queryInterface.sequelize.query('ALTER TABLE gift_card_purchases DROP COLUMN design');
    },
};
