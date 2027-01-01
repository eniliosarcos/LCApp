'use strict';
const path = require('path');
const express = require('express');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, stubModule } = require('./helpers');

const backendDir = path.resolve(__dirname, '..');

stubModule(path.join(backendDir, 'lib/logger.js'), { info() {}, warn() {}, error() {} });
stubModule(path.join(backendDir, 'lib/r2.js'), {
  uploadVariants: async () => ({ variants: [], primaryUrl: '' }),
  deleteImageUrls: async () => {},
  extractR2Urls: () => [],
});

const auth = (req, res, next) => next();
auth.authenticateOptional = (req, res, next) => next();
stubModule(path.join(backendDir, 'middleware/auth.js'), auth);

delete require.cache[path.join(backendDir, 'middleware/errorHandler.js')];
const errorHandler = require('../middleware/errorHandler');

test('GET /api/products/:id con ObjectId inválido responde 400 vía handler global (CastError real de Mongoose)', async () => {
  const productsPath = path.join(backendDir, 'routes/products.js');
  delete require.cache[productsPath];
  const router = require(productsPath);
  const app = express();
  app.use('/api/products', router);
  app.use(errorHandler);

  const res = await request(app, 'GET', '/api/products/not-an-objectid');

  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { error: 'ID inválido' });
});
