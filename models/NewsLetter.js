const mongoose = require("mongoose");

const NewsLetterSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("NewsLetter", NewsLetterSchema);
