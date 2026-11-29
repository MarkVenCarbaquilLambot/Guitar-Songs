import http from 'node:http';
import './community-service.js';
import './catalog-workbook.js';
import './account-service.js';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const store = resolve(process.env.GUITAR_DATA_DIR || '.guitar-data');
const dbFile = join(store, 'database.json');
const initial = JSON.parse(readFileSync(new URL('songs.json', import.meta.url), 'utf8'));
const secret = () => randomBytes(24).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function passMatches(password, stored) {
  return timingSafeEqual(Buffer.from(stored), Buffer.from(passwordHash(password, stored.split(':')[0])));
}
const userKey = value => value.toLowerCase();
function validPassword(value) {
  return typeof value === 'string' && value.length >= 15 && value.length <= 128;
}
function save(data) {
  writeFileSync(dbFile + '.tmp', JSON.stringify(data), { mode: 0o600 });
  renameSync(dbFile + '.tmp', dbFile);
}
function read() {
  return JSON.parse(readFileSync(dbFile, 'utf8'));
}
const adminUsername = 'SuperAdmin2026';
// The default is intended for local testing. Only its salted verifier is bundled.
const defaultAdminHash = '16b4000dcc893453bbdc9231ca329733:b39c0e0a96fa39baefcab74e1199618065154c9cd352806b7532a221c36762d58ec96e1ea96ebd9aa7177a2534bd467070ea4ed96a955303fcf4e7ad5d88096a';

function setupAdmin() {
  const command = process.argv[2];
  let data;
  try {
    data = read();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    data = { users: [], requests: [], submissions: [], audit: [], catalog: initial };
  }
  const admin = data.users.find(user => user.role === 'admin');
  if (admin && command !== 'reset-admin' && command !== 'init-admin') {
    if (admin.username !== adminUsername || admin.totp) {
      throw new Error('Run node server.mjs reset-admin to migrate the existing SuperAdmin login.');
    }
    return;
  }
  if (admin && command === 'init-admin') {
    throw new Error('SuperAdmin already exists. Run reset-admin to change the password.');
  }
  const configuredPassword = process.env.GUITAR_ADMIN_PASSWORD;
  if (configuredPassword !== undefined && !validPassword(configuredPassword)) {
    throw new Error('Set GUITAR_ADMIN_PASSWORD to 15–128 characters or unset it to use the local testing default.');
  }
  if (data.users.some(user => user !== admin && userKey(user.username) === userKey(adminUsername))) {
    throw new Error('The SuperAdmin username is already assigned to another account.');
  }
  const fields = {
    username: adminUsername,
    password: configuredPassword === undefined ? defaultAdminHash : passwordHash(configuredPassword),
    locked: false
  };
  if (admin) {
    Object.assign(admin, fields);
    delete admin.totp;
    delete admin.lastStep;
    if (data.sessions) data.sessions = data.sessions.filter(session => session.userId !== admin.id);
  } else {
    data.users.push({ id: secret(), role: 'admin', ...fields });
  }
  mkdirSync(store, { recursive: true, mode: 0o700 });
  save(data);
  if (command === 'init-admin' || command === 'reset-admin') {
    console.log('SuperAdmin credentials saved.');
    process.exit();
  }
}

setupAdmin();
const accountService = globalThis.createAccountService({
  read, save, secret, digest, passwordHash, passMatches,
  equal: (left, right) => timingSafeEqual(Buffer.from(left), Buffer.from(right))
});
const files = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/community-service.js': ['community-service.js', 'text/javascript'],
  '/community-ui.js': ['community-ui.js', 'text/javascript'],
  '/catalog-workbook.js': ['catalog-workbook.js', 'text/javascript'],
  '/account-service.js': ['account-service.js', 'text/javascript'],
  '/local-accounts.js': ['local-accounts.js', 'text/javascript'],
  '/appearance.js': ['appearance.js', 'text/javascript'],
  '/chords.js': ['chords.js', 'text/javascript'],
  '/excel-import.js': ['excel-import.js', 'text/javascript'],
  '/song-import-template.xlsx': ['song-import-template.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '/accounts.js': ['accounts.js', 'text/javascript'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/style.css': ['style.css', 'text/css'],
  '/sw.js': ['sw.js', 'text/javascript']
};
const webOrigins = new Set((process.env.GUITAR_WEB_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean));

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function send(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}
async function body(req, limit = 100000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400, 'Invalid request.');
  }
}
const server = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const path = new URL(req.url, 'http://localhost').pathname;
    const method = req.method;
    if (webOrigins.has(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (method === 'GET' && Object.hasOwn(files, path)) {
      const [name, type] = files[path];
      res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type, 'Cache-Control': 'no-cache' });
      const file = readFileSync(new URL(name, import.meta.url));
      res.end(type === 'text/html'
        ? file.toString().replace('name="guitar-api" content=""', 'name="guitar-api" content="same-origin"')
        : file);
      return;
    }
    if (method === 'GET' && path === '/songs.json') {
      const catalog = read().catalog;
      send(res, 200, { ...catalog, songs: catalog.songs.map(({ uploadedById, sourceSubmissionId, ...song }) => song) });
      return;
    }
    if (!path.startsWith('/api/')) fail(404, 'Not found.');
    const input = method === 'POST' ? await body(req, ['/api/bulk-submissions', '/api/catalog-import'].includes(path) ? 12000000 : ['/api/messages', '/api/chats'].includes(path) ? 740000 : undefined) : {};
    const result = await accountService(path, method, input,
      (req.headers.authorization || '').replace(/^Bearer /, ''), req.socket.remoteAddress);
    send(res, result.status, result.data);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Server error.' });
  }
});

const host = process.env.GUITAR_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8000);
server.listen(port, host, () => console.log('Guitar Songs running at http://' + host + ':' + port));
