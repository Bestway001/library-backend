const fs = require("fs");
const path = require("path");
const pool = require("./src/config/db"); // same pool the app uses

const RESET = process.argv.includes("--reset");

(async () => {
  try {
    const who = await pool.query(
      "SELECT current_database() AS db, current_user AS usr",
    );
    console.log(`Connected to "${who.rows[0].db}" as "${who.rows[0].usr}"`);

    const before = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    console.log(
      "Tables before:",
      before.rows.map((r) => r.table_name).join(", ") || "(none)",
    );

    if (RESET) {
      console.log("Resetting — dropping all tables...");
      await pool.query(
        `DROP TABLE IF EXISTS notifications, reservations, loans, copies, books, users CASCADE`,
      );
    }

    const sql = fs.readFileSync(path.join(__dirname, "db-setup.sql"), "utf8");
    await pool.query(sql);
    console.log("Schema applied.");

    const after = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    console.log(
      "Tables now present:",
      after.rows.map((r) => r.table_name).join(", "),
    );
  } catch (err) {
    console.error("Setup failed:", err.message);
  } finally {
    await pool.end();
  }
})();
