const { rateLimit } = require('express-rate-limit');

function createJsonRateLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res, _next, options) => {
      res.status(options.statusCode).json({ error: message });
    },
  });
}

const loginLimiter = createJsonRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: 'Demasiados intentos de inicio de sesión. Intenta más tarde.',
});

const orderWriteLimiter = createJsonRateLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  message: 'Demasiadas solicitudes de pedido. Intenta más tarde.',
});

const orderStatusLimiter = createJsonRateLimiter({
  windowMs: 5 * 60 * 1000,
  limit: 60,
  message: 'Demasiadas consultas de estado. Intenta más tarde.',
});

module.exports = {
  createJsonRateLimiter,
  loginLimiter,
  orderWriteLimiter,
  orderStatusLimiter,
};
