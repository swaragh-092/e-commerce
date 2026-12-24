'use strict';

module.exports = {
    up: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
        await queryInterface.sequelize.query(`
            ALTER TABLE product_categories ADD COLUMN is_primary boolean NOT NULL DEFAULT false;
            CREATE UNIQUE INDEX product_categories_one_primary ON product_categories (product_id) WHERE is_primary;
            UPDATE product_categories SET is_primary = true
            WHERE product_id IN (SELECT product_id FROM product_categories GROUP BY product_id HAVING count(*) = 1);
            CREATE FUNCTION assign_single_trust_category() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE target uuid;
            BEGIN
                target := CASE WHEN TG_OP = 'DELETE' THEN OLD.product_id ELSE NEW.product_id END;
                UPDATE product_categories SET is_primary = true
                WHERE product_id = target AND NOT is_primary
                  AND (SELECT count(*) FROM product_categories WHERE product_id = target) = 1;
                RETURN NULL;
            END;
            $$;
            CREATE CONSTRAINT TRIGGER assign_single_trust_category
                AFTER INSERT OR DELETE ON product_categories
                DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assign_single_trust_category();
            CREATE TABLE trust_cards (
                id uuid PRIMARY KEY, policy_group varchar(60) NOT NULL, icon varchar(30) NOT NULL,
                title varchar(100) NOT NULL, details text NOT NULL, link text, active boolean NOT NULL DEFAULT true
            );
            CREATE TABLE category_trust_cards (
                category_id uuid REFERENCES categories(id) ON DELETE CASCADE,
                card_id uuid NOT NULL REFERENCES trust_cards(id),
                position integer NOT NULL,
                PRIMARY KEY (category_id, card_id)
            );
            CREATE TABLE product_trust_overrides (
                product_id uuid REFERENCES products(id) ON DELETE CASCADE,
                policy_group varchar(60) NOT NULL,
                card_id uuid REFERENCES trust_cards(id),
                position integer NOT NULL,
                PRIMARY KEY (product_id, policy_group)
            );
        `, { transaction });
    }),
    down: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
        await queryInterface.sequelize.query(`
            DROP TABLE product_trust_overrides, category_trust_cards, trust_cards;
            DROP TRIGGER assign_single_trust_category ON product_categories;
            DROP FUNCTION assign_single_trust_category();
            ALTER TABLE product_categories DROP COLUMN is_primary;
        `, { transaction });
    }),
};
