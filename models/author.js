const mongoose = require('mongoose');;
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const authorSchema = new Schema({
    id: { type: ObjectId },
    name: { type: String, required: true },
    description: { type: String, required: true },
    avatar: { type: String },
    createAt: { type: Date, default: Date.now },
});

module.exports = mongoose.models.author || mongoose.model('author', authorSchema);