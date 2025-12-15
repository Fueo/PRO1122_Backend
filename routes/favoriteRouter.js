const express = require('express');
const router = express.Router();
const Favorite = require("../models/favorite");
const Product = require("../models/product");

// Middleware bảo mật
const verifyToken = require("../middlewares/authMiddleware");

// --------------------- ROUTES ---------------------

// 1. GET: Lấy danh sách yêu thích
router.get("/", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const favorites = await Favorite.find({ UserID: userId });
        const productId = favorites.map(fav => fav.ProductID);
        res.status(200).json({ status: true, data: productId });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 2. POST: Thêm yêu thích -> Tăng lượt favorite trong Product
router.post("/add", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const { ProductID } = req.body;

        if (!ProductID) {
            return res.status(400).json({ status: false, message: "Thiếu ProductID" });
        }

        // Check xem sản phẩm có tồn tại không
        const productExists = await Product.findById(ProductID);
        if (!productExists) {
            return res.status(404).json({ status: false, message: "Sản phẩm không tồn tại" });
        }

        // Check trùng lặp
        const existingFavorite = await Favorite.findOne({ UserID: userId, ProductID: ProductID });
        if (existingFavorite) {
            return res.status(400).json({ status: false, message: "Sản phẩm đã có trong danh sách yêu thích" });
        }

        // 1. Tạo favorite mới
        const newFavorite = new Favorite({
            UserID: userId,
            ProductID: ProductID
        });
        await newFavorite.save();

        // 2. Tăng count favorite trong bảng Product lên 1
        // $inc: { favorite: 1 } nghĩa là cộng thêm 1 vào giá trị hiện tại
        await Product.findByIdAndUpdate(ProductID, { $inc: { favorite: 1 } });

        res.status(201).json({ status: true, message: "Đã thêm vào yêu thích", data: newFavorite });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 3. DELETE: Xóa theo ID của Favorite -> Giảm lượt favorite trong Product
// router.delete("/delete/:id", verifyToken, async (req, res) => {
//     try {
//         const userId = req.user.id || req.user._id;

//         // 1. Tìm và xóa
//         const deletedFavorite = await Favorite.findOneAndDelete({
//             _id: req.params.id,
//             UserID: userId
//         });

//         if (!deletedFavorite) {
//             return res.status(404).json({ status: false, message: "Không tìm thấy mục yêu thích này" });
//         }

//         // 2. Giảm count favorite trong bảng Product xuống 1
//         // Lấy ProductID từ cái biến deletedFavorite vừa xóa xong
//         await Product.findByIdAndUpdate(deletedFavorite.ProductID, { $inc: { favorite: -1 } });

//         res.status(200).json({ status: true, message: "Đã xóa khỏi danh sách yêu thích" });
//     } catch (e) {
//         res.status(500).json({ status: false, message: e.message });
//     }
// });

// 3. DELETE: Xóa theo ProductID (Bỏ tim) -> Giảm lượt favorite trong Product
router.delete("/delete/:productId", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const productId = req.params.productId;

        // 1. Tìm và xóa dựa trên ProductID và UserID
        const deletedFavorite = await Favorite.findOneAndDelete({
            ProductID: productId,
            UserID: userId
        });

        if (!deletedFavorite) {
            return res.status(404).json({ status: false, message: "Sản phẩm chưa được yêu thích" });
        }

        // 2. Giảm count favorite trong bảng Product xuống 1
        await Product.findByIdAndUpdate(productId, { $inc: { favorite: -1 } });

        res.status(200).json({ status: true, message: "Đã bỏ yêu thích sản phẩm này" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;