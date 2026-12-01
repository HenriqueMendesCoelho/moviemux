/** Loopback-only deterministic recommendation Socket.IO fixture. Never deploy. */
import { createServer } from 'node:http';
import { Server } from 'socket.io';
const port = Number(process.env.QA_RECOMMENDATION_SOCKET_PORT || 3212);
const account = 'fixture-current-account';
let paused = false;
let subscriptions = 0;

const server = createServer((request, response) => {
  if (request.url === '/qa/state' && request.method === 'GET') {
    const active = [...channel.sockets.values()].filter((socket) =>
      socket.rooms.has(account),
    ).length;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ active, subscriptions }));
    return;
  }
  if (request.method === 'POST') {
    if (request.url === '/qa/invalidate') {
      for (let index = 0; index < 3; index++)
        channel.to(account).emit('recommendations:invalidate', {});
    } else if (request.url === '/qa/reconnect') {
      for (const socket of channel.sockets.values()) socket.conn.close();
    } else if (request.url === '/qa/pause') {
      paused = true;
      for (const socket of channel.sockets.values()) socket.conn.close();
    } else if (request.url === '/qa/resume') {
      paused = false;
    } else {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(204).end();
    return;
  }
  response.writeHead(404).end();
});
const io = new Server(server, { path: '/ws' });
const channel = io.of('/recommendations');
channel.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (paused) return next(new Error('fixture unavailable'));
  if (typeof token !== 'string' || !token.endsWith('.qa-fixture-not-a-real-signature'))
    return next(new Error('not authorized'));
  next();
});
const isEmpty = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0;
channel.on('connection', (socket) => {
  socket.on('recommendations:subscribe', async (value, ack) => {
    if (!isEmpty(value)) {
      await socket.leave(account);
      ack?.({ ok: false });
      return;
    }
    await socket.join(account);
    subscriptions++;
    ack?.({ ok: true });
  });
  socket.on('recommendations:unsubscribe', async (value, ack) => {
    await socket.leave(account);
    ack?.({ ok: Boolean(isEmpty(value)) });
  });
});
server.listen(port, '127.0.0.1');
