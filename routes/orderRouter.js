const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

// --- 1. IMPORTS CONFIG & UTILS ---
const { transporter } = require('../config/mail');
const { renderCloudyBookInvoice } = require('../utils/emailTemplates');

// --- 2. IMPORTS MIDDLEWARES ---
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

// --- 3. IMPORTS MODELS ---
const Order = require('../models/order');
const OrderDetail = require('../models/orderDetail');
const Cart = require('../models/cart');
const Product = require('../models/product');
const User = require('../models/user');
const Discount = require("../models/discount");
const ProductDiscount = require("../models/productDiscount");

// ==========================================
// HÀM HELPER
// ==========================================

// Helper: Format tiền tệ VNĐ
const formatCurrency = (amount) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
};

// Helper: Sinh mã giao dịch ngẫu nhiên (CB + 6 số)
const generateTransactionCode = () => {
    return "CB" + Math.floor(100000 + Math.random() * 900000).toString();
};

// Helper: Tính giảm giá cho sản phẩm
const getDiscountForProduct = async (productId) => {
    try {
        const now = new Date();

        // 1. Tìm Global Discount
        const globalDiscount = await Discount.findOne({
            isApplyAll: true,
            startDate: { $lte: now },
            endDate: { $gte: now }
        }).sort({ discountRate: -1 });

        // 2. Tìm Specific Discount
        const specificMapping = await ProductDiscount.findOne({ productId: productId })
            .populate({
                path: 'discountId',
                match: { startDate: { $lte: now }, endDate: { $gte: now } }
            });

        let finalRate = 0;

        if (globalDiscount) {
            finalRate = globalDiscount.discountRate;
        }

        if (specificMapping && specificMapping.discountId) {
            const specificRate = specificMapping.discountId.discountRate;
            if (specificRate > finalRate) {
                finalRate = specificRate;
            }
        }
        return finalRate;
    } catch (e) {
        console.error("Lỗi tính discount:", e);
        return 0;
    }
};

// ==========================================
// ROUTES XỬ LÝ ĐƠN HÀNG (USER)
// ==========================================

// 1. POST: Tạo đơn hàng (Checkout)
router.post("/checkout", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const { fullname, address, phone, note, paymentmethod } = req.body;

        // --- BƯỚC 1: VALIDATE PAYMENT METHOD ---
        const validPaymentMethods = ["COD", "QR", "ZaloPay"];
        if (!validPaymentMethods.includes(paymentmethod)) {
            return res.status(400).json({ status: false, message: "Phương thức thanh toán không hợp lệ (COD, QR, ZaloPay)" });
        }

        // --- BƯỚC 2: XỬ LÝ GIỎ HÀNG ---
        const cartItems = await Cart.find({ userId }).populate({
            path: 'productId',
            populate: { path: 'authorID', select: 'name' }
        });

        if (!cartItems || cartItems.length === 0) {
            return res.status(400).json({ status: false, message: "Giỏ hàng trống" });
        }

        let totalOrderPrice = 0;
        const orderDetailsToSave = [];
        const productsToUpdate = [];
        const emailItems = [];

        for (const item of cartItems) {
            const product = item.productId;
            if (!product) return res.status(404).json({ status: false, message: "Có sản phẩm không tồn tại" });

            // Check tồn kho
            if (item.quantity > product.quantity) {
                return res.status(400).json({
                    status: false,
                    message: `Sản phẩm "${product.name}" không đủ số lượng. Tồn kho: ${product.quantity}`
                });
            }

            // Tính toán giá
            const discountRate = await getDiscountForProduct(product._id);
            const originalPrice = product.price;
            const finalUnitPrice = Math.round(originalPrice * (1 - discountRate / 100));
            const itemTotalPrice = item.quantity * finalUnitPrice;

            totalOrderPrice += itemTotalPrice;

            orderDetailsToSave.push({
                productId: product._id,
                quantity: item.quantity,
                totalprice: itemTotalPrice
            });

            productsToUpdate.push({
                id: product._id,
                newQuantity: product.quantity - item.quantity
            });

            const authorName = product.authorID && product.authorID.name ? product.authorID.name : "Đang cập nhật";
            emailItems.push({
                name: product.name,
                image: product.image,
                quantity: item.quantity,
                price: formatCurrency(finalUnitPrice),
                author: authorName
            });
        }

        const SHIPPING_FEE = 25000;
        const FINAL_TOTAL = totalOrderPrice + SHIPPING_FEE;

        // --- BƯỚC 3: SINH MÃ GIAO DỊCH (CHỈ CHO QR) ---
        let transactionCode = "";

        if (paymentmethod === "QR") {
            let isDuplicate = true;
            // Vòng lặp đảm bảo không bao giờ trùng mã
            while (isDuplicate) {
                transactionCode = generateTransactionCode();
                const existingOrder = await Order.findOne({ transactionCode: transactionCode });
                if (!existingOrder) {
                    isDuplicate = false;
                }
            }
        } else {
            // Nếu là COD hoặc ZaloPay thì không cần transactionCode (hoặc ZaloPay tự xử lý riêng)
            transactionCode = "";
        }

        // --- BƯỚC 4: TẠO ĐƠN HÀNG ---
        const newOrder = new Order({
            userId: userId,
            fullname: fullname,
            address: address,
            phone: phone,
            note: note,
            transactionCode: transactionCode, // Có mã nếu là QR, rỗng nếu là cái khác
            paymentmethod: paymentmethod,
            status: "Pending",
            isPaid: false, // Mặc định chưa thanh toán
            total: FINAL_TOTAL,
            createAt: new Date()
        });

        const savedOrder = await newOrder.save();

        // --- BƯỚC 5: LƯU CHI TIẾT & CẬP NHẬT KHO ---
        const detailsWithOrderId = orderDetailsToSave.map(detail => ({
            ...detail,
            orderId: savedOrder._id
        }));
        await OrderDetail.insertMany(detailsWithOrderId);

        for (const p of productsToUpdate) {
            await Product.findByIdAndUpdate(p.id, { quantity: p.newQuantity });
        }

        await Cart.deleteMany({ userId });

        // --- BƯỚC 6: GỬI EMAIL ---
        (async () => {
            try {
                const currentUser = await User.findById(userId);
                if (currentUser && currentUser.email) {
                    const emailData = {
                        orderId: savedOrder._id.toString().slice(-6).toUpperCase(),
                        customerName: fullname,
                        date: new Date().toLocaleString('vi-VN'),
                        totalAmount: formatCurrency(FINAL_TOTAL),
                        status: "Pending",
                        phone: phone,
                        address: address,
                        paymentMethod: paymentmethod,
                        note: note,
                        transactionCode: transactionCode,
                        items: emailItems,
                    };
                    const htmlContent = renderCloudyBookInvoice(emailData);
                    await transporter.sendMail({
                        from: '"CloudyBook Store" <xucuteff@gmail.com>',
                        to: currentUser.email,
                        subject: `[CloudyBook] Xác nhận đơn hàng #${emailData.orderId}`,
                        html: htmlContent
                    });
                }
            } catch (emailErr) {
                console.error("[MAIL ERROR]", emailErr);
            }
        })();

        // --- BƯỚC 7: TRẢ VỀ RESPONSE ---
        res.status(200).json({
            status: true,
            message: "Đặt hàng thành công",
            data: {
                orderId: savedOrder._id,
                transactionCode: transactionCode, // Android dùng mã này để hiển thị QR
                total: FINAL_TOTAL,
                paymentMethod: paymentmethod
            }
        });

    } catch (e) {
        console.error(e);
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. PUT: Hủy đơn hàng (User) - (Giữ nguyên)
router.put("/cancel/:orderId", verifyToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const userId = req.user.id;

        const order = await Order.findOne({ _id: orderId, userId });
        if (!order) return res.status(404).json({ status: false, message: "Đơn hàng không tồn tại" });

        const allowedToCancel = ["Pending", "Processing"];
        if (!allowedToCancel.includes(order.status)) {
            return res.status(400).json({ status: false, message: `Không thể hủy đơn hàng đang ở trạng thái: ${order.status}` });
        }

        const orderDetails = await OrderDetail.find({ orderId: order._id });
        await Promise.all(orderDetails.map(async (detail) => {
            await Product.findByIdAndUpdate(detail.productId, { $inc: { quantity: detail.quantity } });
        }));

        order.status = "Cancelled";
        await order.save();

        res.status(200).json({ status: true, message: "Đã hủy đơn hàng thành công" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 3. GET: Danh sách đơn hàng User - (Giữ nguyên)
router.get("/", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const orders = await Order.find({ userId }).sort({ createAt: -1 }).lean();

        const fullOrders = await Promise.all(orders.map(async (order) => {
            const details = await OrderDetail.find({ orderId: order._id })
                .populate({ path: 'productId', select: 'name image price' });
            return { ...order, orderDetails: details };
        }));

        res.status(200).json({ status: true, data: fullOrders });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. GET: Chi tiết đơn hàng - (Giữ nguyên)
router.get("/detail/:orderId", verifyToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const userId = req.user.id;
        const userRole = req.user.role;

        const order = await Order.findById(orderId).lean();
        if (!order) return res.status(404).json({ status: false, message: "Đơn hàng không tồn tại" });

        if (userRole !== 1 && userRole !== 2 && order.userId.toString() !== userId) {
            return res.status(403).json({ status: false, message: "Bạn không có quyền xem đơn hàng này" });
        }

        const details = await OrderDetail.find({ orderId: order._id })
            .populate({ path: 'productId', select: 'name image price' });

        res.status(200).json({ status: true, data: { ...order, orderDetails: details } });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put("/user/update-payment/:orderId", verifyToken, async (req, res) => {
    try {
        const { orderId } = req.params;
        const { paymentMethod } = req.body;
        const userId = req.user.id; // Lấy ID người dùng từ token

        // 1. Tìm đơn hàng (Phải khớp cả OrderId và UserId)
        const order = await Order.findOne({ _id: orderId, userId: userId });

        if (!order) {
            return res.status(404).json({ status: false, message: "Đơn hàng không tồn tại hoặc không thuộc về bạn." });
        }

        // 2. Kiểm tra trạng thái đơn hàng
        // Chỉ cho phép đổi khi đơn hàng chưa được xử lý (Pending)
        if (order.status !== "Pending") {
            return res.status(400).json({
                status: false,
                message: `Không thể thay đổi phương thức thanh toán khi đơn hàng đang ở trạng thái "${order.status}".`
            });
        }

        // 3. Validate đầu vào
        const validPaymentMethods = ["COD", "QR", "ZaloPay"];
        if (!validPaymentMethods.includes(paymentMethod)) {
            return res.status(400).json({ status: false, message: "Phương thức thanh toán không hợp lệ (COD, QR, ZaloPay)" });
        }

        // 4. Nếu phương thức mới giống hệt phương thức cũ -> Bỏ qua
        if (order.paymentmethod === paymentMethod) {
            return res.status(200).json({ status: true, message: "Phương thức thanh toán không thay đổi", data: order });
        }

        // 5. Cập nhật Payment Method
        order.paymentmethod = paymentMethod;
        order.isPaid = false; // Reset trạng thái thanh toán về False để an toàn

        // 6. Xử lý Transaction Code (Logic giống hệt lúc tạo đơn/admin update)
        if (paymentMethod === "QR") {
            let isDuplicate = true;
            let transactionCode = "";

            // Vòng lặp sinh mã unique
            while (isDuplicate) {
                transactionCode = generateTransactionCode();
                const existingOrder = await Order.findOne({ transactionCode: transactionCode });
                if (!existingOrder) {
                    isDuplicate = false;
                }
            }
            order.transactionCode = transactionCode;
        } else {
            // Nếu đổi sang COD hoặc ZaloPay thì xóa mã QR cũ đi cho sạch data
            order.transactionCode = "";
        }

        await order.save();

        res.status(200).json({
            status: true,
            message: "Cập nhật phương thức thanh toán thành công",
            data: {
                orderId: order._id,
                paymentMethod: order.paymentmethod,
                transactionCode: order.transactionCode,
                total: order.total
            }
        });

    } catch (e) {
        console.error(e);
        res.status(500).json({ status: false, message: e.message });
    }
});

// ==========================================
// ROUTES QUẢN LÝ (ADMIN / STAFF)
// ==========================================

// 5. GET: All Orders - (Giữ nguyên)
router.get("/all", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const orders = await Order.find().sort({ createAt: -1 }).lean();
        const fullOrders = await Promise.all(orders.map(async (order) => {
            const details = await OrderDetail.find({ orderId: order._id })
                .populate({ path: 'productId', select: 'name image price' });
            return { ...order, orderDetails: details };
        }));
        res.status(200).json({ status: true, data: fullOrders });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 6. PUT: Cập nhật trạng thái & PaymentMethod (Admin) - UPDATE MỚI
router.put("/update-status/:orderId", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        const { orderId } = req.params;
        const { status, paymentMethod, isPaid } = req.body;

        const order = await Order.findById(orderId);
        if (!order) return res.status(404).json({ status: false, message: "Đơn hàng không tồn tại" });

        // --- 1. XỬ LÝ PAYMENT METHOD ---
        if (paymentMethod) {
            const validPaymentMethods = ["COD", "QR", "ZaloPay"];
            if (!validPaymentMethods.includes(paymentMethod)) {
                return res.status(400).json({ status: false, message: "Phương thức thanh toán không hợp lệ (COD, QR, ZaloPay)" });
            }

            if (order.paymentmethod !== paymentMethod) {
                order.paymentmethod = paymentMethod;
                order.isPaid = false; // Auto set false nếu đổi phương thức

                // Nếu là QR -> Sinh transactionCode
                if (paymentMethod === "QR") {
                    let isDuplicate = true;
                    let transactionCode = "";
                    while (isDuplicate) {
                        transactionCode = generateTransactionCode();
                        const existingOrder = await Order.findOne({ transactionCode: transactionCode });
                        if (!existingOrder) {
                            isDuplicate = false;
                        }
                    }
                    order.transactionCode = transactionCode;
                } else {
                    // Nếu đổi sang COD/ZaloPay thì xóa code
                    order.transactionCode = "";
                }
            }
        }

        // --- 2. XỬ LÝ ISPAID ---
        if (typeof isPaid !== 'undefined') {
            order.isPaid = isPaid;
        }

        // --- 3. XỬ LÝ STATUS & KHO ---
        if (status) {
            const validStatuses = ["Pending", "Processing", "Shipping", "Delivered", "Cancelled"];
            if (!validStatuses.includes(status)) {
                return res.status(400).json({ status: false, message: "Trạng thái đơn hàng không hợp lệ" });
            }

            const oldStatus = order.status;

            if (oldStatus !== status) {
                let updateQuantityAction = 0;

                if (oldStatus !== "Cancelled" && status === "Cancelled") {
                    updateQuantityAction = 1;
                } else if (oldStatus === "Cancelled" && status !== "Cancelled") {
                    updateQuantityAction = -1;
                }

                if (updateQuantityAction !== 0) {
                    const orderDetails = await OrderDetail.find({ orderId: order._id });

                    if (updateQuantityAction === -1) {
                        for (const detail of orderDetails) {
                            const product = await Product.findById(detail.productId);
                            if (!product) return res.status(400).json({ status: false, message: `Sản phẩm ID ${detail.productId} không tồn tại.` });
                            if (product.status === false) return res.status(400).json({ status: false, message: `Sản phẩm "${product.name}" đã ngừng kinh doanh.` });
                            if (product.quantity < detail.quantity) return res.status(400).json({ status: false, message: `Sản phẩm "${product.name}" không đủ tồn kho.` });
                        }
                    }

                    await Promise.all(orderDetails.map(async (detail) => {
                        await Product.findByIdAndUpdate(detail.productId, {
                            $inc: { quantity: detail.quantity * updateQuantityAction }
                        });
                    }));
                }
                order.status = status;
            }
        }

        await order.save();
        res.status(200).json({ status: true, message: "Cập nhật đơn hàng thành công", data: order });

    } catch (e) {
        console.error(e);
        res.status(500).json({ status: false, message: e.message });
    }
});

// 7. GET: Stats Status - (Giữ nguyên)
router.get("/stats/status-count", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        let query = {};
        if (role !== 1 && role !== 2) query.userId = new mongoose.Types.ObjectId(userId);

        const stats = await Order.aggregate([
            { $match: query },
            { $group: { _id: "$status", count: { $sum: 1 } } }
        ]);

        const result = { "Pending": 0, "Processing": 0, "Shipping": 0, "Delivered": 0, "Cancelled": 0 };
        stats.forEach(item => {
            if (result.hasOwnProperty(item._id)) {
                result[item._id] = item.count;
            }
        });

        res.status(200).json({ status: true, data: result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 8. GET: Stats Total - (Giữ nguyên)
router.get("/stats/total-orders", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;
        let query = {};
        if (role !== 1 && role !== 2) query.userId = userId;

        const totalOrders = await Order.countDocuments(query);
        res.status(200).json({ status: true, data: totalOrders });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;