const express = require('express');
const router = express.Router();
const Category = require("../models/category");
const Product = require("../models/product");

// Middleware bảo mật
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

// --------------------- PUBLIC ROUTES (Không cần Token) ---------------------

// 1. GET all categories và lọc ra những danh mục không có sản phẩm (Ai cũng xem được)
router.get("/", async (req, res) => {
    try {
        const categories = await Category.aggregate([
            // 1. (Tùy chọn) Chỉ lấy danh mục active nếu bảng Category có field status
            // { $match: { status: true } }, 

            // 2. JOIN sang bảng products để kiểm tra
            {
                $lookup: {
                    from: "products",       // Tên collection trong DB (thường là số nhiều)
                    localField: "_id",      // ID của Category
                    foreignField: "categoryID", // Field trong Product trỏ về Category
                    as: "products"          // Tên mảng kết quả tạm thời
                }
            },

            // 3. Đếm số lượng sản phẩm HỢP LỆ trong mảng vừa join
            // Chỉ đếm sp có status: true và quantity > 0
            {
                $addFields: {
                    activeProductCount: {
                        $size: {
                            $filter: {
                                input: "$products",
                                as: "p",
                                cond: {
                                    $and: [
                                        { $eq: ["$$p.status", true] },
                                        { $gt: ["$$p.quantity", 0] }
                                    ]
                                }
                            }
                        }
                    }
                }
            },

            // 4. Lọc bỏ các Category không có sản phẩm nào hợp lệ
            { $match: { activeProductCount: { $gt: 0 } } },

            // 5. Xóa field "products" nặng nề đi, chỉ giữ lại thông tin Category
            { $project: { products: 0, activeProductCount: 0 } }
        ]);

        res.status(200).json({ status: true, data: categories });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/get-total-category", async (req, res) => {
    try {
        const count = await Category.countDocuments();
        res.status(200).json({ status: true, data: count });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. GET category by ID (Ai cũng xem được)
router.get("/:id", async (req, res) => {
    try {
        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ status: false, message: "Không tìm thấy danh mục" });
        }
        res.status(200).json({ status: true, data: category });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// --------------------- PROTECTED ROUTES (Cần Token & Quyền) ---------------------

router.get("/admin/all", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const categories = await Category.find().sort({ createdAt: -1 });

        res.status(200).json({
            status: true,
            data: categories
        });
    } catch (e) {
        res.status(500).json({
            status: false,
            message: e.message
        });
    }
}
);

// 3. POST: Add new category 
// Chỉ user có role 1 hoặc 2 (Nhân viên hoặc Admin) mới được thêm
router.post("/add", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const { cateName } = req.body;

        if (!cateName) {
            return res.status(400).json({ status: false, message: "Tên danh mục không được để trống" });
        }

        const exists = await Category.findOne({ cateName });
        if (exists) {
            return res.status(400).json({ status: false, message: "Tên danh mục đã tồn tại" });
        }

        const newCategory = new Category({ cateName });
        await newCategory.save();

        res.status(201).json({ status: true, message: "Thêm danh mục thành công", data: newCategory });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. PUT: Update category 
// Chỉ user có role 1 hoặc 2 mới được sửa
router.put("/update/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const { cateName } = req.body;

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ status: false, message: "Không tìm thấy danh mục" });
        }

        if (cateName) {
            const exists = await Category.findOne({ cateName });
            if (exists && exists._id.toString() !== req.params.id) {
                return res.status(400).json({ status: false, message: "Tên danh mục đã tồn tại" });
            }
            category.cateName = cateName;
        }

        const updatedCategory = await category.save();

        res.status(200).json({ status: true, message: "Cập nhật thành công", data: updatedCategory });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 5. DELETE category 
// Chỉ user có role 1 hoặc 2 mới được xóa
router.delete("/delete/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        // Logic: Tìm tất cả sp có categoryID trùng khớp và update categoryID thành null
        await Product.updateMany(
            { categoryID: req.params.id },
            { categoryID: null }
        );

        const deletedCategory = await Category.findByIdAndDelete(req.params.id);
        if (!deletedCategory) {
            return res.status(404).json({ status: false, message: "Không tìm thấy danh mục để xóa" });
        }

        res.status(200).json({ status: true, message: "Xóa danh mục thành công" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;