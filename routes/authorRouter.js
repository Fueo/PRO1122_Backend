const express = require('express');
const router = express.Router();
const Author = require("../models/author");
const cloudinary = require("../config/cloudinary");
const upload = require("../middlewares/upload");
const streamifier = require('streamifier');

// Import Middleware
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

/**
 * Helper: Upload file lên Cloudinary
 */
const uploadToCloudinary = async (fileBuffer) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'authors' }, // Lưu vào folder authors
            (error, result) => {
                if (error) reject(error);
                else resolve(result.secure_url);
            }
        );
        streamifier.createReadStream(fileBuffer).pipe(stream);
    });
};

// --------------------- PUBLIC ROUTES (Ai cũng xem được) ---------------------

// 1. GET all authors
router.get("/", async (req, res) => {
    try {
        const authors = await Author.find();
        res.status(200).json({ status: true, data: authors });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. GET author by ID
router.get("/:id", async (req, res) => {
    try {
        const author = await Author.findById(req.params.id);
        if (!author) {
            return res.status(404).json({ status: false, message: "Không tìm thấy tác giả" });
        }
        res.status(200).json({ status: true, data: author });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// --------------------- PRIVATE ROUTES (Chỉ Admin - Role 2) ---------------------

// 3. POST: Add new author
// Middleware: Kiểm tra đăng nhập -> Kiểm tra quyền Admin -> Upload ảnh -> Xử lý logic
router.post("/add", verifyToken, authorizeRoles(1, 2), upload.single('avatar'), async (req, res) => {
    try {
        const { name, description } = req.body;

        if (!name || !description) {
            return res.status(400).json({ status: false, message: "Vui lòng nhập tên và mô tả tác giả" });
        }

        let avatarUrl = "";
        if (req.file) {
            avatarUrl = await uploadToCloudinary(req.file.buffer);
        }

        const newAuthor = new Author({
            name,
            description,
            avatar: avatarUrl
        });

        await newAuthor.save();

        res.status(201).json({ status: true, message: "Thêm tác giả thành công", data: newAuthor });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. PUT: Update author
router.put("/update/:id", verifyToken, authorizeRoles(1, 2), upload.single('avatar'), async (req, res) => {
    try {
        const { name, description } = req.body;

        const author = await Author.findById(req.params.id);
        if (!author) {
            return res.status(404).json({ status: false, message: "Không tìm thấy tác giả" });
        }

        if (name !== undefined) author.name = name;
        if (description !== undefined) author.description = description;
        author.createAt = author.createAt; // giữ nguyên ngày tạo
        if (req.file) {
            const avatarUrl = await uploadToCloudinary(req.file.buffer);
            author.avatar = avatarUrl;
        }

        const updatedAuthor = await author.save();

        res.status(200).json({ status: true, message: "Cập nhật tác giả thành công", data: updatedAuthor });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 5. DELETE author
router.delete("/delete/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const deletedAuthor = await Author.findByIdAndDelete(req.params.id);
        if (!deletedAuthor) {
            return res.status(404).json({ status: false, message: "Không tìm thấy tác giả để xóa" });
        }

        res.status(200).json({ status: true, message: "Xóa tác giả thành công" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;