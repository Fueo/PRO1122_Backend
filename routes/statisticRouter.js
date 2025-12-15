const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

// Import tất cả các Models
const Product = require('../models/product');
const Order = require('../models/order');
const User = require('../models/user');
const Category = require('../models/category');
const OrderDetail = require('../models/orderDetail');

// Middleware xác thực (Admin mới xem được thống kê)
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");
router.use(verifyToken);

/**
 * API 1: Thống kê Tổng quan (Cho 4 ô vuông trên cùng)
 * Route: GET /api/stats/dashboard
 * Trả về: Tổng đơn hàng, Tổng sản phẩm, Tổng danh mục, Tổng tài khoản
 */
router.get('/dashboard', authorizeRoles(1, 2), async (req, res) => {
    try {
        // Chạy song song 4 lệnh đếm để tối ưu hiệu năng
        const [totalOrders, totalProducts, totalCategories, totalUsers] = await Promise.all([
            Order.countDocuments({}),      // Đếm tất cả đơn hàng
            Product.countDocuments({}),    // Đếm tất cả sản phẩm
            Category.countDocuments({}),   // Đếm tất cả danh mục
            User.countDocuments({})        // Đếm tất cả người dùng
        ]);

        res.status(200).json({
            status: true,
            data: {
                totalOrders,
                totalProducts,
                totalCategories,
                totalUsers
            }
        });
    } catch (error) {
        console.error("Lỗi thống kê dashboard:", error);
        res.status(500).json({ status: false, message: error.message });
    }
});

/**
 * API 2: Thống kê Trạng thái đơn hàng (Cho 3 ô trạng thái)
 * Route: GET /api/stats/order-status
 * Trả về: Số lượng đơn theo từng trạng thái (Pending, Completed, Cancelled)
 */
router.get('/order-status', authorizeRoles(2), async (req, res) => {
    try {
        // Sử dụng Aggregation để gom nhóm theo trường 'status' và đếm
        const stats = await Order.aggregate([
            {
                $group: {
                    _id: "$status", // Gom nhóm theo giá trị của field 'status' trong DB
                    count: { $sum: 1 }
                }
            }
        ]);

        // Tạo object kết quả mặc định (để tránh null nếu chưa có đơn nào)
        const result = {
            confirm: 0,   // Chờ xác nhận
            completed: 0, // Sách đã đọc (Hoàn thành)
            cancelled: 0  // Đơn đã hủy
        };

        // Map dữ liệu từ DB vào object kết quả
        // Lưu ý: Chuỗi string so sánh phải KHỚP CHÍNH XÁC với dữ liệu bạn lưu trong DB
        stats.forEach(item => {
            const statusLower = item._id ? item._id.toLowerCase().trim() : "";

            // Nhóm Chờ xác nhận
            if (['chờ xác nhận', 'pending', 'wait_confirm'].includes(statusLower)) {
                result.confirm += item.count;
            }
            // Nhóm Hoàn thành (Sách đã đọc)
            else if (['hoàn thành', 'completed', 'delivered', 'đã giao'].includes(statusLower)) {
                result.completed += item.count;
            }
            // Nhóm Đã hủy
            else if (['đã hủy', 'cancelled', 'canceled'].includes(statusLower)) {
                result.cancelled += item.count;
            }
        });

        res.status(200).json({
            status: true,
            data: result
        });

    } catch (error) {
        console.error("Lỗi thống kê trạng thái:", error);
        res.status(500).json({ status: false, message: error.message });
    }
});

/**
 * API 3: Thống kê Doanh thu chi tiết (Cho Tab Doanh thu)
 * Route: GET /api/stats/revenue
 * Query: ?period=7_days | 30_days | this_month | 3_months | this_year
 * Quyền hạn: Admin (2)
 */
router.get('/revenue', authorizeRoles(2), async (req, res) => {
    try {
        const { period } = req.query;

        let startDate = new Date();
        let endDate = new Date();
        let prevStartDate = new Date();
        const today = new Date();

        switch (period) {
            case '7_days':
                startDate = new Date(today);
                startDate.setDate(today.getDate() - 6);

                prevStartDate = new Date(today);
                prevStartDate.setDate(today.getDate() - 13);
                break;
            case '30_days':
                startDate = new Date(today);
                startDate.setDate(today.getDate() - 29);

                prevStartDate = new Date(today);
                prevStartDate.setDate(today.getDate() - 59);
                break;
            case 'this_month':
                startDate = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
                prevStartDate = new Date(startDate.getFullYear(), startDate.getMonth() - 1, 1);
                break;
            case '3_months':
                startDate.setMonth(startDate.getMonth() - 2);
                startDate.setDate(1);
                prevStartDate.setMonth(startDate.getMonth() - 3);
                break;
            case 'this_year':
                startDate = new Date(startDate.getFullYear(), 0, 1);
                prevStartDate = new Date(startDate.getFullYear() - 1, 0, 1);
                break;
            default:
                startDate.setDate(startDate.getDate() - 6);
                prevStartDate.setDate(startDate.getDate() - 7);
        }

        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);

        let prevEndDate = new Date(startDate);
        prevEndDate.setMilliseconds(-1);

        const successStatus = ['Hoàn thành', 'Completed', 'Delivered', 'đã giao'];

        // Current period
        const currentPeriodStats = await Order.aggregate([
            {
                $match: {
                    createAt: { $gte: startDate, $lte: endDate },
                    status: { $in: successStatus }
                }
            },
            {
                $group: {
                    _id: null,
                    totalRevenue: { $sum: "$total" },
                    totalOrders: { $sum: 1 },
                    codCount: {
                        $sum: { $cond: [{ $in: ["$paymentmethod", ["COD", "Thanh toán khi nhận hàng"]] }, 1, 0] }
                    },
                    bankingCount: {
                        $sum: { $cond: [{ $in: ["$paymentmethod", ["Banking", "Momo"]] }, 1, 0] }
                    }
                }
            }
        ]);

        // Previous period
        const prevPeriodStats = await Order.aggregate([
            {
                $match: {
                    createAt: { $gte: prevStartDate, $lte: prevEndDate },
                    status: { $in: successStatus }
                }
            },
            { $group: { _id: null, totalRevenue: { $sum: "$total" } } }
        ]);

        // Chart data
        const chartData = await Order.aggregate([
            {
                $match: {
                    createAt: { $gte: startDate, $lte: endDate },
                    status: { $in: successStatus }
                }
            },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$createAt" } },
                    dailyRevenue: { $sum: "$total" }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        const currentData = currentPeriodStats[0] || { totalRevenue: 0, totalOrders: 0, codCount: 0, bankingCount: 0 };
        const prevRevenue = prevPeriodStats[0] ? prevPeriodStats[0].totalRevenue : 0;

        let growth = 0;
        if (prevRevenue > 0) {
            growth = ((currentData.totalRevenue - prevRevenue) / prevRevenue) * 100;
        } else if (currentData.totalRevenue > 0) {
            growth = 100;
        }

        const avgOrderValue = currentData.totalOrders > 0
            ? Math.round(currentData.totalRevenue / currentData.totalOrders)
            : 0;

        const totalPayment = currentData.codCount + currentData.bankingCount;
        const codPercent = totalPayment > 0 ? Math.round((currentData.codCount / totalPayment) * 100) : 0;
        const bankingPercent = totalPayment > 0 ? 100 - codPercent : 0;

        res.status(200).json({
            status: true,
            data: {
                totalRevenue: currentData.totalRevenue,
                totalOrders: currentData.totalOrders,
                growth: parseFloat(growth.toFixed(1)),
                avgOrderValue,
                codPercent,
                bankingPercent,
                chartData: chartData.map(item => ({
                    date: item._id,
                    value: item.dailyRevenue
                }))
            }
        });

    } catch (error) {
        res.status(500).json({ status: false, message: error.message });
    }
});

// GET: Lấy thống kê cho Tab Order
router.get('/order-stats', authorizeRoles(2), async (req, res) => {
    try {
        const { period } = req.query;

        // --- 1. XỬ LÝ THỜI GIAN (Giữ nguyên) ---
        let startDate = new Date();
        let endDate = new Date();
        const today = new Date();

        switch (period) {
            case '7_days':
                startDate = new Date(today); startDate.setDate(today.getDate() - 6); break;
            case '30_days':
                startDate = new Date(today); startDate.setDate(today.getDate() - 29); break;
            case 'this_month':
                startDate = new Date(today.getFullYear(), today.getMonth(), 1); break;
            case '3_months':
                startDate = new Date(today.getFullYear(), today.getMonth() - 2, 1); break;
            case 'this_year':
                startDate = new Date(today.getFullYear(), 0, 1); break;
            default:
                startDate.setDate(today.getDate() - 6);
        }
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);

        // --- 2. ĐỊNH NGHĨA CÁC NHÓM INPUT (MAPPING) ---
        // Bạn liệt kê tất cả các biến thể tên trạng thái có trong DB vào các mảng này
        const inputPending = ['Pending', 'Chờ xác nhận', 'Wait for confirmation'];
        const inputProcessing = ['Processing', 'Đang xử lý', 'Confirmed', 'Packed', 'Đã đóng gói'];
        const inputShipping = ['Shipping', 'Delivering', 'Đang giao', 'On the way'];
        const inputDelivered = ['Delivered', 'Completed', 'Hoàn thành', 'Success', 'Đã giao'];
        const inputCancelled = ['Cancelled', 'Cancel', 'Hủy', 'Đã hủy', 'Fail', 'Returned'];

        // --- 3. AGGREGATION PIPELINE ---
        const stats = await Order.aggregate([
            {
                // Bước 1: Lọc theo thời gian
                $match: {
                    createAt: { $gte: startDate, $lte: endDate }
                }
            },
            {
                // Bước 2: CHUẨN HÓA TRẠNG THÁI (QUAN TRỌNG)
                // Tạo trường mới "unifiedStatus" dựa trên 5 nhóm bạn yêu cầu
                $addFields: {
                    unifiedStatus: {
                        $switch: {
                            branches: [
                                { case: { $in: ["$status", inputPending] }, then: "Chờ xác nhận" },
                                { case: { $in: ["$status", inputProcessing] }, then: "Đang xử lý" },
                                { case: { $in: ["$status", inputShipping] }, then: "Đang giao" },
                                { case: { $in: ["$status", inputDelivered] }, then: "Hoàn thành" },
                                { case: { $in: ["$status", inputCancelled] }, then: "Đã hủy" }
                            ],
                            default: "Khác" // Các trạng thái lạ chưa được định nghĩa
                        }
                    }
                }
            },
            {
                // Bước 3: Phân luồng tính toán dựa trên "unifiedStatus"
                $facet: {
                    // Luồng A: Dữ liệu cho PieChart (Nhóm theo 5 trạng thái chuẩn)
                    statusBreakdown: [
                        { $group: { _id: "$unifiedStatus", count: { $sum: 1 } } }
                    ],
                    // Luồng B: Các chỉ số tổng quan (Success Rate, Cancel Rate...)
                    overallStats: [
                        {
                            $group: {
                                _id: null,
                                totalOrders: { $sum: 1 },
                                maxOrderValue: { $max: "$total" },

                                // Đếm số đơn thành công (Dựa trên tên "Hoàn thành")
                                successCount: {
                                    $sum: { $cond: [{ $eq: ["$unifiedStatus", "Hoàn thành"] }, 1, 0] }
                                },
                                // Đếm số đơn hủy (Dựa trên tên "Đã hủy")
                                cancelCount: {
                                    $sum: { $cond: [{ $eq: ["$unifiedStatus", "Đã hủy"] }, 1, 0] }
                                },
                                // Doanh thu (Chỉ tính đơn "Hoàn thành")
                                successfulRevenue: {
                                    $sum: { $cond: [{ $eq: ["$unifiedStatus", "Hoàn thành"] }, "$total", 0] }
                                }
                            }
                        }
                    ]
                }
            }
        ]);

        // --- 4. XỬ LÝ KẾT QUẢ ---
        const result = stats[0];
        const overall = result.overallStats[0] || {
            totalOrders: 0, maxOrderValue: 0, successCount: 0, cancelCount: 0, successfulRevenue: 0
        };

        // Tính các tỷ lệ
        let successRate = 0;
        let cancelRate = 0;
        let avgOrderValue = 0;

        if (overall.totalOrders > 0) {
            successRate = ((overall.successCount / overall.totalOrders) * 100).toFixed(1);
            cancelRate = ((overall.cancelCount / overall.totalOrders) * 100).toFixed(1);
        }

        if (overall.successCount > 0) {
            avgOrderValue = Math.round(overall.successfulRevenue / overall.successCount);
        }

        // Map data trả về cho PieChart
        // Thứ tự hiển thị phụ thuộc vào DB trả về, nhưng tên sẽ chuẩn theo tiếng Việt
        const pieData = result.statusBreakdown.map(item => ({
            label: item._id, // Ví dụ: "Chờ xác nhận", "Hoàn thành"...
            value: item.count
        }));

        // (Tùy chọn) Sắp xếp thứ tự PieChart cho đẹp (theo quy trình logic)
        const orderPriority = ["Chờ xác nhận", "Đang xử lý", "Đang giao", "Hoàn thành", "Đã hủy"];
        pieData.sort((a, b) => {
            return orderPriority.indexOf(a.label) - orderPriority.indexOf(b.label);
        });

        res.status(200).json({
            status: true,
            data: {
                pieData: pieData,
                successRate: parseFloat(successRate),
                cancelRate: parseFloat(cancelRate),
                avgOrderValue: avgOrderValue,
                maxOrderValue: overall.maxOrderValue || 0
            }
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ status: false, message: error.message });
    }
});

// GET: /stats/product-overview?period=7_days
// Lấy thống kê Tổng quan sản phẩm cho Tab Product
router.get('/product-overview', async (req, res) => {
    try {
        const { period } = req.query;

        // 1. Xử lý bộ lọc thời gian (cho biểu đồ Top 5)
        let startDate = new Date();
        let endDate = new Date();
        const today = new Date();

        switch (period) {
            case '7_days':
                startDate.setDate(today.getDate() - 6);
                break;
            case '30_days':
                startDate.setDate(today.getDate() - 29);
                break;
            case 'this_month':
                startDate = new Date(today.getFullYear(), today.getMonth(), 1);
                break;
            case 'this_year':
                startDate = new Date(today.getFullYear(), 0, 1);
                break;
            default: // Mặc định 7 ngày
                startDate.setDate(today.getDate() - 6);
        }

        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);

        // Các trạng thái đơn hàng được coi là bán thành công
        const successStatus = ['Hoàn thành', 'Completed', 'Delivered', 'Success', 'đã giao'];

        // --- QUERY 1: LẤY TOP 5 SÁCH BÁN CHẠY (Dựa vào OrderDetail) ---
        const topProductsPromise = OrderDetail.aggregate([
            // B1: Join với bảng Order để lọc theo ngày & trạng thái thành công
            {
                $lookup: {
                    from: 'orders', // Tên collection trong DB (thường là orders số nhiều)
                    localField: 'orderId',
                    foreignField: '_id',
                    as: 'order'
                }
            },
            { $unwind: "$order" },
            {
                $match: {
                    "order.createAt": { $gte: startDate, $lte: endDate },
                    "order.status": { $in: successStatus }
                }
            },
            // B2: Gom nhóm theo ProductId và tính tổng số lượng bán
            {
                $group: {
                    _id: "$productId",
                    totalSold: { $sum: "$quantity" }
                }
            },
            // B3: Sắp xếp giảm dần
            { $sort: { totalSold: -1 } },
            // B4: Lấy top 5
            { $limit: 5 },
            // B5: Join với bảng Product để lấy tên sách
            {
                $lookup: {
                    from: 'products',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'productInfo'
                }
            },
            { $unwind: "$productInfo" },
            // B6: Chỉ lấy các trường cần thiết
            {
                $project: {
                    _id: 1,
                    name: "$productInfo.name",
                    value: "$totalSold"
                }
            }
        ]);

        // --- QUERY 2: THỐNG KÊ KHO HÀNG (Product Collection) ---

        // Đếm sản phẩm sắp hết hàng (Quantity < 10 và đang hoạt động)
        // Layout ghi: "Có X sách bán chạy còn dưới 10 cuốn" -> Mình đếm tất cả sách < 10
        const lowStockPromise = Product.countDocuments({
            quantity: { $lt: 10, $gt: 0 }, // Nhỏ hơn 10 nhưng lớn hơn 0
            status: true
        });

        // Đếm sản phẩm đang kinh doanh
        const activeProductsPromise = Product.countDocuments({
            status: true
        });

        // Đếm sản phẩm đã hết hàng
        const outOfStockPromise = Product.countDocuments({
            quantity: 0,
            status: true
        });

        // Chạy tất cả các query song song để tối ưu tốc độ
        const [topProducts, lowStockCount, activeCount, outOfStockCount] = await Promise.all([
            topProductsPromise,
            lowStockPromise,
            activeProductsPromise,
            outOfStockPromise
        ]);

        // Format lại dữ liệu Top Products cho đẹp
        const formattedTopProducts = topProducts.map(item => ({
            name: item.name,
            sold: item.value
        }));

        res.status(200).json({
            status: true,
            data: {
                // Dữ liệu cho BarChart
                topProducts: formattedTopProducts,

                // Dữ liệu cho Card "Cần nhập hàng gấp"
                lowStockCount: lowStockCount,

                // Dữ liệu cho Card "Đang kinh doanh"
                activeCount: activeCount,

                // Dữ liệu cho Card "Đã hết hàng"
                outOfStockCount: outOfStockCount
            }
        });

    } catch (error) {
        console.error("Error fetching product stats:", error);
        res.status(500).json({ status: false, message: error.message });
    }
});


/**
 * API 4: Thống kê "Tổng quan hôm nay" (Daily Overview)
 * Route: GET /api/stats/daily-overview
 * Quyền hạn: Admin (2) và Nhân viên (1)
 */
router.get('/daily-overview', authorizeRoles(2), async (req, res) => {
    try {
        // 1. Xác định khung giờ "Hôm nay" (00:00:00 -> 23:59:59)
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        // 2. Query song song để tối ưu tốc độ
        const [revenueResult, newOrders, newUsers] = await Promise.all([
            // A. Tính tổng doanh thu hôm nay
            Order.aggregate([
                {
                    $match: {
                        createAt: { $gte: startOfDay, $lte: endOfDay },
                        // Chỉ tính doanh thu các đơn KHÔNG bị hủy
                        // Nếu muốn chỉ tính đơn "Hoàn thành" thì sửa mảng $nin thành $in: ['Hoàn thành', ...]
                        status: { $nin: ['Cancelled', 'Đã hủy', 'Canceled'] }
                    }
                },
                {
                    $group: {
                        _id: null,
                        totalRevenue: { $sum: "$total" }
                    }
                }
            ]),

            // B. Đếm số đơn hàng mới hôm nay
            Order.countDocuments({
                createAt: { $gte: startOfDay, $lte: endOfDay }
            }),

            // C. Đếm số khách hàng đăng ký mới hôm nay (Role 0)
            User.countDocuments({
                createAt: { $gte: startOfDay, $lte: endOfDay },
                role: 0 // Chỉ đếm khách hàng, không đếm admin/nhân viên mới
            })
        ]);

        // 3. Xử lý kết quả doanh thu (vì aggregate trả về mảng)
        const todayRevenue = revenueResult.length > 0 ? revenueResult[0].totalRevenue : 0;

        res.status(200).json({
            status: true,
            message: "Lấy thống kê hôm nay thành công",
            data: {
                todayRevenue: todayRevenue,
                newOrders: newOrders,
                newUsers: newUsers
            }
        });

    } catch (error) {
        console.error("Lỗi thống kê ngày:", error);
        res.status(500).json({ status: false, message: error.message });
    }
});

module.exports = router;