// Fake kassa server for testing the app on a real phone without the Rust server: the in-app demo engine over HTTP.
// Run: `npm run mock` (or `PORT=7099 node scripts/mock-server.mjs`). No dependencies; Node strips the engine's types.
import http from 'node:http';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { createEngine, DEMO_PAIRING_CODE, DEMO_PINS } from '../src/data/demo/engine.ts';
import { DEMO_PHOTO_IDS } from '../src/data/demo/menu-board.ts';

const PORT = Number(process.env.PORT ?? 7071); // 7070 is the real Rust kassa server's port.
const HOST = '0.0.0.0';
const MAX_BODY_BYTES = 1_000_000;

// MOCK_CLIP_URL: a camera panel GIF link («…/klip/<day>/<stem>-oxirgi.gif?k=…») for the demo «ofitsiant kelmadi» alerts.
const engine = createEngine(process.env.MOCK_CLIP_URL ? { clipUrl: process.env.MOCK_CLIP_URL } : undefined);

const errorBody = (code, message) => ({ error: { code, message } });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) reject(new Error('body too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function flatHeaders(raw) {
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value ?? '')]),
  );
}

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

const PHOTO_PATH = /^\/v1\/menu\/items\/([^/?]+)\/image(?:\?.*)?$/;

/**
 * A dish photo (kassa 0.1.17 `image` path): same headers as the menu (anyone who may read the menu, the «Menyu» role
 * too), the bytes from assets/demo-menu. null = not a photo path.
 */
async function photo(req) {
  const match = req.method === 'GET' ? PHOTO_PATH.exec(req.url ?? '') : null;
  if (!match) return null;
  const menu = engine.handle({ method: 'GET', path: '/v1/menu', headers: flatHeaders(req.headers), body: undefined });
  if (menu.status !== 200) return menu;
  const id = decodeURIComponent(match[1] ?? '');
  if (!DEMO_PHOTO_IDS.includes(id)) return { status: 404, body: errorBody('not_found', 'Rasm yoʻq') };
  return { status: 200, image: await readFile(new URL(`../assets/demo-menu/${id}.jpg`, import.meta.url)) };
}

async function answer(req) {
  if (req.method !== 'GET' && req.method !== 'POST') return { status: 404, body: errorBody('not_found', 'Manzil topilmadi') };
  const text = req.method === 'POST' ? await readBody(req) : '';
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    return { status: 400, body: errorBody('bad_request', "JSON noto'g'ri") };
  }
  return engine.handle({ method: req.method, path: req.url ?? '/', headers: flatHeaders(req.headers), body });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    send(res, 204);
    process.stdout.write(`${req.method} ${req.url} 204\n`);
    return;
  }
  let result;
  try {
    result = (await photo(req)) ?? (await answer(req));
  } catch (error) {
    result = { status: 400, body: errorBody('bad_request', error instanceof Error ? error.message : String(error)) };
  }
  if (result.image) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': result.image.length, 'Cache-Control': 'max-age=31536000' });
    res.end(result.image);
  } else send(res, result.status, result.body);
  process.stdout.write(`${req.method} ${req.url} ${result.status}\n`);
});

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net.address);
}

server.listen(PORT, HOST, () => {
  const ips = lanAddresses();
  const lines = [
    `Aethera POS mock server (demo engine) on port ${PORT}`,
    ...(ips.length ? ips.map((ip) => `  http://${ip}:${PORT}   aethera-pos://connect?host=${ip}&port=${PORT}&code=${DEMO_PAIRING_CODE}`) : ['  (no LAN IPv4 found)']),
    `  pairing code: ${DEMO_PAIRING_CODE}`,
    `  PINs: waiter Aziz ${DEMO_PINS.waiter}, waiter Dilshod ${DEMO_PINS.waiter2}, cook ${DEMO_PINS.cook}, admin ${DEMO_PINS.admin}`,
    '',
  ];
  process.stdout.write(lines.join('\n'));
});
