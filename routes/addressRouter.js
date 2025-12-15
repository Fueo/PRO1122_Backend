const express = require('express');
const router = express.Router();
const Address = require("../models/address"); // Đảm bảo đường dẫn đúng tới file model

// Middleware bảo mật
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

// --- 1. Áp dụng verifyToken cho TOÀN BỘ router (Phải login mới dùng được) ---
router.use(verifyToken);

// =========================================================================
// PHẦN 1: USER ROUTES (Người dùng quản lý địa chỉ của chính họ)
// =========================================================================

// 1. GET: Lấy danh sách (Sắp xếp: Mặc định lên đầu, sau đó đến mới nhất)
router.get("/", async (req, res) => {
    try {
        const userId = req.user.id;
        // Sort: isDefault giảm dần (true trước), createAt giảm dần (mới trước)
        const addresses = await Address.find({ userId: userId })
            .sort({ isDefault: -1, createAt: -1 });
        res.status(200).json({ status: true, data: addresses });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. POST: Thêm địa chỉ mới
router.post("/add", async (req, res) => {
    try {
        // Dùng let cho isDefault để có thể gán lại giá trị
        let { name, address, phone, tag, isDefault } = req.body;
        const userId = req.user.id;

        if (!name || !address || !phone) {
            return res.status(400).json({ status: false, message: "Thiếu thông tin bắt buộc" });
        }

        // 1. Đếm số lượng địa chỉ hiện có của user
        const addressCount = await Address.countDocuments({ userId: userId });

        // 2. Logic Mặc định:
        // Nếu đây là địa chỉ đầu tiên (count == 0), BẮT BUỘC gán isDefault = true
        if (addressCount === 0) {
            isDefault = true;
        }

        // 3. Nếu địa chỉ mới này là mặc định (do user chọn HOẶC do là địa chỉ đầu tiên)
        // Thì cần reset tất cả địa chỉ cũ về false (chỉ cần làm khi đã có ít nhất 1 địa chỉ cũ)
        if (isDefault === true && addressCount > 0) {
            await Address.updateMany({ userId: userId }, { isDefault: false });
        }

        // 4. Tạo địa chỉ mới
        const newAddress = new Address({
            name,
            address,
            phone,
            tag: tag || "Nhà riêng",
            userId: userId,
            isDefault: isDefault || false // Dùng biến isDefault đã qua xử lý logic ở trên
        });

        await newAddress.save();
        res.status(201).json({ status: true, message: "Thêm thành công", data: newAddress });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 3. PUT: Cập nhật địa chỉ
router.put("/update/:id", async (req, res) => {
    try {
        const { name, address, phone, tag, isDefault } = req.body;
        const addressId = req.params.id;
        const userId = req.user.id;

        const addressItem = await Address.findOne({ _id: addressId, userId: userId });
        if (!addressItem) return res.status(404).json({ status: false, message: "Không tìm thấy" });

        // Logic: Nếu sửa thành mặc định, bỏ mặc định các cái khác
        if (isDefault === true) {
            await Address.updateMany({ userId: userId, _id: { $ne: addressId } }, { isDefault: false });
            addressItem.isDefault = true;
        }
        // Lưu ý: Không cho phép user tự bỏ tick mặc định nếu nó đang là mặc định duy nhất 
        // (Trừ khi họ set cái khác làm mặc định, logic đó nằm ở dòng if trên).
        // Tuy nhiên để đơn giản, ta cứ gán giá trị nếu có gửi lên.

        if (name !== undefined) addressItem.name = name;
        if (address !== undefined) addressItem.address = address;
        if (phone !== undefined) addressItem.phone = phone;
        if (tag !== undefined) addressItem.tag = tag;

        await addressItem.save();
        res.status(200).json({ status: true, message: "Cập nhật thành công", data: addressItem });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. DELETE: Xóa địa chỉ
router.delete("/delete/:id", async (req, res) => {
    try {
        const addressId = req.params.id;
        const userId = req.user.id;

        // 1. Tìm và xóa địa chỉ
        const deletedAddress = await Address.findOneAndDelete({ _id: addressId, userId: userId });

        if (!deletedAddress) {
            return res.status(404).json({ status: false, message: "Không tìm thấy địa chỉ hoặc bạn không có quyền xóa" });
        }

        // 2. Kiểm tra logic gán lại mặc định
        // Nếu địa chỉ vừa xóa là địa chỉ mặc định (isDefault == true)
        if (deletedAddress.isDefault) {

            // Tìm một địa chỉ còn lại của user (Lấy cái mới nhất)
            const replacementAddress = await Address.findOne({ userId: userId })
                .sort({ createAt: -1 }); // Sắp xếp cái mới nhất lên đầu

            // Nếu tìm thấy địa chỉ thay thế (nghĩa là user vẫn còn ít nhất 1 địa chỉ)
            if (replacementAddress) {
                replacementAddress.isDefault = true;
                await replacementAddress.save();
            }
        }

        res.status(200).json({ status: true, message: "Xóa địa chỉ thành công" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});
// =========================================================================
// PHẦN 2: ADMIN ROUTES (Quản lý toàn bộ địa chỉ hệ thống)
// =========================================================================

// GET: Lấy tất cả địa chỉ của tất cả user (Chỉ Admin - Role 2)
router.get("/all-system", authorizeRoles(2), async (req, res) => {
    try {
        // populate('userId', 'name email') giúp hiển thị thông tin người sở hữu địa chỉ
        const addresses = await Address.find().populate('userId', 'name email username');
        res.status(200).json({ status: true, data: addresses });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// GET: Lấy danh sách địa chỉ của một User cụ thể (Dành cho Admin check)
router.get("/by-user/:userId", authorizeRoles(2), async (req, res) => {
    try {
        const addresses = await Address.find({ userId: req.params.userId });
        res.status(200).json({ status: true, data: addresses });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;