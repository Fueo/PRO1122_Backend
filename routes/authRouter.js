const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/user');
const cloudinary = require("../config/cloudinary");
const upload = require("../middlewares/upload");
const streamifier = require('streamifier');
const { transporter } = require("../config/mail");
const { renderCloudyBookOTP } = require("../utils/emailTemplates");
const verifyToken = require("../middlewares/authMiddleware");
const { OAuth2Client } = require('google-auth-library'); // Import Google Auth

// --- CẤU HÌNH GOOGLE CLIENT ID ---
const GOOGLE_CLIENT_ID = "892526172230-82g31c2l8agotkq388no2c72mch2fj61.apps.googleusercontent.com";
const client = new OAuth2Client(GOOGLE_CLIENT_ID);

// ==================================================================
//  HELPER FUNCTIONS
// ==================================================================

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

const generateAccessToken = (user) => {
    return jwt.sign(
        { id: user._id, role: user.role },
        process.env.JWT_ACCESS_SECRET || 'access_secret',
        { expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1d' }
    );
};

const generateRefreshToken = (user) => {
    return jwt.sign(
        { id: user._id, role: user.role },
        process.env.JWT_REFRESH_SECRET || 'refresh_secret',
        { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '365d' }
    );
};

// ==================================================================
//  API PUBLIC
// ==================================================================

// 1. Đăng ký
router.post('/register', async (req, res) => {
    try {
        const { username, password, name, email } = req.body;
        const existingUser = await User.findOne({ $or: [{ username }, { email }] });
        if (existingUser) return res.status(400).json({ message: 'Username hoặc Email đã tồn tại.' });

        const newUser = new User({ username, password, name, email });
        await newUser.save();
        res.status(201).json({ status: true, message: 'Đăng ký thành công!' });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Lỗi server', error: error.message });
    }
});

// 2. Đăng nhập thường
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username });
        if (!user) return res.status(401).json({ message: 'Sai Username hoặc Password.' });

        const isMatch = await user.comparePassword(password);
        if (!isMatch) return res.status(401).json({ message: 'Sai Username hoặc Password.' });

        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);

        user.refreshToken = refreshToken;
        await user.save();

        res.status(200).json({ status: true, message: 'Đăng nhập thành công', data: { accessToken, refreshToken } });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Lỗi server', error: error.message });
    }
});

// 3. Đăng nhập Google (CHUYỂN VỀ ĐÂY)
router.post("/login-google", async (req, res) => {
    try {
        const { idToken } = req.body;

        // 1. Verify Token
        const ticket = await client.verifyIdToken({
            idToken: idToken,
            audience: GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();

        const email = payload['email'];
        const name = payload['name'];
        const picture = payload['picture'];

        let user = await User.findOne({ email: email });

        // 2. Nếu user chưa tồn tại -> Tạo mới
        if (!user) {
            // Tạo mật khẩu ngẫu nhiên mạnh hơn
            const randomPassword = Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-8);

            // [FIX LỖI 2] Tạo username unique: email_prefix + 4 số ngẫu nhiên
            // Vd: an.nguyen1234
            const randomSuffix = Math.floor(1000 + Math.random() * 9000);
            const generatedUsername = `${email.split('@')[0]}${randomSuffix}`;

            user = new User({
                username: generatedUsername,
                email: email,
                name: name,
                avatar: picture,
                password: randomPassword,
                role: 0,
                isVerifiedEmail: true, // Google đã verify email rồi nên set true luôn
                googleId: payload['sub'] // (Tùy chọn) Nên lưu thêm Google ID để sau này đối chiếu chắc chắn hơn
            });
            await user.save();
        }

        // 3. Tạo Token
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);

        // 4. Lưu Refresh Token vào DB
        user.refreshToken = refreshToken;
        await user.save();

        // [FIX LỖI 1] Xóa field nhạy cảm trước khi trả về
        const userResponse = user.toObject();
        delete userResponse.password;      // Xóa password hash
        delete userResponse.refreshToken;  // Xóa refresh token trong object user (vì đã gửi riêng rồi)

        // 5. Trả về response đúng cấu trúc Android mong đợi
        res.status(200).json({
            status: true,
            message: "Đăng nhập Google thành công",
            data: {
                accessToken,
                refreshToken,
                user: userResponse // Trả về user sạch (không có password)
            }
        });

    } catch (e) {
        console.error("Google Login Error:", e);
        // Trả về 401 để Android biết đường xử lý
        res.status(401).json({ status: false, message: "Đăng nhập thất bại: Token không hợp lệ" });
    }
});

// 4. Refresh Token
router.post('/refresh', async (req, res) => {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(401).json({ message: 'Refresh token là bắt buộc.' });

    try {
        const user = await User.findOne({ refreshToken });
        if (!user) return res.status(403).json({ message: 'Refresh token không hợp lệ.' });

        jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || 'refresh_secret', (err, decoded) => {
            if (err || user._id.toString() !== decoded.id) {
                return res.status(403).json({ message: 'Refresh token không hợp lệ.' });
            }
            const newAccessToken = generateAccessToken(user);
            res.status(200).json({ status: true, data: { accessToken: newAccessToken } });
        });
    } catch (error) {
        res.status(500).json({ message: 'Lỗi server', error: error.message });
    }
});

// 5. Logout
router.post('/logout', async (req, res) => {
    const { refreshToken } = req.body;
    try {
        if (refreshToken) {
            const user = await User.findOne({ refreshToken });
            if (user) {
                user.refreshToken = undefined;
                await user.save();
            }
        }
        res.status(200).json({ status: true, message: 'Đăng xuất thành công.' });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Lỗi server', error: error.message });
    }
});

// 6. Quên mật khẩu & OTP Logic (Giữ nguyên code của bạn)
router.post("/forgot-password", async function (req, res) {
    try {
        const { username, email } = req.body;
        const user = await User.findOne({ username: username, email: email });
        if (!user) return res.status(200).json({ status: false, message: "Sai thông tin!" });

        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
        user.otp = otpCode;
        user.otpExpires = Date.now() + 5 * 60 * 1000;
        await user.save();

        const emailHtml = renderCloudyBookOTP(otpCode, "Quên Mật Khẩu", "Mã xác thực của bạn là:");
        await transporter.sendMail({
            from: '"CloudyBook Support" <admin@cloudybook.com>',
            to: email,
            subject: "Mã xác nhận quên mật khẩu",
            html: emailHtml
        });
        res.json({ status: true, message: "Đã gửi OTP!", data: { userId: user._id } });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
});

router.post("/check-otp-forgot", async (req, res) => {
    try {
        const { email, otp } = req.body;
        const user = await User.findOne({ email: email });
        if (!user) return res.status(200).json({ status: false, message: "Email không tồn tại" });
        if (user.otp !== otp) return res.status(200).json({ status: false, message: "Sai OTP!" });
        if (Date.now() > user.otpExpires) return res.status(200).json({ status: false, message: "OTP hết hạn!" });
        res.status(200).json({ status: true, message: "OTP hợp lệ" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post("/reset-password", async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;
        const user = await User.findOne({ email: email });
        if (!user || user.otp !== otp || Date.now() > user.otpExpires) {
            return res.status(200).json({ status: false, message: "Lỗi xác thực OTP" });
        }
        user.password = newPassword;
        user.otp = undefined;
        user.otpExpires = undefined;
        await user.save();
        res.status(200).json({ status: true, message: "Đổi mật khẩu thành công!" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// ==================================================================
//  API PRIVATE (Cần Token)
// ==================================================================

// Lấy thông tin bản thân (Me)
router.get('/me', verifyToken, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select(
            '-password -refreshToken -otp -otpExpires -__v'
        );

        if (!user) {
            return res.status(404).json({
                status: false,
                message: 'User không tồn tại.'
            });
        }

        return res.status(200).json({
            status: true,
            message: 'Thành công.',
            data: user
        });
    } catch (error) {
        return res.status(500).json({
            status: false,
            message: 'Lỗi server',
            error: error.message
        });
    }
});
// Update Profile
router.put('/update', verifyToken, upload.single('avatar'), async (req, res) => {
    try {
        const userId = req.user.id;
        const { name, email } = req.body;
        const user = await User.findById(userId);

        if (email && email !== user.email) {
            const emailExists = await User.findOne({ email });
            if (emailExists) return res.status(400).json({ message: 'Email đã tồn tại.' });
            user.email = email;
            user.isVerifiedEmail = false;
        }
        if (name) user.name = name;
        if (req.file) {
            user.avatar = await uploadToCloudinary(req.file.buffer);
        }
        await user.save();
        const updatedUser = user.toObject();
        delete updatedUser.password;
        delete updatedUser.refreshToken;
        res.status(200).json({ status: true, message: 'Cập nhật thành công.', data: updatedUser });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Lỗi server', error: error.message });
    }
});

router.put('/change-password', verifyToken, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        const user = await User.findById(req.user.id);
        if (!(await user.comparePassword(currentPassword))) {
            return res.status(400).json({ message: 'Mật khẩu cũ sai.' });
        }
        user.password = newPassword;
        await user.save();
        res.status(200).json({ status: true, message: 'Đổi mật khẩu thành công.' });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Lỗi server', error: error.message });
    }
});

// Các API xác thực Email (Send verify, verify otp...) giữ nguyên logic
router.post("/send-verify-email", verifyToken, async (req, res) => {
    // ... Logic gửi mã xác thực email (như file bạn gửi) ...
    // Code tương tự phần Forgot Password nhưng dùng renderCloudyBookOTP(otpCode)
    // Để ngắn gọn tôi không paste lại toàn bộ, bạn giữ nguyên logic cũ của bạn ở đây
    try {
        const user = await User.findById(req.user.id);
        if (user.isVerifiedEmail) return res.json({ status: false, message: "Đã xác thực rồi" });

        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        user.otp = otp;
        user.otpExpires = Date.now() + 5 * 60 * 1000;
        await user.save();

        await transporter.sendMail({
            from: '"CloudyBook" <admin@cloudybook.com>',
            to: user.email,
            subject: "Xác thực Email",
            html: renderCloudyBookOTP(otp)
        });
        res.json({ status: true, message: "Đã gửi mã!" });
    } catch (e) { res.status(500).json({ status: false, message: e.message }); }
});

router.post("/verify-email-otp", verifyToken, async (req, res) => {
    try {
        const { otp } = req.body;
        const user = await User.findById(req.user.id);
        if (user.otp !== otp || Date.now() > user.otpExpires) return res.json({ status: false, message: "Mã sai hoặc hết hạn" });
        user.isVerifiedEmail = true;
        user.otp = undefined;
        await user.save();
        res.json({ status: true, message: "Xác thực thành công", data: user });
    } catch (e) { res.status(500).json({ status: false, message: e.message }); }
});

// Gửi OTP khi muốn đổi thông tin nhạy cảm (Pass/Email)
router.post("/send-update-profile-otp", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ status: false, message: "User không tồn tại" });

        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
        user.otp = otpCode;
        user.otpExpires = Date.now() + 5 * 60 * 1000;
        await user.save();

        const emailHtml = renderCloudyBookOTP(
            otpCode,
            "Xác nhận thay đổi thông tin",
            "Bạn đang yêu cầu thay đổi mật khẩu hoặc email. Mã xác thực của bạn là:"
        );

        const mailOptions = {
            from: "CloudyBook Admin <admin@cloudybook.com>",
            to: user.email,
            subject: "Mã xác thực thay đổi thông tin - CloudyBook",
            html: emailHtml
        };

        await transporter.sendMail(mailOptions);
        res.status(200).json({ status: true, message: "Mã xác thực đã được gửi đến email của bạn!" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Kiểm tra OTP có đúng không (Pre-check cho đổi pass/email) - KHÔNG XÓA OTP
router.post("/check-otp-valid", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const { otp } = req.body;

        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ status: false, message: "User không tồn tại" });

        if (!user.otp || user.otp !== otp) return res.status(200).json({ status: false, message: "Mã xác thực không đúng!" });
        if (Date.now() > user.otpExpires) return res.status(200).json({ status: false, message: "Mã xác thực đã hết hạn!" });

        return res.status(200).json({ status: true, message: "Mã OTP hợp lệ." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;