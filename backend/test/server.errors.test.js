'use strict';
const path = require('path');
const express = require('express');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadOrdersRouter, stubModule, request } = require('./helpers');

const loggerPath = path.resolve(__dirname, '../lib/logger.js');
const errorHandlerPath = path.resolve(__dirname, '../middleware/errorHandler.js');
stubModule(loggerPath, { info() {}, warn() {}, error() {} });
delete require.cache[errorHandlerPath];
const errorHandler = require('../middleware/errorHandler');

function appWith(errorFactory) {
  const app = express();
  app.get('/boom', (req, res, next) => next(errorFactory()));
  app.use(errorHandler);
  return app;
}

test('el manejador global responde 400 ante un CastError de Mongoose', async () => {
  const err = new Error('Cast to ObjectId failed for value "x"');
  err.name = 'CastError';
  const res = await request(appWith(() => err), 'GET', '/boom');

  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'ID inválido' });
});

test('el manejador global mantiene 500 para errores no mapeados', async () => {
  const res = await request(appWith(() => new Error('boom')), 'GET', '/boom');

  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: 'Algo salió mal' });
});

test('PATCH /api/orders/:id/cancel responde 400 cuando la ruta captura un CastError', async () => {
  const castError = new Error('Cast to ObjectId failed for value "o1"');
  castError.name = 'CastError';
  const Order = {
    findById: async () => {
      throw castError;
    },
  };
  const router = loadOrdersRouter({ Order, Product: {} });
  const app = express();
  app.use('/api/orders', router);
  app.use(errorHandler);

  const res = await request(app, 'PATCH', '/api/orders/o1/cancel');

  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'ID inválido' });
});
