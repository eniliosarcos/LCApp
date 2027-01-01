'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadOrdersRouter, callRoute } = require('./helpers');

const HOUR_MS = 60 * 60 * 1000;

function expiredOrder(overrides = {}) {
  return {
    _id: 'o1',
    code: 'CAR-OLD12',
    status: 'pending',
    createdAt: new Date(Date.now() - 49 * HOUR_MS),
    items: [],
    total: 0,
    ...overrides,
  };
}

function forbiddenUpdateMany() {
  return async () => {
    throw new Error('updateMany no debe ejecutarse en una lectura');
  };
}

test('GET /:code/status devuelve cancelled para una pending vencida sin escribir en MongoDB', async () => {
  const order = expiredOrder();
  const Order = {
    updateMany: forbiddenUpdateMany(),
    findOne: async () => ({ code: order.code, status: order.status, createdAt: order.createdAt }),
  };
  const router = loadOrdersRouter({ Order, Product: {} });

  const res = await callRoute(router, 'GET', `/${order.code}/status`);

  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'cancelled');
  assert.equal(res.body.code, order.code);
});

test('GET /:code/status mantiene pending para una orden dentro del TTL', async () => {
  const createdAt = new Date(Date.now() - 1 * HOUR_MS);
  const Order = {
    updateMany: forbiddenUpdateMany(),
    findOne: async () => ({ code: 'CAR-NEW12', status: 'pending', createdAt }),
  };
  const router = loadOrdersRouter({ Order, Product: {} });

  const res = await callRoute(router, 'GET', '/CAR-NEW12/status');

  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'pending');
});

test('PATCH /:code/items rechaza con 400 una pending vencida y no la guarda', async () => {
  let saved = false;
  const order = expiredOrder({
    save: async function () {
      saved = true;
      return this;
    },
  });
  const Order = { findOne: async () => order, updateMany: forbiddenUpdateMany() };
  const router = loadOrdersRouter({ Order, Product: { findById: async () => null } });

  const res = await callRoute(router, 'PATCH', `/${order.code}/items`, {
    body: { items: [{ productId: 'p1', quantity: 1 }] },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /expiró/i);
  assert.equal(saved, false);
});

test('PATCH /:id/confirm rechaza con 400 una pending vencida sin reclamarla', async () => {
  const order = expiredOrder({ _id: 'o-old' });
  const Order = {
    findById: async () => ({ ...order }),
    findOneAndUpdate: async () => {
      throw new Error('findOneAndUpdate no debe ejecutarse sobre una orden vencida');
    },
  };
  const router = loadOrdersRouter({ Order, Product: {} });

  const res = await callRoute(router, 'PATCH', `/${order._id}/confirm`);

  assert.equal(res.status, 400);
  assert.match(res.body.error, /expiró/i);
});
