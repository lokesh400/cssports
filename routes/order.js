const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();

const Order = require("../models/Order");
const { isLoggedIn } = require("../middlewares/login.js");

router.get("/my/orders", isLoggedIn, async (req, res) => {
  try {
    const userId = req.user._id;
    const orders = await Order.find({ user: userId })
      .populate("products.product")
      .sort({ createdAt: -1 });
    res.render("myOrders.ejs", { orders });
  } catch (error) {
    console.error("Error fetching orders:", error);
    req.flash("error_msg", "Could not load your orders right now.");
    res.render("myOrders.ejs", { orders: [] });
  }
});

router.get("/get/receipt/:id", isLoggedIn, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      req.flash("error_msg", "Invalid receipt reference.");
      return res.redirect("/my/orders");
    }

    const order = await Order.findById(id)
      .populate("user", "name email mobile contactNumber")
      .populate("products.product");

    if (!order) {
      req.flash("error_msg", "Order receipt not found.");
      return res.redirect("/my/orders");
    }

    const isOwner =
      order.user && order.user._id.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== "admin") {
      req.flash("error_msg", "You are not authorized to view this receipt.");
      return res.redirect("/my/orders");
    }

    res.render("productReceipt.ejs", { order });
  } catch (error) {
    console.error("Error fetching receipt:", error);
    req.flash("error_msg", "Could not load receipt. Please try again.");
    res.redirect("/my/orders");
  }
});

module.exports = router;
