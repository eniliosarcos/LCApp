'use strict';
const path = require('path');
const express = require('express');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stubModule, request } = require('./helpers');

const backendDir = path.resolve(__dirname, '..');

stubModule(path.join(backendDir, 'lib/logger.js'), { info() {}, warn() {}, error() {} });
stubModule(path.join(backendDir, 'lib/r2.js'), {
  uploadVariants: async () => ({ variants: [], primaryUrl: '' }),
  deleteImageUrls: async () => {},
  extractR2Urls: () => [],
});

function freshRequire(relativePath) {
  const absPath = path.join(backendDir, relativePath);
  delete require.cache[absPath];
  return require(absPath);
}

async function get(router, basePath, url = '') {
  const app = express();
  app.use(basePath, router);
  return request(app, 'GET', `${basePath}${url}`);
}

function loadProductsRouter({ admin = false } = {}) {
  const auth = (req, res, next) => next();
  auth.authenticateOptional = (req, res, next) => {
    req.admin = admin;
    next();
  };
  stubModule(path.join(backendDir, 'middleware/auth.js'), auth);
  return freshRequire('routes/products.js');
}

function loadPublicRouter(relativePath) {
  stubModule(path.join(backendDir, 'middleware/auth.js'), (req, res, next) => next());
  return freshRequire(relativePath);
}

test('GET /api/products usa lean(), mantiene el shape con id y agrega Cache-Control público', async () => {
  stubModule(path.join(backendDir, 'models/Product.js'), {
    find: () => ({
      lean: async () => [
        { _id: 'p1', name: 'Rosa', __v: 0, images: [{ url: 'u', variants: [{ width: 400, url: 'v' }] }] },
      ],
    }),
  });
  const router = loadProductsRouter();

  const res = await get(router, '/api/products');

  assert.equal(res.status, 200);
  assert.equal(res.body[0].id, 'p1');
  assert.equal(res.body[0]._id, undefined);
  assert.equal(res.body[0].__v, undefined);
  assert.equal(res.body[0].images[0].id, 'p1-img-1');
  assert.equal(res.headers['cache-control'], 'public, max-age=30, s-maxage=120');
});

test('GET /api/products?all=true (admin) no cachea la respuesta', async () => {
  stubModule(path.join(backendDir, 'models/Product.js'), {
    find: () => ({ lean: async () => [] }),
  });
  const router = loadProductsRouter({ admin: true });

  const res = await get(router, '/api/products', '?all=true');

  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], undefined);
});

test('GET /api/categories usa lean(), mantiene id y agrega Cache-Control', async () => {
  stubModule(path.join(backendDir, 'models/Category.js'), {
    find: () => ({ lean: async () => [{ _id: 'c1', name: 'Perfumes', __v: 0 }] }),
  });
  const router = loadPublicRouter('routes/categories.js');

  const res = await get(router, '/api/categories');

  assert.equal(res.status, 200);
  assert.equal(res.body[0].id, 'c1');
  assert.equal(res.body[0]._id, undefined);
  assert.equal(res.headers['cache-control'], 'public, max-age=60, s-maxage=300');
});

test('GET /api/config usa lean() y agrega Cache-Control', async () => {
  stubModule(path.join(backendDir, 'models/Config.js'), {
    DEFAULT_CONTACT: {
      key: 'site',
      whatsapp: 'default',
      whatsappDisplay: 'default',
      instagram: 'default',
      telegram: 'default',
    },
    findOne: () => ({
      lean: async () => ({
        whatsapp: '521',
        whatsappDisplay: '+52 1',
        instagram: '@tienda',
        telegram: '@tienda',
      }),
    }),
  });
  const router = loadPublicRouter('routes/config.js');

  const res = await get(router, '/api/config');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    whatsapp: '521',
    whatsappDisplay: '+52 1',
    instagram: '@tienda',
    telegram: '@tienda',
  });
  assert.equal(res.headers['cache-control'], 'public, max-age=60, s-maxage=300');
});
