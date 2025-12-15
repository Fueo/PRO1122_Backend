const multer = require('multer');

// Lưu file trong bộ nhớ trước khi upload
const storage = multer.memoryStorage();
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
    fileFilter: (req, file, cb) => {
        if (!file.mimetype.startsWith("image/")) {
            cb(new Error("File không phải hình ảnh"));
        }
        cb(null, true);
    }
});
module.exports = upload;