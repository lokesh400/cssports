const crypto = require("crypto");

function normalizePhone(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = "91" + digits.slice(1);
  } else if (digits.length === 10) {
    digits = "91" + digits;
  }
  return digits;
}

function getCustomerPhone(user) {
  if (!user) return "";
  return user.mobile || user.contactNumber || "";
}

function formatAddress(address) {
  if (!address) return "N/A";
  if (typeof address === "string") return address;
  const parts = [
    address.addressLine || address.street || address.house,
    address.landmark,
    address.city,
    address.state,
    address.pincode || address.zip,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "N/A";
}

function formatOrderItems(products = []) {
  if (!Array.isArray(products) || products.length === 0) return "• Items unavailable";
  return products
    .map((item, idx) => {
      const name = item?.product?.name || item?.name || `Product #${idx + 1}`;
      const details = [item?.size, item?.flavour].filter(Boolean).join(" / ");
      const qty = item?.quantity || 1;
      const price = item?.price != null ? `₹${item.price}` : "";
      return `• ${name}${details ? ` (${details})` : ""} × ${qty}${price ? ` — ${price}` : ""}`;
    })
    .join("\n");
}

async function sendWhatsAppMessage(to, message) {
  const baseUrl = (process.env.WHATSAPP_SERVER_URL || "").replace(/\/+$/, "");
  const apiKey = process.env.WHATSAPP_API_KEY || "";
  const hmacSecret = process.env.WHATSAPP_HMAC_SECRET || "";

  if (!baseUrl || !apiKey) {
    return { skipped: true, reason: "WHATSAPP_SERVER_URL or WHATSAPP_API_KEY not configured." };
  }

  const cleanNumber = normalizePhone(to);
  if (!cleanNumber || cleanNumber.length < 10) {
    return { skipped: true, reason: "Invalid or missing recipient phone number." };
  }

  const payloadObj = { to: cleanNumber, message };
  const body = JSON.stringify(payloadObj);
  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
  };

  if (hmacSecret) {
    const ts = String(Date.now());
    const sig = crypto
      .createHmac("sha256", hmacSecret)
      .update(`${ts}.${body}`)
      .digest("hex");
    headers["x-timestamp"] = ts;
    headers["x-signature"] = sig;
  }

  try {
    const res = await fetch(`${baseUrl}/send`, {
      method: "POST",
      headers,
      body,
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      console.warn(`[WHATSAPP] Dispatch failed (${res.status}) to ${cleanNumber}:`, data.error || data.message || res.statusText);
      return { success: false, error: data.error || data.message || res.statusText };
    }
    return { success: true, data };
  } catch (err) {
    console.warn(`[WHATSAPP] Request error to ${cleanNumber}:`, err.message);
    return { success: false, error: err.message };
  }
}

async function sendOrderPlacedNotifications(order) {
  if (!order) return { admin: null, customer: null };

  const orderId = String(order._id || "");
  const shortId = orderId.slice(-8).toUpperCase();
  const customerName = order.user?.name || order.user?.username || "Customer";
  const customerPhone = getCustomerPhone(order.user);
  const itemsText = formatOrderItems(order.products);
  const addressText = formatAddress(order.address || order.user?.address);
  const totalAmount = order.totalAmount ?? 0;
  const paymentMode = order.paymentMode || "N/A";
  const paymentStatus = order.paymentStatus || "pending";
  const websiteUrl = process.env.WEBSITE_URL || "https://cssportsnutrition.com";

  const results = { admin: null, customer: null };

  // 1. Notify Admin WhatsApp Number
  const adminNumber = process.env.WHATSAPP_ADMIN_NUMBER || "";
  if (adminNumber) {
    const adminMsg = [
      `🛒 *NEW ORDER RECEIVED!* (#${shortId})`,
      ``,
      `👤 *Customer:* ${customerName}`,
      `📞 *Phone:* ${customerPhone || "Not provided"}`,
      `💳 *Payment:* ${paymentMode} (${paymentStatus.toUpperCase()})`,
      `💰 *Total Amount:* ₹${totalAmount}`,
      ``,
      `📦 *Items:*`,
      itemsText,
      ``,
      `📍 *Delivery Address:*`,
      addressText,
      ``,
      `🔗 View in Admin: ${websiteUrl}/admin/orders`,
    ].join("\n");

    results.admin = await sendWhatsAppMessage(adminNumber, adminMsg);
  } else {
    results.admin = { skipped: true, reason: "WHATSAPP_ADMIN_NUMBER not configured." };
  }

  // 2. Send Order Confirmation to Customer
  if (customerPhone) {
    const customerMsg = [
      `💪 *Thank you for ordering from CS Sports & Nutrition!*`,
      ``,
      `Hi *${customerName}*, your order *#${shortId}* has been received!`,
      `💳 *Payment:* ${paymentMode} (${paymentStatus.toUpperCase()})`,
      `💰 *Total:* ₹${totalAmount}`,
      ``,
      `📦 *Items:*`,
      itemsText,
      ``,
      `We will send you WhatsApp updates as your order is packed and shipped. 🚚`,
      `Track anytime: ${websiteUrl}/my/orders`,
    ].join("\n");

    results.customer = await sendWhatsAppMessage(customerPhone, customerMsg);
  } else {
    results.customer = { skipped: true, reason: "Customer phone number missing." };
  }

  return results;
}

const STATUS_LABELS = {
  pending: "Pending Confirmation ⏳",
  printed: "Invoice Printed & Queued for Packing 🧾",
  packed: "Packed & Ready for Dispatch 📦",
  shipped: "Shipped & On the Way 🚚",
  delivered: "Delivered Successfully ✅",
};

async function sendOrderStatusToCustomer(order) {
  if (!order) return { skipped: true, reason: "Order not provided." };

  const customerPhone = getCustomerPhone(order.user);
  if (!customerPhone) {
    return { skipped: true, reason: "Customer phone number missing." };
  }

  const orderId = String(order._id || "");
  const shortId = orderId.slice(-8).toUpperCase();
  const customerName = order.user?.name || order.user?.username || "Customer";
  const statusKey = String(order.status || "pending").toLowerCase();
  const statusLabel = STATUS_LABELS[statusKey] || order.status;
  const paymentStatus = String(order.paymentStatus || "pending").toUpperCase();
  const websiteUrl = process.env.WEBSITE_URL || "https://cssportsnutrition.com";

  const msg = [
    `📦 *Order Status Update — CS Sports & Nutrition*`,
    ``,
    `Hi *${customerName}*,`,
    `Your order *#${shortId}* has been updated:`,
    ``,
    `📌 *Order Status:* ${statusLabel}`,
    `💳 *Payment Status:* ${paymentStatus}`,
    `💰 *Total Amount:* ₹${order.totalAmount ?? 0}`,
    ``,
    `View full details: ${websiteUrl}/my/orders`,
    `Need help? Reply *0* or call +91 9582340505.`,
  ].join("\n");

  return sendWhatsAppMessage(customerPhone, msg);
}

module.exports = {
  normalizePhone,
  getCustomerPhone,
  sendWhatsAppMessage,
  sendOrderPlacedNotifications,
  sendOrderStatusToCustomer,
};
