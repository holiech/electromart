require("dotenv").config();

const { Pool } = require("pg");

// Check whether an online database URL exists
const isOnline = Boolean(process.env.DATABASE_URL);

const pool = new Pool(
    isOnline
        ? {
            // Render PostgreSQL
            connectionString: process.env.DATABASE_URL,
            ssl: {
                rejectUnauthorized: false
            }
        }
        : {
            // Local PostgreSQL
            host: process.env.DB_HOST || "localhost",
            port: Number(process.env.DB_PORT || 5432),
            database: process.env.DB_NAME,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            ssl: false
        }
);

module.exports = pool;