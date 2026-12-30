'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { escapeExpression: escape } = require('handlebars');
const sharp = require('sharp');
const logger = require('../../utils/logger');
const designs = require('../../../../shared/gift-cards/designs.json');

// Email clients can drop background images and positioned text. Print the same
// layers as GiftCardPreview on the shared artwork and send one inline image.
async function renderCard(key, storeName, value) {
    const design = designs[key];
    const artwork = await fs.readFile(path.join(__dirname, '../../../../shared/gift-cards', key + '.jpg')).catch(() => null);
    if (!artwork) {
        logger.warn('Gift card artwork unavailable', { design: key });
        return null;
    }

    // The left side of the 1080px designs is reserved for the card text.
    const layer = async (label, font, height, centerY, spacing = 0) => {
        const text = '<span foreground="' + design.ink + '">' + escape(label) + '</span>';
        const { data, info } = await sharp({ text: { text, font, spacing, rgba: true } })
            .resize(430, height, { fit: 'inside', withoutEnlargement: true })
            .png().toBuffer({ resolveWithObject: true });
        return { input: data, left: 76, top: Math.round(centerY - info.height / 2) };
    };
    try {
        const brand = String(storeName || '').replace(/\s+/g, ' ').trim().toUpperCase() || 'E-GIFT CARD';
        const layers = await Promise.all([
            layer(brand.length > 30 ? brand.slice(0, 29) + '…' : brand, 'sans bold 24', 30, 72),
            layer(design.greeting, key === 'celebrate' ? 'serif italic 84' : 'serif italic 112', 232, 301, -28),
            layer(value.replace(/\.00$/, ''), 'sans bold 62', 64, 542),
        ]);
        return await sharp(artwork).resize(1080, 635).composite(layers).jpeg({ quality: 90 }).toBuffer();
    } catch {
        // The amount and code remain readable without printed artwork.
        logger.warn('Could not print gift card text. Using the original artwork.', { design: key });
        return artwork;
    }
}

module.exports = async function giftCardEmail({ record, code, value, expiry, baseUrl, storeName }) {
    const key = Object.hasOwn(designs, record.design) ? record.design : 'classic';
    const design = designs[key];
    const inlineJpeg = await renderCard(key, storeName, value);
    const inlineJpegCid = inlineJpeg ? randomUUID() + '@gift-card' : undefined;
    const greeting = design.greeting.replace('\n', ' ');
    const from = record.sender_name ? 'From ' + record.sender_name : '';
    const checkout = baseUrl + '/checkout';
    const instructions = 'Enter this code in the gift card field at checkout. Keep the code private.';
    const text = [greeting, value, record.message, from, 'Gift card code: ' + code, expiry, instructions, checkout]
        .filter(Boolean).join('\n\n');
    const card = inlineJpeg
        ? `<img src="cid:${inlineJpegCid}" alt="${escape(design.name)} gift card — ${escape(greeting)}"
              width="520" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:16px">`
        : `<div style="padding:32px;font:italic 36px/1.1 Georgia,serif">${escape(greeting)}</div>`;
    const html = `
        <div style="max-width:520px;margin:24px auto;color:#143139;font:16px/1.5 Arial,sans-serif">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr><td bgcolor="${design.background}" style="color:${design.ink};border-radius:16px">${card}</td></tr>
          </table>
          <div style="padding:0 12px;overflow-wrap:anywhere">
            ${record.message ? '<p>' + escape(record.message).replace(/\r?\n/g, '<br>') + '</p>' : ''}
            ${from ? '<p><strong>' + escape(from) + '</strong></p>' : ''}
            <div style="background:#f0f6f6;padding:16px;border-radius:10px;margin-top:24px">
              <div style="margin-bottom:12px">${escape(design.name)} gift card &middot; <strong>${escape(value)}</strong></div>
              Gift card code<br><strong style="font-family:monospace;word-break:break-all">${escape(code)}</strong>
            </div>
            <p>${escape(expiry)}</p>
            <p>${instructions}</p>
            <a href="${escape(checkout)}" style="color:#006b77">Go to checkout</a>
          </div>
        </div>`;
    return { html, text, inlineJpeg, inlineJpegCid };
};
