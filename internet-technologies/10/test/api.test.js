const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestDb } = require('../db-test');
const { startServer, stopServer } = require('./helpers');

async function setup(t) {
  const db = createTestDb();
  const { server, base } = await startServer(db);
  t.after(async () => {
    await stopServer(server);
    db.close();
  });
  return { db, base };
}

// ---- BOOKS ----

test('GET /api/books — список с пагинацией', async t => {
  const { db, base } = await setup(t);
  const ins = db.prepare('INSERT INTO books (title, author, available) VALUES (?,?,?)');
  ins.run('a', 'A', 1); ins.run('b', 'B', 0);

  const res = await fetch(base + '/api/books');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  assert.equal(body.pagination.total, 2);
  assert.equal(body.pagination.pages, 1);
});

test('GET /api/books/999 — 404', async t => {
  const { base } = await setup(t);
  const res = await fetch(base + '/api/books/999');
  assert.equal(res.status, 404);
});

test('POST /api/books — 201 и запись в БД', async t => {
  const { db, base } = await setup(t);
  const res = await fetch(base + '/api/books', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'X', author: 'Y' })
  });
  assert.equal(res.status, 201);
  const row = db.prepare("SELECT * FROM books WHERE title='X'").get();
  assert.ok(row);
});

test('POST /api/books без title — 400, БД не изменилась', async t => {
  const { db, base } = await setup(t);
  const res = await fetch(base + '/api/books', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '', author: 'Y' })
  });
  assert.equal(res.status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM books').get().c, 0);
});

test('PATCH /api/books/:id — обновляет', async t => {
  const { db, base } = await setup(t);
  const r = db.prepare("INSERT INTO books (title,author,available) VALUES ('a','A',1)").run();
  const id = r.lastInsertRowid;

  const res = await fetch(base + '/api/books/' + id, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ available: false })
  });
  assert.equal(res.status, 200);
  assert.equal(db.prepare('SELECT available FROM books WHERE id=?').get(id).available, 0);
});

test('DELETE /api/books/:id — 204', async t => {
  const { db, base } = await setup(t);
  const r = db.prepare("INSERT INTO books (title,author,available) VALUES ('a','A',1)").run();
  const id = r.lastInsertRowid;

  const res = await fetch(base + '/api/books/' + id, { method: 'DELETE' });
  assert.equal(res.status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM books WHERE id=?').get(id).c, 0);
});

// ---- ФИЛЬТР / СОРТИРОВКА / ПАГИНАЦИЯ ----

test('GET /api/books?available=true — фильтр', async t => {
  const { db, base } = await setup(t);
  const ins = db.prepare('INSERT INTO books (title,author,available) VALUES (?,?,?)');
  ins.run('a', 'A', 1); ins.run('b', 'B', 0); ins.run('c', 'C', 1);

  const body = await (await fetch(base + '/api/books?available=true')).json();
  assert.ok(body.items.every(b => b.available === true));
  assert.equal(body.pagination.total, 2);
});

test('GET /api/books?sort=title&order=asc — сортировка', async t => {
  const { db, base } = await setup(t);
  const ins = db.prepare('INSERT INTO books (title,author,available) VALUES (?,?,?)');
  ins.run('ccc', 'A', 1); ins.run('aaa', 'B', 1); ins.run('bbb', 'C', 1);

  const body = await (await fetch(base + '/api/books?sort=title&order=asc')).json();
  assert.deepEqual(body.items.map(b => b.title), ['aaa', 'bbb', 'ccc']);
});

test('GET /api/books?page=2&limit=2 — пагинация total/pages', async t => {
  const { db, base } = await setup(t);
  const ins = db.prepare('INSERT INTO books (title,author,available) VALUES (?,?,?)');
  for (let i = 1; i <= 5; i++) ins.run('b' + i, 'A', 1);

  const body = await (await fetch(base + '/api/books?page=2&limit=2')).json();
  assert.equal(body.items.length, 2);
  assert.equal(body.pagination.total, 5);
  assert.equal(body.pagination.pages, 3);
});

test('GET /api/books?page=0 — 400', async t => {
  const { base } = await setup(t);
  const res = await fetch(base + '/api/books?page=0');
  assert.equal(res.status, 400);
});

test('GET /api/books?sort=hacked — 400', async t => {
  const { base } = await setup(t);
  const res = await fetch(base + '/api/books?sort=hacked');
  assert.equal(res.status, 400);
});

// ---- TRANSFERS ----

test('POST /api/transfers — 201, остатки и журнал обновлены', async t => {
  const { db, base } = await setup(t);
  db.prepare("INSERT INTO inventories (id,name,quantity) VALUES (1,'A',10),(2,'B',5)").run();

  const res = await fetch(base + '/api/transfers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromId: 1, toId: 2, quantity: 3 })
  });
  assert.equal(res.status, 201);

  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=1').get().quantity, 7);
  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=2').get().quantity, 8);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM transfers').get().c, 1);
});

test('POST /api/transfers quantity=99 — 409, полный rollback', async t => {
  const { db, base } = await setup(t);
  db.prepare("INSERT INTO inventories (id,name,quantity) VALUES (1,'A',10),(2,'B',5)").run();

  const res = await fetch(base + '/api/transfers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromId: 1, toId: 2, quantity: 99 })
  });
  assert.equal(res.status, 409);
  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=1').get().quantity, 10);
  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=2').get().quantity, 5);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM transfers').get().c, 0);
});

test('POST /api/transfers toId=999 — 404, полный rollback', async t => {
  const { db, base } = await setup(t);
  db.prepare("INSERT INTO inventories (id,name,quantity) VALUES (1,'A',10)").run();

  const res = await fetch(base + '/api/transfers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromId: 1, toId: 999, quantity: 3 })
  });
  assert.equal(res.status, 404);
  // Главное: списание с A не осталось
  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=1').get().quantity, 10);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM transfers').get().c, 0);
});

test('POST /api/transfers fromId === toId — 400', async t => {
  const { base } = await setup(t);
  const res = await fetch(base + '/api/transfers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromId: 1, toId: 1, quantity: 3 })
  });
  assert.equal(res.status, 400);
});

// ---- Прямой rollback на уровне БД (не через HTTP) ----

test('исключение внутри db.transaction откатывает изменения', () => {
  const db = createTestDb();
  db.prepare("INSERT INTO inventories (id,name,quantity) VALUES (1,'A',10)").run();

  const tx = db.transaction(() => {
    db.prepare('UPDATE inventories SET quantity = quantity - 2 WHERE id=1').run();
    throw new Error('boom');
  });

  assert.throws(() => tx(), /boom/);
  assert.equal(db.prepare('SELECT quantity FROM inventories WHERE id=1').get().quantity, 10);
  db.close();
});