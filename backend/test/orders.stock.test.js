'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadOrdersRouter, callRoute } = require('./helpers');

function product(overrides = {}) {
  return { _id: 'p1', name: 'Rosa', isActive: true, stock: 10, price: 50, discountPrice: null, ...overrides };
}

function makeOrderController(order) {
  return {
    async findOneAndUpdate(filter, update) {
      if (filter._id !== undefined && String(filter._id) !== String(order._id)) return null;
      if (filter.status && order.status !== filter.status) return null;
      if (update.$set) Object.assign(order, update.$set);
      if (update.$unset) {
        for (const key of Object.keys(update.$unset)) delete order[key];
      }
      return { ...order };
    },
    async findById() {
      return { ...order };
    },
  };
}

function makeProductController({ products = {}, missingStock = new Set() } = {}) {
  const decrements = [];
  const rollbacks = [];

  return {
    decrements,
    rollbacks,
    Product: {
      async findById(id) {
        return products[id] || null;
      },
      async findOneAndUpdate(filter, update) {
        decrements.push({ filter, update });
        if (missingStock.has(String(filter._id))) return null;
        const base = products[String(filter._id)] || product({ _id: filter._id });
        return { ...base, stock: base.stock + update.$inc.stock };
      },
      async findByIdAndUpdate(id, update) {
        rollbacks.push({ id, update });
        return {};
      },
    },
  };
}

test('PATCH /:id/confirm no descuenta stock dos veces en confirmaciones simultáneas', async () => {
  const order = {
    _id: 'o1',
    code: 'CAR-ABC12',
    status: 'pending',
    items: [{ productId: 'p1', productName: 'Rosa', quantity: 2 }],
    total: 100,
  };
  const Order = makeOrderController(order);
  const { Product, decrements } = makeProductController({
    products: { p1: product() },
  });
  // Añade latencia al claim para que ambas peticiones se solapen.
  const findOneAndUpdate = Order.findOneAndUpdate;
  Order.findOneAndUpdate = async (filter, update) => {
    const result = await findOneAndUpdate(filter, update);
    await new Promise(resolve => setTimeout(resolve, 10));
    return result;
  };
  const router = loadOrdersRouter({ Order, Product });

  const [first, second] = await Promise.all([
    callRoute(router, 'PATCH', '/o1/confirm'),
    callRoute(router, 'PATCH', '/o1/confirm'),
  ]);

  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.equal(order.status, 'confirmed');
  assert.equal(decrements.length, 1);
  assert.deepEqual(decrements[0], {
    filter: { _id: 'p1', isActive: true, stock: { $gte: 2 } },
    update: { $inc: { stock: -2 } },
  });
});

test('PATCH /:id/confirm hace rollback si el segundo producto no tiene stock y deja la orden pending', async () => {
  const order = {
    _id: 'o1',
    code: 'CAR-ROLL1',
    status: 'pending',
    items: [
      { productId: 'p1', productName: 'Rosa', quantity: 2 },
      { productId: 'p2', productName: 'Labial', quantity: 3 },
    ],
    total: 100,
  };
  const Order = makeOrderController(order);
  const { Product, decrements, rollbacks } = makeProductController({
    products: {
      p1: product(),
      p2: product({ _id: 'p2', name: 'Labial' }),
    },
    missingStock: new Set(['p2']),
  });
  const router = loadOrdersRouter({ Order, Product });

  const res = await callRoute(router, 'PATCH', '/o1/confirm');

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Stock insuficiente/i);
  assert.equal(order.status, 'pending');
  assert.equal(order.confirmedAt, undefined);
  assert.equal(decrements.length, 2);
  assert.deepEqual(rollbacks, [{ id: 'p1', update: { $inc: { stock: 2 } } }]);
});

test('POST /credit hace rollback si el segundo producto no tiene stock y no crea la orden', async () => {
  const products = {
    p1: product(),
    p2: product({ _id: 'p2', name: 'Labial', price: 20 }),
  };
  let created = false;
  const Order = {
    create: async doc => {
      created = true;
      return doc;
    },
  };
  const { Product, decrements, rollbacks } = makeProductController({
    products,
    missingStock: new Set(['p2']),
  });
  const router = loadOrdersRouter({ Order, Product });

  const res = await callRoute(router, 'POST', '/credit', {
    body: {
      customerName: 'María',
      customerPhone: '123',
      items: [
        { productId: 'p1', quantity: 2 },
        { productId: 'p2', quantity: 3 },
      ],
    },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Stock insuficiente/i);
  assert.equal(created, false);
  assert.equal(decrements.length, 2);
  assert.deepEqual(rollbacks, [{ id: 'p1', update: { $inc: { stock: 2 } } }]);
});

test('POST /manual hace rollback si el segundo producto no tiene stock y no crea la orden', async () => {
  const products = {
    p1: product(),
    p2: product({ _id: 'p2', name: 'Labial', price: 20 }),
  };
  let created = false;
  const Order = {
    create: async doc => {
      created = true;
      return doc;
    },
  };
  const { Product, rollbacks } = makeProductController({
    products,
    missingStock: new Set(['p2']),
  });
  const router = loadOrdersRouter({ Order, Product });

  const res = await callRoute(router, 'POST', '/manual', {
    body: {
      items: [
        { productId: 'p1', quantity: 2 },
        { productId: 'p2', quantity: 3 },
      ],
    },
  });

  assert.equal(res.status, 400);
  assert.match(res.body.error, /Stock insuficiente/i);
  assert.equal(created, false);
  assert.deepEqual(rollbacks, [{ id: 'p1', update: { $inc: { stock: 2 } } }]);
});

test('POST /credit agrupa cantidades del mismo producto en un solo descuento atómico', async () => {
  let created;
  const Order = {
    create: async doc => {
      created = doc;
      return { ...doc, _id: 'o1', code: 'FIA-ABC12' };
    },
  };
  const { Product, decrements } = makeProductController({
    products: { p1: product({ stock: 10 }) },
  });
  const router = loadOrdersRouter({ Order, Product });

  const res = await callRoute(router, 'POST', '/credit', {
    body: {
      customerName: 'María',
      customerPhone: '123',
      items: [
        { productId: 'p1', quantity: 2 },
        { productId: 'p1', quantity: 3 },
      ],
    },
  });

  assert.equal(res.status, 201);
  assert.equal(created.total, 250);
  assert.equal(decrements.length, 1);
  assert.deepEqual(decrements[0], {
    filter: { _id: 'p1', isActive: true, stock: { $gte: 5 } },
    update: { $inc: { stock: -5 } },
  });
});
