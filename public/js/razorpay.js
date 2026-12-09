async function initiatePayment(userId, amount) {
  try {
    const orderResponse = await fetch("/cart/create-order", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ userId, amount }),
    });

    const order = await orderResponse.json().catch(() => ({}));

    if (orderResponse.status === 401 || order.requiresAuth) {
      window.showToast({
        title: "Sign In Required",
        message: "Please sign in to complete your order.",
        type: "info",
        action: { label: "Sign In", href: "/user/login?redirect=/my/cart" },
      });
      return;
    }

    if (!orderResponse.ok || !order.orderId) {
      throw new Error(order.message || "Failed to create payment order.");
    }

    if (typeof Razorpay !== "function") {
      window.showToast("Payment gateway could not be loaded. Please refresh the page.", "error");
      return;
    }

    const options = {
      key: RAZORPAY_KEY_ID,
      amount: amount,
      currency: "INR",
      name: "CS Sports & Nutrition",
      description: "Shopping Cart Checkout",
      order_id: order.orderId,
      handler: async function (response) {
        try {
          const verifyResponse = await fetch("/cart/verify-payment", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              userId,
            }),
          });
          const verifyData = await verifyResponse.json().catch(() => ({}));
          if (verifyResponse.ok && verifyData.success) {
            window.showToast("Payment verified! Redirecting to order confirmation...", "success");
            setTimeout(() => {
              window.location.href = "/my/order-success";
            }, 650);
          } else {
            window.showToast(verifyData.message || "Payment verification failed.", "error");
          }
        } catch (err) {
          window.showToast("Could not verify payment. Please check My Orders or contact support.", "error");
        }
      },
      prefill: {
        email: CURRENT_USER.email,
        contact: CURRENT_USER.mobile,
      },
      modal: {
        ondismiss: async function () {
          await fetch("/cart/payment-failed", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ orderId: order.orderId }),
          }).catch(() => {});
          window.showToast("Checkout closed before completing payment.", "warning");
        },
      },
      theme: { color: "#f5c518" },
    };

    const rzp = new Razorpay(options);
    rzp.on("payment.failed", async function () {
      await fetch("/cart/payment-failed", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ orderId: order.orderId }),
      }).catch(() => {});
      window.showToast("Payment failed. Please try again.", "error");
    });
    rzp.open();
  } catch (error) {
    console.error("Error during payment:", error);
    window.showToast(error.message || "Something went wrong starting payment. Please try again.", "error");
  }
}
