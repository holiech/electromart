// Check if any user is logged in
function requireLogin(req, res, next) {
    if (!req.session.user) {
        return res.redirect("/login");
    }
    next();
}

// Check if the logged-in user has the 'admin' role
function requireAdmin(req, res, next) {
    if (!req.session.user) {
        return res.redirect("/login");
    }
    if (req.session.user.role !== "admin") {
        return res.status(403).send("Access Denied: Admins only.");
    }
    next();
}

module.exports = { requireLogin, requireAdmin };
