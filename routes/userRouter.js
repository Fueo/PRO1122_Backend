const express = require('express');
const router = express.Router();
const User = require("../models/user");
const cloudinary = require("../config/cloudinary");
const upload = require("../middlewares/upload");
const streamifier = require('streamifier');
const bcrypt = require('bcrypt');

// Middleware bảo mật
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

// ==================================================================
//  KHU VỰC CẦN ĐĂNG NHẬP (TỪ DÒNG NÀY TRỞ XUỐNG)
// ==================================================================
router.use(verifyToken);

// Helper Upload
const uploadToCloudinary = async (fileBuffer) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'avatars' },
            (error, result) => {
                if (error) reject(error);
                else resolve(result.secure_url);
            }
        );
        streamifier.createReadStream(fileBuffer).pipe(stream);
    });
};

router.get("/", authorizeRoles(2), async (req, res) => {
    try {
        const users = await User.find().select('-password');
        res.status(200).json({ status: true, data: users });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/get-total-account", authorizeRoles(1, 2), async (req, res) => {
    try {
        const count = await User.countDocuments();
        res.status(200).json({ status: true, data: count });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/:id", async (req, res) => {
    try {
        const user = await User.findById(req.params.id).select('-password');
        if (!user) return res.status(404).json({ status: false, message: "User not found" });
        res.status(200).json({ status: true, data: user });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});




router.post("/add", authorizeRoles(2), upload.single('avatar'), async (req, res) => {
    try {
        const { username, password, name, email, role } = req.body;
        const exists = await User.findOne({ $or: [{ username }, { email }] });
        if (exists) return res.status(400).json({ status: false, message: "Username hoặc Email đã tồn tại" });

        let avatarUrl = "";
        if (req.file) avatarUrl = await uploadToCloudinary(req.file.buffer);

        const newUser = new User({
            username, password, name, email,
            role: Number(role) || 0,
            avatar: avatarUrl
        });
        await newUser.save();
        const { password: pw, ...userData } = newUser.toObject();
        res.status(201).json({ status: true, message: "Thêm user thành công", data: userData });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put("/update/:id", authorizeRoles(2), async (req, res) => {
    try {
        const requesterId = req.user.id; // ID người sửa (Admin A)
        const targetId = req.params.id;  // ID người bị sửa (Admin B)
        const updates = req.body;        // Dữ liệu mới (ví dụ: { role: 0 })

        const targetUser = await User.findById(targetId);
        if (!targetUser) {
            return res.status(404).json({ status: false, message: "User không tồn tại" });
        }

        // --- LOGIC VÁ LỖ HỔNG "HẠ BỆ" ---

        // Trường hợp 1: Admin A đang cố sửa thông tin của Admin B (người khác)
        if (targetUser.role === 2 && requesterId !== targetId) {
            // CHẶN NGAY LẬP TỨC
            // Bất kể là sửa tên, sửa email, hay sửa role đều cấm hết.
            return res.status(403).json({
                status: false,
                message: "Quyền lực ngang hàng: Bạn không thể chỉnh sửa thông tin của một Admin khác."
            });
        }

        // Trường hợp 2: Admin A đang sửa chính mình (requesterId === targetId)
        // Cần xem xét: Có cho phép tự hạ quyền mình xuống không?
        // Thường là KHÔNG cho phép tự sửa Role qua API này để tránh tai nạn (lỡ tay set role=0 là mất quyền admin luôn)
        if (requesterId === targetId && updates.role !== undefined && updates.role !== 2) {
            return res.status(400).json({
                status: false,
                message: "Vì lý do bảo mật, bạn không thể tự hạ quyền Admin của chính mình."
            });
        }

        // --- NẾU QUA ĐƯỢC CÁC CỬA TRÊN ---
        // (Tức là đang sửa User thường hoặc Nhân viên)

        // Cập nhật thông tin
        const updatedUser = await User.findByIdAndUpdate(targetId, updates, { new: true });

        res.status(200).json({ status: true, data: updatedUser, message: "Cập nhật thành công" });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.delete("/delete/:id", authorizeRoles(2), async (req, res) => {
    try {
        const requesterId = req.user.id;
        const targetId = req.params.id;

        const targetUser = await User.findById(targetId);

        // 1. Kiểm tra user có tồn tại không
        if (!targetUser) {
            return res.status(404).json({ status: false, message: "Không tìm thấy người dùng này." });
        }

        // 2. Kiểm tra nếu user đã bị xóa trước đó rồi (tránh thao tác thừa)
        if (targetUser.isDeleted) {
            return res.status(400).json({ status: false, message: "Tài khoản này đã bị xóa trước đó." });
        }

        // 3. Không cho phép tự xóa chính mình
        if (requesterId === targetId) {
            return res.status(400).json({
                status: false,
                message: "Bạn không thể tự xóa tài khoản Admin của chính mình."
            });
        }

        // 4. Không cho phép xóa Admin khác
        if (targetUser.role === 2) {
            return res.status(403).json({
                status: false,
                message: "Bạn không thể xóa tài khoản của một Admin khác."
            });
        }

        // [QUAN TRỌNG] THAY ĐỔI TỪ HARD DELETE SANG SOFT DELETE
        // Thay vì: await User.findByIdAndDelete(targetId);

        // Ta làm như sau:
        targetUser.isDeleted = true; // Đánh dấu là đã xóa
        await targetUser.save();     // Lưu lại thay đổi

        res.status(200).json({ status: true, message: "Xóa user thành công (Soft Delete)" });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});


module.exports = router;