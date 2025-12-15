const express = require('express');
const router = express.Router();
const Discount = require("../models/discount");
const ProductDiscount = require("../models/productDiscount");

const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

// --------------------- PUBLIC ROUTES ---------------------

// 1. GET all discounts
router.get("/", async (req, res) => {
    try {
        const discounts = await Discount.find().sort({ createAt: -1 });
        res.status(200).json({ status: true, data: discounts });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. GET discount by ID
router.get("/:id", async (req, res) => {
    try {
        const discount = await Discount.findById(req.params.id);
        if (!discount) {
            return res.status(404).json({ status: false, message: "Không tìm thấy mã giảm giá" });
        }

        // Lấy danh sách sản phẩm liên quan (Deep Populate)
        const productRelations = await ProductDiscount.find({ discountId: req.params.id })
            .populate({
                path: 'productId',
                populate: [
                    { path: 'categoryID' },
                    { path: 'authorID' }
                ]
            });

        // Lọc sản phẩm null (tránh lỗi nếu sản phẩm gốc bị xóa)
        const productsList = productRelations
            .map(rel => rel.productId)
            .filter(product => product !== null);

        const responseData = {
            ...discount.toObject(),
            appliedProducts: productsList
        };

        res.status(200).json({ status: true, data: responseData });
    } catch (e) {
        console.error(e);
        res.status(500).json({ status: false, message: e.message });
    }
});

// --------------------- PROTECTED ROUTES ---------------------

// 3. POST: Add new discount
router.post("/add", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const { discountName, discountRate, startDate, endDate, productIds } = req.body;

        // 1. Validate
        if (!discountName || !discountRate || !startDate || !endDate) {
            return res.status(400).json({ status: false, message: "Vui lòng điền đầy đủ thông tin" });
        }

        if (new Date(startDate) >= new Date(endDate)) {
            return res.status(400).json({ status: false, message: "Ngày kết thúc phải sau ngày bắt đầu" });
        }

        const exists = await Discount.findOne({ discountName });
        if (exists) {
            return res.status(400).json({ status: false, message: "Tên mã giảm giá đã tồn tại" });
        }

        // --- XỬ LÝ LOGIC APPLY ALL ---
        // Nếu không có productIds hoặc mảng rỗng => Là Apply All
        const isAll = (!productIds || !Array.isArray(productIds) || productIds.length === 0);

        // 2. Lưu Discount chính
        const newDiscount = new Discount({
            discountName,
            discountRate,
            startDate,
            endDate,
            isApplyAll: isAll // Lưu trạng thái vào DB
        });
        const savedDiscount = await newDiscount.save();

        // 3. Lưu bảng phụ (Chỉ khi KHÔNG PHẢI là Apply All)
        if (!isAll) {
            const pivotData = productIds.map(prodId => ({
                productId: prodId,
                discountId: savedDiscount._id
            }));
            await ProductDiscount.insertMany(pivotData);
        }

        res.status(201).json({ status: true, message: "Thêm mã giảm giá thành công", data: savedDiscount });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. PUT: Update discount
router.put("/update/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const { discountName, discountRate, startDate, endDate, productIds } = req.body;

        const discount = await Discount.findById(req.params.id);
        if (!discount) {
            return res.status(404).json({ status: false, message: "Không tìm thấy mã giảm giá" });
        }

        // 1. Update thông tin cơ bản
        if (discountName) {
            const exists = await Discount.findOne({ discountName });
            if (exists && exists._id.toString() !== req.params.id) {
                return res.status(400).json({ status: false, message: "Tên mã giảm giá đã tồn tại" });
            }
            discount.discountName = discountName;
        }

        if (discountRate) discount.discountRate = discountRate;

        let newStart = startDate ? new Date(startDate) : discount.startDate;
        let newEnd = endDate ? new Date(endDate) : discount.endDate;

        if (newStart >= newEnd) {
            return res.status(400).json({ status: false, message: "Ngày kết thúc phải sau ngày bắt đầu" });
        }

        if (startDate) discount.startDate = startDate;
        if (endDate) discount.endDate = endDate;

        // --- XỬ LÝ LOGIC CẬP NHẬT SẢN PHẨM & APPLY ALL ---
        // Chỉ xử lý nếu client có gửi field productIds lên
        if (productIds && Array.isArray(productIds)) {

            // Bước A: Xác định trạng thái mới
            const isAll = productIds.length === 0;
            discount.isApplyAll = isAll; // Cập nhật cờ trong bảng chính

            // Bước B: Xóa hết liên kết cũ trong bảng phụ
            await ProductDiscount.deleteMany({ discountId: req.params.id });

            // Bước C: Thêm liên kết mới (Chỉ nếu KHÔNG phải Apply All)
            if (!isAll) {
                const pivotData = productIds.map(prodId => ({
                    productId: prodId,
                    discountId: req.params.id
                }));
                await ProductDiscount.insertMany(pivotData);
            }
        }

        const updatedDiscount = await discount.save();

        res.status(200).json({ status: true, message: "Cập nhật thành công", data: updatedDiscount });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 5. DELETE discount
router.delete("/delete/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const discountId = req.params.id;

        const deletedDiscount = await Discount.findByIdAndDelete(discountId);
        if (!deletedDiscount) {
            return res.status(404).json({ status: false, message: "Không tìm thấy mã giảm giá để xóa" });
        }

        // Xóa dữ liệu liên quan
        await ProductDiscount.deleteMany({ discountId: discountId });

        res.status(200).json({ status: true, message: "Xóa mã giảm giá thành công" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;