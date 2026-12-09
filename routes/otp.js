const express = require("express");
const router = express.Router();
const otpGenerator = require("otp-generator");
require("dotenv").config();

const Otp = require("../models/Otp");
const User = require("../models/User.js");
const { sendEmail } = require("../utils/mailer");

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

router.post("/new/send-otp", async (req, res) => {
  const rawEmail = (req.body.email || "").trim();
  const normalizedEmail = rawEmail.toLowerCase();

  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    return res
      .status(400)
      .json({ success: false, message: "Please enter a valid email address." });
  }

  const otp = otpGenerator.generate(6, {
    digits: true,
    upperCaseAlphabets: false,
    lowerCaseAlphabets: false,
    specialChars: false,
  });

  const expirationTime = new Date(Date.now() + 5 * 60 * 1000);

  try {
    const emailRegex = new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i");
    const existingUser = await User.findOne({
      $or: [{ username: emailRegex }, { email: emailRegex }],
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "An account with this email already exists. Please sign in.",
      });
    }

    await sendEmail({
      to: normalizedEmail,
      subject: "Your Verification OTP - CS Sports & Nutrition",
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #f4f4f4; padding: 20px;">
          <div style="max-width: 600px; margin: auto; background: white; padding: 24px; border-radius: 10px; box-shadow: 0 4px 10px rgba(0,0,0,0.08);">
            <h1 style="color: #111827; text-align: center; margin-bottom: 8px;">CS Sports &amp; Nutrition</h1>
            <p style="font-size: 15px; color: #374151;">Hi there,</p>
            <p style="font-size: 15px; color: #374151;">Use the one-time verification code below to complete your registration. This code expires in 5 minutes.</p>
            <div style="text-align: center; margin: 24px 0;">
              <div style="display: inline-block; background-color: #111827; color: #f5c518; padding: 14px 28px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 6px;">${otp}</div>
            </div>
            <p style="font-size: 13px; color: #6b7280;">Need help? Reach us at <a href="mailto:official.csnutrition@gmail.com" style="color: #2563eb;">official.csnutrition@gmail.com</a>.</p>
          </div>
        </div>
      `,
    });

    await Otp.findOneAndUpdate(
      { email: normalizedEmail },
      { email: normalizedEmail, otp, otpExpiration: expirationTime },
      { upsert: true, new: true }
    );

    return res.json({ success: true, message: "Verification OTP sent to your email." });
  } catch (error) {
    console.error("Error sending OTP:", error);
    return res
      .status(500)
      .json({ success: false, message: "Unable to send verification OTP right now. Please try again." });
  }
});

// Verify signup OTP before progressing step
router.post("/verify-otp", async (req, res) => {
  try {
    const normalizedEmail = (req.body.email || "").trim().toLowerCase();
    const submittedOtp = String(req.body.otp || "").trim();

    if (!normalizedEmail || !submittedOtp) {
      return res
        .status(400)
        .json({ success: false, message: "Email and OTP are required." });
    }

    const record = await Otp.findOne({ email: normalizedEmail });
    if (!record) {
      return res.status(400).json({
        success: false,
        message: "No OTP found for this email. Please request a new code.",
      });
    }

    if (record.otpExpiration && record.otpExpiration < new Date()) {
      return res.status(400).json({
        success: false,
        message: "This OTP has expired. Please request a new code.",
      });
    }

    if (record.otp !== submittedOtp) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid OTP code. Please check and try again." });
    }

    return res.json({ success: true, message: "Email verified successfully!" });
  } catch (error) {
    console.error("Error verifying OTP:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not verify OTP. Please try again." });
  }
});

// FORGET PASSWORD OTP SEND
router.post("/otp/forget-password", async (req, res) => {
  const rawEmail = (req.body.email || "").trim();
  const normalizedEmail = rawEmail.toLowerCase();

  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    return res
      .status(400)
      .json({ success: false, message: "Please enter a valid email address." });
  }

  try {
    const emailRegex = new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i");
    const user = await User.findOne({
      $or: [{ username: emailRegex }, { email: emailRegex }],
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "No account found with that email address.",
      });
    }

    const otp = otpGenerator.generate(6, {
      digits: true,
      upperCaseAlphabets: false,
      lowerCaseAlphabets: false,
      specialChars: false,
    });

    const expirationTime = new Date(Date.now() + 5 * 60 * 1000);
    await sendEmail({
      to: { email: user.email || normalizedEmail, name: user.name },
      subject: "Password Reset OTP - CS Sports & Nutrition",
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #f4f4f4; padding: 20px;">
          <div style="max-width: 600px; margin: auto; background: white; padding: 24px; border-radius: 10px; box-shadow: 0 4px 10px rgba(0,0,0,0.08);">
            <h1 style="color: #111827; text-align: center; margin-bottom: 8px;">CS Sports &amp; Nutrition</h1>
            <p style="font-size: 15px; color: #374151;">Hi there,</p>
            <p style="font-size: 15px; color: #374151;">Use this OTP to reset your account password. This code expires in 5 minutes.</p>
            <div style="text-align: center; margin: 24px 0;">
              <div style="display: inline-block; background-color: #111827; color: #f5c518; padding: 14px 28px; border-radius: 8px; font-size: 24px; font-weight: bold; letter-spacing: 6px;">${otp}</div>
            </div>
            <p style="font-size: 13px; color: #6b7280;">If you did not request a password reset, you can safely ignore this email.</p>
          </div>
        </div>
      `,
    });

    await Otp.findOneAndUpdate(
      { email: normalizedEmail },
      { email: normalizedEmail, otp, otpExpiration: expirationTime },
      { upsert: true, new: true }
    );

    return res.json({ success: true, message: "Password reset OTP sent to your email." });
  } catch (error) {
    console.error("Error sending reset OTP:", error);
    return res
      .status(500)
      .json({ success: false, message: "Unable to send OTP right now. Please try again." });
  }
});

module.exports = router;
