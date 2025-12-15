const express = require('express');
const router = express.Router();
const Cart = require("../models/cart");
const Product = require("../models/product");
// Thêm 2 model này để tính discount
const Discount = require("../models/discount");
const ProductDiscount = require("../models/productDiscount");

const verifyToken = require("../middlewares/authMiddleware");

/**
 * --- HÀM HELPER TÍNH DISCOUNT (Copy từ productRouter) ---
 */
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

        // Lấy rate Global
        if (globalDiscount) {
            finalRate = globalDiscount.discountRate;
        }

        // So sánh với rate Specific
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

// ==============================================================================
// --------------------- CART ROUTES --------------------------------------------
// ==============================================================================

// 1. GET: Lấy danh sách giỏ hàng (Đã tích hợp Discount)
router.get("/", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        // Lấy giỏ hàng và populate thông tin sản phẩm
        const cartItems = await Cart.find({ userId })
            .populate({
                path: 'productId', select: 'image name price quantity'
            });

        // Sử dụng Promise.all để xử lý bất đồng bộ trong map (vì hàm getDiscountForProduct là async)
        const cartData = await Promise.all(cartItems.map(async (item) => {
            // Nếu sản phẩm đã bị xóa, trả về item gốc (hoặc xử lý lọc bỏ tùy logic)
            if (!item.productId) return item._doc;

            const product = item.productId;

            // 1. Lấy % giảm giá hiện tại
            const discountRate = await getDiscountForProduct(product._id);

            // 2. Giá gốc (Lấy từ Product để đảm bảo mới nhất, hoặc item.price nếu muốn giữ giá lúc thêm)
            // Ở đây mình lấy product.price để đảm bảo tính real-time
            const originalPrice = product.price;

            // 3. Tính giá sau giảm
            // Công thức: Giá gốc * (1 - %/100)
            const discountedPrice = originalPrice * (1 - discountRate / 100);

            return {
                ...item._doc,
                // Ghi đè hoặc thêm các trường tính toán
                price: originalPrice, // Giá gốc
                discountRate: discountRate, // % Giảm giá
                discountedPrice: Math.round(discountedPrice), // Giá đã giảm (làm tròn cho đẹp)
                totalPrice: Math.round(discountedPrice * item.quantity) // Tổng tiền item này theo giá đã giảm
            };
        }));

        res.status(200).json({ status: true, message: "Lấy danh sách giỏ hàng thành công", data: cartData });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. GET: Kiểm tra giỏ hàng (Giữ nguyên logic cũ)
router.get("/check", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const cartItems = await Cart.find({ userId }).populate('productId');
        let isValid = true;

        for (const item of cartItems) {
            const product = item.productId;
            if (!product) {
                isValid = false;
                break;
            }
            if (item.quantity > product.quantity) {
                isValid = false;
                break;
            }
        }
        res.status(200).json({ status: true, message: "Kiểm tra thành công", data: isValid });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 3. POST: Thêm / Tăng số lượng (Đã tích hợp Discount vào response)
router.post("/add", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const { productId, quantity } = req.body;
        const quantityToAdd = parseInt(quantity) || 1;

        const product = await Product.findById(productId);
        if (!product) return res.status(404).json({ status: false, message: "Sản phẩm không tồn tại" });

        // --- [MỚI] CHECK TRẠNG THÁI KINH DOANH ---
        // Giả sử status: true là Đang kinh doanh, false là Ngừng kinh doanh
        if (product.status === false) {
            return res.status(400).json({
                status: false,
                message: "Sản phẩm này đã ngừng kinh doanh, không thể thêm vào giỏ."
            });
        }

        let cartItem = await Cart.findOne({ userId, productId });
        let currentQty = cartItem ? cartItem.quantity : 0;
        let totalQty = currentQty + quantityToAdd;

        // --- CHECK TỒN KHO ---
        if (totalQty > product.quantity) {
            return res.status(400).json({
                status: false,
                message: `Kho chỉ còn ${product.quantity} sản phẩm. Không thể thêm.`
            });
        }

        // Lưu vào DB (Lưu giá GỐC vào DB)
        if (cartItem) {
            cartItem.quantity = totalQty;
            cartItem.price = product.price;
            cartItem.updateAt = Date.now();
            await cartItem.save();
        } else {
            cartItem = new Cart({
                userId,
                productId,
                quantity: quantityToAdd,
                price: product.price
            });
            await cartItem.save();
        }

        // Populate và Tính toán Discount để trả về Frontend
        const resultItem = await Cart.findById(cartItem._id).populate({
            path: 'productId',
            populate: [{ path: 'categoryID' }, { path: 'authorID' }]
        });

        // --- TÍNH TOÁN DISCOUNT ---
        const discountRate = await getDiscountForProduct(product._id);
        const originalPrice = product.price;
        const discountedPrice = originalPrice * (1 - discountRate / 100);

        const responseData = {
            ...resultItem._doc,
            price: originalPrice,
            discountRate: discountRate,
            discountedPrice: Math.round(discountedPrice),
            totalPrice: Math.round(discountedPrice * resultItem.quantity)
        };

        res.status(200).json({ status: true, message: "Đã thêm vào giỏ hàng", data: responseData });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 4. POST: Giảm số lượng (Đã tích hợp Discount vào response)
router.post("/decrease", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const { productId } = req.body;

        let cartItem = await Cart.findOne({ userId, productId });
        if (!cartItem) return res.status(404).json({ status: false, message: "Không tìm thấy sản phẩm trong giỏ" });

        if (cartItem.quantity > 1) {
            cartItem.quantity -= 1;
            await cartItem.save();

            const result = await Cart.findById(cartItem._id).populate({
                path: 'productId',
                populate: [{ path: 'categoryID' }, { path: 'authorID' }]
            });

            // --- TÍNH TOÁN DISCOUNT ---
            const discountRate = await getDiscountForProduct(result.productId._id);
            const originalPrice = result.productId.price;
            const discountedPrice = originalPrice * (1 - discountRate / 100);

            const responseData = {
                ...result._doc,
                price: originalPrice,
                discountRate: discountRate,
                discountedPrice: Math.round(discountedPrice),
                totalPrice: Math.round(discountedPrice * result.quantity)
            };

            res.status(200).json({ status: true, message: "Đã giảm số lượng", data: responseData });
        } else {
            return res.status(400).json({ status: false, message: "Số lượng tối thiểu là 1" });
        }
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 5. DELETE: Xóa (Giữ nguyên)
router.delete("/delete/:id", verifyToken, async (req, res) => {
    try {
        const deleted = await Cart.findOneAndDelete({
            _id: req.params.id,
            userId: req.user.id
        });

        if (!deleted) {
            return res.status(404).json({ status: false, message: "Không tìm thấy item" });
        }

        res.status(200).json({ status: true, message: "Đã xóa sản phẩm" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 6. DELETE: Xóa toàn bộ giỏ hàng (Clear Cart)
router.delete("/clear", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;

        // Xóa tất cả item có userId trùng khớp
        const result = await Cart.deleteMany({ userId: userId });

        if (result.deletedCount > 0) {
            res.status(200).json({
                status: true,
                message: "Đã xóa toàn bộ giỏ hàng thành công",
                data: result.deletedCount
            });
        } else {
            // Trường hợp giỏ hàng đã trống sẵn
            res.status(200).json({
                status: true,
                message: "Giỏ hàng đã trống",
                data: 0
            });
        }
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;