'use strict';

const AppError = require('../../utils/AppError');
const AuditService = require('./audit.service');
const { paginated, success } = require('../../utils/response');

const getAll = async (req, res, next) => {
  try {
    const { entity, entityId, action, userId, from, to, before, search, includeRefresh, page, limit } = req.query;
    const end = before ? new Date(before) : to && AuditService.endDateBoundary(to);
    const exclusiveEnd = Boolean(before || (to && AuditService.isCalendarDay(to)));
    if (from && end && (new Date(from) > end || (exclusiveEnd && new Date(from).getTime() === end.getTime()))) {
      throw new AppError('VALIDATION_ERROR', 400, 'Start date must precede the end of the date range');
    }


    const { rows, count } = await AuditService.list({
      entity,
      entityId,
      action,
      userId,
      from,
      to,
      before,
      search: search?.trim().replace(/[\x00-\x1F\x7F]/g, ''),
      includeRefresh,
      page: page,
      limit: limit,
    });
    return paginated(res, rows, count, page, limit);
  } catch (err) {
    next(err);
  }
};

const getResources = async (req, res, next) => {
  try {
    return success(res, await AuditService.listResources());
  } catch (error) {
    next(error);
  }
};

module.exports = { getAll, getResources };
