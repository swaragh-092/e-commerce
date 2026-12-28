'use strict';

// Keep the policy revision in the same settings read as the quote. Statement
// triggers also capture edits made outside the shipping admin service.
const tables = ['shipping_rules', 'shipping_zones', 'shipping_providers'];

module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            const query = sql => queryInterface.sequelize.query(sql, { transaction });
            await query('ALTER TABLE shipments ADD COLUMN next_poll_at timestamptz NOT NULL DEFAULT now()');
            await query(`CREATE INDEX shipments_due_tracking ON shipments(next_poll_at, id)
                WHERE provider_state = 'completed' AND awb IS NOT NULL`);
            await query(`CREATE INDEX shipping_stale_operations ON shipping_operations(locked_at)
                WHERE status = 'processing'`);
            await query(`CREATE FUNCTION refresh_shipping_revision() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    INSERT INTO settings (id, "group", "key", value, created_at, updated_at)
                    VALUES (gen_random_uuid(), 'shipping', 'policyRevision', to_jsonb(gen_random_uuid()), now(), now())
                    ON CONFLICT ("key", "group") DO UPDATE SET value = EXCLUDED.value, updated_at = now();
                    RETURN NULL;
                END;
            $$`);
            for (const table of tables) {
                await query(`CREATE TRIGGER shipping_revision AFTER INSERT OR UPDATE OR DELETE ON ${table}
                    FOR EACH STATEMENT EXECUTE FUNCTION refresh_shipping_revision()`);
            }
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            const query = sql => queryInterface.sequelize.query(sql, { transaction });
            for (const table of tables) await query(`DROP TRIGGER shipping_revision ON ${table}`);
            await query('DROP FUNCTION refresh_shipping_revision()');
            await query('DROP INDEX shipping_stale_operations');
            await query('ALTER TABLE shipments DROP COLUMN next_poll_at');
        });
    },
};
