const mongoose = require("mongoose");

const cartSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  items: [
    {
      product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
      price: { type: Number, required: true },
      size: { type: String, required: true },
      flavour: String,
      quantity: { type: Number, min: 1, required: true },
    },
  ],
  subTotal: { type: Number, default: 0 },
  deliveryCharges: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
});

cartSchema.pre("save", function (next) {
  this.subTotal = this.items.reduce(
    (acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 0),
    0
  );
  if (this.items.length === 0) {
    this.deliveryCharges = 0;
  } else if (this.deliveryCharges === undefined || this.deliveryCharges === null) {
    this.deliveryCharges = this.subTotal > 1000 ? 0 : 80;
  }
  this.totalAmount = this.subTotal + (this.deliveryCharges || 0);
  next();
});

const Cart = mongoose.model("Cart", cartSchema);
module.exports = Cart;
