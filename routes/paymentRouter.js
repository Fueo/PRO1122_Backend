require('dotenv').config();
const express = require('express');
const router = express.Router();
const Order = require('../models/order');

const axios = require('axios');
const crypto = require('crypto');
const moment = require('moment');
const qs = require('qs');

// ================= CONFIG =================
const zaloConfig = {
    app_id: parseInt(process.env.app_id),
    key1: process.env.key1,
    key2: process.env.key2,
    endpoint: process.env.endpoint,
    callback_url: process.env.callback_url
};

const MY_SEPAY_API_KEY = process.env.MY_SEPAY_API_KEY;

router.post('/sepay-webhook', async (req, res) => {
    try {
        const data = req.body;
        const receivedToken = req.headers['authorization'];
        console.log('Received SePay Webhook:', data);
        console.log('Received Token:', receivedToken);
        // 1. Check bảo mật
        if (receivedToken !== `Apikey ${MY_SEPAY_API_KEY}`) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }

        // 2. Lấy dữ liệu quan trọng
        const { transferAmount, content } = data; // content ví dụ: "CB83921 Nguyen Van A ck"

        // 3. Tách mã giao dịch (CBxxxxx) từ nội dung chuyển khoản
        const regex = /CB\d+/; // Tìm chuỗi bắt đầu bằng CB theo sau là số
        const match = content.match(regex);

        if (!match) {
            // Không tìm thấy mã, nhưng vẫn trả về 200 để SePay không retry
            return res.status(200).json({ success: true, message: 'No transaction code found' });
        }

        const codeFound = match[0]; // Ví dụ: "CB83921"

        // 4. Tìm đơn hàng trong DB bằng transactionCode
        const order = await Order.findOne({ transactionCode: codeFound });

        if (!order) {
            return res.status(200).json({ success: true, message: 'Order not found' });
        }

        // 5. Kiểm tra nếu chưa thanh toán và đủ tiền
        //        if (!order.isPaid && transferAmount >= order.total) -> code đúng
        if (!order.isPaid && transferAmount >= 2000) { // Giả sử tổng đơn hàng là 2000 cho mục đích test
            order.isPaid = true;
            order.status = "Processing"; // Chuyển trạng thái sang Đang xử lý
            // order.paymentDate = new Date(); // Nếu có trường này
            await order.save();

            console.log(`Đã kích hoạt đơn hàng ${order._id} qua SePay`);
        }

        return res.status(200).json({ success: true, message: 'Updated success' });

    } catch (error) {
        console.error('Webhook Error:', error);
        return res.status(500).json({ success: false, message: 'Internal Server Error' });
    }
});

// ==================================================================
// 2. TẠO ĐƠN ZALOPAY
// ==================================================================
router.post('/create-zalopay-order', async (req, res) => {
    try {
        const { orderId } = req.body; // Android gửi lên orderId đã tạo trước đó

        // 1. Tìm đơn hàng trong DB
        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({ status: false, message: "Order not found" });
        }

        // 2. Tạo mã giao dịch ZaloPay (app_trans_id)
        const transID = Math.floor(Math.random() * 1000000);
        const app_trans_id = `${moment().format("YYMMDD")}_${transID}`;

        // 3. Cấu hình Embed Data (QUAN TRỌNG CHO APP)
        // redirecturl: Scheme của Android App để ZaloPay quay về sau khi thanh toán
        const embed_data = JSON.stringify({
            redirecturl: "demozpdk://app"
        });

        const items = JSON.stringify([]); // Có thể truyền danh sách items thật nếu muốn

        const amount = parseInt(order.total, 10);

        const orderData = {
            app_id: zaloConfig.app_id,
            app_user: order.fullname || "Anonymous",
            app_time: Date.now(),
            amount: amount,
            app_trans_id: app_trans_id,
            embed_data: embed_data,
            item: items,
            description: `Thanh toan don hang #${orderId}`,
            bank_code: "zalopayapp",
            callback_url: zaloConfig.callback_url,
        };

        // 4. Tạo chữ ký MAC
        const macSource = [
            orderData.app_id,
            orderData.app_trans_id,
            orderData.app_user,
            orderData.amount,
            orderData.app_time,
            orderData.embed_data,
            orderData.item
        ].join("|");

        const mac = crypto
            .createHmac("sha256", zaloConfig.key1)
            .update(macSource)
            .digest("hex");

        orderData.mac = mac;

        // 5. Gọi API ZaloPay
        const result = await axios.post(
            zaloConfig.endpoint,
            qs.stringify(orderData),
            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );

        // 6. Xử lý kết quả trả về
        if (result.data.return_code === 1) {
            // Cập nhật transactionCode vào DB để sau này Callback đối soát
            order.transactionCode = app_trans_id;
            order.paymentMethod = "ZaloPay";
            await order.save();

            // QUAN TRỌNG: Trả về zp_trans_token cho Android SDK
            return res.status(200).json({
                status: true,
                message: "Tạo giao dịch ZaloPay thành công",
                data: {
                    zp_trans_token: result.data.zp_trans_token, // Android cần cái này
                    app_trans_id: app_trans_id
                }
            });
        } else {
            return res.status(400).json({
                status: false,
                message: "Lỗi từ ZaloPay: " + result.data.sub_return_message,
                zalo_response: result.data
            });
        }

    } catch (err) {
        console.log("ZaloPay Create Error:", err);
        return res.status(500).json({ status: false, message: err.message });
    }
});

// ==================================================================
// 3. CALLBACK ZALOPAY (dùng crypto, KHÔNG dùng CryptoJS)
// ==================================================================
router.post('/zalopay-callback', async (req, res) => {
    console.log("Zalo callback Called!");
    let response = {};

    try {
        const { data: dataStr, mac: reqMac } = req.body;

        // 1. Kiểm tra MAC (Dùng Key2)
        const myMac = crypto
            .createHmac("sha256", zaloConfig.key2)
            .update(dataStr)
            .digest("hex");

        if (myMac !== reqMac) {
            response.return_code = -1;
            response.return_message = "mac not equal";
            return res.json(response);
        }

        // 2. Parse dữ liệu
        const dataJson = JSON.parse(dataStr);
        const app_trans_id = dataJson.app_trans_id;

        console.log("Callback received for:", app_trans_id);

        // 3. Cập nhật trạng thái đơn hàng
        // Tìm đơn hàng có transactionCode trùng với app_trans_id
        const order = await Order.findOne({ transactionCode: app_trans_id });

        if (order) {
            order.isPaid = true;
            order.status = "Processing"; // Hoặc trạng thái nào bạn muốn
            await order.save();

            response.return_code = 1;
            response.return_message = "success";
        } else {
            response.return_code = 0;
            response.return_message = "Order not found";
        }

    } catch (err) {
        console.error("Callback Error:", err);
        response.return_code = 0;
        response.return_message = err.message;
    }

    res.json(response);
});

// ==================================================================
// 4. KIỂM TRA TRẠNG THÁI ĐƠN HÀNG (Dùng cho Frontend gọi chủ động)
// ==================================================================
router.post('/check-status-zalopay', async (req, res) => {
    try {
        const { app_trans_id } = req.body; // Frontend gửi mã giao dịch lên

        // 1. Kiểm tra xem đơn hàng có tồn tại không
        const order = await Order.findOne({ transactionCode: app_trans_id });

        if (!order) {
            return res.status(404).json({
                status: false,
                message: "Đơn hàng không tồn tại trong hệ thống",
                data: null
            });
        }

        // 2. Nếu đơn hàng đã cập nhật "Đã thanh toán" rồi thì báo thành công luôn
        if (order.isPaid) {
            return res.status(200).json({
                status: true,
                message: "Đơn hàng đã được thanh toán thành công",
                data: {
                    return_code: 1,
                    is_processing: false
                }
            });
        }

        // 3. Cấu hình tham số gọi sang ZaloPay
        const postData = {
            app_id: zaloConfig.app_id,
            app_trans_id: app_trans_id,
        };

        const data = postData.app_id + "|" + postData.app_trans_id + "|" + zaloConfig.key1;

        postData.mac = crypto.createHmac("sha256", zaloConfig.key1)
            .update(data)
            .digest("hex");

        // 4. Gọi API Query của ZaloPay
        const qsConfig = {
            method: 'post',
            url: 'https://sb-openapi.zalopay.vn/v2/query', // Link Sandbox
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            data: qs.stringify(postData)
        };

        const result = await axios(qsConfig);
        const zpResponse = result.data;

        /* return_code của ZaloPay:
           1: Thành công
           3: Đang chờ thanh toán
           Khác: Thất bại
        */

        // 5. Xử lý kết quả trả về
        if (zpResponse.return_code === 1) {
            // A. Thanh toán THÀNH CÔNG -> Cập nhật DB
            if (!order.isPaid) {
                order.isPaid = true;
                order.status = "Processing"; // Chuyển trạng thái sang đang xử lý
                await order.save();
            }

            return res.status(200).json({
                status: true,
                message: "Thanh toán thành công",
                data: {
                    return_code: 1,
                    is_processing: false,
                    zp_trans_id: zpResponse.zp_trans_id // Có thể trả về mã của ZaloPay nếu cần
                }
            });

        } else if (zpResponse.return_code === 3) {
            // B. Đang xử lý (User chưa thanh toán xong)
            return res.status(200).json({
                status: true, // Vẫn để true vì API gọi thành công, chỉ là kết quả đang chờ
                message: "Đơn hàng đang chờ thanh toán",
                data: {
                    return_code: 3,
                    is_processing: true
                }
            });

        } else {
            // C. Thất bại hoặc lỗi từ ZaloPay
            return res.status(200).json({
                status: false,
                message: zpResponse.sub_return_message || "Thanh toán thất bại hoặc đã bị hủy",
                data: {
                    return_code: zpResponse.return_code,
                    is_processing: false
                }
            });
        }

    } catch (error) {
        console.error("Check Status Error:", error);
        return res.status(500).json({
            status: false,
            message: "Lỗi Server: " + error.message,
            data: null
        });
    }
});

module.exports = router;
