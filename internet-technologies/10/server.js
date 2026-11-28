const Database = require('better-sqlite3');
const { createApp } = require('./app');

const PORT = process.env.PORT || 3000;

const db = new Database('data.db');
db.pragma('foreign_keys = ON');

// --- схема ---
db.prepare(`
  CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    available INTEGER NOT NULL DEFAULT 1
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS inventories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    quantity INTEGER NOT NULL CHECK(quantity >= 0)
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL,
    to_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (from_id) REFERENCES inventories(id),
    FOREIGN KEY (to_id) REFERENCES inventories(id),
    CHECK(from_id <> to_id)
  )
`).run();

// --- seed ---
const invCount = db.prepare('SELECT COUNT(*) as count FROM inventories').get();
if (invCount.count === 0) {
  db.prepare('INSERT INTO inventories (id, name, quantity) VALUES (?, ?, ?)').run(1, 'Склад A', 10);
  db.prepare('INSERT INTO inventories (id, name, quantity) VALUES (?, ?, ?)').run(2, 'Склад B', 5);
  db.prepare('INSERT INTO inventories (id, name, quantity) VALUES (?, ?, ?)').run(3, 'Склад C', 20);
}

const count = db.prepare('SELECT COUNT(*) as count FROM books').get();
if (count.count === 0) {
  const insert = db.prepare('INSERT INTO books (title, author, available) VALUES (?, ?, ?)');
  insert.run('1984', 'George Orwell', 1);
  insert.run('The Hobbit', 'J.R.R. Tolkien', 0);
  insert.run('Dune', 'Frank Herbert', 1);
}

// --- запуск ---
createApp(db).listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});