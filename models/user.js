const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const Schema = mongoose.Schema;
const ObjectId = Schema.ObjectId;

const userSchema = new Schema({
    id: { type: ObjectId },
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    name: { type: String, required: true },
    avatar: { type: String },
    role: { type: Number, default: 0 },
    email: { type: String, required: true, unique: true },
    refreshToken: { type: String },
    createAt: { type: Date, default: Date.now },

    // --- MỚI THÊM ---
    isVerifiedEmail: { type: Boolean, default: false }, // Trạng thái xác thực email
    otp: { type: String }, // Lưu mã OTP tạm thời
    otpExpires: { type: Date }, // Thời gian hết hạn của OTP
    isDeleted: {
        type: Boolean,
        default: false // Mặc định khi tạo mới là chưa xóa
    }
});

// Hook: Tự động băm mật khẩu
userSchema.pre('save', async function (next) {
    if (!this.isModified('password')) {
        return next();
    }
    try {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
        next();
    } catch (error) {
        next(error);
    }
});

userSchema.methods.comparePassword = async function (candidatePassword) {
    try {
        return await bcrypt.compare(candidatePassword, this.password);
    } catch (error) {
        throw error;
    }
};

module.exports = mongoose.models.user || mongoose.model('user', userSchema);