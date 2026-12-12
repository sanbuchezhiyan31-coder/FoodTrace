import sqlite3 from "sqlite3";
import { open } from "sqlite";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../data");
fs.mkdirSync(dataDir, { recursive: true });

export const db = await open({
  filename: path.join(dataDir, "foodtrace.sqlite"),
  driver: sqlite3.Database
});

await db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','farmer','customer')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS farmer_profiles (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 rating REAL NOT NULL DEFAULT 3 CHECK(rating >= 0 AND rating <= 5),
 rating_updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 farmer_id INTEGER NOT NULL REFERENCES users(id),
 name TEXT NOT NULL,
 description TEXT DEFAULT '',
 category TEXT DEFAULT '',
 price REAL NOT NULL CHECK(price >= 0),
 quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
 origin TEXT DEFAULT '',
 image_url TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 is_active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 customer_id INTEGER NOT NULL REFERENCES users(id),
 farmer_id INTEGER NOT NULL REFERENCES users(id),
 product_id INTEGER NOT NULL REFERENCES products(id),
 quantity INTEGER NOT NULL,
 total_amount REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'completed',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS customer_reports (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 customer_id INTEGER NOT NULL REFERENCES users(id),
 farmer_id INTEGER NOT NULL REFERENCES users(id),
 order_id INTEGER REFERENCES orders(id),
 reason TEXT NOT NULL,
 details TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','rejected')),
 admin_note TEXT DEFAULT '',
 old_rating REAL,
 new_rating REAL,
 reviewed_by INTEGER REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_at TEXT
);
CREATE TABLE IF NOT EXISTS penalties (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 report_id INTEGER NOT NULL UNIQUE REFERENCES customer_reports(id),
 farmer_id INTEGER NOT NULL REFERENCES users(id),
 earnings_month TEXT NOT NULL,
 eligible_earnings REAL NOT NULL,
 rate REAL NOT NULL DEFAULT 0.05,
 amount REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','paid','waived')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 paid_at TEXT
);
CREATE TABLE IF NOT EXISTS admin_actions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 admin_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL,
 target_type TEXT NOT NULL,
 target_id INTEGER NOT NULL,
 details TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

async function seedUser(name, email, password, role) {
  const existing = await db.get("SELECT id FROM users WHERE email = ?", email);
  if (existing) return existing.id;
  const hash = await bcrypt.hash(password, 10);
  const result = await db.run(
    "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
    name, email, hash, role
  );
  if (role === "farmer") {
    await db.run("INSERT INTO farmer_profiles (user_id,rating) VALUES (?,?)", result.lastID, 4.0);
  }
  return result.lastID;
}

const adminId = await seedUser("FoodTrace Admin","admin@foodtrace.local","Admin@123","admin");
const farmerId = await seedUser("Green Valley Farms","farmer@foodtrace.local","Farmer@123","farmer");
const customerId = await seedUser("Demo Customer","customer@foodtrace.local","Customer@123","customer");

const productCount = await db.get("SELECT COUNT(*) AS count FROM products");
if (productCount.count === 0) {
  await db.run(
    "INSERT INTO products (farmer_id,name,description,category,price,quantity,origin) VALUES (?,?,?,?,?,?,?)",
    farmerId, "Fresh Tomatoes", "Farm-fresh tomatoes harvested locally.", "Vegetables", 40, 100, "Salem, Tamil Nadu"
  );
  await db.run(
    "INSERT INTO orders (customer_id,farmer_id,product_id,quantity,total_amount,status,created_at) VALUES (?,?,?,?,?,?,?)",
    customerId, farmerId, 1, 10, 400, "completed", new Date().toISOString()
  );
}
