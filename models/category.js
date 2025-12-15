const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const categorySchema = new Schema({
    id: { type: ObjectId },
    cateName: { type: String },
    createAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.category || mongoose.model('category', categorySchema);
// category -----> categories