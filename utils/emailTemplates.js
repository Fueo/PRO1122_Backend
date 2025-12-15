// utils/emailTemplates.js

// =======================================================
// 1. TEMPLATE GỬI OTP (giữ nguyên như bạn đang dùng)
// =======================================================
const renderCloudyBookOTP = (otpCode, title = "Xác thực tài khoản", subTitle = "Mã xác thực (OTP) của bạn là:") => {
    return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Mã OTP CloudyBook</title>
        <style>
            @import url('https://fonts.googleapis.com/css2?family=Roboto+Serif:wght@700&display=swap');
            body { background-color: #f0f2f5; margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; }
            .email-container { max-width: 600px; margin: 20px auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.05); border: 1px solid #e1e4e8; }
            .header { background: linear-gradient(135deg, #0066FF 0%, #4facfe 100%); padding: 35px 20px; text-align: center; color: white; }
            .header h1 { margin: 0; font-size: 26px; font-family: 'Roboto Serif', serif; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; }
            .content { padding: 40px 30px; text-align: center; color: #333; }
            .content h2 { color: #0066FF; margin-top: 0; font-size: 22px; }
            .otp-box { background-color: #f0f8ff; color: #0066FF; font-size: 36px; font-family: 'Roboto Serif', serif; font-weight: 700; letter-spacing: 8px; padding: 20px 0; margin: 30px auto; border-radius: 8px; border: 2px dashed #0066FF; width: 80%; }
            .note { font-size: 14px; color: #666; margin-top: 25px; line-height: 1.6; }
            .footer { background-color: #f8f9fa; padding: 20px; text-align: center; border-top: 1px solid #eeeeee; font-size: 13px; color: #888; }
            .slogan { color: #0066FF; font-style: italic; font-weight: 700; display: block; margin-bottom: 5px; font-family: 'Roboto Serif', serif; }
        </style>
    </head>
    <body>
        <div class="email-container">
            <div class="header"><h1>CLOUDY BOOKS</h1></div>
            <div class="content">
                <h2>${title}</h2>
                <p>Xin chào,</p>
                <p>${subTitle}</p>
                <div class="otp-box">${otpCode}</div>
                <p class="note">Mã có hiệu lực trong <strong>5 phút</strong>.<br>Vì lý do bảo mật, vui lòng không chia sẻ mã này.</p>
            </div>
            <div class="footer"><span class="slogan">“Chạm vào mây, lật từng trang sách”</span><p>&copy; 2025 CloudyBook App.</p></div>
        </div>
    </body>
    </html>
    `;
};




// =======================================================
const renderCloudyBookInvoice = (orderData) => {

    // 1. Helper functions
    const parseNumber = (input) => {
        if (typeof input === 'number') return input;
        if (!input) return 0;
        const rawNumber = String(input).replace(/[^0-9]/g, '');
        return Number(rawNumber) || 0;
    };

    const formatCurrency = (amount) => {
        return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
    };

    const shippingFee = 25000;
    const subTotal = parseNumber(orderData.totalAmount) - shippingFee;
    const finalTotal = parseNumber(orderData.totalAmount);

    // ==========================================
    // SẢN PHẨM: Loop
    // ==========================================
    const productsHtml = orderData.items.map(item => {
        const itemPriceRaw = parseNumber(item.price);
        return `
            <tr>
                <td style="padding-bottom:15px; border-bottom:1px solid #eee; width: 60px; vertical-align: top;">
                    <img src="${item.image}" alt="Book" width="60" style="width:60px; height:auto; border-radius:4px; display:block;">
                </td>
                <td style="padding-bottom:15px; border-bottom:1px solid #eee; padding-left:15px; vertical-align: middle;">
                    <div style="font-size:14px; font-weight:bold; color:#333; margin-bottom:4px;">${item.name}</div>
                    <div style="font-size:12px; color:#777;">${item.author}</div>
                </td>
                <td style="padding-bottom:15px; border-bottom:1px solid #eee; width: 40px; text-align: center; vertical-align: middle; font-size:14px; color:#555;">
                    x${item.quantity}
                </td>
                <td style="padding-bottom:15px; border-bottom:1px solid #eee; text-align: right; vertical-align: middle; font-weight:bold; color:#0066FF; font-size:14px; white-space: nowrap;">
                    ${formatCurrency(itemPriceRaw)}
                </td>
            </tr>
            <tr><td colspan="4" style="height:15px;"></td></tr> `;
    }).join('');

    // ==========================================
    // XỬ LÝ CÁC TRƯỜNG TÙY CHỌN (Ghi chú & Mã Giao Dịch)
    // ==========================================

    // 1. Ghi chú
    const noteHtml = orderData.note ? `
        <tr>
            <td style="padding: 5px 0; color:#666; font-size:14px;">Ghi chú:</td>
            <td style="padding: 5px 0; text-align:right; font-style:italic; color:#333; font-size:14px;">"${orderData.note}"</td>
        </tr>
    ` : '';

    // 2. Mã giao dịch (MỚI THÊM)
    // Chỉ hiển thị nếu có transactionCode
    const transactionCodeHtml = orderData.transactionCode ? `
        <tr>
            <td style="padding: 5px 0; color:#666; font-size:14px;">Mã giao dịch (CK):</td>
            <td style="padding: 5px 0; text-align:right; color:#e65100; font-weight:bold; font-size:14px; font-family: 'Courier New', monospace;">${orderData.transactionCode}</td>
        </tr>
    ` : '';

    // =========================
    // HTML HÓA ĐƠN
    // =========================
    return `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Hóa đơn CloudyBook</title>
</head>
<body style="margin:0; padding:0; background-color:#f0f2f5; font-family: Arial, sans-serif;">

    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f0f2f5;">
        <tr>
            <td align="center" style="padding: 20px;">
                
                <table border="0" cellpadding="0" cellspacing="0" width="600" style="background-color:#ffffff; border-radius:12px; overflow:hidden; border:1px solid #e1e4e8; box-shadow:0 5px 20px rgba(0,0,0,0.05); max-width: 600px; width:100%;">
                    
                    <tr>
                        <td align="center" style="background: linear-gradient(135deg,#0066FF,#4facfe); padding:35px 20px;">
                            <h1 style="margin:0; font-size:26px; font-family:'Times New Roman', serif; font-weight:700; text-transform:uppercase; color:#ffffff;">CLOUDY BOOKS</h1>
                        </td>
                    </tr>

                    <tr>
                        <td style="padding:30px 25px;">
                            
                            <div style="text-align:center; margin-bottom:30px;">
                                <h2 style="color:#0066FF; margin:0 0 5px; font-size:24px;">Cảm ơn bạn đã đặt hàng!</h2>
                                <p style="margin:0; color:#666; font-size:14px;">Đơn hàng của bạn đã được tiếp nhận.</p>
                            </div>

                            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f8faff; border:2px dashed #0066FF; border-radius:12px;">
                                <tr>
                                    <td style="padding: 20px;">
                                        
                                        <table width="100%" cellpadding="0" cellspacing="0">
                                            <tr>
                                                <td style="padding-bottom:8px; color:#666; font-size:14px; width:40%;">Mã đơn hàng:</td>
                                                <td style="padding-bottom:8px; text-align:right; color:#0066FF; font-family:monospace; font-weight:bold; font-size:14px;">#${orderData.orderId}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding-bottom:8px; color:#666; font-size:14px;">Ngày mua:</td>
                                                <td style="padding-bottom:8px; text-align:right; color:#333; font-weight:bold; font-size:14px;">${orderData.date}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding-bottom:8px; color:#666; font-size:14px;">Trạng thái:</td>
                                                <td style="padding-bottom:8px; text-align:right;">
                                                    <span style="display:inline-block; padding:4px 12px; border:1px solid #0066FF; border-radius:50px; color:#0066FF; text-transform:uppercase; font-size:11px; font-weight:bold; background-color: rgba(0, 102, 255, 0.1);">${orderData.status}</span>
                                                </td>
                                            </tr>
                                        </table>

                                        <div style="border-bottom:1px dashed #cbd5e1; margin:15px 0;"></div>

                                        <div style="font-size:16px; font-weight:700; color:#333; border-bottom:2px solid #e3f2fd; padding-bottom:5px; margin-bottom:15px; display:inline-block;">Thông tin giao hàng</div>
                                        <table width="100%" cellpadding="0" cellspacing="0">
                                            <tr>
                                                <td style="padding:4px 0; color:#666; font-size:14px; width:30%;">Người nhận:</td>
                                                <td style="padding:4px 0; text-align:right; color:#333; font-weight:600; font-size:14px;">${orderData.customerName}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding:4px 0; color:#666; font-size:14px;">Số điện thoại:</td>
                                                <td style="padding:4px 0; text-align:right; color:#333; font-weight:600; font-size:14px;">${orderData.phone}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding:4px 0; color:#666; font-size:14px; vertical-align:top;">Địa chỉ:</td>
                                                <td style="padding:4px 0; text-align:right; color:#333; font-weight:600; font-size:14px;">${orderData.address}</td>
                                            </tr>
                                             <tr>
                                                <td style="padding:4px 0; color:#666; font-size:14px;">Thanh toán:</td>
                                                <td style="padding:4px 0; text-align:right; color:#333; font-weight:600; font-size:14px;">${orderData.paymentMethod}</td>
                                            </tr>
                                            ${transactionCodeHtml}
                                            ${noteHtml}
                                        </table>

                                        <div style="border-bottom:1px dashed #cbd5e1; margin:20px 0;"></div>

                                        <div style="font-size:16px; font-weight:700; color:#333; border-bottom:2px solid #e3f2fd; padding-bottom:5px; margin-bottom:15px; display:inline-block;">Danh sách sản phẩm</div>
                                        
                                        <table width="100%" cellpadding="0" cellspacing="0">
                                            ${productsHtml}
                                        </table>

                                        <div style="border-bottom:1px dashed #cbd5e1; margin:10px 0 20px 0;"></div>

                                        <table width="100%" cellpadding="0" cellspacing="0">
                                            <tr>
                                                <td style="padding-bottom:10px; color:#666; font-size:14px;">Tạm tính:</td>
                                                <td style="padding-bottom:10px; text-align:right; color:#333; font-weight:bold; font-size:14px;">${formatCurrency(subTotal)}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding-bottom:10px; color:#666; font-size:14px;">Phí vận chuyển:</td>
                                                <td style="padding-bottom:10px; text-align:right; color:#333; font-weight:bold; font-size:14px;">${formatCurrency(shippingFee)}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding-top:10px; border-top:1px solid #eee; font-size:16px; font-weight:700; color:#333;">TỔNG TIỀN:</td>
                                                <td style="padding-top:10px; border-top:1px solid #eee; text-align:right; font-size:18px; font-weight:700; color:#e53935;">${formatCurrency(finalTotal)}</td>
                                            </tr>
                                        </table>

                                    </td>
                                </tr>
                            </table> 
                            </td>
                    </tr>

                    <tr>
                        <td align="center" style="background:#f8f9fa; padding:25px; border-top:1px solid #eee; color:#888; font-size:13px;">
                            <span style="color:#0066FF; font-family:'Times New Roman', serif; font-weight:700; font-style:italic; font-size:16px; display:block; margin-bottom:5px;">“Chạm vào mây, lật từng trang sách”</span>
                            <p style="margin:5px 0;">&copy; 2025 CloudyBook App.</p>
                            <p style="margin:5px 0;">Hotline hỗ trợ: 1900 xxxx</p>
                        </td>
                    </tr>
                </table>
                </td>
        </tr>
    </table>

</body>
</html>
    `;
};

module.exports = { renderCloudyBookOTP, renderCloudyBookInvoice };
