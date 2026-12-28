'use strict';

module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(`
                CREATE TABLE gift_card_promos (
                    code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9-]{3,32}$'),
                    percent_off integer NOT NULL CHECK (percent_off BETWEEN 1 AND 90),
                    active boolean NOT NULL DEFAULT true
                );
                ALTER TABLE gift_card_purchases ADD COLUMN paid_amount integer,
                    ADD COLUMN promo_code text,
                    ADD CONSTRAINT gift_card_paid_amount_valid CHECK (paid_amount BETWEEN 1 AND amount);
                CREATE INDEX gift_card_buyer_history ON gift_card_purchases (lower(buyer_email), created_at DESC, id DESC)
                    WHERE captured_at IS NOT NULL AND NOT issued_manually;
            `, { transaction });
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(`
                DROP INDEX gift_card_buyer_history;
                ALTER TABLE gift_card_purchases DROP COLUMN paid_amount, DROP COLUMN promo_code;
                DROP TABLE gift_card_promos;
            `, { transaction });
        });
    },
};
