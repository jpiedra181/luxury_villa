// Relay for "hold the sun with your phone": forwards one number (minute of the day) from the phones of a room to its desktop page.
// Nothing is stored or logged. In development vite.config.ts attaches it to the dev server; in production run it on its own:
//   node server/relay.mjs [port=8787]   env: PUBLIC_ORIGIN=https://site (where the phone page lives) RELAY_URL=wss://relay.host/relay
import { WebSocketServer } from 'ws';
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:http';

const MAX_ROOMS = 500, MAX_PHONES = 4, MAX_MSG = 64, MIN_GAP = 12, TTL = 30 * 60 * 1000;

export function lanAddress() {
  const all = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
  return all.find((a) => a.startsWith('192.168.')) ?? all.find((a) => a.startsWith('10.')) ?? all[0] ?? 'localhost';
}

export function createRelay() {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG });
  const tell = (room) => { if (room.host?.readyState === 1) room.host.send(JSON.stringify({ peer: room.phones.size })); };
  wss.on('connection', (ws, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    const id = q.get('room') ?? '', host = q.get('role') === 'host';
    if (!/^[a-z0-9]{6}$/.test(id) || (!rooms.has(id) && (!host || rooms.size >= MAX_ROOMS))) return ws.close(1008);
    const room = rooms.get(id) ?? { host: null, phones: new Set() };
    rooms.set(id, room);
    const end = setTimeout(() => ws.close(1000), TTL);
    ws.on('error', () => {});
    if (host) {
      if (room.host) { clearTimeout(end); return ws.close(1008); }
      room.host = ws;
      ws.on('close', () => { clearTimeout(end); for (const p of room.phones) p.close(1000); rooms.delete(id); });
      return tell(room);
    }
    if (room.phones.size >= MAX_PHONES) { clearTimeout(end); return ws.close(1008); }
    room.phones.add(ws);
    tell(room);
    let last = 0;
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - last < MIN_GAP) return;
      last = now;
      let m;
      try { m = JSON.parse(String(data)).m; } catch { return; }
      if (typeof m === 'number' && m >= 0 && m <= 1440 && room.host?.readyState === 1) room.host.send(JSON.stringify({ m: Math.round(m * 10) / 10 }));
    });
    ws.on('close', () => { clearTimeout(end); room.phones.delete(ws); tell(room); });
  });
  return {
    upgrade(req, socket, head) {
      if (new URL(req.url, 'http://x').pathname !== '/relay') return false;
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      return true;
    },
  };
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('server/relay.mjs')) {
  const port = Number(process.argv[2] ?? 8787), relay = createRelay();
  const origin = process.env.PUBLIC_ORIGIN ?? `http://${lanAddress()}:${port}`;
  const srv = createServer((req, res) => {
    res.setHeader('access-control-allow-origin', process.env.PUBLIC_ORIGIN ?? '*');
    if (req.url?.startsWith('/relay-info')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ origin, url: process.env.RELAY_URL ?? `ws://${lanAddress()}:${port}/relay` })); }
    res.statusCode = 404; res.end();
  });
  srv.on('upgrade', (q, s, h) => { if (!relay.upgrade(q, s, h)) s.destroy(); });
  srv.listen(port, () => console.log(`relay on :${port}`));
}
