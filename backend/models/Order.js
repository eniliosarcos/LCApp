const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  amount: { type: Number, required: true },
  date: { type: Date, default: Date.now },
  note: String,
}, { _id: false });

const orderItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true },
  quantity: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isInteger, message: 'La cantidad debe ser un número entero' },
  },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  customerName: { type: String, required: true },
  customerPhone: String,
  items: [orderItemSchema],
  status: { type: String, enum: ['pending', 'confirmed', 'cancelled'], default: 'pending' },
  source: { type: String, enum: ['web', 'manual', 'fiado'], default: 'web' },
  total: { type: Number, required: true, min: 0 },
  paymentStatus: { type: String, enum: ['not_applicable', 'unpaid', 'partial', 'paid'], default: 'not_applicable' },
  amountPaid: { type: Number, default: 0 },
  payments: [paymentSchema],
  createdAt: { type: Date, default: Date.now },
  confirmedAt: Date,
}, {
  timestamps: true,
  toJSON: { virtuals: true, versionKey: false, transform: (doc, ret) => { ret.id = ret._id; delete ret._id; } },
});

// Soporta el barrido de órdenes pending vencidas (status + createdAt) y las métricas por estado/rango.
orderSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('Order', orderSchema);
