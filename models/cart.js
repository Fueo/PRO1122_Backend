const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const cartSchema = new Schema({
    userId: { type: ObjectId, ref: "user", required: true },
    productId: { type: ObjectId, ref: "product", required: true },
    quantity: { type: Number, min: 1, default: 1, required: true },
    price: { type: Number, required: true },
    updateAt: { type: Date, default: Date.now },
});

// Khóa chính kép (userId + productId)
cartSchema.index({ userId: 1, productId: 1 }, { unique: true });

module.exports = mongoose.models.cart || mongoose.model('cart', cartSchema);