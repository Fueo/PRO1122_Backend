const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const orderDetailSchema = new Schema({
    orderId: { type: ObjectId, ref: "order", required: true },
    productId: { type: ObjectId, ref: "product", required: true },
    quantity: { type: Number, min: 1 },
    totalprice: { type: Number, min: 0 },
});

// 🔹 Khai báo "khóa chính kép" (orderId + productId)
orderDetailSchema.index({ orderId: 1, productId: 1 }, { unique: true });

module.exports = mongoose.models.orderDetail || mongoose.model('orderDetail', orderDetailSchema);