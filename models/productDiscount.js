const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const productDiscountSchema = new Schema({
    productId: {
        type: Schema.Types.ObjectId,
        ref: 'product',
        required: true
    },
    discountId: {
        type: Schema.Types.ObjectId,
        ref: 'discount',
        required: true
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
});
productDiscountSchema.index({ productId: 1, discountId: 1 }, { unique: true });

module.exports = mongoose.models.product_discount || mongoose.model('product_discount', productDiscountSchema);