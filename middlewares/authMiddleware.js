const jwt = require('jsonwebtoken');

const authMiddleware = (req, res, next) => {
    // Lấy token từ header: 'Authorization: Bearer <token>'
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Vui lòng đăng nhập để tiếp tục.' });
    }

    const token = authHeader.split(' ')[1];

    try {
        // Xác thực token
        const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);

        // Gắn thông tin user (từ token) vào request
        req.user = decoded; // req.user sẽ có { id: '...', role: '...' }
        next();

    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Token đã hết hạn.' });
        }
        return res.status(403).json({ message: 'Token không hợp lệ.' });
    }
};

module.exports = authMiddleware;