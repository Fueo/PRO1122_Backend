const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const orderSchema = new Schema({
    userId: { type: ObjectId, ref: 'user' },
    fullname: { type: String, required: true },
    address: { type: String, required: true },
    phone: { type: String, required: true },
    note: { type: String },
    transactionCode: { type: String, default: "" }, // Mã giao dịch
    status: {
        type: String,
        default: "Pending", // Mặc định là Pending
        enum: ["Pending", "Processing", "Shipping", "Delivered", "Cancelled"] // Chỉ cho phép các giá trị này
    },
    // Cập nhật enum cho paymentmethod
    paymentmethod: {
        type: String,
        required: true,
        enum: ["COD", "QR", "ZaloPay"]
    },
    isPaid: { type: Boolean, default: false },
    total: { type: Number, required: true },
    createAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.order || mongoose.model('order', orderSchema);