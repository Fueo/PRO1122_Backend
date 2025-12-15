const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const addressSchema = new Schema({
    id: { type: ObjectId },
    name: { type: String, required: true },
    address: { type: String },
    phone: { type: String },
    tag: { type: String },
    userId: { type: ObjectId, ref: 'user' },
    isDefault: { type: Boolean, default: false },
    createAt: { type: Date, default: Date.now }
});


module.exports = mongoose.models.address || mongoose.model('address', addressSchema);