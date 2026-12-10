const jwt = require('../../services/auth-service/node_modules/jsonwebtoken');
const verifyToken = require('../../services/auth-service/src/middleware/verifyToken');
const requireRole = require('../../services/auth-service/src/middleware/requireRole');

describe('Rehat Singh Jagirdar (2410998574) - Auth JWT & Role-Based Access Control', () => {
  const ORIGINAL_SECRET = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = 'medilink_jest_test_secret_key';
  });

  afterAll(() => {
    process.env.JWT_SECRET = ORIGINAL_SECRET;
  });

  test('1. verifyToken rejects request without Authorization Bearer header with 401 AppError', () => {
    const req = { headers: {} };
    const next = jest.fn();

    verifyToken(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect(err.statusCode).toBe(401);
  });

  test('2. verifyToken decodes valid JWT, sets req.user { userId, role }, and calls next()', () => {
    const token = jwt.sign({ userId: 'user_123', role: 'patient' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const next = jest.fn();

    verifyToken(req, {}, next);

    expect(req.user).toEqual({ userId: 'user_123', role: 'patient' });
    expect(next).toHaveBeenCalledWith();
  });

  test('3. verifyToken passes JsonWebTokenError to next(err) when token is invalid/tampered', () => {
    const req = { headers: { authorization: 'Bearer invalid.jwt.token' } };
    const next = jest.fn();

    verifyToken(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.name).toBe('JsonWebTokenError');
  });

  test('4. requireRole permits user whose role matches allowed roles', () => {
    const middleware = requireRole('doctor', 'admin');
    const req = { user: { userId: 'doc_1', role: 'doctor' } };
    const next = jest.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledWith();
  });

  test('5. requireRole denies mismatched role with 403 and missing req.user with 401', () => {
    const adminOnly = requireRole('admin');

    const nextForbidden = jest.fn();
    adminOnly({ user: { userId: 'pat_1', role: 'patient' } }, {}, nextForbidden);
    expect(nextForbidden.mock.calls[0][0].statusCode).toBe(403);

    const nextUnauth = jest.fn();
    adminOnly({}, {}, nextUnauth);
    expect(nextUnauth.mock.calls[0][0].statusCode).toBe(401);
  });
});
