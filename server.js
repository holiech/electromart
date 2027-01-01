require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcrypt");
const session = require("express-session");
const multer = require("multer");
const cloudinary = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");
const pool = require("./config/database");
const { requireLogin, requireAdmin } = require("./middleware/auth");

const app = express();
const PORT = process.env.PORT || 5000;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
        folder: "electromart_products",
        allowed_formats: ["jpg", "jpeg", "png", "webp"]
    }
});

const upload = multer({ storage });

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const setupCookies = require("./config/cookies");
setupCookies(app);

app.use(
    session({
        secret: process.env.SESSION_SECRET || "electromart_secret_key",
        resave: false,
        saveUninitialized: false,
        cookie: { maxAge: 1000 * 60 * 60 * 24 }
    })
);

app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    next();
});

// ================= M-PESA DARAJA HELPERS =================

const DARAJA_HOST =
    process.env.MPESA_ENV === "production"
        ? "api.safaricom.co.ke"
        : "sandbox.safaricom.co.ke";
const MPESA_BASE_URL = `https://${DARAJA_HOST}`;

function formatPhoneNumber(phone) {
    const cleaned = String(phone || "").replace(/\D/g, "");
    if (cleaned.startsWith("0")) return "254" + cleaned.slice(1);
    if (cleaned.startsWith("7") || cleaned.startsWith("1")) return "254" + cleaned;
    return cleaned;
}
const formatKenyanPhone = formatPhoneNumber;

function getTimestamp() {
    const now = new Date();
    return (
        now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0") +
        String(now.getHours()).padStart(2, "0") +
        String(now.getMinutes()).padStart(2, "0") +
        String(now.getSeconds()).padStart(2, "0")
    );
}

// 1. Get OAuth Access Token
async function getAccessToken() {
    const key = (process.env.CONSUMER_KEY || process.env.MPESA_CONSUMER_KEY || "").trim();
    const secret = (process.env.CONSUMER_SECRET || process.env.MPESA_CONSUMER_SECRET || "").trim();
    const auth = Buffer.from(`${key}:${secret}`).toString("base64");

    const response = await fetch(
        `${MPESA_BASE_URL}/oauth/v1/generate?grant_type=client_credentials`,
        { headers: { Authorization: `Basic ${auth}` } }
    );

    const rawText = await response.text();
    try {
        const data = JSON.parse(rawText);
        if (!data.access_token) {
            throw new Error(data.errorMessage || "No access_token returned by Safaricom.");
        }
        return data.access_token;
    } catch (err) {
        console.error("Daraja OAuth Raw Response:", rawText.slice(0, 250));
        throw new Error(`Daraja Auth failed (HTTP ${response.status}): ${err.message}`);
    }
}

// 2. Trigger STK Push Prompt
async function triggerStkPush(phone, amount, orderId) {
    const token = await getAccessToken();
    const timestamp = getTimestamp();
    const shortcode = (process.env.SHORTCODE || process.env.MPESA_SHORTCODE || "174379").trim();
    const passkey = (process.env.PASSKEY || process.env.MPESA_PASSKEY || "").trim();
    const callbackUrl = (process.env.CALLBACK_URL || process.env.MPESA_CALLBACK_URL || "").trim();

    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString("base64");
    const formattedPhone = formatPhoneNumber(phone);

    const payload = {
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.round(Number(amount)),
        PartyA: formattedPhone,
        PartyB: shortcode,
        PhoneNumber: formattedPhone,
        CallBackURL: callbackUrl,
        AccountReference: `ElectroMart-${orderId}`,
        TransactionDesc: `Order #${orderId}`
    };

    const res = await fetch(`${MPESA_BASE_URL}/mpesa/stkpush/v1/processrequest`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
    });

    const rawText = await res.text();
    try {
        return JSON.parse(rawText);
    } catch (err) {
        console.error("Daraja STK Raw Response:", rawText.slice(0, 250));
        throw new Error(`Daraja STK failed (HTTP ${res.status}): ${rawText.slice(0, 120)}`);
    }
}

// ================= AUTH ROUTES =================

app.get("/register", (req, res) => {
    res.render("register", { error: null });
});

app.post("/register", async (req, res) => {
    const { username, email, password } = req.body;
    try {
        const passwordHash = await bcrypt.hash(password, 10);
        const result = await pool.query(
            `INSERT INTO users (username, email, password_hash, role)
             VALUES ($1, $2, $3, 'user')
             RETURNING id, username, email, role`,
            [username.trim(), email.trim().toLowerCase(), passwordHash]
        );
        req.session.user = result.rows[0];
        res.redirect("/");
    } catch (error) {
        console.error("Registration error:", error.message);
        res.render("register", { error: "Username or email already exists." });
    }
});

app.get("/login", (req, res) => {
    res.render("login", { error: null });
});

app.post('/login', async (req, res) => {
  try {
    // Support whether your form input is named "identifier", "email", or "username"
    const loginInput = (req.body.identifier || req.body.email || req.body.username || '').trim();
    const { password } = req.body;

    if (!loginInput || !password) {
      return res.render('login', { error: 'Please enter your email or username and password.' });
    }

    const result = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1)',
      [loginInput]
    );

    if (result.rows.length === 0) {
      return res.render('login', { error: 'Invalid email/username or password.' });
    }

    const user = result.rows[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (!isMatch) {
      return res.render('login', { error: 'Invalid email/username or password.' });
    }

    req.session.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role
    };

    res.redirect('/dashboard');
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).render('login', { error: 'Server error during login.' });
  }
});


app.get("/logout", (req, res) => {
    req.session.destroy(() => res.redirect("/login"));
});

// ================= STOREFRONT & DASHBOARD ROUTES =================

app.get("/", async (req, res) => {
    const searchQuery = req.query.q ? req.query.q.trim() : "";
    const categoryQuery = req.query.category ? req.query.category.trim() : "";

    try {
        let sql = "SELECT * FROM products";
        const params = [];
        const conditions = [];

        if (searchQuery) {
            params.push(`%${searchQuery}%`);
            conditions.push(`(name ILIKE $${params.length} OR category ILIKE $${params.length})`);
        }
        if (categoryQuery) {
            params.push(categoryQuery);
            conditions.push(`category ILIKE $${params.length}`);
        }
        if (conditions.length > 0) {
            sql += " WHERE " + conditions.join(" AND ");
        }
        sql += " ORDER BY id ASC";

        const result = await pool.query(sql, params);
        res.render("index", { products: result.rows, searchQuery, categoryQuery });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).send("Unable to load products.");
    }
});

app.post("/save-address", requireLogin, async (req, res) => {
    const fullName = req.body.fullName || req.body.username || req.session.user.username || "";
    const contactPhone = req.body.contactPhone || "";
    const streetAddress = req.body.streetAddress || "";
    const userId = req.session.user.id;

    try {
        const result = await pool.query(
            `UPDATE users
             SET full_name = $1, phone_number = $2, street_address = $3
             WHERE id = $4
             RETURNING id, username, email, role, full_name, phone_number, street_address`,
            [fullName.trim(), contactPhone.trim(), streetAddress.trim(), userId]
        );
        req.session.user = result.rows[0];
        res.redirect(req.body.next === "checkout" ? "/checkout#pay" : "/dashboard");
    } catch (error) {
        console.error("Save address error:", error.message);
        res.status(500).send(`Failed to save shipping address: ${error.message}`);
    }
});

app.get("/dashboard", requireLogin, async (req, res) => {
    const userId = req.session.user.id;
    try {
        const userResult = await pool.query(
            "SELECT id, username, email, role, full_name, phone_number, street_address FROM users WHERE id = $1",
            [userId]
        );
        const ordersResult = await pool.query(
            "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC",
            [userId]
        );
        res.render("dashboard", { profile: userResult.rows[0], orders: ordersResult.rows });
    } catch (error) {
        console.error("Dashboard load error:", error.message);
        res.status(500).send("Unable to load user dashboard.");
    }
});

// ================= CHECKOUT & M-PESA ROUTES =================

app.get("/checkout", requireLogin, async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT id, username, email, role, full_name, phone_number, street_address FROM users WHERE id = $1",
            [req.session.user.id]
        );
        res.render("checkout", { user: result.rows[0] });
    } catch (error) {
        console.error("Checkout load error:", error.message);
        res.status(500).send("Unable to load checkout.");
    }
});

app.post("/checkout", requireLogin, async (req, res) => {
    const { items, paymentMethod, phoneNumber } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, message: "Your cart is empty." });
    }
    if (!["mpesa", "cod"].includes(paymentMethod)) {
        return res.status(400).json({ success: false, message: "Choose M-Pesa or Pay on Delivery." });
    }
    if (!/^254[17]\d{8}$/.test(formatPhoneNumber(phoneNumber))) {
        return res.status(400).json({ success: false, message: "Enter a valid phone number." });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        // Prices come from the database, never from the browser
        let total = 250; // delivery fee
        const lines = [];
        for (const item of items) {
            const quantity = Number(item.quantity);
            if (!Number.isInteger(quantity) || quantity < 1) throw new Error("Invalid quantity.");

            const product = await client.query("SELECT id, price FROM products WHERE id = $1", [item.id]);
            if (product.rows.length === 0) throw new Error("A product in your cart no longer exists.");

            const price = Number(product.rows[0].price);
            total += price * quantity;
            lines.push({ id: product.rows[0].id, quantity, price });
        }

        const orderResult = await client.query(
            `INSERT INTO orders (user_id, total_amount, phone_number, payment_status, payment_method)
             VALUES ($1, $2, $3, 'pending', $4) RETURNING id`,
            [req.session.user.id, total, formatPhoneNumber(phoneNumber), paymentMethod]
        );
        const orderId = orderResult.rows[0].id;

        for (const line of lines) {
            await client.query(
                `INSERT INTO order_items (order_id, product_id, quantity, price_at_purchase)
                 VALUES ($1, $2, $3, $4)`,
                [orderId, line.id, line.quantity, line.price]
            );
            await client.query(
                `UPDATE products SET stock = GREATEST(stock - $1, 0) WHERE id = $2`,
                [line.quantity, line.id]
            );
        }

        // Only M-Pesa orders send a payment prompt
        if (paymentMethod === "mpesa") {
            const stk = await triggerStkPush(phoneNumber, total, orderId);
            if (stk.ResponseCode !== "0") {
                throw new Error(stk.errorMessage || stk.ResponseDescription || "M-Pesa STK Push failed.");
            }
            await client.query(
                `UPDATE orders SET checkout_request_id = $1 WHERE id = $2`,
                [stk.CheckoutRequestID, orderId]
            );
        }

        await client.query("COMMIT");
        const message = paymentMethod === "cod"
            ? `Order #${orderId} placed! Pay when it is delivered.`
            : "M-Pesa prompt sent! Enter your PIN on your phone.";
        res.json({ success: true, orderId, message });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Checkout / M-Pesa error:", error.message);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        client.release();
    }
});

// Callback handler (matches both /api/mpesa/callback and /mpesa/callback)
app.post(["/api/mpesa/callback", "/mpesa/callback"], async (req, res) => {
    const callbackData = req.body?.Body?.stkCallback;

    if (!callbackData) {
        return res.status(400).json({ message: "Invalid callback payload" });
    }

    const { CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata } = callbackData;

    try {
        if (ResultCode === 0) {
            const items = CallbackMetadata?.Item || [];
            const getMeta = (name) => items.find((i) => i.Name === name)?.Value;
            const mpesaReceipt = getMeta("MpesaReceiptNumber") || "PAID";

            await pool.query(
                `UPDATE orders
                 SET payment_status = 'paid', mpesa_receipt = $1
                 WHERE checkout_request_id = $2`,
                [mpesaReceipt, CheckoutRequestID]
            );
            console.log(`Payment Confirmed (${mpesaReceipt}) for ${CheckoutRequestID}`);
        } else {
            await pool.query(
                `UPDATE orders SET payment_status = 'failed' WHERE checkout_request_id = $1`,
                [CheckoutRequestID]
            );
            console.log(`Payment Failed (${ResultCode}): ${ResultDesc}`);
        }
    } catch (err) {
        console.error("Callback DB update error:", err.message);
    }

    res.status(200).json({ ResultCode: 0, ResultDesc: "Accepted" });
});

// ================= ADMIN ROUTES =================

app.get("/admin", requireAdmin, async (req, res) => {
    try {
        const productsResult = await pool.query("SELECT * FROM products ORDER BY id ASC");
        const ordersResult = await pool.query(
            `SELECT 
                orders.*, 
                users.username, 
                users.email, 
                users.street_address,
                COALESCE(
                    STRING_AGG(products.name || ' (x' || order_items.quantity || ')', ', '),
                    'No items'
                ) AS items_summary
            FROM orders
            JOIN users ON orders.user_id = users.id
            LEFT JOIN order_items ON orders.id = order_items.order_id
            LEFT JOIN products ON order_items.product_id = products.id
            GROUP BY orders.id, users.username, users.email, users.street_address
            ORDER BY orders.created_at DESC`
        );


        res.render("admin", {
            products: productsResult.rows,
            orders: ordersResult.rows
        });
    } catch (error) {
        console.error("Admin load error:", error.message);
        res.status(500).send("Unable to load admin dashboard.");
    }
});

app.post("/admin/order-status", requireAdmin, async (req, res) => {
    const { orderId, paymentStatus } = req.body;
    const allowedStatuses = ["pending", "paid", "shipped", "delivered", "cancelled", "failed"];

    if (!allowedStatuses.includes(paymentStatus)) {
        return res.status(400).send("Invalid order status.");
    }

    try {
        // Automatically update the PostgreSQL constraint to allow all 6 statuses
        await pool.query(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check`);
        await pool.query(`
            ALTER TABLE orders
            ADD CONSTRAINT orders_payment_status_check
            CHECK (payment_status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled', 'failed'))
        `);

        await pool.query(
            `UPDATE orders SET payment_status = $1 WHERE id = $2`,
            [paymentStatus, orderId]
        );
        res.redirect("/admin");
    } catch (error) {
        console.error("Order status update error:", error.message);
        res.status(500).send("Failed to update order status: " + error.message);
    }
});



app.post("/admin/add", requireAdmin, upload.single("image"), async (req, res) => {
    const { name, category, price, description, stock } = req.body;
    const imagePath = req.file ? req.file.path : "/images/default.jpg";

    try {
        await pool.query(
            `INSERT INTO products (name, category, price, image, description, stock)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [name, category, price, imagePath, description || "", stock || 0]
        );
        res.redirect("/admin");
    } catch (error) {
        console.error("Add product error:", error.message);
        res.status(500).send("Failed to add product.");
    }
});

app.post("/admin/update", requireAdmin, upload.single("image"), async (req, res) => {
    const { id, name, category, price, stock, description, existing_image } = req.body;
    const imagePath = req.file ? req.file.path : existing_image;

    try {
        await pool.query(
            `UPDATE products 
             SET name = $1, category = $2, price = $3, stock = $4, description = $5, image = $6 
             WHERE id = $7`,
            [name, category, price, stock, description || "", imagePath, id]
        );
        res.redirect("/admin");
    } catch (error) {
        console.error("Update product error:", error.message);
        res.status(500).send("Failed to update product.");
    }
});


app.post("/admin/delete", requireAdmin, async (req, res) => {
    const { id } = req.body;
    try {
        await pool.query("DELETE FROM products WHERE id = $1", [id]);
        res.redirect("/admin");
    } catch (error) {
        console.error("Delete product error:", error.message);
        res.status(500).send("Failed to delete product.");
    }
});


app.get("/orders", requireLogin, async (req, res) => {
    const userId = req.session.user.id;
    try {
        const userResult = await pool.query(
            "SELECT id, username, email, role, full_name, phone_number, street_address FROM users WHERE id = $1",
            [userId]
        );
        const ordersResult = await pool.query(
            "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC",
            [userId]
        );
        const itemsResult = await pool.query(
            `SELECT order_items.order_id, order_items.quantity, order_items.price_at_purchase,
                    products.name, products.image
             FROM order_items
             JOIN orders ON orders.id = order_items.order_id
             LEFT JOIN products ON products.id = order_items.product_id
             WHERE orders.user_id = $1`,
            [userId]
        );

        const orders = ordersResult.rows.map(order => ({
            ...order,
            items: itemsResult.rows.filter(item => item.order_id === order.id)
        }));

        res.render("orders", { profile: userResult.rows[0], orders });
    } catch (error) {
        console.error("Error loading orders:", error.message);
        res.status(500).send("Could not load your orders.");
    }
});


// ================= START SERVER =================

app.listen(PORT, () => {
    console.log(`ElectroMart running at http://localhost:${PORT}`);
});