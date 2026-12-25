'use strict';

const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { escapeExpression: escape } = require('handlebars');
const designs = require('../../../../shared/gift-cards/designs.json');

module.exports = async function giftCardEmail({ record, code, value, expiry, baseUrl }) {
    const key = Object.hasOwn(designs, record.design) ? record.design : 'classic';
    const design = designs[key];
    // Keep the card usable in mail clients that block images, and even if the artwork is unavailable.
    const inlineJpeg = await readFile(path.join(__dirname, '../../../../shared/gift-cards', key + '.jpg')).catch(() => null);
    const greeting = design.greeting.replace('\n', ' ');
    const from = record.sender_name ? 'From ' + record.sender_name : '';
    const checkout = baseUrl + '/checkout';
    const instructions = 'Enter this code in the gift card field at checkout. Keep the code private.';
    const text = [greeting, value, record.message, from, 'Gift card code: ' + code, expiry, instructions, checkout]
        .filter(Boolean).join('\n\n');
    const background = inlineJpeg ? 'background="cid:card@store"' : '';
    const html = `
        <div style="max-width:520px;margin:24px auto;color:#143139;font:16px/1.5 Arial,sans-serif">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr><td bgcolor="${design.background}" ${background}
                style="background-size:cover;background-position:center;color:${design.ink};padding:6%;border-radius:16px">
              <div style="font-size:12px;letter-spacing:2px">E-GIFT CARD</div>
              <div style="font:italic 36px/1.05 Georgia,serif;margin:24px 0">${design.greeting.replace('\n', '<br>')}</div>
              <strong style="font-size:24px">${escape(value)}</strong>
            </td></tr>
          </table>
          <div style="padding:0 12px;overflow-wrap:anywhere">
            ${record.message ? '<p>' + escape(record.message).replace(/\r?\n/g, '<br>') + '</p>' : ''}
            ${from ? '<p><strong>' + escape(from) + '</strong></p>' : ''}
            <div style="background:#f0f6f6;padding:16px;border-radius:10px;margin-top:24px">
              Gift card code<br><strong style="font-family:monospace;word-break:break-all">${escape(code)}</strong>
            </div>
            <p>${escape(expiry)}</p>
            <p>${instructions}</p>
            <a href="${escape(checkout)}" style="color:#006b77">Go to checkout</a>
          </div>
        </div>`;
    return { html, text, inlineJpeg };
};
