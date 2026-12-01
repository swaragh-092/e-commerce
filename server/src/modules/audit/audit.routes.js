'use strict';

const Joi = require('joi');
const router = require('express').Router();
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const auditController = require('./audit.controller');
const { PERMISSIONS } = require('../../config/permissions');
const { validate } = require('../../middleware/validate.middleware');
const { paginationQuerySchema } = require('../../utils/common.validation');


const isoDate = Joi.string().isoDate().custom((value, helpers) => {
    const input = helpers.original;
    const day = input.slice(0, 10);
    const calendarDate = new Date(day);
    if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== day) {
        return helpers.error('string.isoDate');
    }
    return input;
});
const querySchema = paginationQuerySchema.keys({
    entity: Joi.string().trim().max(100),
    entityId: Joi.string().trim().max(255),
    action: Joi.string().trim().max(50),
    userId: Joi.string().uuid(),
    from: isoDate,
    to: isoDate,
    before: isoDate,
    search: Joi.string().max(256).allow(''),
    includeRefresh: Joi.boolean().default(true),
}).oxor('to', 'before');
router.get('/resources', authenticate, authorizePermissions(PERMISSIONS.AUDIT_READ), auditController.getResources);
router.get('/', authenticate, authorizePermissions(PERMISSIONS.AUDIT_READ), validate(querySchema, 'query'), auditController.getAll);


module.exports = router;
