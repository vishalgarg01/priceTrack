import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DB_PATH = process.env.DB_PATH || 'data/tracker.db';
mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT UNIQUE,
  site          TEXT NOT NULL,
  url           TEXT NOT NULL,
  name          TEXT,
  target_price  REAL,
  last_price    REAL,
  last_checked  TEXT,
  below_target  INTEGER DEFAULT 0,
  hot           INTEGER DEFAULT 0,
  in_stock      INTEGER,
  added_by      TEXT,
  created_at    TEXT NOT NULL
);
`);

// Migrations: add columns to DBs created before a feature existed.
const columns = db.prepare(`PRAGMA table_info(products)`).all().map((c) => c.name);
if (!columns.includes('hot')) db.exec(`ALTER TABLE products ADD COLUMN hot INTEGER DEFAULT 0`);
if (!columns.includes('in_stock')) db.exec(`ALTER TABLE products ADD COLUMN in_stock INTEGER`);

// Short human-facing code shown in Telegram (e.g. AMZ001 / FK002).
const PREFIX = { amazon: 'AMZ', flipkart: 'FK' };

export function addProduct({ site, url, name, price, inStock, addedBy }) {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO products (site, url, name, last_price, in_stock, last_checked, added_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(site, url, name, price ?? null, inStock == null ? null : inStock ? 1 : 0, price != null ? now : null, addedBy, now);
  const id = info.lastInsertRowid;
  const code = (PREFIX[site] || 'PRD') + String(id).padStart(3, '0');
  db.prepare(`UPDATE products SET code = ? WHERE id = ?`).run(code, id);
  return getByCode(code);
}

export function getByCode(code) {
  return db.prepare(`SELECT * FROM products WHERE code = ?`).get(code);
}

export function listProducts() {
  return db.prepare(`SELECT * FROM products ORDER BY id`).all();
}

export function listHotProducts() {
  return db.prepare(`SELECT * FROM products WHERE hot = 1 ORDER BY id`).all();
}

export function countHot() {
  return db.prepare(`SELECT COUNT(*) AS n FROM products WHERE hot = 1`).get().n;
}

export function setHot(code, hot) {
  return db.prepare(`UPDATE products SET hot = ? WHERE code = ?`).run(hot ? 1 : 0, code).changes > 0;
}

export function removeByCode(code) {
  return db.prepare(`DELETE FROM products WHERE code = ?`).run(code).changes > 0;
}

export function setTarget(code, target) {
  return db.prepare(`UPDATE products SET target_price = ? WHERE code = ?`).run(target, code).changes > 0;
}

// COALESCE keeps the existing value when the new one is null — so an
// out-of-stock scrape (price null) doesn't wipe the last known price, and an
// unknown stock reading doesn't wipe the last known stock state.
export function updateProduct(id, { price, inStock, belowTarget }) {
  db.prepare(
    `UPDATE products SET
       last_price   = COALESCE(?, last_price),
       in_stock     = COALESCE(?, in_stock),
       last_checked = ?,
       below_target = ?
     WHERE id = ?`
  ).run(
    price ?? null,
    inStock == null ? null : inStock ? 1 : 0,
    new Date().toISOString(),
    belowTarget ? 1 : 0,
    id
  );
}

export default db;
