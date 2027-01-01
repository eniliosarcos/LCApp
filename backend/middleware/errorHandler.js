const logger = require('../lib/logger');

// Manejador global de errores: CastError (p. ej. ObjectId inválido en la ruta) → 400;
// cualquier otro error → 500 con mensaje genérico y detalle solo en el logger.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err && err.name === 'CastError') {
    logger.warn({ err, route: req.originalUrl }, 'Invalid identifier');
    return res.status(400).json({ error: 'ID inválido' });
  }
  logger.error({ err, route: req.originalUrl }, 'Unhandled error');
  res.status(500).json({ error: 'Algo salió mal' });
}

module.exports = errorHandler;
