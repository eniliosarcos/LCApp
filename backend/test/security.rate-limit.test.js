'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadOrdersRouter } = require('./helpers');

const rateLimitPath = path.resolve(__dirname, '../middleware/rateLimit.js');
const ordersPath = path.resolve(__dirname, '../routes/orders.js');
const authPath = path.resolve(__dirname, '../routes/auth.js');

function freshOrdersRouter(stubs) {
  delete require.cache[rateLimitPath];
  delete require.cache[ordersPath];
  return loadOrdersRouter(stubs);
}

function freshAuthRouter() {
  delete require.cache[rateLimitPath];
  delete require.cache[authPath];
  return require(authPath);
}

function request(router, basePath, method, url, body) {
  return new Promise((resolve, reject) => {
    const app = express();
    app.use(express.json());
    app.use(basePath, router);
    const server = app.listen(0, () => {
      const data = body === undefined ? null : JSON.stringify(body);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: `${basePath}${url}`,
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          },
        },
        res => {
          let raw = '';
          res.on('data', chunk => { raw += chunk; });
          res.on('end', () => {
            server.close();
            let json = null;
            try { json = JSON.parse(raw); } catch { /* no-op */ }
            resolve({ status: res.statusCode, body: json });
          });
        }
      );
      req.on('error', err => {
        server.close();
        reject(err);
      });
      if (data) req.write(data);
      req.end();
    });
  });
}

test('POST /api/auth/login responde 429 tras 10 intentos', async () => {
  const router = freshAuthRouter();

  for (let i = 0; i < 10; i++) {
    const res = await request(router, '/api/auth', 'POST', '/login', {});
    assert.equal(res.status, 400);
  }

  const blocked = await request(router, '/api/auth', 'POST', '/login', {});
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Demasiados intentos/i);
});

test('POST /api/orders responde 429 tras 20 peticiones', async () => {
  const mongoose = require('mongoose');
  const productId = new mongoose.Types.ObjectId().toString();
  const Product = {
    findById: async () => ({
      _id: productId,
      name: 'Rosa',
      isActive: true,
      stock: 10,
      price: 50,
      discountPrice: null,
    }),
  };
  const Order = { create: async doc => ({ ...doc, _id: 'o1' }) };
  const router = freshOrdersRouter({ Order, Product });
  const body = { items: [{ productId, quantity: 1 }] };

  for (let i = 0; i < 20; i++) {
    const res = await request(router, '/api/orders', 'POST', '/', body);
    assert.equal(res.status, 201);
  }

  const blocked = await request(router, '/api/orders', 'POST', '/', body);
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Demasiadas solicitudes de pedido/i);
});

test('PATCH /api/orders/:code/items responde 429 tras 20 peticiones', async () => {
  const mongoose = require('mongoose');
  const productId = new mongoose.Types.ObjectId().toString();
  const Product = {
    findById: async () => ({
      _id: productId,
      name: 'Rosa',
      isActive: true,
      stock: 10,
      price: 50,
      discountPrice: null,
    }),
  };
  const order = {
    status: 'pending',
    items: [],
    total: 0,
    save: async function () { return this; },
  };
  const Order = { findOne: async () => order };
  const router = freshOrdersRouter({ Order, Product });
  const body = { items: [{ productId, quantity: 1 }] };

  for (let i = 0; i < 20; i++) {
    const res = await request(router, '/api/orders', 'PATCH', '/CAR-ABC12/items', body);
    assert.equal(res.status, 200);
  }

  const blocked = await request(router, '/api/orders', 'PATCH', '/CAR-ABC12/items', body);
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Demasiadas solicitudes de pedido/i);
});

test('GET /api/orders/:code/status responde 429 tras 60 consultas', async () => {
  const Order = {
    updateMany: async () => ({}),
    findOne: async () => null,
  };
  const router = freshOrdersRouter({ Order, Product: {} });

  for (let i = 0; i < 60; i++) {
    const res = await request(router, '/api/orders', 'GET', '/CAR-ABC12/status');
    assert.equal(res.status, 404);
  }

  const blocked = await request(router, '/api/orders', 'GET', '/CAR-ABC12/status');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Demasiadas consultas de estado/i);
});
