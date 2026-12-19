'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { loadOrdersRouter, callRoute } = require('./helpers');

const P1 = new mongoose.Types.ObjectId().toString();
const P2 = new mongoose.Types.ObjectId().toString();

function product(overrides = {}) {
  return { _id: P1, name: 'Rosa', isActive: true, stock: 10, price: 50, discountPrice: 40, ...overrides };
}

function productStub(map) {
  return { findById: async id => map[id] || null };
}

test('POST / recalcula precio y nombre desde MongoDB e ignora los del cliente', async () => {
  let saved;
  const Order = {
    create: async doc => {
      saved = doc;
      return { ...doc, _id: 'o1' };
    },
  };
  const Product = productStub({
    [P1]: product(),
    [P2]: { _id: P2, name: 'Labial', isActive: true, stock: 5, price: 12, discountPrice: null },
  });
  const router = loadOrdersRouter({ Order, Product });

  const res = await callRoute(router, 'POST', '/', {
    body: {
      items: [
        { productId: P1, productName: 'Falso', quantity: 2, price: 0.01 },
        { productId: P2, productName: 'Otro falso', quantity: 1, price: 0 },
      ],
    },
  });

  assert.equal(res.status, 201);
  assert.equal(saved.total, 92);
  assert.deepEqual(saved.items, [
    { productId: P1, productName: 'Rosa', quantity: 2, price: 40 },
    { productId: P2, productName: 'Labial', quantity: 1, price: 12 },
  ]);
});

test('POST / rechaza cantidades inválidas', async () => {
  for (const quantity of [0, -1, 1.5, '2', null]) {
    let created = false;
    const Order = { create: async () => { created = true; return {}; } };
    const router = loadOrdersRouter({ Order, Product: productStub({ [P1]: product() }) });

    const res = await callRoute(router, 'POST', '/', {
      body: { items: [{ productId: P1, quantity }] },
    });

    assert.equal(res.status, 400, `quantity=${String(quantity)}`);
    assert.match(res.body.error, /Cantidad inválida/i);
    assert.equal(created, false);
  }
});

test('POST / rechaza producto inactivo', async () => {
  let created = false;
  const Order = { create: async () => { created = true; return {}; } };
  const router = loadOrdersRouter({
    Order,
    Product: productStub({ [P1]: product({ isActive: false }) }),
  });

  const res = await callRoute(router, 'POST', '/', {
    body: { items: [{ productId: P1, quantity: 1 }] },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Producto no disponible/i);
  assert.equal(created, false);
});

test('POST / rechaza producto inexistente', async () => {
  let created = false;
  const Order = { create: async () => { created = true; return {}; } };
  const router = loadOrdersRouter({ Order, Product: productStub({}) });

  const res = await callRoute(router, 'POST', '/', {
    body: { items: [{ productId: P1, quantity: 1 }] },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Producto no disponible/i);
  assert.equal(created, false);
});

test('POST / valida stock agregado cuando el mismo producto viene en varias líneas', async () => {
  let created = false;
  const Order = { create: async () => { created = true; return {}; } };
  const router = loadOrdersRouter({
    Order,
    Product: productStub({ [P1]: product({ stock: 3 }) }),
  });

  const res = await callRoute(router, 'POST', '/', {
    body: {
      items: [
        { productId: P1, quantity: 2 },
        { productId: P1, quantity: 2 },
      ],
    },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Stock insuficiente/i);
  assert.match(res.body.error, /disponible 3/);
  assert.match(res.body.error, /solicitado 4/);
  assert.equal(created, false);
});

test('PATCH /:code/items recalcula precio y nombre desde MongoDB e ignora los del cliente', async () => {
  let saved = false;
  const order = {
    status: 'pending',
    items: [],
    total: 0,
    save: async function () {
      saved = true;
      return this;
    },
  };
  const Order = { findOne: async () => order };
  const router = loadOrdersRouter({ Order, Product: productStub({ [P1]: product() }) });

  const res = await callRoute(router, 'PATCH', '/CAR-ABC12/items', {
    body: {
      items: [{ productId: P1, productName: 'Falso', quantity: 3, price: 0.01 }],
    },
  });

  assert.equal(res.status, 200);
  assert.equal(saved, true);
  assert.equal(order.total, 120);
  assert.deepEqual(order.items, [
    { productId: P1, productName: 'Rosa', quantity: 3, price: 40 },
  ]);
});

test('PATCH /:code/items rechaza cantidad inválida, producto inactivo o inexistente', async () => {
  const cases = [
    [{ productId: P1, quantity: 0 }, { [P1]: product() }, /Cantidad inválida/i],
    [{ productId: P1, quantity: 1 }, { [P1]: product({ isActive: false }) }, /Producto no disponible/i],
    [{ productId: P1, quantity: 1 }, {}, /Producto no disponible/i],
  ];

  for (const [item, products, expectedError] of cases) {
    let saved = false;
    const order = {
      status: 'pending',
      save: async () => { saved = true; },
    };
    const Order = { findOne: async () => order };
    const router = loadOrdersRouter({ Order, Product: productStub(products) });

    const res = await callRoute(router, 'PATCH', '/CAR-ABC12/items', {
      body: { items: [item] },
    });

    assert.equal(res.status, 400);
    assert.match(res.body.error, expectedError);
    assert.equal(saved, false);
  }
});
