'use strict';

const nodemailer = require('nodemailer');
const addressparser = require('nodemailer/lib/addressparser');
const logger = require('../../../utils/logger');
const SettingsService = require('../../settings/settings.service');

const MASKED_VALUE = '********';

const toBoolean = (value, fallback = false) => {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const settingOrEnv = (settings, key, envKey) => {
    const value = settings?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== '' && String(value).trim() !== MASKED_VALUE) {
        return value;
    }
    return process.env[envKey];
};

const isPlaceholderCredential = (val) => {
    if (!val || typeof val !== 'string') return true;
    const trimmed = val.trim().toLowerCase();
    return (
        trimmed === '' ||
        trimmed === 'your_app_password_here' ||
        trimmed === 'your_email@gmail.com' ||
        trimmed.includes('example.com') ||
        trimmed.includes('your_app_password')
    );
};

const getSmtpConfig = async () => {
    const creds = await SettingsService.getByGroup('messaging_credentials', { maskSensitive: false });
    const messaging = await SettingsService.getByGroup('messaging');
    let host = settingOrEnv(creds, 'smtp_host', 'SMTP_HOST');
    if (typeof host === 'string') host = host.trim();
    const port = settingOrEnv(creds, 'smtp_port', 'SMTP_PORT');
    let user = settingOrEnv(creds, 'smtp_user', 'SMTP_USER');
    if (typeof user === 'string') user = user.trim();
    let pass = settingOrEnv(creds, 'smtp_pass', 'SMTP_PASS');
    if (typeof pass === 'string') {
        pass = pass.trim();
        if (pass.includes(' ') && host && host.includes('gmail')) {
            pass = pass.replace(/\s+/g, '');
        }
    }
    const secure = settingOrEnv(creds, 'smtp_secure', 'SMTP_SECURE');
    const from = settingOrEnv(messaging, 'emailFrom', 'EMAIL_FROM');

    return { host, port, user, pass, secure, from };
};

const requireSetting = (value, label) => {
    if (value === undefined || value === null || String(value).trim() === '') {
        throw new Error(`${label} is required in Admin Settings > Notifications.`);
    }
    return String(value).trim();
};

const createTransporter = async (sensitive = false) => {
    const smtp = await getSmtpConfig();
    const host = requireSetting(smtp.host, 'SMTP Host');
    const port = Number.parseInt(smtp.port, 10) || 587;
    const user = requireSetting(smtp.user, 'SMTP User');
    const pass = requireSetting(smtp.pass, 'SMTP Password');

    // In SMTP & Nodemailer:
    // - Port 465 is SMTPS (Implicit TLS): MUST have secure: true
    // - Port 587 is submission (STARTTLS): MUST have secure: false
    // - Port 25 / 2525: MUST have secure: false
    // Mismatching port and secure causes socket hangs and "Greeting never received" errors.
    let isSecure;
    if (port === 465) {
        isSecure = true;
    } else if (port === 587 || port === 25 || port === 2525) {
        isSecure = false;
    } else {
        isSecure = toBoolean(smtp.secure, false);
    }

    return nodemailer.createTransport({
        host,
        port,
        secure: isSecure,
        requireTLS: sensitive && !isSecure,
        family: 4, // Force IPv4 to prevent hanging on broken or unrouted IPv6 VPS networks
        auth: {
            user,
            pass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
    });
};

/**
 * Send a transactional email via SMTP.
 *
 * @param {Object} payload
 * @param {string} payload.to          - Recipient email address
 * @param {string} payload.subject     - Compiled subject line
 * @param {string} payload.html        - Compiled HTML body
 * @param {string} payload.text        - Compiled plain-text body
 * @param {Buffer} [payload.inlineJpeg] - Embedded artwork
 * @param {string} [payload.inlineJpegCid] - Content ID referenced by the HTML image
 * @param {Object} [payload.headers]   - Optional extra headers (e.g. List-Unsubscribe)
 * @returns {Promise<boolean>}
 */
const send = async ({ to, subject, html, text, headers, sensitive = false, messageId, inlineJpeg, inlineJpegCid }) => {
    if (process.env.NODE_ENV === 'test') {
        // Skip actual delivery in test environments — log only
        logger.debug(`[email.channel] TEST MODE — skipping send to ${to}`);
        return true;
    }

    const smtp = await getSmtpConfig();

    // In development mode, if SMTP credentials are placeholder or unconfigured, simulate email
    if (process.env.NODE_ENV === 'development' && (isPlaceholderCredential(smtp.user) || isPlaceholderCredential(smtp.pass))) {
        if (sensitive) throw new Error('SMTP is not configured for secure delivery.');
        logger.warn(
            `[email.channel] SMTP credentials are not configured or are placeholder (${smtp.user || 'none'}). Real email was not delivered over network. ` +
            `To deliver real emails to inbox, configure valid SMTP credentials in .env or Admin Settings > Notifications.`
        );
        logger.info(
            `\n================= DEV EMAIL NOTIFICATION =================\n` +
            `To: ${to}\n` +
            `Subject: ${subject}\n` +
            `Body:\n${text || html}\n` +
            `==========================================================\n`
        );
        return true;
    }

    const transporter = await createTransporter(sensitive);
    const general = await SettingsService.getByGroup('general');

    const storeName = general.storeName || 'E-Commerce Store';
    const from = requireSetting(smtp.from || smtp.user, 'Sender Email');
    const [sender] = addressparser(from, { flatten: true });

    try {
        await transporter.sendMail({
            from: { name: storeName, address: requireSetting(sender?.address, 'Sender Email') },
            to,
            subject,
            text,
            html,
            ...(Buffer.isBuffer(inlineJpeg) && inlineJpegCid ? { attachments: [{
                filename: 'gift-card.jpg', content: inlineJpeg, contentType: 'image/jpeg',
                cid: inlineJpegCid, contentDisposition: 'inline',
            }] } : {}),
            ...(messageId ? { messageId } : {}),
            ...(headers && typeof headers === 'object' ? { headers } : {}),
        });
        return true;
    } catch (err) {
        if (!sensitive && process.env.NODE_ENV === 'development') {
            logger.error(`[email.channel] SMTP delivery failed: ${err.message}. Email body for ${to}:\n${text || html}`);
        }
        throw err;
    }
};

module.exports = { send, getSmtpConfig, isPlaceholderCredential };
