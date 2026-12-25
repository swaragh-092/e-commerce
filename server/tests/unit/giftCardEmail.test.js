import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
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
};

it.each(Object.keys(designs))('embeds %s artwork without interpreting the sender’s markup', async design => {
    const record = { design, sender_name: '<Ria>', message: 'For you\n<img src="other">' };
    const { html, text, inlineJpeg } = await giftCardEmail({ record, ...gift });
    expect(html).toContain('For you<br>&lt;img');
    expect(html).toContain('From &lt;Ria&gt;');
    expect(html).not.toContain('<img');
    expect(text).toContain(designs[design].greeting.replace('\n', ' '));
    for (const part of [html, text]) {
        expect(part).toContain(gift.code);
        expect(part).toContain(gift.expiry);
        expect(part).toContain(gift.value);
    }
    expect(inlineJpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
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
    expect(mime).toContain('Content-ID: <card@store>');
    expect(mime).toContain('Content-Disposition: inline');
});
