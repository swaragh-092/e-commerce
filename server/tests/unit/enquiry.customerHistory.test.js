import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const jwt = require('jsonwebtoken');
const { Enquiry, Product, RefreshToken, Setting, User } = require('../../src/modules');
const { errorHandler } = require('../../src/middleware/errorHandler.middleware');
const router = require('../../src/modules/enquiry/enquiry.routes');

const accountId = '11111111-1111-4111-8111-111111111111';
const otherAccountId = '22222222-2222-4222-8222-222222222222';
const jwtSecret = 'test-secret-for-customer-enquiry-history';
const row = {
  id: 'enquiry-id', product: { name: 'Marigold' }, status: 'closed_converted',
  message: 'Do you have a 50g pack?', createdAt: '2026-11-01T10:00:00Z',
  email: 'purchasing@example.com', submittedByUserId: accountId, assignedUserId: 'staff-id',
  replies: [{ id: 'reply-id', message: 'Yes.', createdAt: '2026-11-02T10:00:00Z', senderId: 'staff-id', senderName: 'staff@example.com' }],
};

const requestHistory = ({ id, query = {} } = {}) => new Promise((resolve) => {
  const token = id && jwt.sign({ id, sid: 'test-session' }, jwtSecret, {
    expiresIn: 60,
    issuer: process.env.JWT_ISSUER || 'ecommerce-pro',
    audience: process.env.JWT_AUDIENCE || 'ecommerce-pro-client',
  });
  const req = { method: 'GET', url: '/mine', query, headers: {}, cookies: { auth_access_token: token } };
  const res = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(status) { this.statusCode = status; return this; },
    json(body) { resolve({ code: this.statusCode, body, headers: this.headers }); },
  };
  router.handle(req, res, (error) => errorHandler(error, req, res));
});

beforeEach(() => {
  vi.stubEnv('JWT_ACCESS_SECRET', jwtSecret);
  vi.spyOn(Setting, 'findAll').mockRejectedValue(new Error('History must not depend on feature settings'));
  vi.spyOn(RefreshToken, 'findByPk').mockResolvedValue({ expiresAt: new Date(Date.now() + 60_000) });
  vi.spyOn(User, 'findByPk').mockImplementation(async id => ({ id, roles: ['customer'], status: 'active' }));
  vi.spyOn(Enquiry, 'findAndCountAll').mockImplementation(async ({ where }) => (
    where.submittedByUserId === accountId ? { count: 11, rows: [row] } : { count: 0, rows: [] }
  ));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('GET /enquiries/mine', () => {
  it('requires an authenticated account with account access', async () => {
    expect(await requestHistory()).toMatchObject({ code: 401 });
    User.findByPk.mockResolvedValueOnce({ id: accountId, roles: [], status: 'active' });
    expect(await requestHistory({ id: accountId })).toMatchObject({ code: 403 });
    expect(Enquiry.findAndCountAll).not.toHaveBeenCalled();
  });

  it('uses the session ID for ownership and strips internal enquiry and reply metadata', async () => {
    const response = await requestHistory({ id: accountId, query: { page: '2', limit: '10', submittedByUserId: otherAccountId } });
    expect(response).toMatchObject({
      code: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: { meta: { page: 2, limit: 10, total: 11, totalPages: 2 } },
    });
    expect(response.body.data).toEqual([{
      id: row.id, subject: 'Marigold', status: 'closed', message: row.message, createdAt: row.createdAt,
      replies: [{ id: 'reply-id', message: 'Yes.', createdAt: '2026-11-02T10:00:00Z' }],
    }]);
    expect(Enquiry.findAndCountAll).toHaveBeenCalledWith(expect.objectContaining({
      where: { submittedByUserId: accountId },
      include: [{ model: Product, as: 'product', attributes: ['name'], required: false }],
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 10, offset: 10,
    }));
    expect(Setting.findAll).not.toHaveBeenCalled();
  });

  it('never returns another account’s enquiries when an account ID is supplied in the query', async () => {
    const response = await requestHistory({ id: otherAccountId, query: { submittedByUserId: accountId } });
    expect(response).toMatchObject({ code: 200, body: { data: [], meta: { total: 0 } } });
  });

  it('rejects an out-of-range page size before querying history', async () => {
    expect(await requestHistory({ id: accountId, query: { limit: 26 } })).toMatchObject({ code: 400 });
    expect(Enquiry.findAndCountAll).not.toHaveBeenCalled();
  });
});
