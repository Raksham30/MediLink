const jwt = require('jsonwebtoken');
const { AppError } = require('./errorHandler');

/**
 * Middleware: validates the JWT access token from the Authorization: Bearer header.
 * Attaches { userId, role } to req.user on success.
 *
 * This middleware is designed to be reusable across microservices.
 * Any service that shares the same JWT_SECRET can use it to verify tokens
 * issued by the Auth Service.
 */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('Access denied. No token provided.', 401));
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = { userId: decoded.userId, role: decoded.role };
    next();
  } catch (error) {
    // JsonWebTokenError and TokenExpiredError will be caught by errorHandler
    return next(error);
  }
};

module.exports = verifyToken;
