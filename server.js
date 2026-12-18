// CAGE FIGHT 온라인 대전 서버
// 외부 패키지 없이 Node.js 기본 모듈만 사용해요 (http, crypto, fs, path).
// 하는 일: 게임 페이지 제공, 빠른 매칭, 방 코드, 두 선수 사이 메시지 중계.

'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'public', 'index.html');
const LOOKS = ['moreno', 'takeda', 'adeyemi', 'volkov', 'reed', 'park', 'santos', 'lindqvist', 'singh'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RELAY = new Set(['st', 'ev', 'flow']);

/* ---------------- HTTP ---------------- */
const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  if (url === '/' || url === '/index.html') {
    fs.readFile(INDEX, (err, body) => {
      if (err) { res.writeHead(500); return res.end('index.html not found'); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(body);
    });
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found');
});

/* ---------------- minimal WebSocket ---------------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
let nextId = 1;
const clients = new Set();

class Conn {
  constructor(sock) {
    this.id = nextId++;
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.alive = true;
    this.name = '플레이어';
    this.look = 'moreno';
    this.room = null;
    this.queued = false;
    this.dead = false;
    sock.on('data', d => this.onData(d));
    sock.on('close', () => this.onClose());
    sock.on('error', () => this.onClose());
  }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1], op = b0 & 15, masked = b1 & 128;
      let len = b1 & 127, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (len > 16384) return this.close();
      const maskOff = off;
      if (masked) off += 4;
      if (this.buf.length < off + len) return;
      let payload = Buffer.from(this.buf.subarray(off, off + len));
      if (masked) { const m = this.buf.subarray(maskOff, maskOff + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
      this.buf = this.buf.subarray(off + len);
      if (op === 8) return this.close();
      if (op === 9) { this.frame(10, payload); continue; }
      if (op === 10) { this.alive = true; continue; }
      if (op === 1) {
        this.alive = true;
        let msg;
        try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
        if (msg && typeof msg === 'object') onMessage(this, msg);
      }
    }
  }
  frame(op, payload) {
    if (this.dead || this.sock.destroyed) return;
    const n = payload.length;
    let head;
    if (n < 126) head = Buffer.from([128 | op, n]);
    else if (n < 65536) { head = Buffer.alloc(4); head[0] = 128 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[0] = 128 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    try { this.sock.write(Buffer.concat([head, payload])); } catch (e) { this.onClose(); }
  }
  send(obj) { this.frame(1, Buffer.from(JSON.stringify(obj))); }
  close() {
    if (!this.dead) { try { this.frame(8, Buffer.alloc(0)); } catch (e) {} }
    try { this.sock.end(); } catch (e) {}
    this.onClose();
  }
  onClose() {
    if (this.dead) return;
    this.dead = true;
    clients.delete(this);
    leaveAll(this);
    broadcastOnline();
    try { this.sock.destroy(); } catch (e) {}
  }
}

server.on('upgrade', (req, sock) => {
  const url = (req.url || '').split('?')[0];
  const key = req.headers['sec-websocket-key'];
  if (url !== '/ws' || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = new Conn(sock);
  clients.add(c);
  c.send({ t: 'welcome', id: c.id, n: clients.size });
  broadcastOnline();
});

// 끊긴 연결 정리 (25초마다 ping)
setInterval(() => {
  for (const c of clients) {
    if (!c.alive) { c.close(); continue; }
    c.alive = false;
    c.frame(9, Buffer.alloc(0));
  }
}, 25000);

/* ---------------- lobby & rooms ---------------- */
let queue = [];
const rooms = new Map(); // code -> { code, players: [a, b], started }

function broadcastOnline() {
  const msg = { t: 'online', n: clients.size };
  for (const c of clients) c.send(msg);
}
function cleanName(s) {
  s = String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return s || '플레이어';
}
function newCode() {
  for (let k = 0; k < 50; k++) {
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(s)) return s;
  }
  return null;
}
function leaveQueue(c) { queue = queue.filter(x => x !== c); c.queued = false; }
function leaveAll(c) {
  leaveQueue(c);
  const r = c.room && rooms.get(c.room);
  c.room = null;
  if (!r) return;
  rooms.delete(r.code);
  for (const p of r.players) if (p !== c) { p.room = null; p.send({ t: 'left' }); }
}
function startMatch(code, a, b) {
  const r = { code, players: [a, b], started: true };
  rooms.set(code, r);
  a.room = code; b.room = code;
  a.send({ t: 'match', side: 0, code, opp: { name: b.name, look: b.look } });
  b.send({ t: 'match', side: 1, code, opp: { name: a.name, look: a.look } });
}
function tryQuickMatch() {
  queue = queue.filter(c => !c.dead && c.queued);
  while (queue.length >= 2) {
    const a = queue.shift(), b = queue.shift();
    a.queued = b.queued = false;
    const code = newCode();
    if (!code) return;
    startMatch(code, a, b);
  }
}

function onMessage(c, m) {
  switch (m.t) {
    case 'hello':
      c.name = cleanName(m.name);
      if (LOOKS.includes(m.look)) c.look = m.look;
      c.send({ t: 'online', n: clients.size });
      break;
    case 'quick':
      if (c.room) return;
      if (!c.queued) { c.queued = true; queue.push(c); }
      c.send({ t: 'queued' });
      tryQuickMatch();
      break;
    case 'create': {
      if (c.room) leaveAll(c);
      leaveQueue(c);
      const code = newCode();
      if (!code) return c.send({ t: 'err', msg: '방을 만들 수 없어요. 잠시 후 다시 시도해 주세요.' });
      rooms.set(code, { code, players: [c], started: false });
      c.room = code;
      c.send({ t: 'room', code });
      break;
    }
    case 'join': {
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      const r = rooms.get(code);
      if (!r) return c.send({ t: 'err', msg: '그런 방 코드가 없어요.' });
      if (r.started || r.players.length >= 2) return c.send({ t: 'err', msg: '이미 대전 중인 방이에요.' });
      if (r.players[0] === c) return;
      leaveQueue(c);
      if (c.room) leaveAll(c);
      rooms.delete(code);
      startMatch(code, r.players[0], c);
      break;
    }
    case 'cancel':
    case 'leave':
      leaveAll(c);
      c.send({ t: 'idle' });
      break;
    case 'ping':
      c.send({ t: 'pong' });
      break;
    default:
      if (RELAY.has(m.t) && c.room) {
        const r = rooms.get(c.room);
        if (!r || !r.started) return;
        const other = r.players[0] === c ? r.players[1] : r.players[0];
        if (other) other.send(m);
      }
  }
}

server.listen(PORT, () => console.log('CAGE FIGHT server listening on port ' + PORT));
