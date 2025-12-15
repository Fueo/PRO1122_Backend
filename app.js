var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
const cors = require('cors');
var mongoose = require('mongoose');
require('./models/category');
require('./models/favorite');
require('./models/product');
require('./models/cart');
require('./models/order');
require('./models/orderDetail');
require('./models/user');
require('dotenv').config()
var indexRouter = require('./routes/index');
var usersRouter = require('./routes/userRouter');
var authRouter = require('./routes/authRouter');
var authorRouter = require('./routes/authorRouter');
var categoryRouter = require('./routes/categoryRouter');
var productRouter = require('./routes/productRouter');
var favoriteRouter = require('./routes/favoriteRouter');
var cartRouter = require('./routes/cartRouter');
var discountRouter = require('./routes/discountRouter');
var orderRouter = require('./routes/orderRouter');
var addressRouter = require('./routes/addressRouter');
var statisticRouter = require('./routes/statisticRouter');
var paymentRouter = require('./routes/paymentRouter');

var app = express();

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'hbs');
app.use(cors({ origin: '*' }));
app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

//connect database
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('>>>>>>>>>> DB Connected!!!!!!'))
  .catch(err => console.log('>>>>>>>>> DB Error: ', err));


app.use('/', indexRouter);
app.use('/users', usersRouter);
app.use('/auth', authRouter);
app.use('/authors', authorRouter);
app.use('/categories', categoryRouter);
app.use('/products', productRouter);
app.use('/favorite', favoriteRouter);
app.use('/cart', cartRouter);
app.use('/discount', discountRouter);
app.use('/order', orderRouter);
app.use('/addresses', addressRouter);
app.use('/stats', statisticRouter);
app.use('/payment', paymentRouter);

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404));
});

// error handler
app.use(function (err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

module.exports = app;
