/** Synthetic loopback-only Socket.IO protocol fixture. Never a deployable service. */
import { createServer } from 'node:http';
import { Server } from 'socket.io';
const port = 3102;
const ids = new Set([
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
]);
const counts = new Map();
const http = createServer(async (req, res) => {
  if (req.url === '/qa/active' && req.method === 'GET') {
    const active = {};
    for (const socket of channel.sockets.values())
      if (socket.data.collection)
        active[socket.data.collection] = (active[socket.data.collection] || 0) + 1;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(active));
    return;
  }
  if (req.url === '/qa/state' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(Object.fromEntries(counts)));
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    /* reject invalid fixture request below */
  }
  if (req.method === 'POST' && value && ids.has(value.collection_id)) {
    if (req.url === '/qa/invalidate')
      channel
        .to(value.collection_id)
        .emit('collection:invalidate', { collection_id: value.collection_id });
    else if (req.url === '/qa/reconnect')
      for (const socket of channel.sockets.values()) {
        if (socket.data.collection === value.collection_id) socket.conn.close();
      }
    else {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.statusCode = 204;
    res.end();
    return;
  }
  res.statusCode = 404;
  res.end();
});
const io = new Server(http, { path: '/ws' });
const channel = io.of('/collections');
channel.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (typeof token !== 'string' || !token.endsWith('.qa-fixture-not-a-real-signature'))
    return next(new Error('not authorized'));
  next();
});
channel.on('connection', (socket) => {
  socket.on('collection:subscribe', async (value, ack) => {
    if (socket.data.collection) await socket.leave(socket.data.collection);
    socket.data.collection = undefined;
    if (!value || Object.keys(value).length !== 1 || !ids.has(value.collection_id)) {
      ack?.({ ok: false });
      return;
    }
    await socket.join(value.collection_id);
    socket.data.collection = value.collection_id;
    counts.set(value.collection_id, (counts.get(value.collection_id) || 0) + 1);
    ack?.({ ok: true });
  });
  socket.on('collection:unsubscribe', async (_value, ack) => {
    if (socket.data.collection) await socket.leave(socket.data.collection);
    socket.data.collection = undefined;
    ack?.({ ok: true });
  });
});
http.listen(port, '127.0.0.1');
