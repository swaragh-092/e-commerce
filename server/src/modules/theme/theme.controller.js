'use strict';

const ThemeService = require('./theme.service');
const ReactSource = require('./react-source.service');
const { success } = require('../../utils/response');
const { applyRequestSchema, previewRequestSchema, importRequestSchema, idParamSchema } = require('./theme.validation');
const { inspectThemeReferences } = require('./theme.references');

const getBuiltin = async (req, res, next) => {
  try {
    const themes = ThemeService.listBuiltin();
    return success(res, themes);
  } catch (err) { next(err); }
};

const getLibrary = async (req, res, next) => {
  try {
    const themes = await ThemeService.listLibrary(req.query);
    return success(res, themes);
  } catch (err) { next(err); }
};

const getActivations = async (req, res, next) => {
  try {
    const activations = await ThemeService.listActivations();
    return success(res, activations);
  } catch (err) { next(err); }
};

const validate = async (req, res, next) => {
  try {
    if (!req.body || !req.body.packageData) {
      return res.status(400).json({ success: false, message: 'Invalid request: missing packageData' });
    }
    const validated = ThemeService.validatePackage(req.body.packageData);
    const references = req.body.checkReferences === true ? await inspectThemeReferences(validated) : undefined;
    return success(res, { valid: true, package: validated, references }, 'Package is valid');
  } catch (err) { next(err); }
};

const preview = async (req, res, next) => {
  try {
    const { error, value } = previewRequestSchema.validate(req.body);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const result = await ThemeService.preview(value.packageData, value.scopes);
    return success(res, result);
  } catch (err) { next(err); }
};

const importTheme = async (req, res, next) => {
  try {
    const { error, value } = importRequestSchema.validate(req.body);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const pkg = await ThemeService.importToLibrary(value.packageData, req.user.id, { ipAddress: req.ip, userAgent: req.headers?.['user-agent'] });
    return success(res, pkg, 'Theme imported to library');
  } catch (err) { next(err); }
};

const exportTheme = async (req, res, next) => {
  try {
    const pkg = await ThemeService.exportCurrent(req.body || {});
    return success(res, pkg);
  } catch (err) { next(err); }
};

const exportDraftTheme = async (req, res, next) => {
  try {
    const { draftRevision, draftKey, ...options } = req.body || {};
    if (!Number.isSafeInteger(draftRevision) || draftRevision < 1) {
      return res.status(400).json({ success: false, message: 'A saved design draft revision is required.' });
    }
    if (draftKey !== undefined && (typeof draftKey !== 'string' || !/^named-[a-f0-9-]{36}$/.test(draftKey))) {
      return res.status(400).json({ success: false, message: 'Invalid named draft key' });
    }
    return success(res, await ThemeService.exportCurrent(options, draftRevision, draftKey));
  } catch (err) { return next(err); }
};

const stageTheme = async (req, res, next) => {
  try {
    const { error, value } = applyRequestSchema.validate(req.body);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const draft = await ThemeService.stageDraft(value.packageData, value, req.user);
    return success(res, draft, 'Template staged in the Store Designer');
  } catch (err) { next(err); }
};

const applyTheme = async (req, res, next) => {
  try {
    const { error, value } = applyRequestSchema.validate(req.body);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const activation = await ThemeService.apply(value.packageData, { scopes: value.scopes, replaceDemoContent: value.replaceDemoContent }, req.user);
    return success(res, { activationId: activation.id }, 'Theme applied successfully');
  } catch (err) { next(err); }
};

const rollbackActivation = async (req, res, next) => {
  try {
    const { error } = idParamSchema.validate(req.params);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const activation = await ThemeService.rollback(req.params.id, req.user);
    return success(res, activation, 'Theme rolled back successfully');
  } catch (err) { next(err); }
};

const removeLibrary = async (req, res, next) => {
  try {
    const { error } = idParamSchema.validate(req.params);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    await ThemeService.removeLibraryTheme(req.params.id, req.user.id);
    return success(res, null, 'Theme removed from library');
  } catch (err) { next(err); }
};

const getStoreStatus = async (req, res, next) => {
  try {
    const status = await ThemeService.getStoreStatus();
    return success(res, status);
  } catch (err) { next(err); }
};

const importReactSource = async (req, res, next) => {
  try {
    const entry = await ReactSource.importThemeSource(req.file?.buffer, req.user.id);
    return success(res, entry, 'React source saved to My Templates', 201);
  } catch (error) { return next(error); }
};

const downloadReactSource = async (req, res, next) => {
  try {
    const { error } = idParamSchema.validate(req.params);
    if (error) return res.status(400).json({ success: false, message: error.details[0].message });
    const { filename, content } = await ReactSource.downloadThemeSource(req.params.id);
    return res.set('Cache-Control', 'private, no-store').attachment(filename).type('application/zip').send(content);
  } catch (error) { return next(error); }
};

module.exports = { getBuiltin, getLibrary, getActivations, validate, preview, importTheme, exportTheme, exportDraftTheme, stageTheme, applyTheme, rollbackActivation, removeLibrary, getStoreStatus, importReactSource, downloadReactSource };
