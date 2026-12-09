const express = require("express");
const Product = require("../models/Product");
const Flavour = require("../models/Flavour");
const Category = require("../models/Category");
const router = express.Router();

const { isLoggedIn, isAdmin } = require("../middlewares/login.js");
const multer = require("multer");
const path = require("path");

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({ storage: storage });

// Edit / add flavour for a product
router.get("/admin/update/product/:id", isLoggedIn, isAdmin, async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) {
    req.flash("error_msg", "Product not found.");
    return res.redirect("/product/management");
  }
  res.render("admin/addFlavour.ejs", { product });
});

// Get route to update flavour images
router.get("/admin/update/flavour/:id", isLoggedIn, isAdmin, async (req, res) => {
  const flavours = await Flavour.find({ productId: req.params.id }).populate("productId");
  res.render("admin/flavourList.ejs", { flavours });
});

// Upload images to a specific flavour
router.get("/upload/flavour/images/:id", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const flavour = await Flavour.findById(req.params.id);
    if (!flavour) {
      req.flash("error_msg", "Flavour variant not found.");
      return res.redirect("/product/management");
    }
    res.render("admin/addProductImages.ejs", { id: req.params.id });
  } catch (error) {
    req.flash("error_msg", "Could not open image uploader.");
    res.redirect("/product/management");
  }
});

router.patch(
  "/admin/update/flavour/image/:id",
  isLoggedIn,
  isAdmin,
  upload.single("file"),
  async (req, res) => {
    try {
      const { image } = req.body;
      const flavour = await Flavour.findById(req.params.id);
      if (!flavour) {
        req.flash("error_msg", "Flavour variant not found.");
        return res.redirect("/product/management");
      }
      if (image && image.trim()) {
        flavour.images.push(image.trim());
        await flavour.save();
        req.flash("success_msg", "Variant image added successfully!");
      }
      res.redirect(`/upload/flavour/images/${req.params.id}`);
    } catch (error) {
      req.flash("error_msg", "Upload failed: " + error.message);
      res.redirect(`/upload/flavour/images/${req.params.id}`);
    }
  }
);

// Add new flavour
router.post("/add/new/flavour/product", isLoggedIn, isAdmin, async (req, res) => {
  const { flavour, sizes, productId, image } = req.body;
  try {
    const parsedSizes = sizes ? Object.values(sizes) : [];
    const newFlavour = new Flavour({
      flavour,
      productId,
      images: image ? [image] : [],
      sizes: parsedSizes,
    });
    await newFlavour.save();
    req.flash("success_msg", "New flavour variant added successfully!");
    res.redirect(`/admin/update/product/${productId}`);
  } catch (error) {
    console.error("Add flavour error:", error);
    req.flash("error_msg", "Failed to add flavour: " + error.message);
    res.redirect(`/admin/update/product/${productId}`);
  }
});

// Category management
router.get("/manage/category", isLoggedIn, isAdmin, async (req, res) => {
  const categories = await Category.find();
  res.render("admin/manageCategory.ejs", { categories });
});

router.get("/category/edit/:id", isLoggedIn, isAdmin, async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) {
    req.flash("error_msg", "Category not found.");
    return res.redirect("/manage/category");
  }
  res.render("admin/updateCategory.ejs", { category });
});

router.put("/manage/this/category/:id", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { name, imageUrl } = req.body;
    await Category.findByIdAndUpdate(
      req.params.id,
      { name, imageUrl },
      { new: true }
    );
    req.flash("success_msg", "Category updated successfully!");
    res.redirect("/manage/category");
  } catch (error) {
    req.flash("error_msg", "Category update failed.");
    res.redirect("/manage/category");
  }
});

router.delete("/category/:id", isLoggedIn, isAdmin, async (req, res) => {
  try {
    await Category.findByIdAndDelete(req.params.id);
    req.flash("success_msg", "Category deleted successfully.");
  } catch (err) {
    req.flash("error_msg", "Failed to delete category.");
  }
  res.redirect("/manage/category");
});

module.exports = router;
