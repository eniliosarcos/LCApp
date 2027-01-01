const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Order = require('../models/Order');
const Product = require('../models/Product');
const authenticate = require('../middleware/auth');
const { orderWriteLimiter, orderStatusLimiter } = require('../middleware/rateLimit');
const logger = require('../lib/logger');

// Genera código con prefijo (CAR- para web, MAN- para ventas manuales)
function generateCode(prefix = 'CAR-') {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = prefix;
  for (let i = 0; i < 5; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return code;
}

// Escapa caracteres de regex para usarlos literalmente en una búsqueda
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TTL_DEFAULT_HOURS = 48;

// TTL lazy: horas de vida de una orden pending antes de considerarse abandonada (env ORDER_TTL_HOURS)
function ttlMs() {
  const hours = parseInt(process.env.ORDER_TTL_HOURS, 10);
  return (Number.isFinite(hours) && hours > 0 ? hours : TTL_DEFAULT_HOURS) * 60 * 60 * 1000;
}

// Barrido bajo demanda: las pending más viejas que el TTL pasan a cancelled (no se borran)
async function expireStalePendingOrders() {
  const cutoff = new Date(Date.now() - ttlMs());
  await Order.updateMany(
    { status: 'pending', createdAt: { $lt: cutoff } },
    { $set: { status: 'cancelled' } }
  );
}

// Lectura pura: ¿esta orden pending ya superó el TTL? Se evalúa en memoria, sin escribir en MongoDB.
function isExpiredPending(order) {
  if (!order || order.status !== 'pending') {
    return false;
  }
  const createdAt = new Date(order.createdAt).getTime();
  if (!Number.isFinite(createdAt)) {
    return false;
  }
  return Date.now() - createdAt > ttlMs();
}

const MAX_ORDER_ITEMS = 50;

// Valida items contra el catálogo y recalcula nombre/precio desde MongoDB.
// Ignora productName y price enviados por el cliente.
async function buildOrderItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'Faltan datos: items son requeridos' };
  }
  if (items.length > MAX_ORDER_ITEMS) {
    return { ok: false, error: `La orden no puede superar los ${MAX_ORDER_ITEMS} items` };
  }

  const orderItems = [];
  const quantityByProduct = new Map();

  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Item de orden inválido' };
    }
    if (typeof item.productId !== 'string' || !mongoose.isValidObjectId(item.productId)) {
      return { ok: false, error: 'Producto inválido' };
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      return { ok: false, error: 'Cantidad inválida' };
    }

    const product = await Product.findById(item.productId);
    if (!product || !product.isActive) {
      return { ok: false, error: `Producto no disponible: "${item.productId}"` };
    }

    const key = product._id ? product._id.toString() : item.productId;
    const aggregate = quantityByProduct.get(key) || { name: product.name, stock: product.stock, quantity: 0 };
    aggregate.quantity += item.quantity;
    quantityByProduct.set(key, aggregate);

    orderItems.push({
      productId: product._id ?? item.productId,
      productName: product.name,
      quantity: item.quantity,
      price: product.discountPrice ?? product.price,
    });
  }

  for (const { name, stock, quantity } of quantityByProduct.values()) {
    if (stock < quantity) {
      return {
        ok: false,
        error: `Stock insuficiente para "${name}": disponible ${stock}, solicitado ${quantity}`,
      };
    }
  }

  const total = orderItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  return { ok: true, items: orderItems, total };
}

function groupItemsByProduct(items) {
  const grouped = new Map();
  for (const item of items || []) {
    const key = item.productId.toString();
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      grouped.set(key, {
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
      });
    }
  }
  return [...grouped.values()];
}

async function rollbackStock(decremented) {
  for (const { productId, quantity } of decremented) {
    try {
      await Product.findByIdAndUpdate(productId, { $inc: { stock: quantity } });
    } catch (err) {
      logger.error({ err, productId, quantity }, 'Stock rollback failed');
    }
  }
}

async function decrementStockAtomically(groupedItems) {
  const decremented = [];
  for (const { productId, productName, quantity } of groupedItems) {
    const updated = await Product.findOneAndUpdate(
      { _id: productId, isActive: true, stock: { $gte: quantity } },
      { $inc: { stock: -quantity } },
      { new: true }
    );
    if (!updated) {
      await rollbackStock(decremented);
      return {
        ok: false,
        error: `Stock insuficiente o producto no disponible: "${productName || productId}"`,
      };
    }
    decremented.push({ productId, quantity });
  }
  return { ok: true, decremented };
}

// POST /api/orders — Crear orden desde el carrito
router.post('/', orderWriteLimiter, async (req, res, next) => {
  try {
    const { customerName, customerPhone, items } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos: items son requeridos' });
    }

    const itemsResult = await buildOrderItems(items);
    if (!itemsResult.ok) {
      logger.warn({ items: Array.isArray(items) ? items.map(i => i?.productId) : items, error: itemsResult.error }, 'Validation failed (order creation)');
      return res.status(400).json({ error: itemsResult.error });
    }

    const order = await Order.create({
      code: generateCode(),
      customerName: customerName || 'Cliente web',
      customerPhone,
      items: itemsResult.items,
      total: itemsResult.total,
      status: 'pending',
    });

    logger.info({ code: order.code, itemCount: itemsResult.items.length, total: itemsResult.total }, 'Order created');
    res.status(201).json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'POST /api/orders' }, 'Failed to create order');
    res.status(500).json({ error: 'Error al crear la orden' });
  }
});

// POST /api/orders/manual — Registrar una venta externa (admin), descuenta stock
router.post('/manual', authenticate, async (req, res, next) => {
  try {
    const { customerName, customerPhone, saleDate, items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos: items son requeridos' });
    }

    let saleAt = new Date();
    if (saleDate) {
      saleAt = new Date(saleDate);
      if (Number.isNaN(saleAt.getTime())) {
        return res.status(400).json({ error: 'Fecha de venta inválida' });
      }
      if (saleAt.getTime() > Date.now()) {
        return res.status(400).json({ error: 'La fecha de venta no puede ser futura' });
      }
    }

    const orderItems = [];
    const quantityByProduct = new Map();
    for (const item of items) {
      const product = await Product.findById(item.productId);
      if (!product || !product.isActive) {
        return res.status(400).json({ error: `Producto no disponible: "${item.productId}"` });
      }
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity < 1) {
        return res.status(400).json({ error: `Cantidad inválida para "${product.name}"` });
      }
      const totalQuantity = (quantityByProduct.get(product._id.toString())?.quantity || 0) + quantity;
      quantityByProduct.set(product._id.toString(), {
        name: product.name,
        stock: product.stock,
        quantity: totalQuantity,
      });
      const unitPrice = item.price !== undefined && item.price !== null
        ? Number(item.price)
        : (product.discountPrice ?? product.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return res.status(400).json({ error: `Precio inválido para "${product.name}"` });
      }
      orderItems.push({ productId: product._id, productName: product.name, quantity, price: unitPrice });
    }

    // Validar stock agregado por producto: el mismo producto en varias líneas no puede sobre-vender
    for (const { name, stock, quantity } of quantityByProduct.values()) {
      if (stock < quantity) {
        return res.status(400).json({
          error: `Stock insuficiente para "${name}": disponible ${stock}, solicitado ${quantity}`,
        });
      }
    }

    const total = orderItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    const groupedItems = groupItemsByProduct(orderItems);
    const stockResult = await decrementStockAtomically(groupedItems);
    if (!stockResult.ok) {
      logger.warn({ items: groupedItems.map(i => i.productId), error: stockResult.error }, 'Stock validation failed (manual sale)');
      return res.status(400).json({ error: stockResult.error });
    }

    let order;
    try {
      order = await Order.create({
        code: generateCode('MAN-'),
        customerName: customerName || 'Cliente de mostrador',
        customerPhone,
        items: orderItems,
        status: 'confirmed',
        source: 'manual',
        total,
        createdAt: saleAt,
        confirmedAt: saleAt,
      });
    } catch (err) {
      await rollbackStock(stockResult.decremented);
      throw err;
    }

    for (const item of groupedItems) {
      logger.info({ code: order.code, product: item.productName, qty: item.quantity }, 'Stock decremented (manual sale)');
    }
    logger.info({ code: order.code, itemCount: orderItems.length, total }, 'Manual order created');
    res.status(201).json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'POST /api/orders/manual' }, 'Failed to create manual order');
    res.status(500).json({ error: 'Error al registrar la venta' });
  }
});

// GET /api/orders — Listar órdenes paginadas (admin)
router.get('/', authenticate, async (req, res, next) => {
  try {
    await expireStalePendingOrders();
    const { status, q } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (q && q.trim()) filter.code = { $regex: escapeRegExp(q.trim()), $options: 'i' };

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({
      orders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders' }, 'Failed to list orders');
    res.status(500).json({ error: 'Error al listar órdenes' });
  }
});

// POST /api/orders/credit — Registrar venta a crédito (fiado), descuenta stock
router.post('/credit', authenticate, async (req, res, next) => {
  try {
    const { customerName, customerPhone, items } = req.body;

    if (!customerName || !customerName.trim()) {
      return res.status(400).json({ error: 'El nombre del cliente es obligatorio' });
    }
    if (!customerPhone || !customerPhone.trim()) {
      return res.status(400).json({ error: 'El teléfono del cliente es obligatorio' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos: items son requeridos' });
    }

    const orderItems = [];
    const quantityByProduct = new Map();
    for (const item of items) {
      const product = await Product.findById(item.productId);
      if (!product || !product.isActive) {
        return res.status(400).json({ error: `Producto no disponible: "${item.productId}"` });
      }
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity < 1) {
        return res.status(400).json({ error: `Cantidad inválida para "${product.name}"` });
      }
      const totalQuantity = (quantityByProduct.get(product._id.toString())?.quantity || 0) + quantity;
      quantityByProduct.set(product._id.toString(), {
        name: product.name,
        stock: product.stock,
        quantity: totalQuantity,
      });
      const unitPrice = item.price !== undefined && item.price !== null
        ? Number(item.price)
        : (product.discountPrice ?? product.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return res.status(400).json({ error: `Precio inválido para "${product.name}"` });
      }
      orderItems.push({ productId: product._id, productName: product.name, quantity, price: unitPrice });
    }

    for (const { name, stock, quantity } of quantityByProduct.values()) {
      if (stock < quantity) {
        return res.status(400).json({
          error: `Stock insuficiente para "${name}": disponible ${stock}, solicitado ${quantity}`,
        });
      }
    }

    const total = orderItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    const groupedItems = groupItemsByProduct(orderItems);
    const stockResult = await decrementStockAtomically(groupedItems);
    if (!stockResult.ok) {
      logger.warn({ items: groupedItems.map(i => i.productId), error: stockResult.error }, 'Stock validation failed (credit sale)');
      return res.status(400).json({ error: stockResult.error });
    }

    let order;
    try {
      order = await Order.create({
        code: generateCode('FIA-'),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        items: orderItems,
        status: 'confirmed',
        source: 'fiado',
        total,
        paymentStatus: 'unpaid',
        amountPaid: 0,
        confirmedAt: new Date(),
      });
    } catch (err) {
      await rollbackStock(stockResult.decremented);
      throw err;
    }

    for (const item of groupedItems) {
      logger.info({ code: order.code, product: item.productName, qty: item.quantity }, 'Stock decremented (credit sale)');
    }
    logger.info({ code: order.code, customer: order.customerName, total }, 'Credit sale created');
    res.status(201).json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'POST /api/orders/credit' }, 'Failed to create credit sale');
    res.status(500).json({ error: 'Error al registrar el fiado' });
  }
});

// GET /api/orders/credit — Listar fiados paginados (admin)
router.get('/credit', authenticate, async (req, res, next) => {
  try {
    const { paymentStatus, q } = req.query;
    const filter = { source: 'fiado' };
    if (paymentStatus && paymentStatus !== 'all') filter.paymentStatus = paymentStatus;
    if (q && q.trim()) {
      const regex = { $regex: escapeRegExp(q.trim()), $options: 'i' };
      filter.$or = [{ customerName: regex }, { code: regex }];
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const totalPending = await Order.aggregate([
      { $match: { source: 'fiado', paymentStatus: { $in: ['unpaid', 'partial'] } } },
      { $group: { _id: null, total: { $sum: { $subtract: ['$total', '$amountPaid'] } } } },
    ]);

    res.json({
      orders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      totalPending: totalPending[0]?.total || 0,
    });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders/credit' }, 'Failed to list credit sales');
    res.status(500).json({ error: 'Error al listar fiados' });
  }
});

// POST /api/orders/:id/payments — Registrar abono a un fiado
router.post('/:id/payments', authenticate, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    if (order.source !== 'fiado') {
      return res.status(400).json({ error: 'Esta orden no es un fiado' });
    }
    if (order.paymentStatus === 'paid') {
      return res.status(400).json({ error: 'Este fiado ya está completamente pagado' });
    }

    const { amount, note } = req.body;
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
    }

    const remaining = order.total - order.amountPaid;
    if (numAmount > remaining + 0.001) {
      return res.status(400).json({ error: `El monto excede el saldo pendiente de $${remaining.toFixed(2)}` });
    }

    order.payments.push({ amount: numAmount, date: new Date(), note: note || undefined });
    order.amountPaid = Math.round((order.amountPaid + numAmount) * 100) / 100;
    order.paymentStatus = order.amountPaid >= order.total ? 'paid' : 'partial';
    await order.save();

    logger.info({ code: order.code, amount: numAmount, remaining: order.total - order.amountPaid }, 'Payment recorded');
    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'POST /api/orders/:id/payments' }, 'Failed to record payment');
    res.status(500).json({ error: 'Error al registrar el abono' });
  }
});

// PATCH /api/orders/:id/total — Corregir el total de un fiado (no toca items ni stock)
router.patch('/:id/total', authenticate, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    if (order.source !== 'fiado') {
      return res.status(400).json({ error: 'Esta orden no es un fiado' });
    }

    const numTotal = Number(req.body?.total);
    if (!Number.isFinite(numTotal) || numTotal <= 0) {
      return res.status(400).json({ error: 'El total debe ser un número mayor a 0' });
    }
    if (numTotal + 0.001 < order.amountPaid) {
      return res.status(400).json({
        error: `El total no puede ser menor a lo ya abonado de $${order.amountPaid.toFixed(2)}`,
      });
    }

    order.total = Math.round(numTotal * 100) / 100;
    order.paymentStatus = order.total <= order.amountPaid + 0.001 ? 'paid' : order.amountPaid > 0 ? 'partial' : 'unpaid';
    await order.save();

    logger.info(
      { code: order.code, total: order.total, remaining: order.total - order.amountPaid },
      'Credit total corrected'
    );
    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'PATCH /api/orders/:id/total' }, 'Failed to correct credit total');
    res.status(500).json({ error: 'Error al corregir el total del fiado' });
  }
});

// GET /api/orders/stats — Resumen de ventas (admin)
router.get('/stats', authenticate, async (req, res, next) => {
  try {
    await expireStalePendingOrders();
    const totalOrders = await Order.countDocuments();
    const pendingOrders = await Order.countDocuments({ status: 'pending' });
    const confirmedOrders = await Order.countDocuments({ status: 'confirmed' });
    const cancelledOrders = await Order.countDocuments({ status: 'cancelled' });
    const totalRevenue = await Order.aggregate([
      { $match: { status: 'confirmed' } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]);
    res.json({
      totalOrders,
      pendingOrders,
      confirmedOrders,
      cancelledOrders,
      totalRevenue: totalRevenue[0]?.total || 0,
    });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders/stats' }, 'Failed to get order stats');
    res.status(500).json({ error: 'Error al obtener estadísticas' });
  }
});

// GET /api/orders/summary?range=day|week|month — Resumen de ventas por período calendario (admin)
router.get('/summary', authenticate, async (req, res, next) => {
  try {
    await expireStalePendingOrders();
    const range = ['day', 'week', 'month'].includes(req.query.range) ? req.query.range : 'week';
    const tzOffset = parseInt(req.query.offset, 10) || 0;
    const now = new Date();

    const userLocalMs = now.getTime() - tzOffset * 60000;
    const d = new Date(userLocalMs);
    const fromDayUTC = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) + tzOffset * 60000;
    const dayOfWeek = d.getDay();
    const startOfWeekUTC = fromDayUTC - ((dayOfWeek + 6) % 7) * 86400000;
    const startOfMonthUTC = Date.UTC(d.getFullYear(), d.getMonth(), 1) + tzOffset * 60000;
    const fromMs = range === 'day' ? fromDayUTC : range === 'week' ? startOfWeekUTC : startOfMonthUTC;
    const from = new Date(fromMs);

    const [sales, cancelled, pending, totalOrders, totals, topProducts, byCategory] = await Promise.all([
      Order.countDocuments({ status: 'confirmed', createdAt: { $gte: from } }),
      Order.countDocuments({ status: 'cancelled', createdAt: { $gte: from } }),
      Order.countDocuments({ status: 'pending', createdAt: { $gte: from } }),
      Order.countDocuments({ createdAt: { $gte: from } }),
      Order.aggregate([
        { $match: { status: 'confirmed', createdAt: { $gte: from } } },
        { $unwind: '$items' },
        { $group: {
            _id: null,
            revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
            units: { $sum: '$items.quantity' },
          } },
      ]),
      Order.aggregate([
        { $match: { status: 'confirmed', createdAt: { $gte: from } } },
        { $unwind: '$items' },
        { $group: {
            _id: { productId: '$items.productId', productName: '$items.productName' },
            units: { $sum: '$items.quantity' },
            revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
          } },
        { $sort: { units: -1, revenue: -1 } },
        { $limit: 20 },
        { $project: { _id: 0, productId: '$_id.productId', productName: '$_id.productName', units: 1, revenue: 1 } },
      ]),
      Order.aggregate([
        { $match: { status: 'confirmed', createdAt: { $gte: from } } },
        { $unwind: '$items' },
        { $lookup: { from: 'products', localField: 'items.productId', foreignField: '_id', as: 'product' } },
        { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
        { $lookup: { from: 'categories', localField: 'product.categoryId', foreignField: '_id', as: 'category' } },
        { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
        { $group: {
            _id: { $ifNull: ['$category.name', 'Sin categoría'] },
            units: { $sum: '$items.quantity' },
            revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
          } },
        { $project: { _id: 0, categoryName: '$_id', units: 1, revenue: 1 } },
        { $sort: { revenue: -1 } },
      ]),
    ]);

    res.json({
      range,
      from: from.toISOString(),
      to: now.toISOString(),
      sales,
      cancelled,
      pending,
      totalOrders,
      revenue: totals[0]?.revenue || 0,
      units: totals[0]?.units || 0,
      topProducts,
      byCategory,
    });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders/summary' }, 'Failed to get order summary');
    res.status(500).json({ error: 'Error al obtener resumen' });
  }
});

// GET /api/orders/:code/status — Estado de la orden por código (público)
router.get('/:code/status', orderStatusLimiter, async (req, res, next) => {
  try {
    const order = await Order.findOne({ code: req.params.code }, { code: 1, status: 1, confirmedAt: 1, createdAt: 1 });
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    const status = isExpiredPending(order) ? 'cancelled' : order.status;
    res.json({ code: order.code, status, confirmedAt: order.confirmedAt });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders/:code/status' }, 'Failed to get order status');
    res.status(500).json({ error: 'Error al consultar estado' });
  }
});

// PATCH /api/orders/:code/items — Actualizar items de una orden pendiente (público)
router.patch('/:code/items', orderWriteLimiter, async (req, res, next) => {
  try {
    const { items } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'Faltan datos: items son requeridos' });
    }

    const order = await Order.findOne({ code: req.params.code });
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    if (order.status !== 'pending') {
      logger.warn({ code: req.params.code, status: order.status }, 'Attempted to update non-pending order');
      return res.status(400).json({ error: `No se puede actualizar una orden con estado "${order.status}"` });
    }
    if (isExpiredPending(order)) {
      logger.warn({ code: req.params.code, createdAt: order.createdAt }, 'Attempted to update expired pending order');
      return res.status(400).json({ error: 'La orden expiró y ya no se puede actualizar' });
    }

    const itemsResult = await buildOrderItems(items);
    if (!itemsResult.ok) {
      logger.warn({ code: req.params.code, error: itemsResult.error }, 'Validation failed (order items update)');
      return res.status(400).json({ error: itemsResult.error });
    }

    order.items = itemsResult.items;
    order.total = itemsResult.total;
    await order.save();

    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'PATCH /api/orders/:code/items' }, 'Failed to update order items');
    res.status(500).json({ error: 'Error al actualizar la orden' });
  }
});

// GET /api/orders/:code — Buscar por código
router.get('/:code', authenticate, async (req, res, next) => {
  try {
    const order = await Order.findOne({ code: req.params.code });
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'GET /api/orders/:code' }, 'Failed to get order');
    res.status(500).json({ error: 'Error al buscar la orden' });
  }
});

// PATCH /api/orders/:id/confirm — Confirmar orden → descuenta stock
router.patch('/:id/confirm', authenticate, async (req, res, next) => {
  try {
    const found = await Order.findById(req.params.id);
    if (!found) return res.status(404).json({ error: 'Orden no encontrada' });
    if (isExpiredPending(found)) {
      logger.warn({ code: found.code, createdAt: found.createdAt }, 'Attempted to confirm expired pending order');
      return res.status(400).json({ error: 'La orden expiró y ya no se puede confirmar' });
    }

    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { $set: { status: 'confirmed', confirmedAt: new Date() } },
      { new: true }
    );
    if (!order) {
      const existing = await Order.findById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Orden no encontrada' });
      logger.warn({ code: existing.code, status: existing.status }, 'Attempted to confirm non-pending order');
      return res.status(400).json({ error: `No se puede confirmar una orden con estado "${existing.status}"` });
    }

    const groupedItems = groupItemsByProduct(order.items);
    const stockResult = await decrementStockAtomically(groupedItems);
    if (!stockResult.ok) {
      await Order.findOneAndUpdate(
        { _id: order._id, status: 'confirmed' },
        { $set: { status: 'pending' }, $unset: { confirmedAt: 1 } }
      );
      logger.warn({ code: order.code, error: stockResult.error }, 'Stock validation failed (order confirm)');
      return res.status(400).json({ error: stockResult.error });
    }

    for (const item of groupedItems) {
      logger.info({ code: order.code, product: item.productName, qty: item.quantity }, 'Stock decremented (order confirmed)');
    }
    logger.info({ code: order.code, total: order.total }, 'Order confirmed');
    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'PATCH /api/orders/:id/confirm' }, 'Failed to confirm order');
    res.status(500).json({ error: 'Error al confirmar la orden' });
  }
});

// PATCH /api/orders/:id/cancel — Cancelar orden
router.patch('/:id/cancel', authenticate, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    if (order.status !== 'pending') {
      logger.warn({ code: order.code, status: order.status }, 'Attempted to cancel non-pending order');
      return res.status(400).json({ error: `No se puede cancelar una orden con estado "${order.status}"` });
    }

    order.status = 'cancelled';
    await order.save();

    logger.info({ code: order.code }, 'Order cancelled');
    res.json(order);
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, route: 'PATCH /api/orders/:id/cancel' }, 'Failed to cancel order');
    res.status(500).json({ error: 'Error al cancelar la orden' });
  }
});

module.exports = router;
