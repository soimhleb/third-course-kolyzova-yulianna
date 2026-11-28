const { once } = require('node:events');
const { createApp } = require('../app');

async function startServer(db) {
  const server = createApp(db).listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

function stopServer(server) {
  return new Promise((resolve, reject) =>
    server.close(err => (err ? reject(err) : resolve()))
  );
}

module.exports = { startServer, stopServer };