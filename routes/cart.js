const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Cart = require("../models/Cart");
const Order = require("../models/Order");
const Flavour = require("../models/Flavour");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const User = require("../models/User");
const { isLoggedIn, hasAddress } = require("../middlewares/login.js");
const { sendOrderPlacedNotifications } = require("../utils/whatsapp");

const razorpay = new Razorpay({
  key_id: process.env.rzp_key_id,
  key_secret: process.env.rzp_key_secret,
});

router.use(express.json());

function computeDelivery(items, subTotal) {
  if (!items || items.length === 0) return 0;
  return subTotal > 1000 ? 0 : 80;
}

router.get("/my/cart", isLoggedIn, hasAddress, async (req, res) => {
  try {
    const userId = req.user._id;
    let cart = await Cart.findOne({ user: userId }).populate("items.product");

    if (!cart) {
      return res.render("cart.ejs", {
        cart: { items: [], deliveryCharges: 0, subTotal: 0, totalAmount: 0 },
        subTotal: 0,
        totalAmount: 0,
        keyId: process.env.rzp_key_id,
        currUser: req.user,
      });
    }

    // Auto-heal: filter out deleted/null products
    cart.items = cart.items.filter((item) => item.product !== null);
    const computedSub = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    cart.deliveryCharges = computeDelivery(cart.items, computedSub);
    await cart.save();

    res.render("cart.ejs", {
      cart,
      subTotal: cart.subTotal,
      totalAmount: cart.totalAmount,
      keyId: process.env.rzp_key_id,
      currUser: req.user,
    });
  } catch (error) {
    console.error("Cart page error:", error);
    req.flash("error_msg", "Could not load your cart. Please try again.");
    res.redirect("/");
  }
});

// Add to cart
router.post("/add/to/cart", isLoggedIn, async (req, res) => {
  try {
    const userId = req.user._id;
    const { productId, flavour, size, price, quantity } = req.body;

    if (!productId || !flavour || !size) {
      return res
        .status(400)
        .json({ success: false, message: "Please select flavour and size." });
    }

    const flavourDoc = await Flavour.findOne({ productId, flavour });
    if (!flavourDoc) {
      return res
        .status(404)
        .json({ success: false, message: "Flavour not found for this product." });
    }

    const selectedSize = flavourDoc.sizes.find((s) => s.size === size);
    if (!selectedSize) {
      return res
        .status(400)
        .json({ success: false, message: "Selected size is not available." });
    }

    const qty = parseInt(quantity, 10);
    if (!qty || qty < 1) {
      return res.status(400).json({ success: false, message: "Invalid quantity." });
    }

    const authoritativePrice = Number(selectedSize.price) || Number(price);
    let cart = await Cart.findOne({ user: userId });

    const newItem = {
      product: productId,
      price: authoritativePrice,
      size,
      flavour,
      quantity: qty,
    };

    if (!cart) {
      cart = new Cart({
        user: userId,
        items: [newItem],
      });
    } else {
      const existingItemIndex = cart.items.findIndex(
        (item) =>
          item.product.toString() === productId &&
          item.size === size &&
          item.flavour === flavour
      );

      if (existingItemIndex > -1) {
        cart.items[existingItemIndex].quantity += qty;
      } else {
        cart.items.push(newItem);
      }
    }

    const newSubTotal = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    cart.deliveryCharges = computeDelivery(cart.items, newSubTotal);

    await cart.save();
    const cartCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);

    return res.status(200).json({
      success: true,
      message: "Added to cart!",
      cart,
      cartCount,
    });
  } catch (error) {
    console.error("Add to cart error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not add item to cart." });
  }
});

// Redirect legacy /this/product/:id cleanly to canonical product page
router.get("/this/product/:id", (req, res) => {
  return res.redirect(`/show/this/product/${req.params.id}`);
});

// Edit cart quantity (supports itemId or productId)
router.post("/update-quantity", isLoggedIn, async (req, res) => {
  try {
    const userId = req.user._id;
    const { itemId, productId, change } = req.body;
    const delta = Number(change);

    if ((!itemId && !productId) || Number.isNaN(delta)) {
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields." });
    }

    const cart = await Cart.findOne({ user: userId });
    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found." });
    }

    const itemIndex = cart.items.findIndex((item) => {
      if (itemId && item._id && item._id.toString() === itemId) return true;
      if (productId && item.product && item.product.toString() === productId) return true;
      return false;
    });

    if (itemIndex === -1) {
      return res
        .status(404)
        .json({ success: false, message: "Item not found in cart." });
    }

    cart.items[itemIndex].quantity += delta;
    if (cart.items[itemIndex].quantity <= 0) {
      cart.items.splice(itemIndex, 1);
    }

    const newSubTotal = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    cart.deliveryCharges = computeDelivery(cart.items, newSubTotal);

    await cart.save();
    return res.json({
      success: true,
      message: "Cart updated.",
      cartCount: cart.items.reduce((s, i) => s + i.quantity, 0),
    });
  } catch (error) {
    console.error("Update quantity error:", error);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// Remove item from cart
router.delete("/delete/this/product", isLoggedIn, async (req, res) => {
  const userId = req.user._id;
  try {
    const targetId = req.body.id;
    const cart = await Cart.findOne({ user: userId });
    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found." });
    }

    const itemMatch = cart.items.some((item) => {
      const itemIdStr = item._id ? item._id.toString() : null;
      return itemIdStr === targetId;
    });

    cart.items = cart.items.filter((item) => {
      const itemIdStr = item._id ? item._id.toString() : null;
      const prodId = item.product ? item.product._id || item.product : null;
      const prodIdStr = prodId ? prodId.toString() : null;
      if (itemMatch) {
        return itemIdStr !== targetId;
      }
      return prodIdStr !== targetId && itemIdStr !== targetId;
    });

    const newSubTotal = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    cart.deliveryCharges = computeDelivery(cart.items, newSubTotal);

    await cart.save();
    return res.json({
      success: true,
      message: "Item removed from cart.",
      cartCount: cart.items.reduce((s, i) => s + i.quantity, 0),
    });
  } catch (error) {
    console.error("Remove cart item error:", error);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// Create Razorpay Order
router.post("/cart/create-order", isLoggedIn, async (req, res) => {
  const userId = req.user._id;
  try {
    const cart = await Cart.findOne({ user: userId }).populate("items.product");
    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ success: false, message: "Your cart is empty." });
    }

    cart.items = cart.items.filter((item) => item.product !== null);
    if (cart.items.length === 0) {
      return res.status(400).json({ success: false, message: "Your cart has no available items." });
    }

    const subTotal = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    const deliveryCharges = computeDelivery(cart.items, subTotal);
    const totalAmount = deliveryCharges + subTotal;

    const options = {
      amount: Math.round(totalAmount * 100),
      currency: "INR",
      receipt: `receipt_${Math.random().toString(36).slice(2, 11)}`,
    };

    const order = await razorpay.orders.create(options);

    const userAdd = await User.findById(userId);
    const userAddress = userAdd ? userAdd.address : null;

    const newOrder = new Order({
      user: userId,
      products: cart.items.map((item) => ({
        product: item.product._id,
        quantity: item.quantity,
        size: item.size,
        price: item.price,
        flavour: item.flavour,
      })),
      subTotal,
      deliveryCharges,
      totalAmount,
      paymentMode: "Prepaid",
      paymentStatus: "pending",
      status: "pending",
      address: userAddress,
      razorpayOrderId: order.id,
    });
    await newOrder.save();

    res.json({ success: true, orderId: order.id, amount: totalAmount });
  } catch (error) {
    console.error("Create Razorpay order error:", error);
    res.status(500).json({ success: false, message: "Error creating payment order." });
  }
});

router.post("/cart/verify-payment", isLoggedIn, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const userId = req.user._id;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res
        .status(400)
        .json({ success: false, message: "Missing required payment details." });
    }

    const generatedSignature = crypto
      .createHmac("sha256", process.env.rzp_key_secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (generatedSignature !== razorpay_signature) {
      const existingOrder = await Order.findOne({ razorpayOrderId: razorpay_order_id });
      if (existingOrder) {
        existingOrder.paymentStatus = "failed";
        await existingOrder.save();
      }
      return res
        .status(400)
        .json({ success: false, message: "Invalid payment signature." });
    }

    const existingOrder = await Order.findOne({ razorpayOrderId: razorpay_order_id })
      .populate("user", "name username mobile contactNumber address")
      .populate("products.product", "name");
    if (existingOrder) {
      existingOrder.paymentStatus = "paid";
      existingOrder.razorpayPaymentId = razorpay_payment_id;
      existingOrder.razorpaySignature = razorpay_signature;
      await existingOrder.save();
      sendOrderPlacedNotifications(existingOrder).catch((waErr) =>
        console.warn("WhatsApp order alert failed:", waErr.message)
      );
    }

    await Cart.deleteOne({ user: userId });
    res.json({
      success: true,
      message: "Payment successful! Order placed.",
      order: existingOrder,
    });
  } catch (error) {
    console.error("Verify payment error:", error);
    res.status(500).json({ success: false, message: "Error verifying payment." });
  }
});

// Handle Prepaid payment failure status updates
router.post("/cart/payment-failed", isLoggedIn, async (req, res) => {
  try {
    const { orderId } = req.body;
    const order = await Order.findOne({
      razorpayOrderId: orderId,
      user: req.user._id,
    });
    if (order) {
      order.paymentStatus = "failed";
      await order.save();
      return res.json({ success: true, message: "Payment status updated." });
    }
    res.status(404).json({ success: false, message: "Order not found." });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error updating payment status." });
  }
});

// Cash on delivery
router.get("/cart/cod", isLoggedIn, hasAddress, async (req, res) => {
  try {
    const userId = req.user._id;
    const cart = await Cart.findOne({ user: userId }).populate("items.product");
    if (!cart || cart.items.length === 0) {
      req.flash("error_msg", "Your cart is empty.");
      return res.redirect("/my/cart");
    }

    cart.items = cart.items.filter((item) => item.product !== null);
    if (cart.items.length === 0) {
      req.flash("error_msg", "Your cart has no available items.");
      return res.redirect("/my/cart");
    }

    const subTotal = cart.items.reduce(
      (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
      0
    );
    const deliveryCharges = computeDelivery(cart.items, subTotal);
    const userAdd = await User.findById(userId);
    const userAddress = userAdd ? userAdd.address : null;

    const newOrder = new Order({
      user: userId,
      products: cart.items.map((item) => ({
        product: item.product._id,
        quantity: item.quantity,
        size: item.size,
        price: item.price,
        flavour: item.flavour,
      })),
      subTotal,
      deliveryCharges,
      totalAmount: deliveryCharges + subTotal,
      paymentMode: "Cash On Delivery",
      paymentStatus: "pending",
      status: "pending",
      address: userAddress,
    });
    await newOrder.save();
    await Cart.deleteOne({ user: userId });

    const populatedOrder = await Order.findById(newOrder._id)
      .populate("user", "name username mobile contactNumber address")
      .populate("products.product", "name");
    sendOrderPlacedNotifications(populatedOrder || newOrder).catch((waErr) =>
      console.warn("WhatsApp COD order alert failed:", waErr.message)
    );

    res.redirect("/my/order-success");
  } catch (error) {
    console.error("COD error:", error);
    req.flash("error_msg", "Could not place order. Please try again.");
    res.redirect("/my/cart");
  }
});

router.get("/my/order-success", isLoggedIn, (req, res) => {
  res.render("orderPlaced.ejs");
});

// Get delivery charges
router.get("/get/delivery/charges", isLoggedIn, async (req, res) => {
  try {
    const cart = await Cart.findOne({ user: req.user._id });
    if (!cart) {
      return res.json({ charge: 0, message: "₹0" });
    }
    return res.json({ charge: cart.deliveryCharges || 0 });
  } catch (error) {
    return res.status(500).json({ message: "Error fetching delivery charges" });
  }
});

// Update delivery charges of cart
router.get("/update/cart", isLoggedIn, async (req, res) => {
  const userId = req.user._id;
  try {
    const updated = await Cart.findOneAndUpdate(
      { user: userId },
      { deliveryCharges: 80 },
      { new: true }
    );
    return res.json({ success: true, cart: updated });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Could not update cart." });
  }
});

module.exports = router;
