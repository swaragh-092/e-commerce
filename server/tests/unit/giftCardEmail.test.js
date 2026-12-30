import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fs = require('node:fs/promises');
const path = require('node:path');
const designs = require('../../../shared/gift-cards/designs.json');
const giftCardEmail = require('../../src/modules/giftCard/giftCardEmail');
const settings = require('../../src/modules/settings/settings.service');
const email = require('../../src/modules/notification/channels/email.channel');
const nodemailer = require('nodemailer');

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

const gift = {
    value: '₹850.00', code: 'ABCD'.repeat(9), expiry: 'This card has no expiry.', baseUrl: 'https://example.org',
    storeName: 'Fruit & Flowers',
};

it.each(Object.keys(designs))('embeds %s artwork without interpreting the sender’s markup', async design => {
    const record = { design, sender_name: '<Ria>', message: 'For you\n<img src="other">' };
    const read = vi.spyOn(fs, 'readFile');
    const { html, text, inlineJpeg, inlineJpegCid } = await giftCardEmail({ record, ...gift });
    expect(read).toHaveBeenCalledWith(path.resolve(import.meta.dirname, '../../../shared/gift-cards', design + '.jpg'));
    expect(html.match(/<img\b/g)).toHaveLength(1);
    expect(html).toContain(`<img src="cid:${inlineJpegCid}"`);
    expect(html).toContain(`alt="${designs[design].name} gift card`);
    expect(html).not.toContain('background="cid:');
    expect(html).toContain('For you<br>&lt;img');
    expect(html).toContain('From &lt;Ria&gt;');
    expect(html).not.toContain('<img src="other">');
    expect(text).toContain(designs[design].greeting.replace('\n', ' '));
    for (const part of [html, text]) {
        expect(part).toContain(gift.code);
        expect(part).toContain(gift.expiry);
        expect(part).toContain(gift.value);
    }
    expect(inlineJpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    expect(inlineJpeg.equals(await read.mock.results[0].value)).toBe(false);
});

it('uses Classic for legacy purchases and gives each email its own image reference', async () => {
    const original = await giftCardEmail({ ...gift, record: { design: 'classic' } });
    const legacy = await giftCardEmail({ ...gift, record: {} });
    expect(legacy.inlineJpeg.equals(original.inlineJpeg)).toBe(true);
    expect(legacy.inlineJpegCid).not.toBe(original.inlineJpegCid);
});

it('keeps the greeting, amount and redeemable code readable if the artwork is missing', async () => {
    vi.spyOn(fs, 'readFile').mockRejectedValueOnce(new Error('missing JPEG'));
    const payload = await giftCardEmail({ ...gift, record: { design: 'birthday' } });
    expect(payload.inlineJpeg).toBeNull();
    expect(payload.html).not.toMatch(/<img|cid:/);
    for (const body of [payload.html, payload.text]) {
        expect(body).toContain('Happy Birthday');
        expect(body).toContain(gift.code);
        expect(body).toContain(gift.value);
    }
});

it('sends the image as an inline MIME part and keeps a plain text alternative', async () => {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const sendMail = vi.spyOn(transport, 'sendMail');
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue(transport);
    vi.stubEnv('NODE_ENV', 'production');
    vi.spyOn(settings, 'getByGroup').mockImplementation(async group => ({
        general: { storeName: 'Test shop' },
        messaging: { emailFrom: 'sender@example.org' },
        messaging_credentials: { smtp_host: 'smtp.example.org', smtp_user: 'test', smtp_pass: 'test', smtp_port: 587 },
    })[group]);
    const payload = await giftCardEmail({ ...gift, record: { design: 'classic' } });
    await email.send({ to: 'friend@example.org', subject: 'Gift', sensitive: true, ...payload });
    const { message } = await sendMail.mock.results[0].value;
    const mime = message.toString();
    expect(mime).toContain('Content-Type: text/plain');
    expect(mime).toContain('Content-Type: text/html');
    expect(mime).toContain('Content-Type: image/jpeg');
    expect(mime).toContain('Content-Type: multipart/related');
    expect(mime).toContain(`Content-ID: <${payload.inlineJpegCid}>`);
    expect(mime).toContain('Content-Disposition: inline');
    expect(mime).toContain(payload.inlineJpeg.toString('base64').slice(0, 76));
});
