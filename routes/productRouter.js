const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const streamifier = require('streamifier');

// --- IMPORTS MODELS ---
const Product = require("../models/product");
const Author = require("../models/author");
const Category = require("../models/category");
const ProductDiscount = require("../models/productDiscount");
const Discount = require("../models/discount");
const Favorite = require("../models/favorite"); // Đảm bảo import model này

// --- IMPORTS CONFIG & MIDDLEWARE ---
const cloudinary = require("../config/cloudinary");
const upload = require("../middlewares/upload");
const verifyToken = require("../middlewares/authMiddleware");
const authorizeRoles = require("../middlewares/roleMiddleware");

/**
 * --- HÀM HELPER TÍNH DISCOUNT ---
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

/**
 * Helper: Upload file to Cloudinary
 */
const uploadToCloudinary = async (fileBuffer) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'products' },
            (error, result) => {
                if (error) reject(error);
                else resolve(result.secure_url);
            }
        );
        streamifier.createReadStream(fileBuffer).pipe(stream);
    });
};

// ==============================================================================
// --------------------- PUBLIC ROUTES (GET METHODS) ----------------------------
// ==============================================================================

/**
 * 1. GET /api/products/
 */
router.get("/", async (req, res) => {
    try {
        let filter = {};
        if (req.query.categoryID) {
            if (mongoose.Types.ObjectId.isValid(req.query.categoryID)) {
                filter.categoryID = req.query.categoryID;
            } else {
                return res.status(200).json({ status: true, data: [] });
            }
        }

        const products = await Product.find(filter)
            .select('-description -__v -updatedAt -pages -publishDate')
            .populate('authorID', 'name')
            .populate('categoryID', 'cateName');

        const productsWithDiscount = await Promise.all(products.map(async (p) => {
            const productObj = p.toObject();
            productObj.discount = await getDiscountForProduct(p._id);
            return productObj;
        }));

        res.status(200).json({ status: true, data: productsWithDiscount });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/get-total-product", async (req, res) => {
    try {
        const count = await Product.countDocuments();
        res.status(200).json({ status: true, data: count });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * 2. GET /api/products/search?name=...
 */
router.get("/search", async (req, res) => {
    try {
        const keyword = req.query.name;
        if (!keyword) {
            return res.status(400).json({ status: false, message: "Vui lòng cung cấp từ khóa tìm kiếm (name)" });
        }

        const matchingAuthors = await Author.find({
            name: { $regex: keyword, $options: 'i' }
        }).select('_id');
        const authorIds = matchingAuthors.map(author => author._id);

        const products = await Product.find({
            $and: [
                {
                    $or: [
                        { name: { $regex: keyword, $options: 'i' } },
                        { authorID: { $in: authorIds } }
                    ]
                },
                { quantity: { $gt: 0 } },
                { status: true }
            ]
        })
            .select('-description -__v -updatedAt -pages -quantity -publishDate')
            .populate('authorID', 'name')
            .populate('categoryID', 'cateName');

        if (!products || products.length === 0) {
            return res.status(200).json({ status: true, message: "Không tìm thấy sản phẩm nào", data: [] });
        }

        const productsWithDiscount = await Promise.all(products.map(async (p) => {
            const productObj = p.toObject();
            productObj.discount = await getDiscountForProduct(p._id);
            return productObj;
        }));

        res.status(200).json({ status: true, data: productsWithDiscount });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * 3. GET /api/products/on-sale
 */
router.get(["/on-sale", "/on-sale/:limit"], async (req, res) => {
    try {
        let limit = parseInt(req.params.limit) || parseInt(req.query.limit) || 0;
        const now = new Date();
        let products = [];

        const globalDiscount = await Discount.findOne({
            isApplyAll: true,
            startDate: { $lte: now },
            endDate: { $gte: now }
        });

        if (globalDiscount) {
            let query = Product.find({ status: true, quantity: { $gt: 0 } })
                .sort({ createdAt: -1 })
                .select('-description -__v -updatedAt -pages -quantity -publishDate')
                .populate('authorID', 'name')
                .populate('categoryID', 'cateName');

            if (limit > 0) query = query.limit(limit);
            products = await query.exec();
        } else {
            const activeDiscounts = await Discount.find({
                isApplyAll: false,
                startDate: { $lte: now },
                endDate: { $gte: now }
            }).select('_id');
            const activeDiscountIds = activeDiscounts.map(d => d._id);

            const productDiscounts = await ProductDiscount.find({
                discountId: { $in: activeDiscountIds }
            }).select('productId');
            const productIds = productDiscounts.map(pd => pd.productId);

            let query = Product.find({
                _id: { $in: productIds },
                status: true,
                quantity: { $gt: 0 }
            })
                .sort({ createdAt: -1 })
                .select('-description -__v -updatedAt -pages -quantity -publishDate')
                .populate('authorID', 'name')
                .populate('categoryID', 'cateName');

            if (limit > 0) query = query.limit(limit);
            products = await query.exec();
        }

        const productsWithDiscount = await Promise.all(products.map(async (p) => {
            const productObj = p.toObject();
            productObj.discount = await getDiscountForProduct(p._id);
            return productObj;
        }));

        const finalResult = productsWithDiscount.filter(p => p.discount > 0);
        res.status(200).json({ status: true, count: finalResult.length, data: finalResult });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * 4. GET /api/products/random/:limit
 */
router.get("/random/:limit", async (req, res) => {
    try {
        const limit = parseInt(req.params.limit) || 5;

        const products = await Product.aggregate([
            {
                $match: {
                    status: true,
                    quantity: { $gt: 0 }
                }
            },
            { $sample: { size: limit } },
            {
                $project: {
                    description: 0, __v: 0, quantity: 0, updatedAt: 0, publishDate: 0
                }
            }
        ]);

        const populatedProducts = await Product.populate(products, [
            { path: 'authorID', select: 'name' },
            { path: 'categoryID', select: 'cateName' }
        ]);

        const productsWithDiscount = await Promise.all(populatedProducts.map(async (p) => {
            const productObj = p.toObject ? p.toObject() : p;
            productObj.discount = await getDiscountForProduct(productObj._id);
            return productObj;
        }));

        res.status(200).json({ status: true, data: productsWithDiscount });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * 5. GET /api/products/getProductByAuthor/:id
 */
router.get("/getProductByAuthor/:id", async (req, res) => {
    try {
        const products = await Product.find({ authorID: req.params.id })
            .select('-description -__v -updatedAt -pages -quantity -publishDate')
            .populate('authorID', 'name')
            .populate('categoryID', 'cateName');

        const productsWithDiscount = await Promise.all(products.map(async (p) => {
            const productObj = p.toObject();
            productObj.discount = await getDiscountForProduct(p._id);
            return productObj;
        }));

        res.status(200).json({ status: true, data: productsWithDiscount });
    } catch (e) {
        if (e.name === 'CastError') return res.status(400).json({ status: false, message: "ID tác giả không hợp lệ" });
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/favorites", verifyToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;

        // Tìm trong bảng Favorite (Trường UserID viết hoa theo Schema)
        const favorites = await Favorite.find({ UserID: userId });

        if (!favorites || favorites.length === 0) {
            return res.status(200).json({ status: true, count: 0, data: [] });
        }

        // Map lấy ProductID (Trường ProductID viết hoa theo Schema)
        const productIds = favorites.map(fav => fav.ProductID);

        // Tìm chi tiết sản phẩm
        const products = await Product.find({
            _id: { $in: productIds },
            status: true // Chỉ lấy sp đang bán
        })
            .select('-description -__v -updatedAt -pages -publishDate')
            .populate('authorID', 'name')
            .populate('categoryID', 'cateName');

        const productsWithDiscount = await Promise.all(products.map(async (p) => {
            const productObj = p.toObject();
            productObj.discount = await getDiscountForProduct(p._id);
            return productObj;
        }));

        res.status(200).json({ status: true, count: productsWithDiscount.length, data: productsWithDiscount });

    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});


/**
 * 6. GET /api/products/:id (Details)
 */
router.get("/:id", async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            // Fix lỗi gọi nhầm route /favorites vào đây
            return res.status(404).json({ status: false, message: "API Path không hợp lệ hoặc ID sai." });
        }

        const product = await Product.findById(req.params.id)
            .select('-__v -updatedAt')
            .populate('authorID', 'name')
            .populate('categoryID', 'cateName');

        if (!product) {
            return res.status(404).json({ status: false, message: "Không tìm thấy sản phẩm" });
        }

        const productObj = product.toObject();
        productObj.discount = await getDiscountForProduct(product._id);

        res.status(200).json({ status: true, data: productObj });
    } catch (e) {
        if (e.name === 'CastError') return res.status(400).json({ status: false, message: "ID sản phẩm không hợp lệ" });
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * 7. GET /api/products/view/:id
 */
router.get("/view/:id", async (req, res) => {
    try {
        const product = await Product.findByIdAndUpdate(
            req.params.id,
            { $inc: { view: 1 } },
            { new: true }
        ).select('-__v -updatedAt')
            .populate('authorID', 'name description avatar')
            .populate('categoryID', 'cateName');

        if (!product) return res.status(404).json({ status: false, message: "Không tìm thấy sản phẩm" });

        const productObj = product.toObject();
        productObj.discount = await getDiscountForProduct(product._id);

        res.status(200).json({ status: true, data: productObj });

    } catch (e) {
        if (e.name === 'CastError') return res.status(400).json({ status: false, message: "ID sản phẩm không hợp lệ" });
        res.status(500).json({ status: false, message: e.message });
    }
});

// ==============================================================================
// --------------------- AUTHENTICATED ROUTES -----------------------------------
// ==============================================================================

/**
 * 8. GET /api/products/favorites
 * (Cần token để lấy UserID)
 */

// ==============================================================================
// --------------------- ADMIN ROUTES -------------------------------------------
// ==============================================================================

/**
 * POST /api/products/add
 */
router.post("/add", verifyToken, authorizeRoles(1, 2), upload.single('image'), async (req, res) => {
    try {
        const { name, description, price, quantity, view, pages, favorite, publishDate, status, categoryID, authorID } = req.body;

        if (!name || !authorID) return res.status(400).json({ status: false, message: "Vui lòng nhập tên và chọn tác giả." });

        const authorExists = await Author.findById(authorID);
        if (!authorExists) return res.status(400).json({ status: false, message: "Author ID không tồn tại." });

        if (categoryID && categoryID !== "null") {
            const categoryExists = await Category.findById(categoryID);
            if (!categoryExists) return res.status(400).json({ status: false, message: "Category ID không tồn tại." });
        }

        let imageUrl = "";
        if (req.file) imageUrl = await uploadToCloudinary(req.file.buffer);

        const newProduct = new Product({
            name, description, image: imageUrl,
            price: price || 0, quantity: quantity || 1, view: view || 0,
            pages: pages || 0, favorite: favorite || 0,
            publishDate, status: status !== undefined ? status : true,
            categoryID: categoryID === "null" ? null : categoryID,
            authorID
        });

        await newProduct.save();
        const finalProduct = await Product.findById(newProduct._id).populate('categoryID').populate('authorID');
        res.status(201).json({ status: true, message: "Thêm sản phẩm thành công", data: finalProduct });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * PUT /api/products/update/:id
 */
router.put("/update/:id", verifyToken, authorizeRoles(1, 2), upload.single('image'), async (req, res) => {
    try {
        const productId = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(productId)) return res.status(400).json({ status: false, message: "ID sản phẩm không hợp lệ" });

        const updates = req.body;
        const product = await Product.findById(productId);
        if (!product) return res.status(404).json({ status: false, message: "Không tìm thấy sản phẩm" });

        if (updates.authorID) {
            if (!mongoose.Types.ObjectId.isValid(updates.authorID)) return res.status(400).json({ status: false, message: "Author ID không hợp lệ." });
            const authorExists = await Author.findById(updates.authorID);
            if (!authorExists) return res.status(400).json({ status: false, message: "Author ID không tồn tại." });
        }

        if (!('categoryID' in updates)) {
            updates.categoryID = null;
        }

        if (updates.categoryID !== undefined) {
            const isNullOrEmpty = updates.categoryID === "" || updates.categoryID === "null";
            const cateId = isNullOrEmpty ? null : updates.categoryID;
            if (cateId !== null) {
                if (!mongoose.Types.ObjectId.isValid(cateId)) return res.status(400).json({ status: false, message: "Category ID sai định dạng." });
                const categoryExists = await Category.findById(cateId);
                if (!categoryExists) return res.status(400).json({ status: false, message: "Category ID không tồn tại." });
            }
            updates.categoryID = cateId;
        }

        Object.assign(product, updates);
        if (req.file) product.image = await uploadToCloudinary(req.file.buffer);

        const updatedProduct = await product.save();
        const finalProduct = await Product.findById(updatedProduct._id).populate('categoryID').populate('authorID');
        res.status(200).json({ status: true, message: "Cập nhật thành công", data: finalProduct });
    } catch (e) {
        if (e.name === 'CastError') return res.status(400).json({ status: false, message: "ID không hợp lệ" });
        res.status(500).json({ status: false, message: e.message });
    }
});

/**
 * DELETE /api/products/delete/:id
 */
router.delete("/delete/:id", verifyToken, authorizeRoles(1, 2), async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ status: false, message: "ID sản phẩm không hợp lệ" });
        const deletedProduct = await Product.findByIdAndDelete(req.params.id);
        if (!deletedProduct) return res.status(404).json({ status: false, message: "Không tìm thấy sản phẩm" });
        res.status(200).json({ status: true, message: "Xóa thành công" });
    } catch (e) {
        if (e.name === 'CastError') return res.status(400).json({ status: false, message: "ID không hợp lệ" });
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;