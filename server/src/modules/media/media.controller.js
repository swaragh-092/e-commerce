'use strict';
const mediaService = require('./media.service');
const { success, paginated } = require('../../utils/response');
const { getPermissionsForUser } = require('../../config/permissions');
const editingService = require('./mediaEditing.service');

exports.replaceImage = async (req, res, next) => {
    try { return success(res, { media: await editingService.replace(req.params.id, req.file) }, 'Image updated everywhere it is used'); }
    catch (error) { next(error); }
};
exports.revertImage = async (req, res, next) => {
    try { return success(res, { media: await editingService.revert(req.params.id) }, 'Original image restored'); }
    catch (error) { next(error); }
};

exports.upload = async (req, res, next) => {
    try {
        const type = req.body?.type || req.query?.type || 'image';
        const media = await mediaService.uploadMedia(req.file, type, { allowDuplicate: req.body?.allowDuplicate === 'true' });
        return success(res, { media }, 'File uploaded successfully', 201);
    } catch (err) {
        next(err);
    }
};

exports.uploadFont = async (req, res, next) => {
    try {
        const media = await mediaService.uploadFont(req.file);
        return success(res, { media }, 'Font uploaded successfully', 201);
    } catch (err) {
        next(err);
    }
};

exports.list = async (req, res, next) => {
    try {
        const { page, limit, sortBy, sortDir, type = 'image', usage = 'all', search = '' } = req.query;
        const result = await mediaService.listMedia(page, limit, sortBy, sortDir, type, usage, search);
        return success(res, result.data, 'Media found', 200, {
            total: result.totalItems,
            page: result.currentPage,
            totalPages: result.totalPages,
            limit: result.limit
        });
    } catch (err) {
        next(err);
    }
};

exports.usage = async (req, res, next) => {
    try {
        const result = await mediaService.getMediaUsage(req.params.id, req.query.page, getPermissionsForUser(req.user));
        return paginated(res, result.data, result.totalItems, result.currentPage, result.limit, 'Media usage found');
    } catch (error) {
        next(error);
    }
};

exports.delete = async (req, res, next) => {
    try {
        await mediaService.deleteMedia(req.params.id);
        return success(res, null, 'Media deleted');
    } catch (err) {
        next(err);
    }
};

exports.update = async (req, res, next) => {
    try {
        const { id } = req.params;
        const media = await mediaService.updateMedia(id, req.validated);
        
        // Prepare audit changes
        req._auditChanges = {
            id,
            alt: req.validated.alt,
            title: req.validated.title,
            description: req.validated.description,
            caption: req.validated.caption,
            originalName: req.validated.originalName
        };

        return success(res, { media }, 'Media updated successfully');
    } catch (err) {
        next(err);
    }
};
