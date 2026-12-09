const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Product = require("../models/Product");
const Flavour = require("../models/Flavour");
const Review = require("../models/Review");

const { isLoggedIn, isAdmin } = require("../middlewares/login.js");

async function attachPrimaryFlavour(productsList) {
  return Promise.all(
    productsList.map(async (product) => {
      const flavour = await Flavour.findOne({ productId: product._id });
      const obj = typeof product.toObject === "function" ? product.toObject() : product;
      const basePrice =
        flavour && Array.isArray(flavour.sizes) && flavour.sizes.length > 0
          ? Number(flavour.sizes[0].price) || 0
          : Number(obj.price) || 0;
      return {
        ...obj,
        flavour,
        price: basePrice,
      };
    })
  );
}

// Show all products
router.get("/all/products", async (req, res) => {
  try {
    const rawProducts = await Product.find().sort({ createdAt: -1 });
    const products = await attachPrimaryFlavour(rawProducts);
    res.render("allProducts.ejs", { products, searchQuery: "" });
  } catch (error) {
    console.error("Error fetching all products:", error);
    res.status(500).render("error/notFound.ejs", {
      statusCode: 500,
      title: "Unable to Load Products",
      message: "Something went wrong while loading the product catalog.",
    });
  }
});

router.get("/search/products", async (req, res) => {
  try {
    const query = (req.query.query || "").trim();

    if (!query) {
      return res.redirect("/all/products");
    }

    const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const matched = await Product.find({
      $or: [
        { name: { $regex: regex } },
        { description: { $regex: regex } },
        { brand: { $regex: regex } },
        { category: { $regex: regex } },
        { keywords: { $elemMatch: { $regex: regex } } },
      ],
    });

    const products = await attachPrimaryFlavour(matched);
    res.render("allProducts.ejs", { products, searchQuery: query });
  } catch (err) {
    console.error("Search error:", err);
    res.status(500).render("error/notFound.ejs", {
      statusCode: 500,
      title: "Search Error",
      message: "Could not complete your search right now. Please try again.",
    });
  }
});

// Category products API (public)
router.get("/api/category/products", async (req, res) => {
  try {
    const products = await Product.find();
    res.json(products);
  } catch (error) {
    res.status(500).json({ message: "Internal system error" });
  }
});

// Search error page (public)
router.get("/search-error", (req, res) => {
  res.render("searchError.ejs");
});

// Admin product management
router.get("/product/management", isLoggedIn, isAdmin, async (req, res) => {
  const products = await Product.find();
  res.render("admin/allProducts.ejs", { products });
});

// Render particular product (public browsing — no forced login!)
router.get("/show/this/product/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).render("error/notFound.ejs", {
        statusCode: 404,
        title: "Product Not Found",
        message: "The product link you followed is invalid or no longer exists.",
      });
    }

    const productDoc = await Product.findById(id);
    if (!productDoc) {
      return res.status(404).render("error/notFound.ejs", {
        statusCode: 404,
        title: "Product Not Found",
        message: "This supplement is currently unavailable or has been removed.",
      });
    }

    const [flavours, reviews, relatedDocs] = await Promise.all([
      Flavour.find({ productId: id }),
      Review.find({ product: id }).populate("user", "name").sort({ createdAt: -1 }),
      Product.find({
        category: productDoc.category,
        _id: { $ne: id },
      }).limit(4),
    ]);

    const relatedProducts = await attachPrimaryFlavour(relatedDocs);

    const product = {
      ...productDoc.toObject(),
      flavour: flavours,
      reviews,
    };

    res.render("thisProduct.ejs", {
      product,
      proteins: relatedProducts,
      reviews,
    });
  } catch (err) {
    console.error("Error showing product:", err);
    res.status(500).render("error/notFound.ejs", {
      statusCode: 500,
      title: "Unable to Load Product",
      message: "Something went wrong while fetching product details.",
    });
  }
});

module.exports = router;
