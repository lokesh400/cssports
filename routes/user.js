const express = require("express");
const router = express.Router();
const User = require("../models/User");
const passport = require("passport");
const Otp = require("../models/Otp");
const NewsLetter = require("../models/NewsLetter.js");
const Query = require("../models/Query");
const { sendEmail } = require("../utils/mailer");
const {
  isLoggedIn,
  isSafeRedirect,
  isJsonRequest,
} = require("../middlewares/login.js");

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Signup route
router.get("/signup", (req, res) => {
  if (req.user) {
    return res.redirect(req.user.role === "admin" ? "/admin" : "/");
  }
  res.render("./users/signup.ejs");
});

router.post("/signup", async (req, res) => {
  const name = (req.body.name || "").trim();
  const email = (req.body.email || "").trim().toLowerCase();
  const password = req.body.password || "";
  const confirmpassword = req.body.confirmpassword || "";
  const otp = String(req.body.otp || "").trim();
  const contactNumber = (req.body.contactNumber || "").trim();
  const role = "customer";
  const username = email;

  if (!name || !email || !otp || !password || !confirmpassword) {
    req.flash("error_msg", "Please fill in all required registration fields.");
    return res.redirect("/user/signup");
  }

  if (password !== confirmpassword) {
    req.flash("error_msg", "Passwords do not match. Please try again.");
    return res.redirect("/user/signup");
  }

  if (password.length < 6) {
    req.flash("error_msg", "Password must be at least 6 characters long.");
    return res.redirect("/user/signup");
  }

  try {
    const emailRegex = new RegExp(`^${escapeRegex(email)}$`, "i");
    const existingUser = await User.findOne({
      $or: [{ username: emailRegex }, { email: emailRegex }],
    });
    if (existingUser) {
      req.flash("error_msg", "An account with this email already exists. Please sign in.");
      return res.redirect("/user/login");
    }

    const otpRecord = await Otp.findOne({ email });
    if (!otpRecord) {
      req.flash("error_msg", "No active OTP found for this email. Please request a verification code.");
      return res.redirect("/user/signup");
    }

    if (otpRecord.otpExpiration && otpRecord.otpExpiration < new Date()) {
      req.flash("error_msg", "Your verification OTP has expired. Please request a new code.");
      return res.redirect("/user/signup");
    }

    if (otpRecord.otp !== otp) {
      req.flash("error_msg", "Invalid verification OTP. Please check your email and try again.");
      return res.redirect("/user/signup");
    }

    const newUser = new User({
      name,
      role,
      email,
      username,
      ...(contactNumber ? { contactNumber, mobile: contactNumber } : {}),
    });

    const registeredUser = await User.register(newUser, password);
    await Otp.deleteOne({ email });

    try {
      const existingSubscriber = await NewsLetter.findOne({ email });
      if (!existingSubscriber) {
        const newSubscriber = new NewsLetter({ email });
        await newSubscriber.save();
      }
    } catch (subErr) {
      console.error("Newsletter opt-in save skipped:", subErr.message);
    }

    // Send welcome email non-blocking for registration
    try {
      await sendEmail({
        to: { email, name },
        subject: "Welcome to CS Sports & Nutrition",
        html: `
          <div style="font-family: Arial, sans-serif; background-color: #f4f4f4; padding: 20px;">
            <div style="max-width: 600px; margin: auto; background: white; padding: 24px; border-radius: 10px; box-shadow: 0 4px 10px rgba(0,0,0,0.08);">
              <div style="background-color: #0b0c12; color: #f5c518; padding: 20px; text-align: center; border-radius: 8px;">
                <h1 style="margin: 0; font-size: 24px;">Welcome to CS Sports &amp; Nutrition!</h1>
                <p style="margin: 6px 0 0; color: #e5e7eb; font-size: 14px;">Fuel Your Greatness</p>
              </div>
              <div style="padding: 20px 4px;">
                <h2 style="color: #111827; margin-bottom: 10px;">Hi ${escapeHtml(name)},</h2>
                <p style="font-size: 15px; line-height: 1.6; color: #374151;">Thank you for creating an account with CS Sports &amp; Nutrition. Your lifter profile is now active and ready for genuine supplement orders.</p>
                <a href="https://cssportsnutrition.com" style="display: inline-block; margin-top: 16px; padding: 12px 24px; background-color: #f5c518; color: #060609; text-decoration: none; border-radius: 6px; font-weight: bold;">Start Shopping</a>
              </div>
            </div>
          </div>
        `,
      });
    } catch (mailError) {
      console.error("Welcome email could not be sent:", mailError.message);
    }

    const savedRedirectUrl = isSafeRedirect(req.session?.redirectUrl)
      ? req.session.redirectUrl
      : null;

    // Auto sign in newly registered user so they don't hit an extra login barrier
    req.login(registeredUser, (loginErr) => {
      if (loginErr) {
        req.flash("success_msg", "Account created successfully! Please sign in.");
        return res.redirect("/user/login");
      }
      if (req.session) delete req.session.redirectUrl;
      req.flash("success_msg", `Welcome, ${name}! Your account is ready.`);
      return req.session.save((saveErr) => {
        if (saveErr) console.error("Signup session save error:", saveErr);
        return res.redirect(savedRedirectUrl || "/");
      });
    });
  } catch (error) {
    console.error("Signup error:", error);
    req.flash("error_msg", error.message || "Registration failed. Please try again.");
    return res.redirect("/user/signup");
  }
});

// Login route
router.get("/login", (req, res) => {
  if (req.user) {
    return res.redirect(req.user.role === "admin" ? "/admin" : "/");
  }
  if (req.query.redirect && isSafeRedirect(req.query.redirect)) {
    req.session.redirectUrl = req.query.redirect;
  }
  res.render("./users/login.ejs");
});

router.post("/login", async (req, res, next) => {
  const rawUsername = (req.body.username || "").trim();
  const password = req.body.password || "";

  if (!rawUsername || !password) {
    req.flash("error_msg", "Please enter both your email address and password.");
    return res.redirect("/user/login");
  }

  try {
    // Allow case-insensitive email/username login regardless of how account was originally saved
    const regex = new RegExp(`^${escapeRegex(rawUsername)}$`, "i");
    const matchedUser = await User.findOne({
      $or: [{ username: rawUsername }, { username: regex }, { email: regex }],
    }).select("username");

    if (matchedUser) {
      req.body.username = matchedUser.username;
    } else {
      req.body.username = rawUsername;
    }
  } catch (lookupErr) {
    console.error("User lookup error during login:", lookupErr);
    req.body.username = rawUsername;
  }

  passport.authenticate("local", (err, user, info) => {
    if (err) {
      console.error("Error during authentication:", err);
      req.flash("error_msg", "Something went wrong. Please try again.");
      return res.redirect("/user/login");
    }
    if (!user) {
      req.flash("error_msg", info?.message || "Invalid email or password.");
      return res.redirect("/user/login");
    }
    const savedRedirectUrl = isSafeRedirect(req.session?.redirectUrl)
      ? req.session.redirectUrl
      : null;

    req.login(user, (loginErr) => {
      if (loginErr) {
        console.error("Login failed:", loginErr);
        req.flash("error_msg", "Login failed. Please try again.");
        return res.redirect("/user/login");
      }

      if (req.body["remember-me"]) {
        req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
      }

      if (req.session) {
        delete req.session.redirectUrl;
      }

      req.flash("success_msg", `Welcome back, ${user.name || "Athlete"}!`);
      return req.session.save((saveErr) => {
        if (saveErr) {
          console.error("Login session save error:", saveErr);
          req.flash("error_msg", "Could not start your session. Please try again.");
          return res.redirect("/user/login");
        }
        return res.redirect(
          savedRedirectUrl || (user.role === "admin" ? "/admin" : "/")
        );
      });
    });
  })(req, res, next);
});

// Logout route
router.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) {
      return next(err);
    }
    req.flash("success_msg", "You have been signed out.");
    res.redirect("/");
  });
});

// Add A Query
router.post("/add/new/query", async (req, res) => {
  const name = (req.body.name || "").trim();
  const mobile = (req.body.mobile || "").trim();
  const message = (req.body.message || "").trim();

  if (!name || !mobile || !message) {
    req.flash("error_msg", "Please fill in your name, phone number, and message.");
    return res.redirect("/user/contact-us");
  }

  try {
    const newQuery = new Query({ name, mobile, message });
    await newQuery.save();

    try {
      await sendEmail({
        to: process.env.ADMIN_EMAIL || "official.csnutrition@gmail.com",
        subject: "New Support Query Received - CS Sports & Nutrition",
        html: `
          <h2>New Query Submitted</h2>
          <p><strong>Name:</strong> ${escapeHtml(name)}</p>
          <p><strong>Mobile:</strong> ${escapeHtml(mobile)}</p>
          <p><strong>Message:</strong> ${escapeHtml(message)}</p>
          <p>
            <a href="tel:${escapeHtml(mobile)}" style="display:inline-block;background-color:#28a745;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;font-size:16px;">Call Now</a>
          </p>
        `,
      });
    } catch (mailError) {
      console.error("Support query email notification failed:", mailError.message);
    }

    req.flash("success_msg", "Support query transmitted! Our team will reach out shortly.");
    return res.redirect("/user/contact-us");
  } catch (error) {
    console.error("Query submission error:", error);
    req.flash("error_msg", "There was an error processing your query.");
    return res.redirect("/user/contact-us");
  }
});

router.get("/details", isLoggedIn, async (req, res) => {
  const user = req.user;
  res.render("users/userDetails.ejs", { user });
});

router.get("/contact-us", (req, res) => {
  res.render("users/contactus.ejs");
});

router.get("/privacy-policy", (req, res) => {
  res.render("users/privacy-policy.ejs");
});

router.get("/terms-and-conditions", (req, res) => {
  res.render("users/terms-and-conditions.ejs");
});

router.post("/subscribe/to/newsletter", async (req, res) => {
  const email = (req.body.email || "").trim().toLowerCase();
  const wantsJson = isJsonRequest(req);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if (wantsJson) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }
    req.flash("error_msg", "Please provide a valid email address.");
    return res.redirect("/");
  }

  try {
    const already = await NewsLetter.findOne({ email });
    if (already) {
      if (wantsJson) {
        return res.status(200).json({
          success: true,
          alreadySubscribed: true,
          message: "You are already subscribed to our newsletter!",
        });
      }
      req.flash("info_msg", "You are already subscribed to our newsletter.");
      return res.redirect("/");
    }

    const newSubscriber = new NewsLetter({ email });
    await newSubscriber.save();

    try {
      await sendEmail({
        to: email,
        subject: "Welcome to CS Sports & Nutrition Newsletter!",
        html: `
          <div style="font-family: Arial, sans-serif; background-color: #f4f4f4; padding: 20px;">
            <div style="max-width: 600px; margin: auto; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 4px 8px rgba(0,0,0,0.1);">
              <h1 style="color: #111827; text-align: center;">Welcome to CS Sports &amp; Nutrition!</h1>
              <p style="font-size: 16px; color: #333;">Hi there,</p>
              <p style="font-size: 16px; color: #333;">Thank you for subscribing to the CS Sports &amp; Nutrition newsletter! Stay tuned for exclusive supplement drops, stack guides, and member offers.</p>
              <div style="text-align: center; margin: 20px 0;">
                <a href="https://cssportsnutrition.com" style="display: inline-block; background-color: #f5c518; color: #060609; padding: 10px 22px; text-decoration: none; border-radius: 5px; font-size: 15px; font-weight: bold;">Visit Our Store</a>
              </div>
              <p style="font-size: 14px; color: #555;">Questions? Reach out anytime at <a href="mailto:official.csnutrition@gmail.com">official.csnutrition@gmail.com</a>.</p>
            </div>
          </div>
        `,
      });
    } catch (mailErr) {
      console.error("Newsletter welcome email failed:", mailErr.message);
    }

    if (wantsJson) {
      return res.json({
        success: true,
        message: "Subscribed! Welcome to the CS Sports & Nutrition insider list.",
      });
    }
    req.flash("success_msg", "Successfully subscribed to our newsletter!");
    return res.redirect("/");
  } catch (error) {
    console.error("Error during subscription:", error);
    if (wantsJson) {
      return res.status(500).json({
        success: false,
        message: "There was an error subscribing to the newsletter. Please try again.",
      });
    }
    req.flash(
      "error_msg",
      "There was an error subscribing to the newsletter. Please try again."
    );
    return res.redirect("/");
  }
});

// Forgot password
router.get("/forget-password", (req, res) => {
  res.render("./users/forgetpassword.ejs");
});

router.post("/forget/password", async (req, res) => {
  const otp = String(req.body.otp || "").trim();
  const newPassword = req.body.newPassword || "";
  const confirmNewPassword = req.body.confirmNewPassword || "";
  const email = (req.body.email || "").trim().toLowerCase();

  if (!email || !otp || !newPassword || !confirmNewPassword) {
    req.flash("error_msg", "Please complete all fields to reset your password.");
    return res.redirect("/user/forget-password");
  }

  if (newPassword !== confirmNewPassword) {
    req.flash("error_msg", "New passwords do not match. Please try again.");
    return res.redirect("/user/forget-password");
  }

  if (newPassword.length < 6) {
    req.flash("error_msg", "Password must be at least 6 characters long.");
    return res.redirect("/user/forget-password");
  }

  try {
    const candidate = await Otp.findOne({ email });
    if (!candidate) {
      req.flash("error_msg", "No active OTP found for this email. Please request a new OTP.");
      return res.redirect("/user/forget-password");
    }

    if (candidate.otpExpiration && candidate.otpExpiration < new Date()) {
      req.flash("error_msg", "Your OTP has expired. Please request a new code.");
      return res.redirect("/user/forget-password");
    }

    if (candidate.otp !== otp) {
      req.flash("error_msg", "Invalid OTP code. Please verify and try again.");
      return res.redirect("/user/forget-password");
    }

    const emailRegex = new RegExp(`^${escapeRegex(email)}$`, "i");
    const userAccount = await User.findOne({
      $or: [{ email: emailRegex }, { username: emailRegex }],
    });

    if (!userAccount) {
      req.flash("error_msg", "No registered account found for this email.");
      return res.redirect("/user/forget-password");
    }

    await userAccount.setPassword(newPassword);
    await userAccount.save();
    await Otp.deleteOne({ email });

    req.flash("success_msg", "Password reset successfully! You can now sign in.");
    return res.redirect("/user/login");
  } catch (error) {
    console.error("Error updating password:", error);
    req.flash("error_msg", "Could not reset password. Please try again.");
    return res.redirect("/user/forget-password");
  }
});

module.exports = router;
