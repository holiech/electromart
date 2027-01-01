require("dotenv").config();
const pool = require("./config/database");

async function check() {
    const db = await pool.query(
        "SELECT current_database() AS database, inet_server_addr() AS server, inet_server_port() AS port"
    );
    console.table(db.rows);

    const columns = await pool.query(
        `SELECT table_schema, column_name, data_type, column_default
         FROM information_schema.columns
         WHERE table_name = 'orders'
         ORDER BY table_schema, ordinal_position`
    );
    console.table(columns.rows);
}

check()
    .catch(error => console.error(error.message))
    .finally(() => pool.end());