const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const discountSchema = new Schema({
    id: { type: ObjectId },
    discountName: { type: String, required: true },
    discountRate: { type: Number, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    isApplyAll: { type: Boolean, default: false },
    createAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.discount || mongoose.model('discount', discountSchema);