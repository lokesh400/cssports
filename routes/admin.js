const express = require("express");
const mongoose = require("mongoose");
const Order = require("../models/Order");
const Product = require("../models/Product");
const User = require("../models/User");
const Category = require("../models/Category");
const router = express.Router();

const CryptoJS = require("crypto-js");
const QR_SECRET = process.env.QR_SECRET || "my_super_secret_key";

function decryptOrderId(encryptedOrderId) {
  const bytes = CryptoJS.AES.decrypt(encryptedOrderId, QR_SECRET);
  return bytes.toString(CryptoJS.enc.Utf8);
}

const { isLoggedIn, isAdmin } = require("../middlewares/login.js");
const { sendOrderStatusToCustomer } = require("../utils/whatsapp");

const multer = require("multer");
const path = require("path");
const cloudinary = require("cloudinary").v2;
const fs = require("fs");

cloudinary.config({
  cloud_name: process.env.cloud_name,
  api_key: process.env.api_key,
  api_secret: process.env.api_secret,
});

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});

const upload = multer({ storage: storage });

const Upload = {
  uploadFile: async (filePath) => {
    try {
      const result = await cloudinary.uploader.upload(filePath, {
        resource_type: "auto",
      });
      return result;
    } catch (error) {
      throw new Error("Upload failed: " + error.message);
    }
  },
};

router.get("/admin", isLoggedIn, isAdmin, async (req, res) => {
  const placementFilter = {
    $or: [{ paymentStatus: "paid" }, { paymentMode: "Cash On Delivery" }],
  };

  const orders = await Order.find(placementFilter)
    .populate("user", "name email")
    .populate("products.product")
    .sort({ createdAt: -1 });

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const todayOrders = await Order.find({
    createdAt: { $gte: startOfDay, $lte: endOfDay },
    ...placementFilter,
  });

  const result = await Order.aggregate([
    {
      $match: {
        createdAt: { $gte: startOfDay, $lte: endOfDay },
        paymentStatus: "paid",
      },
    },
    {
      $group: {
        _id: null,
        totalSales: { $sum: "$totalAmount" },
      },
    },
  ]);
  const todaySales = result.length > 0 ? result[0].totalSales : 0;

  const result2 = await Order.aggregate([
    { $match: { paymentStatus: "paid" } },
    {
      $group: {
        _id: null,
        totalSales: { $sum: "$totalAmount" },
      },
    },
  ]);
  const totalSales = result2.length > 0 ? result2[0].totalSales : 0;

  const pendingOrders = await Order.find({
    status: "pending",
    ...placementFilter,
  });

  res.render("admin/adminIndex.ejs", {
    todayOrders,
    todaySales,
    totalSales,
    totalOrders: orders.length,
    pending: pendingOrders.length,
  });
});

// Fetch all placed orders (supports optional ?customerId= filter)
router.get("/admin/orders", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const placementFilter = {
      $or: [{ paymentStatus: "paid" }, { paymentMode: "Cash On Delivery" }],
    };

    const queryFilter = { ...placementFilter };
    if (req.query.customerId && mongoose.Types.ObjectId.isValid(req.query.customerId)) {
      queryFilter.user = req.query.customerId;
    }

    const orders = await Order.find(queryFilter)
      .populate("user")
      .populate("products.product")
      .sort({ createdAt: -1 });
    res.render("admin/admin-orders", { orders });
  } catch (error) {
    console.error("Error fetching admin orders:", error);
    req.flash("error_msg", "Error fetching orders.");
    res.redirect("/admin");
  }
});

// Audit Transactions log page
router.get("/admin/transactions", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const orders = await Order.find()
      .populate("user", "name email")
      .populate("products.product")
      .sort({ createdAt: -1 });
    res.render("admin/adminTransactions.ejs", { orders });
  } catch (error) {
    req.flash("error_msg", "Error fetching transaction logs.");
    res.redirect("/admin");
  }
});

// Mark printed handler (registered under both endpoints used by admin views)
async function handleMarkPrinted(req, res) {
  try {
    const { orderIds } = req.body;
    if (!orderIds || orderIds.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "No order IDs provided." });
    }

    await Order.updateMany(
      { _id: { $in: orderIds } },
      { $set: { status: "printed" } }
    );

    Order.find({ _id: { $in: orderIds } })
      .populate("user", "name username mobile contactNumber")
      .then((orders) => {
        orders.forEach((order) => {
          sendOrderStatusToCustomer(order).catch((waErr) =>
            console.warn("WhatsApp print status notify failed:", waErr.message)
          );
        });
      })
      .catch((err) => console.warn("WhatsApp print order lookup failed:", err.message));

    res.json({ success: true, message: "Orders marked as printed." });
  } catch (error) {
    console.error("Error updating orders:", error);
    res
      .status(500)
      .json({ success: false, message: "Failed to update orders." });
  }
}

router.post("/admin/print/orders/mark-printed", isLoggedIn, isAdmin, handleMarkPrinted);
router.post("/admin/orders/mark-printed", isLoggedIn, isAdmin, handleMarkPrinted);

router.post("/admin/orders/update-status/:id", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const orderId = req.params.id;
    const updated = await Order.findByIdAndUpdate(orderId, { status }, { new: true }).populate(
      "user",
      "name username mobile contactNumber"
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: "Order not found." });
    }
    sendOrderStatusToCustomer(updated).catch((waErr) =>
      console.warn("WhatsApp status notify failed:", waErr.message)
    );
    res.json({ success: true, message: "Order status updated." });
  } catch (error) {
    console.error("Error updating order status:", error);
    res.status(500).json({ success: false, message: "Error updating status." });
  }
});

router.get("/order/details/:orderId", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const orderId = req.params.orderId;
    let order = null;
    if (mongoose.Types.ObjectId.isValid(orderId)) {
      order = await Order.findById(orderId)
        .populate("user")
        .populate("products.product");
    } else {
      const decryptedOrderId = decryptOrderId(orderId);
      if (decryptedOrderId && mongoose.Types.ObjectId.isValid(decryptedOrderId)) {
        order = await Order.findById(decryptedOrderId)
          .populate("user")
          .populate("products.product");
      }
    }

    if (!order) {
      req.flash("error_msg", "Order not found.");
      return res.redirect("/admin/orders");
    }
    res.render("admin/thisOrder", { order });
  } catch (error) {
    console.error("Error fetching order details:", error);
    req.flash("error_msg", "Error retrieving order details.");
    res.redirect("/admin/orders");
  }
});

// Render the QR scanner page
router.get("/admin/scan/order", isLoggedIn, isAdmin, (req, res) => {
  res.render("admin/scan-qr.ejs");
});

router.get("/admin/orders/count", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const [pending, packed, shipped, delivered] = await Promise.all([
      Order.countDocuments({ status: "pending" }),
      Order.countDocuments({ status: "packed" }),
      Order.countDocuments({ status: "shipped" }),
      Order.countDocuments({ status: "delivered" }),
    ]);

    res.json({ pending, packed, shipped, delivered });
  } catch (error) {
    console.error("Error fetching order counts:", error);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/order-details/:orderId", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { status, paymentStatus } = req.body;
    const updateData = {};
    if (status) updateData.status = status;
    if (paymentStatus) updateData.paymentStatus = paymentStatus;

    const updated = await Order.findByIdAndUpdate(
      req.params.orderId,
      updateData,
      { new: true }
    ).populate("user", "name username mobile contactNumber");
    if (!updated) {
      return res
        .status(404)
        .json({ success: false, message: "Order not found." });
    }
    sendOrderStatusToCustomer(updated).catch((waErr) =>
      console.warn("WhatsApp order details notify failed:", waErr.message)
    );
    res.json({ success: true, message: "Order updated successfully." });
  } catch (error) {
    res
      .status(500)
      .json({ success: false, message: "Error updating order coordinates." });
  }
});

// Admin to show all customers
router.get("/admin/all/costumers", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const costumers = await User.find({ role: "customer" }).sort({ createdAt: -1 });
    res.render("admin/allCostumers.ejs", { customers: costumers });
  } catch (error) {
    console.error("Error fetching customers:", error);
    req.flash("error_msg", "Could not fetch customer records.");
    res.redirect("/admin");
  }
});

// All pending orders (with populated user)
router.get("/admin/all/pending/orders", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const placementFilter = {
      $or: [{ paymentStatus: "paid" }, { paymentMode: "Cash On Delivery" }],
    };
    const orders = await Order.find({ status: "pending", ...placementFilter })
      .populate("user", "name email username")
      .sort({ createdAt: -1 });
    res.render("admin/pendingOrders.ejs", { orders });
  } catch (error) {
    req.flash("error_msg", "Error loading pending orders.");
    res.redirect("/admin");
  }
});

// Today's orders (with populated user)
router.get("/admin/all/todays/orders", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const placementFilter = {
      $or: [{ paymentStatus: "paid" }, { paymentMode: "Cash On Delivery" }],
    };
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);
    const orders = await Order.find({
      createdAt: { $gte: startOfDay, $lte: endOfDay },
      ...placementFilter,
    })
      .populate("user", "name email username")
      .sort({ createdAt: -1 });
    res.render("admin/todayOrders.ejs", { orders });
  } catch (error) {
    req.flash("error_msg", "Error loading today's orders.");
    res.redirect("/admin");
  }
});

// Upload images to a specific product
router.get("/upload-images/:id", isLoggedIn, isAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const product = await Product.findById(id);
    if (!product) {
      req.flash("error_msg", "Product not found.");
      return res.redirect("/product/management");
    }
    res.render("admin/addProductImages.ejs", { id });
  } catch (error) {
    req.flash("error_msg", "Error opening image uploader.");
    res.redirect("/product/management");
  }
});

router.patch(
  "/admin/update-image/:id",
  isLoggedIn,
  isAdmin,
  upload.single("file"),
  async (req, res) => {
    try {
      const result = await Upload.uploadFile(req.file.path);
      const imageUrl = result.secure_url;
      fs.unlink(req.file.path, (err) => {
        if (err) console.error("Error deleting local file:", err);
      });
      const product = await Product.findById(req.params.id);
      if (!product) {
        return res.status(404).json({ message: "Product not found." });
      }
      if (!Array.isArray(product.images)) product.images = [];
      product.images.push(imageUrl);
      await product.save();
      req.flash("success_msg", "Product image uploaded successfully!");
      res.redirect(`/upload-images/${req.params.id}`);
    } catch (error) {
      res.status(500).json({ message: "Upload failed: " + error.message });
    }
  }
);

// Delete a product
router.post("/admin/delete/:id", isLoggedIn, isAdmin, async (req, res) => {
  try {
    await Product.findByIdAndDelete(req.params.id);
    req.flash("success_msg", "Product deleted successfully.");
  } catch (error) {
    req.flash("error_msg", "Could not delete product.");
  }
  res.redirect("/product/management");
});

// Route to display product form
router.get("/add/new/product", isLoggedIn, isAdmin, async (req, res) => {
  const categories = await Category.find();
  res.render("admin/addProduct.ejs", { categories });
});

router.post("/add/new/product", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { name, description, brand, keywords, category, image } = req.body;
    const keywordsArray = keywords
      ? keywords.split(",").map((keyword) => keyword.trim())
      : [];

    const newProduct = new Product({
      name,
      description,
      brand,
      keywords: keywordsArray,
      category,
      image,
    });

    await newProduct.save();
    req.flash("success_msg", "New product added successfully!");
    res.redirect("/add/new/product");
  } catch (error) {
    req.flash("error_msg", "Failed to add product: " + error.message);
    res.redirect("/add/new/product");
  }
});

// Specific order view
router.get(
  "/admin/view/this/product/:id",
  isLoggedIn,
  isAdmin,
  async (req, res) => {
    try {
      const order = await Order.findById(req.params.id)
        .populate("user")
        .populate("products.product");
      if (!order) {
        req.flash("error_msg", "Order not found.");
        return res.redirect("/admin/orders");
      }
      res.render("admin/thisOrder.ejs", { order });
    } catch (error) {
      console.error("Error fetching order:", error);
      req.flash("error_msg", "Error loading order.");
      res.redirect("/admin/orders");
    }
  }
);

module.exports = router;
