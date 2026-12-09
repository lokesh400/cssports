const express = require("express");
const Brand = require("../models/Brand");
const Category = require("../models/Category");
const router = express.Router();

const { isLoggedIn, isAdmin } = require("../middlewares/login.js");

router.get("/add/new/brand", isLoggedIn, isAdmin, (req, res) => {
  res.render("admin/addBrand.ejs");
});

router.post("/add/new/brand", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { imageUrl } = req.body;
    const newBrand = new Brand({ imageUrl });
    await newBrand.save();
    req.flash("success_msg", "New brand added successfully!");
    res.redirect("/add/new/brand");
  } catch (error) {
    req.flash("error_msg", "Failed to add brand: " + error.message);
    res.redirect("/add/new/brand");
  }
});

router.get("/add/new/category", isLoggedIn, isAdmin, (req, res) => {
  res.render("admin/addCategory.ejs");
});

router.post("/add/new/category", isLoggedIn, isAdmin, async (req, res) => {
  try {
    const { name, imageUrl } = req.body;
    const newCategory = new Category({ name, imageUrl });
    await newCategory.save();
    req.flash("success_msg", "New category added successfully!");
    res.redirect("/add/new/category");
  } catch (error) {
    req.flash("error_msg", "Failed to add category: " + error.message);
    res.redirect("/add/new/category");
  }
});

module.exports = router;
