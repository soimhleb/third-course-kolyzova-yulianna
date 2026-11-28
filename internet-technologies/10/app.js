// internet-technologies/10/app.js
const path = require('node:path');
const express = require('express');

// --- вспомогательные функции ---
function parsePositiveInt(val, def, max) {
  if (val === undefined) return def;
  if (typeof val !== 'string' || !/^[1-9]\d*$/.test(val)) return null;
  const num = Number(val);
  if (!Number.isSafeInteger(num) || num > max) return null;
  return num;
}

function isPositiveInteger(val) {
  return Number.isSafeInteger(val) && val > 0;
}

// --- фабрика приложения ---
function createApp(db) {
  const app = express();

  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  // ============ BOOKS (из ЛР8) ============

  app.get('/api/books', (req, res) => {
    const page = parsePositiveInt(req.query.page, 1, 10000);
    const limit = parsePositiveInt(req.query.limit, 5, 50);
    const available = req.query.available;
    const search = req.query.search ?? '';
    const sort = req.query.sort ?? 'id';
    const order = req.query.order ?? 'asc';

    const sortColumns = { id: 'id', title: 'title', author: 'author', available: 'available' };

    if (page === null || limit === null ||
        (available !== undefined && !['true', 'false'].includes(available)) ||
        !Object.hasOwn(sortColumns, sort) || !['asc', 'desc'].includes(order)) {
      return res.status(400).json({ error: 'Некорректные параметры запроса' });
    }

    const where = [];
    const params = [];

    if (search.trim()) {
      where.push('title LIKE ?');
      params.push(`%${search.trim()}%`);
    }
    if (available !== undefined) {
      where.push('available = ?');
      params.push(available === 'true' ? 1 : 0);
    }

    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS total FROM books ${whereSql}`).get(...params).total;

    const offset = (page - 1) * limit;
    const sortSql = sortColumns[sort];
    const orderSql = order.toUpperCase();

    const sql = `SELECT * FROM books ${whereSql} ORDER BY ${sortSql} ${orderSql}, id ASC LIMIT ? OFFSET ?`;
    const rows = db.prepare(sql).all(...params, limit, offset);

    res.json({
      items: rows.map(r => ({ ...r, available: Boolean(r.available) })),
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit) || 0
      }
    });
  });

  app.get('/api/books/:id', (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
    if (!book) return res.status(404).json({ error: 'Book not found' });
    res.json({ ...book, available: Boolean(book.available) });
  });

  app.post('/api/books', (req, res) => {
    const title = String(req.body.title ?? '').trim();
    const author = String(req.body.author ?? '').trim();
    if (!title || !author) {
      return res.status(400).json({ error: 'title and author are required' });
    }
    const available = req.body.available ? 1 : 0;
    const result = db.prepare(
      'INSERT INTO books (title, author, available) VALUES (?, ?, ?)'
    ).run(title, author, available);
    const newBook = db.prepare('SELECT * FROM books WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ ...newBook, available: Boolean(newBook.available) });
  });

  app.patch('/api/books/:id', (req, res) => {
    const id = req.params.id;
    const current = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
    if (!current) return res.status(404).json({ error: 'Book not found' });

    const title = req.body.title !== undefined ? String(req.body.title).trim() : current.title;
    const author = req.body.author !== undefined ? String(req.body.author).trim() : current.author;
    const available = req.body.available !== undefined ? (req.body.available ? 1 : 0) : current.available;

    if (!title || !author) {
      return res.status(400).json({ error: 'title and author cannot be empty' });
    }

    db.prepare('UPDATE books SET title = ?, author = ?, available = ? WHERE id = ?')
      .run(title, author, available, id);

    const updated = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
    res.json({ ...updated, available: Boolean(updated.available) });
  });

  app.delete('/api/books/:id', (req, res) => {
    const result = db.prepare('DELETE FROM books WHERE id = ?').run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Book not found' });
    res.status(204).end();
  });

  // ============ INVENTORIES / TRANSFERS (из ЛР9) ============

  app.get('/api/inventories', (req, res) => {
    const rows = db.prepare('SELECT * FROM inventories').all();
    res.json(rows);
  });

  // prepare и transaction ВНУТРИ createApp — иначе они захватят чужой db
  const decrease = db.prepare(
    'UPDATE inventories SET quantity = quantity - ? WHERE id = ? AND quantity >= ?'
  );
  const increase = db.prepare(
    'UPDATE inventories SET quantity = quantity + ? WHERE id = ?'
  );
  const saveTransfer = db.prepare(
    'INSERT INTO transfers (from_id, to_id, quantity) VALUES (?, ?, ?)'
  );

  const transferTx = db.transaction((fromId, toId, quantity) => {
    const source = decrease.run(quantity, fromId, quantity);
    if (source.changes !== 1) throw new Error('SOURCE_UNAVAILABLE');

    const destination = increase.run(quantity, toId);
    if (destination.changes !== 1) throw new Error('DESTINATION_NOT_FOUND');

    const log = saveTransfer.run(fromId, toId, quantity);
    return {
      id: Number(log.lastInsertRowid),
      fromId,
      toId,
      quantity
    };
  });

  app.post('/api/transfers', (req, res) => {
    const { fromId, toId, quantity } = req.body ?? {};

    if (!isPositiveInteger(fromId) || !isPositiveInteger(toId) ||
        !isPositiveInteger(quantity) || fromId === toId) {
      return res.status(400).json({ error: 'Некорректные параметры' });
    }

    try {
      const result = transferTx(fromId, toId, quantity);
      return res.status(201).json(result);
    } catch (error) {
      if (error.message === 'SOURCE_UNAVAILABLE') {
        return res.status(409).json({ error: 'Недостаточно товара на складе-источнике' });
      }
      if (error.message === 'DESTINATION_NOT_FOUND') {
        return res.status(404).json({ error: 'Склад-получатель не найден' });
      }
      console.error(error);
      return res.status(500).json({ error: 'Ошибка сервера' });
    }
  });

  app.get('/api/transfers', (req, res) => {
    const rows = db.prepare(`
      SELECT t.id, t.from_id, t.to_id, t.quantity, t.created_at,
             i1.name as from_name, i2.name as to_name
      FROM transfers t
      JOIN inventories i1 ON t.from_id = i1.id
      JOIN inventories i2 ON t.to_id = i2.id
      ORDER BY t.id DESC LIMIT 10
    `).all();
    res.json(rows);
  });

  // 404 fallback
  app.use((req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  return app;
}

module.exports = { createApp, isPositiveInteger, parsePositiveInt };