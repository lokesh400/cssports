const express = require("express");
const mongoose = require("mongoose");
const Review = require("../models/Review");
const Product = require("../models/Product");
const Flavour = require("../models/Flavour");
const router = express.Router();

const { isLoggedIn } = require("../middlewares/login.js");

// Render review form
router.get("/this/product/add/review/:id", isLoggedIn, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      req.flash("error_msg", "Product not found.");
      return res.redirect("/all/products");
    }

    const productDoc = await Product.findById(id);
    if (!productDoc) {
      req.flash("error_msg", "Product not found.");
      return res.redirect("/all/products");
    }

    const flavour = await Flavour.findOne({ productId: id });
    const product = {
      ...productDoc.toObject(),
      price:
        flavour && Array.isArray(flavour.sizes) && flavour.sizes.length > 0
          ? flavour.sizes[0].price
          : null,
    };

    res.render("writeReview.ejs", { product, id });
  } catch (error) {
    console.error("Error loading review form:", error);
    req.flash("error_msg", "Could not open review form.");
    res.redirect("/all/products");
  }
});

// Add a review to a product
router.post("/reviews/add/:productId", isLoggedIn, async (req, res) => {
  const { productId } = req.params;
  try {
    const rating = Number(req.body.rating);
    const comment = (req.body.comment || "").trim();

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      req.flash("error_msg", "Invalid product.");
      return res.redirect("/all/products");
    }

    if (!rating || rating < 1 || rating > 5) {
      req.flash("error_msg", "Please choose a valid star rating.");
      return res.redirect(`/this/product/add/review/${productId}`);
    }

    const product = await Product.findById(productId);
    if (!product) {
      req.flash("error_msg", "Product not found.");
      return res.redirect("/all/products");
    }

    const newReview = new Review({
      user: req.user._id,
      product: productId,
      rating,
      comment,
    });

    await newReview.save();

    req.flash("success_msg", "Thank you! Your review has been published.");
    return res.redirect(`/show/this/product/${productId}`);
  } catch (error) {
    console.error("Review submission error:", error);
    req.flash("error_msg", "Failed to save your review. Please try again.");
    return res.redirect(`/show/this/product/${productId}`);
  }
});

module.exports = router;
