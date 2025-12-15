const nodemailer = require("nodemailer");
require('dotenv').config()
// Cấu hình gửi mail (sử dụng Gmail)
const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.userEmail, // Thay bằng email của bạn
        pass: process.env.passEmail  // Thay bằng Mật khẩu ứng dụng (Xem hướng dẫn dưới)
    }
});

module.exports = { transporter };