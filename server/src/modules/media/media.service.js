'use strict';
const { createHash } = require('node:crypto');
const path = require('path');
const fs = require('fs').promises;
const sharp = require('sharp');
const { v4: uuidv4 } = require('uuid');
const { Media } = require('../index');
const { getPagination, getPagingData } = require('../../utils/pagination');
const AppError = require('../../utils/AppError');

const logger = require('../../utils/logger');

const { getStorageProvider } = require('../../utils/storage');

const storage = getStorageProvider();

const { Op, QueryTypes } = require('sequelize');
const { mediaUsageCountSql, mediaInUseSql, mediaUsageDetailsSql } = require('./mediaUsage');

const storefrontOriginsSql = () => {
  const configured = [
    process.env.CLIENT_URL || 'http://localhost:5173', process.env.APP_URL, process.env.ORBI_STOREFRONT_URL,
  ].filter(Boolean).flatMap((value) => value.split(','));
  const origins = new Set();
  for (const value of configured) {
    const origin = value.trim();
    if (!URL.canParse(origin)) continue;
    const url = new URL(origin);
    if (['http:', 'https:'].includes(url.protocol)) origins.add(url.origin);
  }
  return `ARRAY[${[...origins].map((origin) => Media.sequelize.escape(origin)).join(', ')}]::text[]`;
};

exports.uploadMedia = async (file, type = 'image', { allowDuplicate = false } = {}) => {
  if (!file) throw new AppError('VALIDATION_ERROR', 400, 'No file provided');

  const validTypes = ['image', 'icon', 'font', 'document'];
  const mediaType = validTypes.includes(type) ? type : 'image';

  const { fileTypeFromBuffer } = await import('file-type');
  const typeInfo = await fileTypeFromBuffer(file.buffer);

  if (!typeInfo) throw new AppError('VALIDATION_ERROR', 400, 'Could not determine file type');

  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (!allowedMimes.includes(typeInfo.mime)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.');
  }

  const contentHash = createHash('sha256').update(file.buffer).digest('hex');
  const result = await Media.sequelize.transaction(async (transaction) => {
    // Serialize equal content across processes, including simultaneous uploads.
    // A transaction-scoped lock releases automatically on success or failure.
    const lockKey = BigInt.asIntN(64, BigInt(`0x${contentHash.slice(0, 16)}`)).toString();
    await Media.sequelize.query('SELECT pg_advisory_xact_lock(CAST(:key AS bigint))', {
      replacements: { key: lockKey }, transaction,
    });
    const typeWhere = mediaType === 'image'
      ? { [Op.or]: [{ type: 'image' }, { type: null }] }
      : { type: mediaType };
    if (!allowDuplicate) {
      let duplicate = await Media.findOne({
        where: { ...typeWhere, contentHash }, order: [['createdAt', 'ASC']], transaction,
      });
      // Older library files have no hash. Compare only same-size candidates,
      // then cache their hashes so future uploads use the indexed lookup.
      if (!duplicate) {
        const legacy = await Media.findAll({
          where: { ...typeWhere, contentHash: null, size: file.size }, transaction,
        });
        for (const candidate of legacy) {
          if (candidate.provider && candidate.provider !== 'local') continue;
          let bytes;
          try { bytes = await storage.read(candidate.filename); }
          catch (error) {
            if (error.code === 'ENOENT') continue;
            throw error;
          }
          const hash = createHash('sha256').update(bytes).digest('hex');
          await candidate.update({ contentHash: hash }, { transaction });
          if (hash === contentHash) { duplicate = candidate; break; }
        }
      }
      if (duplicate) {
        return { duplicate: {
          id: duplicate.id, url: duplicate.url, originalName: duplicate.originalName,
          filename: duplicate.filename, mimeType: duplicate.mimeType, size: duplicate.size, type: duplicate.type,
          alt: duplicate.alt, title: duplicate.title, caption: duplicate.caption, description: duplicate.description,
        } };
      }
    }
    const uniqueId = uuidv4();
    const ext = typeInfo.ext;
    const filename = `${uniqueId}.${ext}`;
    const webpFilename = `${uniqueId}.webp`;

    // Reject decompression bombs before doing any resize work. The upload middleware
    // independently caps compressed bytes; this cap limits decoded pixel memory/CPU.
    const imageOptions = { limitInputPixels: 40_000_000 };

    const resizeAndSave = async (width, folder) => {
      const pipeline = sharp(file.buffer, imageOptions)
        .resize({ width, withoutEnlargement: true })
        .toFormat('webp', { quality: 80 });
      const buffer = await pipeline.toBuffer();
      return storage.save(buffer, webpFilename, folder);
    };

    // Finish processing first so invalid/unsupported image data is not persisted.
    await resizeAndSave(150, 'thumbnails');
    await resizeAndSave(600, 'medium');
    await resizeAndSave(1200, 'large');

    const mediaUrl = await storage.save(file.buffer, filename);

    const media = await Media.create({
      url: mediaUrl,
      filename: filename,
      originalName: file.originalname,
      mimeType: typeInfo.mime,
      size: file.size,
      type: mediaType,
      contentHash,
      provider: process.env.STORAGE_PROVIDER || 'local',
    }, { transaction });

    return media;
  });
  if (result.duplicate) {
    throw new AppError('DUPLICATE_MEDIA', 409, 'This exact image is already in your media library.', { media: result.duplicate });
  }
  return result;
};

exports.uploadFont = async (file) => {
  if (!file) throw new AppError('VALIDATION_ERROR', 400, 'No file provided');

  const allowedExtensions = ['.woff2', '.woff', '.ttf', '.otf'];
  const ext = (file.originalname || '').slice((file.originalname || '').lastIndexOf('.')).toLowerCase();

  if (!allowedExtensions.includes(ext)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid font file type. Only WOFF2, WOFF, TTF, and OTF are allowed.');
  }

  const { fileTypeFromBuffer } = await import('file-type');
  const typeInfo = await fileTypeFromBuffer(file.buffer);
  if (!typeInfo || !allowedExtensions.includes(`.${typeInfo.ext}`) || `.${typeInfo.ext}` !== ext) {
    throw new AppError('VALIDATION_ERROR', 400, 'Font contents do not match a supported WOFF2, WOFF, TTF, or OTF file.');
  }

  const uniqueId = uuidv4();
  const filename = `${uniqueId}${ext}`;
  const fontUrl = await storage.save(file.buffer, filename, 'fonts');

  const media = await Media.create({
    url: fontUrl,
    filename: filename,
    originalName: file.originalname,
    mimeType: typeInfo.mime,
    size: file.size,
    type: 'font',
    provider: process.env.STORAGE_PROVIDER || 'local',
  });

  return media;
};

exports.listMedia = async (page, limit, sortBy = 'createdAt', sortDir = 'DESC', type = 'image', usage = 'all', search = '') => {
  const { limit: queryLimit, offset } = getPagination(page, limit);
  
  // Map frontend sort names to database columns
  const sortMap = {
    date: 'created_at',
    size: 'size',
    name: 'original_name',
    filename: 'filename',
    createdAt: 'created_at'
  };

  const orderCol = sortMap[sortBy] || 'created_at';
  const orderDir = sortDir.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const where = {};
  if (type && type !== 'all') {
    if (type === 'image') {
      where.type = { [Op.or]: ['image', null] };
    } else {
      where.type = type;
    }
  }

  const origins = storefrontOriginsSql();
  const usageCountSql = mediaUsageCountSql(origins);
  if (usage === 'used') {
    where[Op.and] = [...(where[Op.and] || []), Media.sequelize.literal(mediaInUseSql(origins))];
  } else if (usage === 'unused') {
    where[Op.and] = [...(where[Op.and] || []), Media.sequelize.literal(`NOT ${mediaInUseSql(origins)}`)];
  }

  const term = String(search || '').trim();
  if (term) {
    // Escape LIKE wildcards so user input is matched literally.
    const pattern = `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    where[Op.and] = [...(where[Op.and] || []), {
      [Op.or]: ['originalName', 'filename', 'alt', 'title', 'caption'].map((field) => ({ [field]: { [Op.iLike]: pattern } })),
    }];
  }

  const { rows, count } = await Media.findAndCountAll({
    where,
    attributes: { include: [[Media.sequelize.literal(usageCountSql), 'usageCount']] },
    limit: queryLimit,
    offset,
    order: [[orderCol, orderDir]],
  });
  return getPagingData(rows, count, page, queryLimit);
};

exports.getMediaUsage = async (id, page, permissions) => {
  const { limit, offset } = getPagination(page, 25);
  const rows = await Media.sequelize.query(mediaUsageDetailsSql(permissions, storefrontOriginsSql()), {
    replacements: { id, limit, offset },
    type: QueryTypes.SELECT,
  });
  if (!rows.length) throw new AppError('NOT_FOUND', 404, 'Media not found');
  const items = rows.filter(({ type }) => type).map(({ total, ...item }) => item);
  return getPagingData(items, rows[0].total ?? 0, page, limit);
};

exports.deleteMedia = async (id) => {
  const mediaRecord = await Media.findByPk(id, {
    attributes: { include: [[Media.sequelize.literal(mediaUsageCountSql(storefrontOriginsSql())), 'usageCount']] },
  });
  if (!mediaRecord) throw new AppError('NOT_FOUND', 404, 'Media not found');
  if (Number(mediaRecord.get('usageCount') || 0) > 0) {
    throw new AppError('CONFLICT', 409, 'This media file is still in use and cannot be deleted.');
  }

  const filename = mediaRecord.filename;
  const webpFilename = filename.split('.').slice(0, -1).join('.') + '.webp';

  // Delete original
  await storage.delete(filename);

  // Delete resized versions (try both original ext and webp)
  const folders = ['thumbnails', 'medium', 'large'];
  for (const folder of folders) {
    await storage.delete(filename, folder);
    await storage.delete(webpFilename, folder);
  }

  await mediaRecord.destroy();
  await storage.delete(filename, '.originals');
  return true;
};

exports.updateMedia = async (id, data) => {
  const media = await Media.findByPk(id);
  if (!media) throw new AppError('NOT_FOUND', 404, 'Media not found');

  const { alt, title, description, caption, originalName } = data;
  
  await media.update({ 
    alt, 
    title,
    description, 
    caption,
    originalName: originalName || media.originalName
  });

  return media;
};
