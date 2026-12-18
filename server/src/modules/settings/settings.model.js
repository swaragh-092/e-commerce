'use strict';

const { group: storefrontDesignGroup } = require('../../../../shared/storefront-design.json');

module.exports = (sequelize, DataTypes) => {
    const Setting = sequelize.define('Setting', {
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        key: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        value: {
            type: DataTypes.JSONB,
            allowNull: false,
        },
        group: {
            type: DataTypes.STRING(50),
            allowNull: false,
            validate: {
                isIn: [['theme', 'componentStyles', 'sectionPresets', 'features', 'visibility', 'payments', 'sales', 'seo', 'general', 'orders', 'shipping', 'tax', 'sku', 'logo', 'hero', 'auth', 'footer', 'announcement', 'nav', 'catalog', 'homepage', 'productPage', 'reviewMedia', 'categoryPage', 'brandsPage', 'cartPage', 'accountPage', 'blogPage', 'checkoutPage', 'wishlistPage', 'searchPage', 'notFoundPage', 'ordersPage', 'admin', 'invoice', 'gateway_credentials', 'bank_offers', 'messaging', 'messaging_credentials', 'ai', 'ai_credentials', 'advanced', 'analytics_reports', storefrontDesignGroup]],
            },
        },
        updatedBy: {
            type: DataTypes.UUID,
        },
    }, {
        tableName: 'settings',
        timestamps: true,
        underscored: true,
        indexes: [
            { unique: true, fields: ['key', 'group'], name: 'settings_key_group_unique' },
        ],
    });

    Setting.associate = (models) => {
        Setting.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'editor' });
    };

    return Setting;
};
