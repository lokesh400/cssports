function isJsonRequest(req) {
  const accept = req.headers.accept || "";
  const contentType = req.headers["content-type"] || "";
  return (
    req.xhr ||
    accept.includes("application/json") ||
    contentType.includes("application/json")
  );
}

function isSafeRedirect(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return false;
  if (
    trimmed.startsWith("/user/login") ||
    trimmed.startsWith("/user/signup") ||
    trimmed.startsWith("/user/logout")
  ) {
    return false;
  }
  return true;
}

module.exports.isSafeRedirect = isSafeRedirect;
module.exports.isJsonRequest = isJsonRequest;

module.exports.isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated()) {
    if (isJsonRequest(req)) {
      return res.status(401).json({
        success: false,
        requiresAuth: true,
        loginUrl: "/user/login",
        message: "Please sign in to continue.",
      });
    }
    if (req.method === "GET" && isSafeRedirect(req.originalUrl)) {
      req.session.redirectUrl = req.originalUrl;
    }
    req.flash("info_msg", "Please sign in to continue.");
    return res.redirect("/user/login");
  }
  next();
};

module.exports.saveRedirectUrl = (req, res, next) => {
  if (req.session && isSafeRedirect(req.session.redirectUrl)) {
    res.locals.RedirectUrl = req.session.redirectUrl;
  }
  next();
};

module.exports.ensureAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  if (isJsonRequest(req)) {
    return res.status(401).json({
      success: false,
      requiresAuth: true,
      loginUrl: "/user/login",
      message: "Please sign in to continue.",
    });
  }
  if (req.method === "GET" && isSafeRedirect(req.originalUrl)) {
    req.session.redirectUrl = req.originalUrl;
  }
  req.flash("info_msg", "Please sign in to continue.");
  res.redirect("/user/login");
};

module.exports.isAdmin = (req, res, next) => {
  if (req.isAuthenticated() && req.user && req.user.role === "admin") {
    return next();
  }

  if (isJsonRequest(req)) {
    return res.status(403).json({
      success: false,
      error: {
        code: 403,
        message: "Access denied: Admins only.",
      },
      message: "Access denied: Admins only.",
    });
  }

  req.flash("error_msg", "Access denied: Administrator privileges required.");
  return res.redirect("/");
};

module.exports.hasAddress = (req, res, next) => {
  if (req.isAuthenticated() && req.user) {
    const { address, mobile, contactNumber } = req.user;
    const isAddressValid =
      address &&
      address.street &&
      address.city &&
      address.state &&
      address.pincode;
    const hasMobile = Boolean(mobile || contactNumber);
    if (isAddressValid && hasMobile) {
      return next();
    }
  }
  req.flash("info_msg", "Please add your delivery address before checkout.");
  return res.redirect("/add-address");
};
