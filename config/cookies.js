const cookieParser = require("cookie-parser");

function setupCookies(app) {
    app.use(cookieParser());

    app.use((req, res, next) => {
        if (!req.cookies.electromart_visited) {
            res.cookie("electromart_visited", "true", {
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
                httpOnly: true,
                sameSite: "lax"
            });
        }

        res.locals.cookieConsent = req.cookies.electromart_cookie_consent || null;
        next();
    });
}

module.exports = setupCookies;
