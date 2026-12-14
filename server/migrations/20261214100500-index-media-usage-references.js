'use strict';

// The usage filters test these paths for each asset before paginating.
const indexes = [
    ['idx_order_items_snapshot_image', 'order_items (snapshot_image) WHERE snapshot_image IS NOT NULL'],
    ['idx_product_images_unlinked_url', 'product_images (url) WHERE media_id IS NULL'],
    ['idx_pages_media_content', 'pages USING GIN (content gin_trgm_ops) WHERE deleted_at IS NULL'],
    ['idx_blog_posts_media_content', 'blog_posts USING GIN (content gin_trgm_ops) WHERE deleted_at IS NULL'],
    ['idx_products_media_description', 'products USING GIN (description gin_trgm_ops) WHERE deleted_at IS NULL'],
    ['idx_product_tabs_media_content', 'product_tabs USING GIN (content gin_trgm_ops)'],
];

module.exports = {
    async up(queryInterface) {
        for (const [name, target] of indexes) {
            await queryInterface.sequelize.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${name} ON ${target}`);
        }
    },

    async down(queryInterface) {
        for (const [name] of indexes) {
            await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
        }
    },
};
