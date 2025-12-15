const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const favoriteSchema = new Schema({
    UserID: { type: ObjectId, ref: 'user', required: true },
    ProductID: { type: ObjectId, ref: 'product', required: true },
    CreatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.favorite || mongoose.model('favorite', favoriteSchema);