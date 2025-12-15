const { create } = require('hbs');
const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const productSchema = new Schema({
    id: { type: ObjectId },
    name: { type: String, required: true },
    description: { type: String },
    image: { type: String },
    price: { type: Number, default: 0 },
    quantity: { type: Number, default: 1 },
    view: { type: Number, default: 0 },
    pages: { type: Number, default: 0 },
    favorite: { type: Number, default: 0 },
    publishDate: { type: Date },
    status: { type: Boolean, default: true },
    categoryID: {
        type: Schema.Types.ObjectId,
        ref: 'category',
        default: null,
        required: false
    },
    authorID: {
        type: Schema.Types.ObjectId,
        ref: 'author',
        required: true
    },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.product || mongoose.model('product', productSchema);
// product -----> products