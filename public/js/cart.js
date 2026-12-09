async function updateQuantity(itemId, productId, change) {
  try {
    const response = await fetch("/update-quantity", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ itemId, productId, change }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401 || data.requiresAuth) {
      window.showToast({
        title: "Sign In Required",
        message: "Please sign in to update your cart.",
        type: "info",
        action: { label: "Sign In", href: "/user/login?redirect=/my/cart" },
      });
      return;
    }

    if (response.ok && data.success) {
      window.location.reload();
    } else {
      window.showToast(data.message || "Error updating quantity.", "error");
    }
  } catch (error) {
    console.error("Error updating cart:", error);
    window.showToast("Something went wrong. Please try again.", "error");
  }
}

async function deleteProduct(id) {
  try {
    const response = await fetch("/delete/this/product", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ id }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401 || data.requiresAuth) {
      window.showToast({
        title: "Sign In Required",
        message: "Please sign in to manage your cart.",
        type: "info",
        action: { label: "Sign In", href: "/user/login?redirect=/my/cart" },
      });
      return;
    }

    if (response.ok) {
      window.showToast(data.message || "Item removed from cart.", "success");
      setTimeout(() => window.location.reload(), 450);
    } else {
      window.showToast(data.message || "Error removing item from cart.", "error");
    }
  } catch (error) {
    console.error("Error removing cart item:", error);
    window.showToast("Something went wrong. Please try again.", "error");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  async function fetchDeliveryCharges() {
    const el = document.getElementById("deliveryChargeMessage");
    if (!el) return;
    try {
      const response = await fetch("/get/delivery/charges", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Failed to fetch delivery charges");
      const data = await response.json();

      if (typeof data.charge === "number") {
        el.innerText = data.charge === 0 ? "FREE (₹0)" : `₹${data.charge}`;
      } else if (data.message) {
        el.innerText = data.message;
      }
    } catch (error) {
      console.error("Error fetching delivery charges:", error);
    }
  }

  fetchDeliveryCharges();
});
