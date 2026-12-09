const express = require("express");
require("dotenv").config();
const crypto = require("crypto");
const app = express();
app.set("trust proxy", 1);
const port = process.env.PORT || 4000;
const mongoose = require("mongoose");
const bodyParser = require("body-parser");
const path = require("path");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");
const localStrategy = require("passport-local");
const User = require("./models/User");
const Cart = require("./models/Cart");
const cloudinary = require("cloudinary").v2;
const methodOverride = require("method-override");

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.cloud_name,
  api_key: process.env.api_key,
  api_secret: process.env.api_secret,
});

// Connect to MongoDB
mongoose
  .connect(process.env.mongo_url)
  .then(() => console.log("MongoDB connected successfully!"))
  .catch((err) => console.log("Error connecting to MongoDB: ", err));

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.set("view engine", "ejs");
app.use(express.json());

function ensureCompliantCryptoSecret(rawSecret) {
  const value = String(rawSecret || "");
  const hasMinLen = value.length >= 12;
  const upperCount = (value.match(/[A-Z]/g) || []).length;
  const lowerCount = (value.match(/[a-z]/g) || []).length;
  const digitCount = (value.match(/[0-9]/g) || []).length;
  const specialCount = (value.match(/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/g) || []).length;

  if (hasMinLen && upperCount >= 2 && lowerCount >= 2 && digitCount >= 2 && specialCount >= 2) {
    return value;
  }

  const digest = crypto
    .createHash("sha256")
    .update(value || "cssports-fallback-session-seed")
    .digest("hex")
    .slice(0, 24);
  return `${digest}CsSp99!@`;
}

const sessionCryptoSecret = ensureCompliantCryptoSecret(process.env.secret);

const store = MongoStore.create({
  mongoUrl: process.env.mongo_url,
  crypto: {
    secret: sessionCryptoSecret,
  },
  touchAfter: 24 * 3600,
});

store.on("error", (err) => {
  console.log("Error in connecting mongo session store:", err);
});

const sessionOptions = {
  store,
  secret: sessionCryptoSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 3 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
  },
};

app.use(methodOverride("_method"));
app.use(session(sessionOptions));
app.use(flash());

app.use(passport.initialize());
app.use(passport.session());
passport.use(new localStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

app.use(async (req, res, next) => {
  res.locals.success_msg = req.flash("success_msg");
  res.locals.error_msg = req.flash("error_msg");
  res.locals.info_msg = req.flash("info_msg");
  res.locals.warning_msg = req.flash("warning_msg");
  res.locals.currUser = req.user || null;
  res.locals.currentPath = req.path;
  res.locals.cartCount = 0;

  if (req.user && req.method === "GET") {
    try {
      const userCart = await Cart.findOne({ user: req.user._id })
        .select("items.quantity")
        .lean();
      if (userCart && Array.isArray(userCart.items)) {
        res.locals.cartCount = userCart.items.reduce(
          (sum, item) => sum + (Number(item.quantity) || 0),
          0
        );
      }
    } catch (_) {
      res.locals.cartCount = 0;
    }
  }
  next();
});

const { isLoggedIn, isJsonRequest } = require("./middlewares/login.js");

const Product = require("./models/Product.js");
const userrouter = require("./routes/user.js");
const otprouter = require("./routes/otp.js");
const productrouter = require("./routes/product.js");
const paymentrouter = require("./routes/payment.js");
const orderrouter = require("./routes/order.js");
const cartrouter = require("./routes/cart.js");
const adminrouter = require("./routes/admin.js");
const reviewrouter = require("./routes/review.js");
const flavourrouter = require("./routes/flavour.js");
const brandrouter = require("./routes/brand.js");

app.use("/user", userrouter);
app.use("/user", otprouter);
app.use("/", productrouter);
app.use("/", paymentrouter);
app.use("/", orderrouter);
app.use("/", cartrouter);
app.use("/", adminrouter);
app.use("/", reviewrouter);
app.use("/", flavourrouter);
app.use("/", brandrouter);

const Brand = require("./models/Brand");
const Flavour = require("./models/Flavour");
const Category = require("./models/Category");

app.get("/", async (req, res) => {
  try {
    const [categories, brands, feature, protein, gainer] = await Promise.all([
      Category.find(),
      Brand.find(),
      Product.find().limit(10),
      Product.find({ category: "protein" }).limit(10),
      Product.find({ category: "gainer" }).limit(10),
    ]);

    const attachFlavour = async (list) =>
      Promise.all(
        list.map(async (product) => {
          const flavour = await Flavour.findOne({ productId: product._id });
          return {
            ...product.toObject(),
            flavour,
          };
        })
      );

    const [productsWithFlavours, gainers, proteins] = await Promise.all([
      attachFlavour(feature),
      attachFlavour(gainer),
      attachFlavour(protein),
    ]);

    res.render("index.ejs", {
      featured: productsWithFlavours,
      proteins,
      gainers,
      brands,
      categories,
    });
  } catch (error) {
    console.error("Home route error:", error);
    res.status(500).render("error/notFound.ejs", {
      statusCode: 500,
      title: "Storefront Temporarily Unavailable",
      message: "We could not load the catalog right now. Please try again in a moment.",
    });
  }
});

app.get("/aboutus", (req, res) => {
  res.render("aboutUs.ejs");
});

app.get("/services", (req, res) => {
  res.render("services.ejs");
});

// Route to render the Add Address Page
app.get("/add-address", isLoggedIn, (req, res) => {
  res.render("add-address", {
    currUser: req.user,
    isEdit: false,
  });
});

app.post("/add-address", isLoggedIn, async (req, res) => {
  const street = (req.body.street || "").trim();
  const city = (req.body.city || "").trim();
  const state = (req.body.state || "").trim();
  const pincode = (req.body.pincode || "").trim();
  const mobile = (req.body.mobile || "").trim();
  const name = (req.body.name || "").trim();

  if (!street || !city || !state || !pincode || !mobile || !name) {
    req.flash("error_msg", "Please fill in all delivery address fields.");
    return res.redirect("/add-address");
  }

  try {
    await User.findByIdAndUpdate(req.user._id, {
      address: { street, city, state, pincode, name },
      mobile,
    });

    req.flash("success_msg", "Delivery address saved successfully!");
    return res.redirect("/my/cart");
  } catch (err) {
    console.error("Error while adding address:", err);
    req.flash("error_msg", "Failed to save delivery address. Please try again.");
    return res.redirect("/add-address");
  }
});

// Route to render the Edit Address Page
app.get("/edit-address", isLoggedIn, (req, res) => {
  if (!req.user.address || !req.user.address.street) {
    return res.redirect("/add-address");
  }
  res.render("add-address", {
    currUser: req.user,
    isEdit: true,
  });
});

// Handle Address Update
app.post("/edit-address", isLoggedIn, async (req, res) => {
  const street = (req.body.street || "").trim();
  const city = (req.body.city || "").trim();
  const state = (req.body.state || "").trim();
  const pincode = (req.body.pincode || "").trim();
  const mobile = (req.body.mobile || "").trim();
  const name = (req.body.name || "").trim();

  if (!street || !city || !state || !pincode || !mobile || !name) {
    req.flash("error_msg", "Please fill in all delivery address fields.");
    return res.redirect("/edit-address");
  }

  try {
    await User.findByIdAndUpdate(req.user._id, {
      address: { street, city, state, pincode, name },
      mobile,
    });
    req.flash("success_msg", "Delivery address updated successfully!");
    return res.redirect("/my/cart");
  } catch (err) {
    console.error("Error updating address:", err);
    req.flash("error_msg", "Failed to update address. Please try again.");
    return res.redirect("/edit-address");
  }
});

// 404 handler
app.use((req, res) => {
  if (isJsonRequest(req)) {
    return res.status(404).json({ success: false, message: "Endpoint not found." });
  }
  return res.status(404).render("error/notFound.ejs", {
    statusCode: 404,
    title: "Page Not Found",
    message: "The page you are looking for does not exist or has been moved.",
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err);
  if (res.headersSent) {
    return next(err);
  }
  if (isJsonRequest(req)) {
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
  return res.status(500).render("error/notFound.ejs", {
    statusCode: 500,
    title: "Something Went Wrong",
    message: "An unexpected error occurred. Please try returning to the homepage.",
  });
});

app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
